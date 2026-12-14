import { DoctorProfile, User } from '../auth/models.js';
import { Specialty } from './models.js';

export const activeCatalog = {
  status: 'ACTIVE',
  archivedAt: { $exists: false },
};
export const activeDoctorAccount = {
  role: 'DOCTOR',
  status: 'ACTIVE',
  mfaEnabled: true,
};
const present = (path) => ({ $ne: [{ $ifNull: ['$' + path, ''] }, ''] });

export const doctorProfileComplete = {
  $and: [
    'doctorId',
    'displayName',
    'professionalTitle',
    'primarySpecialtyId',
    'licenseNumber',
  ].map(present),
};

export function doctorEligibilityStages() {
  return [
    {
      $lookup: {
        from: User.collection.name,
        localField: 'accountId',
        foreignField: '_id',
        as: 'eligibleAccount',
        pipeline: [{ $match: activeDoctorAccount }, { $project: { _id: 1 } }],
      },
    },
    {
      $lookup: {
        from: Specialty.collection.name,
        localField: 'primarySpecialtyId',
        foreignField: '_id',
        as: 'primary',
        pipeline: [{ $project: { name: 1, status: 1, archivedAt: 1 } }],
      },
    },
    {
      $set: {
        eligibility: {
          $switch: {
            branches: [
              {
                case: { $ne: [{ $type: '$archivedAt' }, 'missing'] },
                then: 'DOCTOR_ARCHIVED',
              },
              {
                case: { $eq: [{ $size: '$eligibleAccount' }, 0] },
                then: 'ACCOUNT_INACTIVE',
              },
              {
                case: {
                  $not: [doctorProfileComplete],
                },
                then: 'PROFILE_INCOMPLETE',
              },
              {
                case: { $ne: ['$operationalStatus', 'ACTIVE'] },
                then: 'DOCTOR_NOT_ACTIVE',
              },
              {
                case: { $ne: ['$verificationStatus', 'VERIFIED'] },
                then: 'LICENSE_UNVERIFIED',
              },
              {
                case: {
                  $not: [
                    {
                      $and: [
                        { $eq: [{ $first: '$primary.status' }, 'ACTIVE'] },
                        {
                          $eq: [
                            {
                              $size: {
                                $filter: {
                                  input: '$primary',
                                  cond: {
                                    $ne: [
                                      { $type: '$$this.archivedAt' },
                                      'missing',
                                    ],
                                  },
                                },
                              },
                            },
                            0,
                          ],
                        },
                      ],
                    },
                  ],
                },
                then: 'SPECIALTY_UNAVAILABLE',
              },
            ],
            default: 'ELIGIBLE',
          },
        },
        primarySpecialty: { $first: '$primary.name' },
      },
    },
  ];
}

export async function doctorEligible(profile, session) {
  if (!profile) return false;
  const [decision] = await DoctorProfile.aggregate([
    { $match: { _id: profile._id } },
    ...doctorEligibilityStages(),
    { $project: { _id: 0, eligibility: 1 } },
  ])
    .session(session)
    .option({ maxTimeMS: 4000 });
  return decision?.eligibility === 'ELIGIBLE';
}
