import { DoctorProfile } from '../auth/models.js';
import { publicDoctorProjection } from '../catalog/service.js';
import {
  activeCatalog,
  doctorEligibilityStages,
} from '../catalog/eligibility.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../catalog/models.js';

export async function ownProfile(userId) {
  const row = await DoctorProfile.findOne({ accountId: userId })
    .select(
      'doctorId displayName professionalTitle primarySpecialtyId additionalSpecialtyIds +licenseNumber biography verificationStatus operationalStatus published directoryRef archivedAt scheduleRevision scheduleReviewRequired __v',
    )
    .lean();
  if (!row) return { complete: false };
  const specialties = await Specialty.find({
    _id: {
      $in: [
        row.primarySpecialtyId,
        ...(row.additionalSpecialtyIds ?? []),
      ].filter(Boolean),
    },
  })
    .select('name')
    .lean();
  const specialty = (id) =>
    specialties.find(({ _id }) => String(_id) === String(id))?.name;
  return {
    complete: Boolean(
      row.doctorId &&
      row.displayName &&
      row.professionalTitle &&
      row.primarySpecialtyId &&
      row.licenseNumber,
    ),
    archived: Boolean(row.archivedAt),
    version: row.__v ?? 0,
    doctorId: row.doctorId,
    displayName: row.displayName,
    professionalTitle: row.professionalTitle,
    primarySpecialty: specialty(row.primarySpecialtyId),
    additionalSpecialties: (row.additionalSpecialtyIds ?? [])
      .map(specialty)
      .filter(Boolean),
    biography: row.biography,
    maskedLicense: row.licenseNumber
      ? row.licenseNumber.length > 4
        ? '••••' + row.licenseNumber.slice(-4)
        : '••••'
      : undefined,
    verificationStatus: row.verificationStatus ?? 'UNVERIFIED',
    operationalStatus: row.operationalStatus ?? 'INACTIVE',
    published: Boolean(
      row.published &&
      row.directoryRef &&
      (await publicDoctorProjection(String(row._id))),
    ),
    scheduleReviewRequired: row.scheduleReviewRequired === true,
  };
}

export async function ownAssignments(doctorId, page) {
  const rows = await DoctorService.aggregate([
    { $match: { doctorId } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * 20 },
    { $limit: 21 },
    {
      $lookup: {
        from: DoctorProfile.collection.name,
        localField: 'doctorId',
        foreignField: '_id',
        as: 'doctor',
        pipeline: [
          ...doctorEligibilityStages(),
          { $project: { _id: 0, eligibility: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: HealthcareService.collection.name,
        localField: 'serviceId',
        foreignField: '_id',
        as: 'service',
        pipeline: [
          {
            $lookup: {
              from: ServiceCategory.collection.name,
              localField: 'categoryId',
              foreignField: '_id',
              as: 'category',
              pipeline: [{ $project: { name: 1, status: 1, archivedAt: 1 } }],
            },
          },
          {
            $project: {
              _id: 0,
              name: 1,
              description: 1,
              durationMinutes: 1,
              preparation: 1,
              status: 1,
              archivedAt: 1,
              category: { $first: '$category' },
            },
          },
        ],
      },
    },
    {
      $set: { doctor: { $first: '$doctor' }, service: { $first: '$service' } },
    },
    {
      $project: {
        status: 1,
        createdAt: 1,
        deactivatedAt: 1,
        name: '$service.name',
        description: '$service.description',
        preparation: '$service.preparation',
        durationMinutes: '$service.durationMinutes',
        category: '$service.category.name',
        eligibility: {
          $switch: {
            branches: [
              {
                case: {
                  $or: [
                    { $ne: ['$status', activeCatalog.status] },
                    { $ne: [{ $type: '$archivedAt' }, 'missing'] },
                  ],
                },
                then: 'ASSIGNMENT_INACTIVE',
              },
              {
                case: { $ne: ['$doctor.eligibility', 'ELIGIBLE'] },
                then: {
                  $ifNull: ['$doctor.eligibility', 'PROFILE_INCOMPLETE'],
                },
              },
              {
                case: {
                  $or: [
                    { $ne: ['$service.status', activeCatalog.status] },
                    { $ne: [{ $type: '$service.archivedAt' }, 'missing'] },
                  ],
                },
                then: 'SERVICE_INACTIVE',
              },
              {
                case: {
                  $or: [
                    { $ne: ['$service.category.status', activeCatalog.status] },
                    {
                      $ne: [
                        { $type: '$service.category.archivedAt' },
                        'missing',
                      ],
                    },
                  ],
                },
                then: 'CATEGORY_INACTIVE',
              },
            ],
            default: 'ELIGIBLE',
          },
        },
      },
    },
  ]).option({ maxTimeMS: 5000 });
  return { page, rows: rows.slice(0, 20), hasNext: rows.length > 20 };
}
