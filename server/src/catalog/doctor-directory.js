import { Types } from 'mongoose';
import { z } from 'zod';
import { AuditLog, DoctorProfile, User } from '../auth/models.js';
import { accountStatus, objectId } from '../auth/validation.js';
import { Specialty } from './models.js';
import { operationalStates, verificationStates } from './validation.js';

export const paging = {
  page: z
    .string()
    .regex(/^[1-9][0-9]{0,2}$/)
    .default('1')
    .transform(Number),
};
const search = z.string().trim().max(100).optional();
const scope = z.enum(['current', 'archived']).default('current');
export const doctorQuery = z.strictObject({
  ...paging,
  search,
  scope,
  specialty: objectId.optional(),
  accountStatus: accountStatus.optional(),
  operationalStatus: z.enum(operationalStates).optional(),
  verificationStatus: z.enum(verificationStates).optional(),
  completeness: z.enum(['complete', 'incomplete']).optional(),
  sort: z.enum(['name', 'number', 'recent']).default('name'),
});
export const specialtyQuery = z.strictObject({
  ...paging,
  search,
  scope,
  active: z.enum(['yes']).optional(),
});
const size = 20;
const oid = (value) => new Types.ObjectId(value);
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const matchText = (value) => ({
  $regex: escape(value.normalize('NFC')),
  $options: 'i',
});
const displayName = {
  $trim: {
    input: {
      $concat: [
        { $ifNull: ['$firstName', ''] },
        ' ',
        { $ifNull: ['$lastName', ''] },
      ],
    },
  },
};
const populated = (path) => ({ $ne: [{ $ifNull: [path, ''] }, ''] });
const pipeline = (accountId) => [
  { $match: { role: 'DOCTOR', ...(accountId && { _id: oid(accountId) }) } },
  {
    $project: {
      status: 1,
      username: 1,
      createdAt: 1,
      name: displayName,
      enrolled: '$mfaEnabled',
    },
  },
  {
    $lookup: {
      from: DoctorProfile.collection.name,
      localField: '_id',
      foreignField: 'accountId',
      as: 'profile',
      pipeline: [
        {
          $project: {
            doctorId: 1,
            displayName: 1,
            professionalTitle: 1,
            primarySpecialtyId: 1,
            additionalSpecialtyIds: 1,
            biography: 1,
            verificationStatus: 1,
            verifiedAt: 1,
            operationalStatus: 1,
            archivedAt: 1,
            archiveReason: 1,
            published: 1,
            __v: 1,
            hasLicense: populated('$licenseNumber'),
          },
        },
      ],
    },
  },
  { $unwind: { path: '$profile', preserveNullAndEmptyArrays: true } },
  {
    $set: {
      name: {
        $ifNull: [
          '$profile.displayName',
          { $cond: [{ $ne: ['$name', ''] }, '$name', '$username'] },
        ],
      },
      complete: {
        $and: [
          populated('$profile.doctorId'),
          populated('$profile.displayName'),
          populated('$profile.professionalTitle'),
          populated('$profile.primarySpecialtyId'),
          '$profile.hasLicense',
        ],
      },
      'profile.verificationStatus': {
        $ifNull: ['$profile.verificationStatus', 'UNVERIFIED'],
      },
    },
  },
];
const primaryName = [
  {
    $lookup: {
      from: Specialty.collection.name,
      localField: 'profile.primarySpecialtyId',
      foreignField: '_id',
      as: 'specialty',
      pipeline: [{ $project: { name: 1 } }],
    },
  },
  { $set: { specialty: { $first: '$specialty.name' } } },
];
const rowFields = {
  name: 1,
  status: 1,
  enrolled: 1,
  complete: 1,
  specialty: 1,
  'profile._id': 1,
  'profile.doctorId': 1,
  'profile.operationalStatus': 1,
  'profile.verificationStatus': 1,
  'profile.archivedAt': 1,
};
export async function doctorDirectory(query) {
  const filters = {
    'profile.archivedAt': { $exists: query.scope === 'archived' },
    ...(query.search && {
      $or: [
        { name: matchText(query.search) },
        { 'profile.doctorId': matchText(query.search) },
      ],
    }),
    ...(query.specialty && {
      $and: [
        {
          $or: [
            { 'profile.primarySpecialtyId': oid(query.specialty) },
            { 'profile.additionalSpecialtyIds': oid(query.specialty) },
          ],
        },
      ],
    }),
    ...(query.accountStatus && { status: query.accountStatus }),
    ...(query.operationalStatus && {
      'profile.operationalStatus': query.operationalStatus,
    }),
    ...(query.verificationStatus && {
      'profile.verificationStatus': query.verificationStatus,
    }),
    ...(query.completeness && { complete: query.completeness === 'complete' }),
  };
  const sort = {
    name: { name: 1 },
    number: { 'profile.doctorId': 1 },
    recent: { createdAt: -1 },
  };
  const [result] = await User.aggregate([
    ...pipeline(),
    { $match: filters },
    {
      $facet: {
        rows: [
          { $sort: { ...sort[query.sort], _id: 1 } },
          { $skip: (query.page - 1) * size },
          { $limit: size },
          ...primaryName,
          { $project: rowFields },
        ],
        count: [{ $count: 'total' }],
      },
    },
  ]).option({ maxTimeMS: 4000 });
  return {
    rows: result.rows,
    total: result.count[0]?.total ?? 0,
    page: query.page,
    size,
  };
}

