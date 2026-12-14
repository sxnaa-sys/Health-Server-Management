import { z } from 'zod';
import { DoctorProfile } from '../auth/models.js';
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
import { serviceEligibility } from '../catalog/service-directory.js';
import { paging } from '../catalog/doctor-directory.js';

const name = z.string().trim().min(1).max(120);
export const directoryQueries = {
  services: z.strictObject({
    ...paging,
    search: name.optional(),
    category: name.optional(),
  }),
  doctors: z.strictObject({
    ...paging,
    search: name.optional(),
    specialty: name.optional(),
    service: z.uuid().optional(),
  }),
};
const regex = (value) => ({
  $regex: value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  $options: 'i',
});
const published = {
  $match: { published: true, directoryRef: { $type: 'string' } },
};
const sort = (field) => ({ $sort: { [field]: 1, _id: 1 } });
const safeDoctor = {
  _id: 0,
  ref: '$directoryRef',
  displayName: 1,
  professionalTitle: 1,
  biography: 1,
  specialties: '$approvedSpecialties.name',
};
const safeService = {
  _id: 0,
  ref: '$directoryRef',
  name: 1,
  description: 1,
  durationMinutes: 1,
  preparation: 1,
  category: '$approvedCategory.name',
  deliverable: 1,
};
function lookup(model, localField, foreignField, as, pipeline) {
  return {
    $lookup: {
      from: model.collection.name,
      localField,
      foreignField,
      as,
      pipeline,
    },
  };
}
export function availableDoctors() {
  return [
    published,
    ...doctorEligibilityStages(),
    { $match: { eligibility: 'ELIGIBLE' } },
    {
      $set: {
        specialtyIds: {
          $concatArrays: [
            ['$primarySpecialtyId'],
            { $ifNull: ['$additionalSpecialtyIds', []] },
          ],
        },
      },
    },
    lookup(Specialty, 'specialtyIds', '_id', 'approvedSpecialties', [
      { $match: activeCatalog },
      {
        $project: {
          name: 1,
          contentVersion: { $ifNull: ['$contentVersion', 0] },
        },
      },
      sort('name'),
    ]),
    {
      $match: {
        $expr: {
          $and: [
            {
              $eq: [
                { $size: '$specialtyIds' },
                { $size: '$approvedSpecialties' },
              ],
            },
            {
              $setEquals: [
                { $ifNull: ['$publicationSpecialtyVersions', []] },
                {
                  $map: {
                    input: '$approvedSpecialties',
                    as: 'entry',
                    in: {
                      specialtyId: '$$entry._id',
                      version: '$$entry.contentVersion',
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    },
  ];
}

export function availableServices() {
  return [
    published,
    { $match: activeCatalog },
    lookup(ServiceCategory, 'categoryId', '_id', 'approvedCategory', [
      { $match: activeCatalog },
      {
        $project: {
          name: 1,
          contentVersion: { $ifNull: ['$contentVersion', 0] },
        },
      },
    ]),
    { $set: { approvedCategory: { $first: '$approvedCategory' } } },
    {
      $match: {
        $expr: {
          $eq: [
            '$publishedCategoryVersion',
            '$approvedCategory.contentVersion',
          ],
        },
        'approvedCategory.name': { $type: 'string' },
      },
    },
  ];
}
function publicRelationships(service, target) {
  const model = service ? DoctorProfile : HealthcareService;
  const foreign = service ? 'doctorId' : 'serviceId';
  const name = service ? 'displayName' : 'name';
  return [
    lookup(
      DoctorService,
      '_id',
      service ? 'serviceId' : 'doctorId',
      'relationships',
      [
        { $match: activeCatalog },
        lookup(model, foreign, '_id', 'related', [
          ...(target ? [{ $match: { directoryRef: target } }] : []),
          ...(service ? availableDoctors() : availableServices()),
          { $project: { _id: 0, ref: '$directoryRef', [name]: 1 } },
        ]),
        { $unwind: '$related' },
        {
          $group: {
            _id: '$related.ref',
            [name]: { $first: '$related.' + name },
          },
        },
        sort(name),
        { $limit: target ? 1 : 20 },
        { $project: { _id: 0, ref: '$_id', [name]: 1 } },
      ],
    ),
  ];
}
export async function directoryRead(kind, query, ref, session) {
  const service = kind === 'services';
  const field = service ? 'name' : 'displayName';
  const model = service ? HealthcareService : DoctorProfile;
  const projection = service ? safeService : safeDoctor;
  const base = [
    ...(ref ? [{ $match: { directoryRef: ref } }] : []),
    ...(query.search ? [{ $match: { [field]: regex(query.search) } }] : []),
    ...(service ? availableServices() : availableDoctors()),
  ];
  const filter = [
    ...(query.category
      ? [{ $match: { 'approvedCategory.name': query.category } }]
      : []),
    ...(query.specialty
      ? [{ $match: { 'approvedSpecialties.name': query.specialty } }]
      : []),
    ...(query.service
      ? [
          ...publicRelationships(false, query.service),
          { $match: { 'relationships.0': { $exists: true } } },
        ]
      : []),
  ];
  if (ref) {
    const [row] = await model
      .aggregate([
        ...base,
        { $limit: 1 },
        ...(service ? serviceEligibility() : []),
        ...publicRelationships(service),
        { $project: { ...projection, relationships: 1 } },
      ])
      .session(session)
      .option({ maxTimeMS: 5000 });
    return row;
  }
  const { page } = query;
  const options = service
    ? '$approvedCategory.name'
    : '$approvedSpecialties.name';
  const [result] = await model
    .aggregate([
      ...base,
      {
        $facet: {
          rows: [
            ...filter,
            sort(field),
            { $skip: (page - 1) * 20 },
            { $limit: 21 },
            ...(service ? serviceEligibility() : []),
            { $project: projection },
          ],
          options: [
            { $project: { labels: options } },
            { $unwind: '$labels' },
            { $group: { _id: '$labels' } },
            { $sort: { _id: 1 } },
            { $limit: 50 },
          ],
        },
      },
    ])
    .session(session)
    .option({ maxTimeMS: 5000 });
  return {
    page,
    rows: result.rows.slice(0, 20),
    hasNext: result.rows.length > 20,
    options: result.options.map(({ _id }) => _id),
  };
}
