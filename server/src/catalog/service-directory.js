import { Types } from 'mongoose';
import { z } from 'zod';
import { AuditLog, DoctorProfile, User } from '../auth/models.js';
import { objectId } from '../auth/validation.js';
import { paging } from './doctor-directory.js';
import { activeCatalog, doctorEligibilityStages } from './eligibility.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from './models.js';

const size = 20;
const oid = (id) => new Types.ObjectId(id);
const search = z.string().trim().max(100).optional();
const status = z.enum(['ACTIVE', 'INACTIVE']);
export const serviceQuery = z.strictObject({
  ...paging,
  search,
  category: objectId.optional(),
  status: status.optional(),
  scope: z.enum(['current', 'archived']).default('current'),
  eligibility: z.enum(['eligible', 'ineligible']).optional(),
});
export const categoryQuery = z.strictObject({
  ...paging,
  search,
  status: status.optional(),
  scope: z.enum(['current', 'archived']).default('current'),
});
export const candidateQuery = z.strictObject({ ...paging, search });
export const pageQuery = z.strictObject(paging);

const regex = (value) => ({
  $regex: value.normalize('NFC').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  $options: 'i',
});
const matching = (value, ...fields) =>
  value ? { $or: fields.map((field) => ({ [field]: regex(value) })) } : {};
const scoped = (query) => ({
  archivedAt: { $exists: query.scope === 'archived' },
  ...(query.status && { status: query.status }),
});
const version = { $ifNull: ['$__v', 0] };
const serviceFields = {
  name: 1,
  serviceId: 1,
  categoryId: 1,
  status: 1,
  durationMinutes: 1,
  description: 1,
  preparation: 1,
  category: 1,
  eligibleDoctors: 1,
  activeAssignments: 1,
  deliverable: 1,
  archivedAt: 1,
  archiveReason: 1,
  version,
  published: 1,
  publicationCurrent: {
    $and: [
      { $eq: ['$published', true] },
      { $eq: [{ $type: '$directoryRef' }, 'string'] },
      '$available',
      { $eq: ['$publishedCategoryVersion', '$category.contentVersion'] },
    ],
  },
};
function lookup(model, local, foreign, as, pipeline) {
  return {
    $lookup: {
      from: model.collection.name,
      localField: local,
      foreignField: foreign,
      as,
      pipeline,
    },
  };
}
function pageStages(page, sort, decorate = []) {
  return [
    {
      $facet: {
        rows: [
          { $sort: { ...sort, _id: 1 } },
          { $skip: (page - 1) * size },
          { $limit: size },
          ...decorate,
        ],
        count: [{ $count: 'total' }],
      },
    },
  ];
}
async function paginated(model, stages, page) {
  const [result] = await model.aggregate(stages).option({ maxTimeMS: 5000 });
  return {
    rows: result?.rows ?? [],
    total: result?.count[0]?.total ?? 0,
    page,
    size,
  };
}

export function serviceEligibility() {
  return [
    lookup(ServiceCategory, 'categoryId', '_id', 'category', [
      {
        $project: {
          name: 1,
          status: 1,
          archivedAt: 1,
          contentVersion: { $ifNull: ['$contentVersion', 0] },
        },
      },
    ]),
    {
      $set: {
        category: { $first: '$category' },
        available: {
          $and: [
            { $eq: ['$status', 'ACTIVE'] },
            { $eq: [{ $type: '$archivedAt' }, 'missing'] },
            { $eq: [{ $first: '$category.status' }, 'ACTIVE'] },
            {
              $eq: [
                {
                  $size: {
                    $filter: {
                      input: '$category',
                      cond: {
                        $ne: [{ $type: '$$this.archivedAt' }, 'missing'],
                      },
                    },
                  },
                },
                0,
              ],
            },
          ],
        },
      },
    },
    {
      $lookup: {
        from: DoctorService.collection.name,
        localField: '_id',
        foreignField: 'serviceId',
        as: 'eligible',
        let: { available: '$available' },
        pipeline: [
          { $match: activeCatalog },
          {
            $lookup: {
              from: DoctorProfile.collection.name,
              localField: 'doctorId',
              foreignField: '_id',
              as: 'doctor',
              let: { available: '$$available' },
              pipeline: [
                { $match: { $expr: '$$available' } },
                ...doctorEligibilityStages(),
                { $match: { eligibility: 'ELIGIBLE' } },
                { $project: { _id: 1 } },
              ],
            },
          },
          {
            $group: {
              _id: null,
              assigned: { $sum: 1 },
              deliverable: {
                $sum: { $cond: [{ $gt: [{ $size: '$doctor' }, 0] }, 1, 0] },
              },
            },
          },
        ],
      },
    },
    {
      $set: {
        eligibleDoctors: { $ifNull: [{ $first: '$eligible.deliverable' }, 0] },
        activeAssignments: { $ifNull: [{ $first: '$eligible.assigned' }, 0] },
      },
    },
    { $set: { deliverable: { $gt: ['$eligibleDoctors', 0] } } },
  ];
}