export async function doctorStatistics() {
  const [row] = await User.aggregate([
    ...pipeline(),
    { $match: { 'profile.archivedAt': { $exists: false } } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        active: {
          $sum: {
            $cond: [{ $eq: ['$profile.operationalStatus', 'ACTIVE'] }, 1, 0],
          },
        },
        pending: {
          $sum: {
            $cond: [
              { $eq: ['$profile.verificationStatus', 'PENDING_REVIEW'] },
              1,
              0,
            ],
          },
        },
        incomplete: { $sum: { $cond: ['$complete', 0, 1] } },
      },
    },
    { $project: { _id: 0 } },
  ]).option({ maxTimeMS: 4000 });
  return row ?? { total: 0, active: 0, pending: 0, incomplete: 0 };
}

export async function doctorDetail(accountId) {
  const [row] = await User.aggregate([...pipeline(accountId), ...primaryName]);
  if (!row) return null;
  if (row.profile?._id) {
    row.profile.version = row.profile.__v ?? 0;
    delete row.profile.__v;
    const ids = [
      row.profile.primarySpecialtyId,
      ...(row.profile.additionalSpecialtyIds ?? []),
    ].filter(Boolean);
    row.specialties = await Specialty.find({ _id: { $in: ids } })
      .select('name code status archivedAt')
      .lean();
  } else row.profile = null;
  delete row.createdAt;
  return row;
}

export async function specialtyDirectory(query) {
  const filter = {
    archivedAt: { $exists: query.scope === 'archived' },
    ...(query.active && { status: 'ACTIVE' }),
    ...(query.search && {
      $or: [
        { name: matchText(query.search) },
        { code: matchText(query.search) },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    Specialty.find(filter)
      .sort({ name: 1, _id: 1 })
      .skip((query.page - 1) * size)
      .limit(size)
      .select('name code description status archivedAt archiveReason __v')
      .maxTimeMS(4000)
      .lean(),
    Specialty.countDocuments(filter).maxTimeMS(4000),
  ]);
  return {
    rows: await Promise.all(
      rows.map(async ({ __v, ...row }) => ({
        ...row,
        version: __v ?? 0,
        referenced: Boolean(
          await DoctorProfile.exists({
            $or: [
              { primarySpecialtyId: row._id },
              { additionalSpecialtyIds: row._id },
            ],
          }).maxTimeMS(4000),
        ),
      })),
    ),
    total,
    page: query.page,
    size,
  };
}

export async function doctorActivity(account, page, scope) {
  const filters =
    scope === 'review'
      ? []
      : [
          {
            targetReference: account._id,
            eventType: { $in: ['ACCOUNT_SUSPENDED', 'ACCOUNT_REACTIVATED'] },
          },
        ];
  if (account.profile?._id)
    filters.push({
      targetReference: account.profile._id,
      resourceType: 'DOCTOR_PROFILE',
      eventType: {
        $regex:
          scope === 'review' ? '^CATALOG_LICENSE_(?!REVEALED)' : '^CATALOG_',
      },
    });
  if (!filters.length) return { page, size, hasNext: false, rows: [] };
  const entries = await AuditLog.find({ $or: filters })
    .sort({ occurredAt: -1, _id: -1 })
    .skip((page - 1) * size)
    .limit(size + 1)
    .maxTimeMS(4000)
    .select(
      'occurredAt eventType outcome actionReason reasonCode actorAccountId',
    )
    .lean();
  const actors = await User.find({
    _id: { $in: entries.map((entry) => entry.actorAccountId).filter(Boolean) },
  })
    .select('firstName lastName username')
    .lean();
  return {
    page,
    size,
    hasNext: entries.length > size,
    rows: entries.slice(0, size).map(({ actorAccountId, ...entry }) => {
      const actor = actors.find(
        ({ _id }) => String(_id) === String(actorAccountId),
      );
      return {
        ...entry,
        actor:
          actor &&
          ([actor.firstName, actor.lastName].filter(Boolean).join(' ') ||
            actor.username),
      };
    }),
  };
}
