import { DoctorProfile, User } from '../../auth/models.js';
import {
  activeCatalog,
  doctorEligibilityStages,
} from '../../catalog/eligibility.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../../catalog/models.js';

const lookup = (model, localField, as, pipeline = []) => ({
  $lookup: {
    from: model.collection.name,
    localField,
    foreignField: '_id',
    as,
    pipeline,
  },
});
export { lookup };

export function reviewStages(statuses = ['CONFIRMED']) {
  const active = { $match: activeCatalog };
  const fields = (projection) => ({ $project: projection });
  const names = {
    doctor: ['_doctor.__v', 0],
    account: ['_account.securityVersion', -1],
    primarySpecialty: ['_specialty.__v', 0],
    service: ['_service.__v', 0],
    category: ['_category.__v', 0],
    assignment: ['_assignment.__v', 0],
    assignmentId: ['_assignment._id', null],
    schedule: ['_doctor.scheduleRevision', 0],
  };
  const current = (path, fallback) => ({ $ifNull: ['$' + path, fallback] });
  return [
    lookup(DoctorProfile, 'doctorId', '_doctor', [
      ...doctorEligibilityStages(),
      { $match: { eligibility: 'ELIGIBLE' } },
      fields({
        accountId: 1,
        primarySpecialtyId: 1,
        scheduleRevision: 1,
        scheduleReviewRequired: 1,
        __v: 1,
      }),
    ]),
    lookup(HealthcareService, 'serviceId', '_service', [
      active,
      fields({ categoryId: 1, __v: 1 }),
    ]),
    {
      $set: {
        _doctor: { $first: '$_doctor' },
        _service: { $first: '$_service' },
      },
    },
    lookup(User, '_doctor.accountId', '_account', [
      fields({ securityVersion: 1 }),
    ]),
    lookup(Specialty, '_doctor.primarySpecialtyId', '_specialty', [
      active,
      fields({ __v: 1 }),
    ]),
    lookup(ServiceCategory, '_service.categoryId', '_category', [
      active,
      fields({ __v: 1 }),
    ]),
    lookup(DoctorService, 'baseline.assignmentId', '_assignment', [
      active,
      fields({ __v: 1 }),
    ]),
    {
      $set: Object.fromEntries(
        ['_account', '_specialty', '_category', '_assignment'].map((name) => [
          name,
          { $first: '$' + name },
        ]),
      ),
    },
    {
      $set: {
        reviewRequired: {
          $and: [
            { $in: ['$status', statuses] },
            {
              $or: [
                { $ne: [{ $ifNull: ['$review', null] }, null] },
                { $eq: ['$_doctor.scheduleReviewRequired', true] },
                ...[
                  '_doctor',
                  '_service',
                  '_specialty',
                  '_category',
                  '_assignment',
                ].map((name) => ({ $eq: [current(name, null), null] })),
                ...Object.entries(names).map(([name, [path, fallback]]) => ({
                  $ne: [
                    current(path, fallback),
                    current('baseline.' + name, null),
                  ],
                })),
              ],
            },
          ],
        },
      },
    },
  ];
}