export function listServices(query) {
  const filter = {
    ...scoped(query),
    ...matching(query.search, 'name', 'serviceId'),
    ...(query.category && { categoryId: oid(query.category) }),
  };
  const eligibility = query.eligibility;
  return paginated(
    HealthcareService,
    [
      { $match: filter },
      ...(eligibility
        ? [
            ...serviceEligibility(),
            { $match: { deliverable: eligibility === 'eligible' } },
          ]
        : []),
      ...pageStages(query.page, { name: 1 }, [
        ...(!eligibility ? serviceEligibility() : []),
        { $project: serviceFields },
      ]),
    ],
    query.page,
  );
}
export async function serviceDetail(id) {
  const [row] = await HealthcareService.aggregate([
    { $match: { _id: oid(id) } },
    ...serviceEligibility(),
    { $project: serviceFields },
  ]).option({ maxTimeMS: 5000 });
  return row;
}
export async function serviceStatistics() {
  const [services, activeCategories] = await Promise.all([
    HealthcareService.aggregate([
      { $match: { archivedAt: { $exists: false } } },
      {
        $facet: {
          current: [{ $count: 'total' }],
          active: [
            { $match: activeCatalog },
            ...serviceEligibility(),
            {
              $group: {
                _id: null,
                total: { $sum: 1 },
                unstaffed: { $sum: { $cond: ['$deliverable', 0, 1] } },
              },
            },
          ],
        },
      },
    ]).option({ maxTimeMS: 5000 }),
    ServiceCategory.countDocuments(activeCatalog).maxTimeMS(5000),
  ]);
  const [counts] = services;
  return {
    current: counts.current[0]?.total ?? 0,
    active: counts.active[0]?.total ?? 0,
    unstaffed: counts.active[0]?.unstaffed ?? 0,
    categories: activeCategories,
  };
}
export function listCategories(query) {
  return paginated(
    ServiceCategory,
    [
      {
        $match: { ...scoped(query), ...matching(query.search, 'name', 'code') },
      },
      ...pageStages(query.page, { name: 1 }, [
        lookup(HealthcareService, '_id', 'categoryId', 'dependencies', [
          { $match: activeCatalog },
          { $count: 'total' },
        ]),
        {
          $project: {
            name: 1,
            code: 1,
            status: 1,
            description: 1,
            archivedAt: 1,
            archiveReason: 1,
            version,
            activeServices: { $ifNull: [{ $first: '$dependencies.total' }, 0] },
          },
        },
      ]),
    ],
    query.page,
  );
}
function doctorFields() {
  return [
    lookup(
      Specialty,
      'additionalSpecialtyIds',
      '_id',
      'additionalSpecialties',
      [{ $project: { name: 1 } }],
    ),
    {
      $project: {
        displayName: 1,
        doctorId: 1,
        primarySpecialty: 1,
        additionalSpecialties: '$additionalSpecialties.name',
        eligibility: 1,
      },
    },
  ];
}
const serviceAvailable = (service) =>
  service.status === 'ACTIVE' &&
  !service.archivedAt &&
  service.category?.status === 'ACTIVE' &&
  !service.category.archivedAt;

