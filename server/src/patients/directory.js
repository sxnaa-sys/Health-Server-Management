import { loadRegistrationCatalog } from '../auth/registration/runtime.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import {
  AuditLog,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../auth/models.js';
import { birthDate, loginPassword, objectId } from '../auth/validation.js';
import { isAdult, manilaDate } from '../auth/policy.js';
import { sendError } from '../middleware/errors.js';
import { validateRequest } from '../validators/request.js';
import {
  administrativeProjection,
  reviewDuplicate,
  setPatientArchive,
} from './administration.js';
import {
  administrativeInput,
  matchFields,
  normalizeName,
  onlineRegistrationSources,
  patientIdPattern,
  reason,
} from './fields.js';
import {
  auditPatientRequest,
  duplicateCandidates,
  requireRecordPermission,
} from './identity.js';
import { DuplicateReview } from './models.js';

const empty = z.strictObject({});
const paging = {
  page: z.coerce.number().int().min(1).max(1000).default(1),
  size: z.enum(['10', '25', '50']).default('10').transform(Number),
};
const query = z
  .strictObject({
    ...paging,
    search: z.string().trim().max(100).optional(),
    status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
    source: z.enum(onlineRegistrationSources).optional(),
    sort: z.enum(['name', 'id', 'registered', 'updated']).default('registered'),
    from: birthDate.optional(),
    to: birthDate.optional(),
    municipality: z.string().trim().min(1).max(100).optional(),
    barangay: z.string().trim().min(1).max(100).optional(),
    representation: z.enum(['SELF', 'GUARDIAN', 'OTHER']).optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to);
const outcomes = [
  'FURTHER_REVIEW_REQUIRED',
  'EXISTING_PATIENT_CONFIRMED',
  'DISTINCT_PATIENT_CONFIRMED',
];
const idParam = z.strictObject({
  id: z.union([objectId, z.string().regex(patientIdPattern)]),
});
const change = {
  version: z.int().nonnegative(),
  reason,
  currentPassword: loginPassword.optional(),
};
const patch = z.strictObject({
  ...change,
  profile: administrativeInput.extend({
    address: administrativeInput.shape.address.optional(),
  }),
});
const patientFields =
  'patientId firstName middleName lastName suffix dateOfBirth sex mobileNumber email address registrationSource accountId archivedAt status createdAt updatedAt recordVersion';
const asDate = (value) => new Date(value + 'T00:00:00+08:00');
const day = 86_400_000;
const sortFields = {
  name: { matchLast: 1, matchFirst: 1 },
  id: { patientId: 1 },
  registered: { createdAt: -1 },
  updated: { updatedAt: -1 },
};
const maxTimeMS = 3500;
const guardProjection =
  'status relationshipType requestedScopes approvedScopes requestedAt reviewedAt revokedAt reviewReason revocationReason';
export const escaped = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const key = (id) =>
  patientIdPattern.test(id) ? { patientId: id } : { _id: id };
const reply = (res, data) => res.json({ ok: true, data });
const fail = (res, status, code) =>
  sendError(res, status, code, 'Patient administration could not continue.');
const expired = (res) => fail(res, 409, 'PATIENT_CONFLICT');
const present = (row) => ({
  ...administrativeProjection(row),
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  version: row.recordVersion ?? 0,
});
export function patientSearch(search) {
  const name = normalizeName(search);
  const id = search?.toUpperCase();
  if (id && patientIdPattern.test(id)) return { patientId: id };
  return name
    ? {
        $or: [
          'matchFirst',
          'matchMiddle',
          'matchLast',
          'matchFull',
          'matchShort',
        ].map((field) => ({ [field]: { $regex: '^' + escaped(name) } })),
      }
    : {};
}
const filterList = ({
  search,
  status,
  source,
  from,
  to,
  municipality,
  barangay,
  representation,
}) => {
  return {
    ...(status === 'ACTIVE' && { status: { $ne: 'ARCHIVED' } }),
    ...(status === 'ARCHIVED' && { status }),
    ...(source && { registrationSource: source }),
    ...(municipality && { 'address.municipality': municipality }),
    ...(barangay && { 'address.barangay': barangay }),
    ...((from || to) && {
      createdAt: {
        ...(from && { $gte: asDate(from) }),
        ...(to && { $lt: new Date(+asDate(to) + day) }),
      },
    }),
    ...(representation === 'SELF' && { accountId: { $type: 'objectId' } }),
    ...(representation === 'GUARDIAN' && {
      accountId: { $exists: false },
      registrationSource:
        source && source !== 'GUARDIAN_ASSISTED'
          ? { $in: [] }
          : 'GUARDIAN_ASSISTED',
    }),
    ...(representation === 'OTHER' && {
      accountId: { $exists: false },
      ...(source === 'GUARDIAN_ASSISTED'
        ? { registrationSource: { $in: [] } }
        : !source && { registrationSource: { $ne: 'GUARDIAN_ASSISTED' } }),
    }),
    ...patientSearch(search),
  };
};
const bounded = (model, filter, projection, sort, page, size) =>
  model
    .find(filter)
    .select(projection)
    .sort({ ...sort, _id: 1 })
    .skip((page - 1) * size)
    .limit(size)
    .maxTimeMS(maxTimeMS)
    .lean();

async function findProfile(id, session) {
  return PatientProfile.findOne(key(id))
    .select(patientFields)
    .maxTimeMS(maxTimeMS)
    .session(session ?? null)
    .lean();
}
async function statistics(now) {
  const start = asDate(manilaDate(now).slice(0, 7) + '-01');
  const next = new Date(
    Date.UTC(
      Number(manilaDate(now).slice(0, 4)),
      Number(manilaDate(now).slice(5, 7)),
      1,
    ) -
      8 * 3_600_000,
  );
  const [counts] = await PatientProfile.aggregate([
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        archived: { $sum: { $cond: [{ $eq: ['$status', 'ARCHIVED'] }, 1, 0] } },
        newThisMonth: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $gte: ['$createdAt', start] },
                  { $lt: ['$createdAt', next] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]).option({ maxTimeMS });
  const { total = 0, archived = 0, newThisMonth = 0 } = counts ?? {};
  return { total, archived, newThisMonth, active: total - archived };
}
async function correctPatient(
  id,
  { profile, version, reason: actionReason },
  req,
  getCatalog,
) {
  return mongoose.connection.transaction(async (session) => {
    const before = await findProfile(id, session);
    if (!before) return undefined;
    if (before.status === 'ARCHIVED' || (before.recordVersion ?? 0) !== version)
      return null;
    const administrativeAddress = profile.address;
    if (
      administrativeAddress &&
      ['province', 'municipality', 'barangay'].some(
        (field) => administrativeAddress[field] !== before.address?.[field],
      )
    ) {
      const catalog = await getCatalog();
      const valid = catalog
        .find(({ id }) => id === administrativeAddress.province)
        ?.cities.find(({ id }) => id === administrativeAddress.municipality)
        ?.barangays.some(({ id }) => id === administrativeAddress.barangay);
      if (!valid) return false;
    }
    const fields = Object.keys(administrativeInput.shape);
    const previous = Object.fromEntries(
      fields
        .filter((field) => before[field] !== undefined)
        .map((field) => [field, before[field]]),
    );
    const $unset = Object.fromEntries(
      fields
        .filter((field) => profile[field] === undefined)
        .map((field) => [field, '']),
    );
    const result = await PatientProfile.updateOne(
      { _id: before._id },
      {
        $set: { ...profile, ...matchFields(profile) },
        $unset,
        $inc: { recordVersion: 1 },
      },
      { session, runValidators: true },
    );
    if (!result.modifiedCount) return null;
    const actorAccountId = req.principal.userId;
    await mongoose.connection.db
      .collection('patient_demographic_corrections')
      .insertOne(
        {
          patientProfileId: before._id,
          actorAccountId: new mongoose.Types.ObjectId(actorAccountId),
          previous,
          version,
          occurredAt: new Date(),
          reason: actionReason,
        },
        { session },
      );
    await auditPatientRequest(
      req,
      'PROFILE_UPDATED',
      'PATIENT_PROFILE',
      before._id,
      {
        session,
        actionReason,
      },
    );
    if (
      isAdult(before.dateOfBirth, new Date()) !==
      isAdult(profile.dateOfBirth, new Date())
    ) {
      const affected = await GuardianRelationship.find({
        dependentPatientProfileId: before._id,
        status: 'APPROVED',
      })
        .select('_id')
        .session(session)
        .lean();
      for (const row of affected) {
        await GuardianRelationship.updateOne(
          { _id: row._id },
          {
            $set: {
              status: 'REVOKED',
              revokedAt: new Date(),
              revokedBy: actorAccountId,
              revocationReason: 'AUTHORITY_CHANGED',
            },
          },
          { session },
        );
        await AuditLog.create(
          [
            {
              eventType: 'GUARDIAN_REVOKED',
              targetReference: row._id,
              actorAccountId,
              requestId: req.requestId,
              outcome: 'SUCCESS',
              occurredAt: new Date(),
            },
          ],
          { session },
        );
      }
    }
    const matches = (await duplicateCandidates(profile, session)).filter(
      (row) => String(row._id) !== String(before._id),
    );
    for (const row of matches)
      await DuplicateReview.updateOne(
        {
          patientProfileId: before._id,
          candidateProfileId: row._id,
        },
        {
          $setOnInsert: {
            status: 'FURTHER_REVIEW_REQUIRED',
            requestedBy: actorAccountId,
          },
        },
        { session, upsert: true },
      );
    return present(await findProfile(id, session));
  });
}

export function mountPatientDirectory(
  router,
  { authenticated, managementProof, clock, env },
) {
  const admin = [...authenticated, requireRecordPermission('patient:admin')];
  const base = '/admin/patients';
  let catalog;
  const getCatalog = () => {
    catalog ??=
      env.REGISTRATION_ENABLED === 'true'
        ? loadRegistrationCatalog(env).catch((error) => {
            catalog = undefined;
            throw error;
          })
        : Promise.resolve([]);
    return catalog;
  };
  router.get(
    base + '/address-catalog',
    ...admin,
    validateRequest('query', empty),
    async (_req, res) => reply(res, await getCatalog()),
  );

  router.get(
    base + '/statistics',
    ...admin,
    validateRequest('query', empty),
    async (_req, res) => reply(res, await statistics(new Date(clock()))),
  );
  async function listPatients(req, res, values) {
    const { page, size, sort, ...filters } = values;
    const filter = filterList(filters);
    const total =
      await PatientProfile.countDocuments(filter).maxTimeMS(maxTimeMS);
    const current = Math.min(page, Math.max(1, Math.ceil(total / size)));
    const rows = await bounded(
      PatientProfile,
      filter,
      patientFields,
      sortFields[sort],
      current,
      size,
    );
    await auditPatientRequest(req, 'DIRECTORY_ACCESSED', 'PATIENT_PROFILE');
    return reply(res, { rows: rows.map(present), total, page: current, size });
  }
  router.get(
    base,
    ...admin,
    validateRequest('query', z.strictObject(paging)),
    (req, res) =>
      listPatients(req, res, {
        ...res.locals.validated.query,
        sort: 'registered',
      }),
  );
  router.post(
    base + '/search',
    ...admin,
    validateRequest('query', empty),
    validateRequest('body', query),
    (req, res) => listPatients(req, res, res.locals.validated.body),
  );
  router.get(
    base + '/:id',
    ...admin,
    validateRequest('params', idParam),
    validateRequest('query', empty),
    async (req, res) => {
      const row = await findProfile(res.locals.validated.params.id);
      if (!row) return fail(res, 404, 'PATIENT_NOT_FOUND');
      const guardian = await GuardianRelationship.find({
        dependentPatientProfileId: row._id,
        identityReviewRequired: { $ne: true },
      })
        .select(guardProjection)
        .sort({ requestedAt: -1 })
        .limit(50)
        .maxTimeMS(maxTimeMS)
        .lean();
      const account =
        row.accountId &&
        (await User.findOne({ _id: row.accountId, role: 'PATIENT' })
          .select('status mobileVerifiedAt emailVerifiedAt')
          .lean());
      await auditPatientRequest(
        req,
        'PROFILE_ACCESSED',
        'PATIENT_PROFILE',
        row._id,
      );
      return reply(res, {
        ...present(row),
        guardian,
        account: account
          ? {
              status: account.status,
              mobileVerified: Boolean(account.mobileVerifiedAt),
              emailVerified: Boolean(account.emailVerifiedAt),
            }
          : null,
      });
    },
  );
  router.get(
    base + '/:id/activity',
    ...admin,
    validateRequest('params', idParam),
    validateRequest('query', z.strictObject(paging)),
    async (_req, res) => {
      const { page, size } = res.locals.validated.query;
      const row = await findProfile(res.locals.validated.params.id);
      if (!row) return fail(res, 404, 'PATIENT_NOT_FOUND');
      const [guardians, duplicates] = await Promise.all([
        GuardianRelationship.find({
          dependentPatientProfileId: row._id,
          identityReviewRequired: { $ne: true },
        })
          .select('_id')
          .limit(100)
          .maxTimeMS(maxTimeMS)
          .lean(),
        DuplicateReview.find({
          $or: [{ patientProfileId: row._id }, { candidateProfileId: row._id }],
        })
          .select('_id')
          .limit(100)
          .maxTimeMS(maxTimeMS)
          .lean(),
      ]);
      const filters = {
        $or: [
          {
            targetReference: row._id,
            eventType: {
              $in: [
                'PATIENT_PROFILE_CREATED',
                'PATIENT_IDENTIFIER_ASSIGNED',
                'PATIENT_PROFILE_UPDATED',
                'PATIENT_PROFILE_ARCHIVED',
                'PATIENT_PROFILE_RESTORED',
              ],
            },
          },
          {
            targetReference: { $in: guardians.map(({ _id }) => _id) },
            eventType: {
              $in: [
                'GUARDIAN_REQUESTED',
                'GUARDIAN_APPROVED',
                'GUARDIAN_REJECTED',
                'GUARDIAN_REVOKED',
              ],
            },
          },
          {
            targetReference: { $in: duplicates.map(({ _id }) => _id) },
            eventType: 'PATIENT_DUPLICATE_REVIEWED',
          },
        ],
      };
      const events = await bounded(
        AuditLog,
        filters,
        'eventType actorAccountId occurredAt actionReason reasonCode',
        { occurredAt: -1 },
        page,
        size,
      );
      const actorIds = events
        .map(({ actorAccountId }) => actorAccountId)
        .filter(Boolean);
      const users = await User.find({ _id: { $in: actorIds } })
        .select('firstName lastName username')
        .lean();
      const names = new Map(
        users.map((user) => [
          String(user._id),
          [user.firstName, user.lastName].filter(Boolean).join(' ') ||
            user.username,
        ]),
      );
      return reply(
        res,
        events.map(
          ({
            _id,
            eventType,
            occurredAt,
            actionReason,
            reasonCode,
            actorAccountId,
          }) => ({
            id: _id,
            eventType,
            occurredAt,
            reason: actionReason ?? reasonCode,
            actor: names.get(String(actorAccountId)),
          }),
        ),
      );
    },
  );
  router.patch(
    base + '/:id',
    ...admin,
    validateRequest('params', idParam),
    validateRequest('query', empty),
    validateRequest('body', patch),
    managementProof,
    async (req, res) => {
      const row = await correctPatient(
        res.locals.validated.params.id,
        res.locals.validated.body,
        req,
        getCatalog,
      );
      if (row === false) return fail(res, 400, 'INVALID_ADDRESS');
      return row === undefined
        ? fail(res, 404, 'PATIENT_NOT_FOUND')
        : row === null
          ? expired(res)
          : reply(res, row);
    },
  );
  for (const action of ['archive', 'restore'])
    router.post(
      base + '/:id/' + action,
      ...admin,
      validateRequest('params', idParam),
      validateRequest('query', empty),
      validateRequest('body', z.strictObject(change)),
      managementProof,
      async (req, res) => {
        const row = await findProfile(res.locals.validated.params.id);
        if (!row) return fail(res, 404, 'PATIENT_NOT_FOUND');
        try {
          const data = res.locals.validated.body;
          await setPatientArchive(
            req.principal,
            row._id,
            action === 'archive',
            data.reason,
            req.requestId,
            data.version,
          );
          return reply(
            res,
            present(await findProfile(res.locals.validated.params.id)),
          );
        } catch (error) {
          if (error.message === 'Patient lifecycle transition unavailable')
            return expired(res);
          throw error;
        }
      },
    );
  const duplicates = '/admin/patient-duplicates';
  router.get(
    duplicates,
    ...admin,
    validateRequest(
      'query',
      z.strictObject({ ...paging, status: z.enum(outcomes).optional() }),
    ),
    async (_req, res) => {
      const { page, size, status } = res.locals.validated.query;
      const rows = await bounded(
        DuplicateReview,
        status ? { status } : {},
        'patientProfileId candidateProfileId status createdAt reviewedBy reviewedAt reviewReason',
        { createdAt: -1 },
        page,
        size,
      );
      const profiles = await PatientProfile.find({
        _id: {
          $in: rows.flatMap((row) => [
            row.patientProfileId,
            row.candidateProfileId,
          ]),
        },
      })
        .select(patientFields)
        .lean();
      const indexed = new Map(
        profiles.map((row) => [String(row._id), present(row)]),
      );
      const reviewers = await User.find({
        _id: { $in: rows.map((row) => row.reviewedBy).filter(Boolean) },
      })
        .select('firstName lastName username')
        .lean();
      const names = new Map(
        reviewers.map((row) => [
          String(row._id),
          [row.firstName, row.lastName].filter(Boolean).join(' ') ||
            row.username,
        ]),
      );
      return reply(
        res,
        rows.map((row) => ({
          id: row._id,
          status: row.status,
          createdAt: row.createdAt,
          reviewedAt: row.reviewedAt,
          reviewReason: row.reviewReason,
          reviewer: names.get(String(row.reviewedBy)),
          patient: indexed.get(String(row.patientProfileId)),
          candidate: indexed.get(String(row.candidateProfileId)),
        })),
      );
    },
  );
  router.post(
    duplicates + '/:id/review',
    ...admin,
    validateRequest('params', z.strictObject({ id: objectId })),
    validateRequest(
      'body',
      z.strictObject({
        status: z.enum(outcomes),
        reason,
        currentPassword: loginPassword.optional(),
      }),
    ),
    managementProof,
    async (req, res) => {
      const data = res.locals.validated.body;
      try {
        return reply(
          res,
          await reviewDuplicate(
            req.principal,
            res.locals.validated.params.id,
            data.status,
            data.reason,
            req.requestId,
          ),
        );
      } catch (error) {
        if (error.message === 'Duplicate review unavailable')
          return expired(res);
        throw error;
      }
    },
  );
}