export function listCandidates(service, query) {
  return paginated(
    User,
    [
      { $match: { role: 'DOCTOR' } },
      {
        $project: {
          firstName: 1,
          lastName: 1,
          username: 1,
          status: 1,
          mfaEnabled: 1,
        },
      },
      lookup(DoctorProfile, '_id', 'accountId', 'profile', [
        { $project: { displayName: 1, doctorId: 1 } },
      ]),
      {
        $set: {
          profile: { $first: '$profile' },
          fallback: {
            $trim: {
              input: {
                $concat: [
                  { $ifNull: ['$firstName', ''] },
                  ' ',
                  { $ifNull: ['$lastName', ''] },
                ],
              },
            },
          },
        },
      },
      {
        $set: {
          displayName: {
            $ifNull: [
              '$profile.displayName',
              { $cond: [{ $eq: ['$fallback', ''] }, '$username', '$fallback'] },
            ],
          },
        },
      },
      { $match: matching(query.search, 'displayName', 'profile.doctorId') },
      ...pageStages(query.page, { displayName: 1 }, [
        lookup(DoctorProfile, 'profile._id', '_id', 'details', [
          ...doctorEligibilityStages(),
          lookup(DoctorService, '_id', 'doctorId', 'assigned', [
            { $match: { serviceId: service._id, ...activeCatalog } },
            { $limit: 1 },
            { $project: { _id: 1 } },
          ]),
          {
            $set: {
              eligibility: {
                $cond: [
                  { $eq: ['$eligibility', 'ELIGIBLE'] },
                  serviceAvailable(service)
                    ? {
                        $cond: [
                          { $gt: [{ $size: '$assigned' }, 0] },
                          'ALREADY_ASSIGNED',
                          'ELIGIBLE',
                        ],
                      }
                    : 'SERVICE_UNAVAILABLE',
                  '$eligibility',
                ],
              },
            },
          },
          ...doctorFields(),
        ]),
        { $set: { details: { $first: '$details' } } },
        {
          $project: {
            _id: { $ifNull: ['$details._id', '$_id'] },
            displayName: 1,
            doctorId: '$details.doctorId',
            primarySpecialty: '$details.primarySpecialty',
            additionalSpecialties: '$details.additionalSpecialties',
            eligibility: {
              $ifNull: [
                '$details.eligibility',
                {
                  $cond: [
                    {
                      $and: [
                        { $eq: ['$status', 'ACTIVE'] },
                        { $eq: ['$mfaEnabled', true] },
                      ],
                    },
                    'PROFILE_INCOMPLETE',
                    'ACCOUNT_INACTIVE',
                  ],
                },
              ],
            },
          },
        },
      ]),
    ],
    query.page,
  );
}

export function listAssignments(service, page) {
  return paginated(
    DoctorService,
    [
      { $match: { serviceId: service._id } },
      ...pageStages(page, { createdAt: -1 }, [
        lookup(DoctorProfile, 'doctorId', '_id', 'doctor', [
          ...doctorEligibilityStages(),
          ...doctorFields(),
        ]),
        { $set: { doctor: { $first: '$doctor' } } },
        {
          $project: {
            doctorId: 1,
            doctor: 1,
            status: 1,
            createdAt: 1,
            deactivatedAt: 1,
            deactivationReason: 1,
            archivedAt: 1,
            version,
            eligibility: {
              $switch: {
                branches: [
                  {
                    case: {
                      $or: [
                        { $ne: ['$status', 'ACTIVE'] },
                        { $ne: [{ $type: '$archivedAt' }, 'missing'] },
                      ],
                    },
                    then: 'ASSIGNMENT_INACTIVE',
                  },
                  {
                    case: { $literal: !serviceAvailable(service) },
                    then: 'SERVICE_UNAVAILABLE',
                  },
                ],
                default: {
                  $ifNull: ['$doctor.eligibility', 'PROFILE_INCOMPLETE'],
                },
              },
            },
          },
        },
      ]),
    ],
    page,
  );
}
export function serviceActivity(id, page) {
  const service = oid(id);
  return paginated(
    AuditLog,
    [
      {
        $match: {
          $or: [
            { resourceType: 'HEALTHCARE_SERVICE', targetReference: service },
            { resourceType: 'DOCTOR_SERVICE' },
          ],
          eventType: {
            $in: [
              'CATALOG_CREATED',
              'CATALOG_UPDATED',
              'CATALOG_ACTIVATED',
              'CATALOG_DEACTIVATED',
              'CATALOG_ARCHIVED',
              'CATALOG_RESTORED',
              'CATALOG_REVOKED',
              'CATALOG_REASSIGNED',
            ],
          },
        },
      },
      lookup(DoctorService, 'targetReference', '_id', 'assignment', [
        { $match: { serviceId: service } },
        { $project: { _id: 1 } },
      ]),
      {
        $match: {
          $or: [
            { resourceType: 'HEALTHCARE_SERVICE' },
            { 'assignment.0': { $exists: true } },
          ],
        },
      },
      ...pageStages(page, { occurredAt: -1 }, [
        lookup(User, 'actorAccountId', '_id', 'actor', [
          { $project: { firstName: 1, lastName: 1, username: 1 } },
        ]),
        {
          $project: {
            eventType: 1,
            resourceType: 1,
            occurredAt: 1,
            actionReason: 1,
            outcome: 1,
            actor: { $first: '$actor' },
          },
        },
      ]),
    ],
    page,
  );
}
