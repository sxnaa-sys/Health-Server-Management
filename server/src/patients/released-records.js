import mongoose from 'mongoose';
import { z } from 'zod';
import {
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
} from '../auth/models.js';
import { objectId } from '../auth/validation.js';
import { guardianAllows } from '../auth/guardian/permissions.js';
import { staffWorkflowEnvironment } from '../auth/staff/local-admin.js';
import { authorizeDoctor, releasedSummaryFilter } from './clinical.js';
import { activeProfile, reason } from './fields.js';
import { auditPatientRequest, requireRecordPermission } from './identity.js';
import {
  CareGrant,
  PatientSummary,
  PatientCorrection,
  correctionCategories,
  correctionStates,
} from './models.js';
import { sendError } from '../middleware/errors.js';
import { validateRequest } from '../validators/request.js';
import { addressLabels } from '../reference-data/address.js';

const empty = z.strictObject({});
const patientParam = z.strictObject({ patient: objectId });
const summaryParam = patientParam.extend({ summary: objectId });
const correctionParam = patientParam.extend({ correction: objectId });
const correctionId = z.strictObject({ correction: objectId });
const pages = z.strictObject({
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
const form = z.strictObject({
  category: z.enum(correctionCategories),
  summaryId: objectId.optional(),
  description: z.string().trim().min(1).max(2000),
  clarification: z.string().trim().min(1).max(1000).optional(),
  submissionId: z.uuid(),
});
const clinicalCategories = ['SUMMARY', 'HISTORY', 'VITALS'];
const review = z.strictObject({
  status: z.enum(['UNDER_REVIEW', 'RESOLVED', 'REJECTED']),
  version: z.int().nonnegative(),
  reason,
  currentPassword: z.string().min(1).max(1024).optional(),
});
const transitions = {
  PENDING: ['UNDER_REVIEW', 'REJECTED'],
  UNDER_REVIEW: ['RESOLVED', 'REJECTED'],
};
const profileFields =
  'patientId firstName middleName lastName suffix dateOfBirth sex status address email mobileNumber accountId createdAt';
const safeSummaryFields =
  'title summary followUp followUpDate encounterDate doctorName releasedAt history releasedVitals releaseVersion';
const allowedMeasurements = [
  'measuredAt',
  'bloodPressure',
  'temperature',
  'pulse',
  'respiration',
  'oxygenSaturation',
  'height',
  'weight',
];
const time = 3500;
const pageSize = 20;
const idEquals = (a, b) => String(a) === String(b);
const uid = (id) => new mongoose.Types.ObjectId(id);
class RecordAccessError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
const deny = () => new RecordAccessError('HEALTH_RECORD_UNAVAILABLE', 404);
const conflict = () => new RecordAccessError('RECORD_CONFLICT', 409);
const requireValue = (value) => {
  if (!value) throw deny();
  return value;
};
const ok = (res, data) => res.json({ ok: true, data });
const summaryView = (row) => ({
  id: row._id,
  title: row.title,
  summary: row.summary,
  followUp: row.followUp,
  followUpDate: row.followUpDate,
  encounterDate: row.encounterDate,
  doctorName: row.doctorName,
  releasedAt: row.releasedAt,
  releaseVersion: row.releaseVersion,
  history:
    row.history &&
    Object.fromEntries(
      ['allergies', 'conditions', 'medications']
        .filter((key) => row.history[key])
        .map((key) => [key, row.history[key]]),
    ),
  vitals: (row.releasedVitals ?? []).map((value) =>
    Object.fromEntries(
      allowedMeasurements
        .filter((key) => value[key] !== undefined)
        .map((key) => [
          key,
          key === 'bloodPressure' && value[key]
            ? { systolic: value[key].systolic, diastolic: value[key].diastolic }
            : value[key],
        ]),
    ),
  ),
});
const correctionView = (row) => ({
  id: row._id,
  category: row.category,
  status: row.status,
  description: row.description,
  clarification: row.clarification,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  version: row.__v,
});
const profileView = (row, relationship, admin) => ({
  id: row._id,
  patientId: row.patientId,
  name: [row.firstName, row.middleName, row.lastName, row.suffix]
    .filter(Boolean)
    .join(' '),
  kind: relationship ? 'dependent' : 'own',
  relationship: relationship?.relationshipType,
  archived: row.status === 'ARCHIVED',
  ...(admin && {
    firstName: row.firstName,
    middleName: row.middleName,
    lastName: row.lastName,
    suffix: row.suffix,
    dateOfBirth: row.dateOfBirth,
    sex: row.sex,
    email: row.email,
    mobileNumber: row.mobileNumber,
    createdAt: row.createdAt,
    address:
      row.address &&
      Object.fromEntries(
        ['region', 'province', 'municipality', 'barangay', 'details'].map(
          (key) => [key, row.address[key]],
        ),
      ),
  }),
});
const releasedFilter = ({ profile, relationship }) =>
  releasedSummaryFilter(profile._id, Boolean(relationship));
function audit(req, event, type, id, session, options = {}) {
  return auditPatientRequest(req, event, type, id, {
    session,
    ...options,
  });
}
async function paged(model, filter, fields, page = 1) {
  const rows = await model
    .find(filter)
    .select(fields)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize + 1)
    .maxTimeMS(time)
    .lean();
  return { rows: rows.slice(0, pageSize), hasNext: rows.length > pageSize };
}

export function mountReleasedRecords(
  router,
  { authenticated, env, managementProof, clock },
) {
  const pilot =
    env.GUARDIAN_REVIEW_ENABLED === 'true' && staffWorkflowEnvironment(env);
  const staffPilot =
    env.STAFF_MFA_ENABLED === 'true' && staffWorkflowEnvironment(env);
  const guard = (permission, pilotOnly = false) => [
    ...authenticated,
    requireRecordPermission(permission),
    (_req, res, next) =>
      !pilotOnly || staffPilot
        ? next()
        : sendError(
            res,
            403,
            'ACCESS_DENIED',
            'Health record access unavailable.',
          ),
  ];
  const patient = guard('patient:profile');
  const admin = guard('patient:admin');
  const doctor = guard('patient:clinical', true);
  const handle = (work) => async (req, res) => {
    try {
      await work(req, res);
    } catch (failure) {
      const error =
        failure.message === 'Patient record access denied' ? deny() : failure;
      if (error instanceof RecordAccessError) {
        if (error.status === 404)
          await audit(
            req,
            'ACCESS_DENIED',
            'PATIENT_PROFILE',
            undefined,
            undefined,
            { outcome: 'DENIED', reasonCode: 'RESOURCE_SCOPE' },
          );
        return sendError(
          res,
          error.status,
          error.code,
          'Health record operation unavailable.',
        );
      }
      if (error.code === 11000 || error.name === 'VersionError')
        return sendError(res, 409, 'RECORD_CONFLICT', 'The record changed.');
      throw error;
    }
  };
  const relationshipAllows = (principal, relationship, profile, scope) =>
    guardianAllows(
      principal,
      relationship,
      profile,
      scope,
      pilot,
      new Date(clock()),
    );
  async function access(req, scope, session) {
    const profile = requireValue(
      await PatientProfile.findOne({
        _id: req.params.patient,
        ...activeProfile,
      })
        .select(profileFields)
        .session(session ?? null)
        .lean(),
    );
    const requester = uid(req.principal.userId);
    if (idEquals(profile.accountId, requester)) {
      if (session) {
        requireValue(
          await PatientProfile.findOneAndUpdate(
            {
              _id: profile._id,
              accountId: requester,
              status: { $ne: 'ARCHIVED' },
            },
            { $inc: { recordVersion: 1 } },
            { session },
          ),
        );
      }
      return { profile, admin: true, released: true };
    }
    if (!pilot) throw deny();
    const relationship = requireValue(
      await GuardianRelationship.findOne({
        guardianAccountId: requester,
        dependentPatientProfileId: profile._id,
        status: 'APPROVED',
        reviewMode: 'simulation',
      })
        .session(session ?? null)
        .lean(),
    );
    const canAdmin = relationshipAllows(
      req.principal,
      relationship,
      profile,
      'ADMINISTRATIVE_PROFILE',
    );
    const canRead = relationshipAllows(
      req.principal,
      relationship,
      profile,
      'RELEASED_SUMMARIES',
    );
    if (
      scope === 'admin'
        ? !canAdmin
        : scope === 'released'
          ? !canRead
          : !canAdmin && !canRead
    )
      throw deny();
    if (session) {
      requireValue(
        await PatientProfile.findOneAndUpdate(
          { _id: profile._id, status: { $ne: 'ARCHIVED' } },
          { $inc: { recordVersion: 1 } },
          { session },
        ),
      );
      requireValue(
        await GuardianRelationship.findOneAndUpdate(
          {
            _id: relationship._id,
            status: 'APPROVED',
            revokedAt: { $exists: false },
          },
          { $inc: { __v: 1 } },
          { session },
        ),
      );
    }
    return { profile, admin: canAdmin, released: canRead, relationship };
  }
  async function recordAudit(req, scope, id, type = 'PATIENT_PROFILE') {
    await audit(
      req,
      scope.relationship
        ? 'GUARDIAN_RECORD_ACCESSED'
        : 'RELEASED_RECORD_ACCESSED',
      type,
      id,
    );
  }
  router.get(
    '/patient/records/profiles',
    ...patient,
    validateRequest('query', empty),
    handle(async (req, res) => {
      const own = await PatientProfile.findOne({
        accountId: req.principal.userId,
        ...activeProfile,
      })
        .select(profileFields)
        .lean();
      const rows = pilot
        ? await GuardianRelationship.find({
            guardianAccountId: req.principal.userId,
            status: 'APPROVED',
            reviewMode: 'simulation',
            approvedScopes: {
              $in: ['ADMINISTRATIVE_PROFILE', 'RELEASED_SUMMARIES'],
            },
          })
            .sort({ _id: 1 })
            .limit(100)
            .maxTimeMS(time)
            .lean()
        : [];
      const profiles = await PatientProfile.find({
        _id: { $in: rows.map((row) => row.dependentPatientProfileId) },
      })
        .select(profileFields)
        .lean();
      const byId = new Map(profiles.map((row) => [String(row._id), row]));
      return ok(res, [
        ...(own ? [profileView(own, null, false)] : []),
        ...rows.flatMap((row) => {
          const profile = byId.get(String(row.dependentPatientProfileId));
          return profile &&
            ['ADMINISTRATIVE_PROFILE', 'RELEASED_SUMMARIES'].some((scope) =>
              relationshipAllows(req.principal, row, profile, scope),
            )
            ? [profileView(profile, row, false)]
            : [];
        }),
      ]);
    }),
  );
  const base = '/patient/records/:patient';
  router.get(
    base + '/overview',
    ...patient,
    validateRequest('params', patientParam),
    validateRequest('query', empty),
    handle(async (req, res) => {
      const context = await access(req);
      const filter = releasedFilter(context);
      const [total, recent] = context.released
        ? await Promise.all([
            PatientSummary.countDocuments(filter).maxTimeMS(time),
            PatientSummary.find(filter)
              .select('title encounterDate doctorName releasedAt')
              .sort({ releasedAt: -1, _id: -1 })
              .limit(3)
              .maxTimeMS(time)
              .lean(),
          ])
        : [0, []];
      await recordAudit(req, context, context.profile._id);
      return ok(res, {
        profile: profileView(context.profile, context.relationship, false),
        personal: context.admin,
        released: context.released,
        total,
        recent: recent.map(summaryView),
      });
    }),
  );
  router.get(
    base + '/personal',
    ...patient,
    validateRequest('params', patientParam),
    validateRequest('query', empty),
    handle(async (req, res) => {
      const context = await access(req, 'admin');
      await recordAudit(req, context, context.profile._id);
      return ok(res, {
        ...profileView(context.profile, context.relationship, true),
        addressLabels: await addressLabels(context.profile.address),
      });
    }),
  );
  const sections = {
    summaries: {},
    history: { history: { $exists: true } },
    vitals: { 'releasedVitals.0': { $exists: true } },
    'follow-up': {
      $or: [
        { followUp: { $type: 'string' } },
        { followUpDate: { $type: 'date' } },
      ],
    },
  };
  for (const [section, criteria] of Object.entries(sections))
    router.get(
      base + '/' + section,
      ...patient,
      validateRequest('params', patientParam),
      validateRequest('query', pages),
      handle(async (req, res) => {
        const context = await access(req, 'released');
        const { page } = res.locals.validated.query;
        const rows = await PatientSummary.find({
          ...releasedFilter(context),
          ...criteria,
        })
          .select(safeSummaryFields)
          .sort({ releasedAt: -1, _id: -1 })
          .skip((page - 1) * pageSize)
          .limit(pageSize + 1)
          .maxTimeMS(time)
          .lean();
        await recordAudit(req, context, context.profile._id);
        return ok(res, {
          rows: rows.slice(0, pageSize).map(summaryView),
          hasNext: rows.length > pageSize,
        });
      }),
    );
  router.get(
    base + '/summaries/:summary',
    ...patient,
    validateRequest('params', summaryParam),
    validateRequest('query', empty),
    handle(async (req, res) => {
      const context = await access(req, 'released');
      const row = requireValue(
        await PatientSummary.findOne({
          _id: req.params.summary,
          ...releasedFilter(context),
        })
          .select(safeSummaryFields)
          .lean(),
      );
      await recordAudit(req, context, row._id, 'SUMMARY');
      return ok(res, {
        ...summaryView(row),
        profile: profileView(context.profile, context.relationship, false),
      });
    }),
  );
  async function allowedCorrections(req, context, page) {
    return paged(
      PatientCorrection,
      {
        patientProfileId: context.profile._id,
        requesterId: req.principal.userId,
        ...(context.relationship && {
          $or: [
            ...(context.admin
              ? [{ category: { $nin: clinicalCategories } }]
              : []),
            ...(context.released
              ? [{ category: { $in: clinicalCategories } }]
              : []),
          ],
        }),
      },
      'category status description clarification createdAt updatedAt summaryId __v',
      page,
    );
  }
  async function visibleCorrections(context, rows) {
    const available = await PatientSummary.find({
      ...releasedFilter(context),
      _id: {
        $in: rows.filter((row) => row.summaryId).map((row) => row.summaryId),
      },
    })
      .select('_id')
      .lean();
    const ids = new Set(available.map(({ _id }) => String(_id)));
    return rows.filter(
      (row) =>
        !clinicalCategories.includes(row.category) ||
        !context.relationship ||
        ids.has(String(row.summaryId)),
    );
  }
  router.get(
    base + '/corrections',
    ...patient,
    validateRequest('params', patientParam),
    validateRequest('query', pages),
    handle(async (req, res) => {
      const context = await access(req);
      const result = await allowedCorrections(
        req,
        context,
        res.locals.validated.query.page,
      );
      await recordAudit(req, context, context.profile._id);
      return ok(res, {
        rows: (await visibleCorrections(context, result.rows)).map(
          correctionView,
        ),
        hasNext: result.hasNext,
      });
    }),
  );
  router.post(
    base + '/corrections',
    ...patient,
    validateRequest('params', patientParam),
    validateRequest('query', empty),
    validateRequest('body', form),
    handle(async (req, res) => {
      const input = res.locals.validated.body;
      const isClinical = clinicalCategories.includes(input.category);
      if (isClinical !== Boolean(input.summaryId)) throw deny();
      const row = await mongoose.connection.transaction(async (session) => {
        const context = await access(
          req,
          isClinical ? 'released' : 'admin',
          session,
        );
        if (isClinical) {
          const categoryFilter =
            input.category === 'HISTORY'
              ? sections.history
              : input.category === 'VITALS'
                ? sections.vitals
                : {};
          requireValue(
            await PatientSummary.exists({
              _id: input.summaryId,
              ...releasedFilter(context),
              ...categoryFilter,
            }).session(session),
          );
        }
        const filter = {
          requesterId: req.principal.userId,
          submissionId: input.submissionId,
        };
        const existing =
          await PatientCorrection.findOne(filter).session(session);
        if (existing) {
          if (
            !idEquals(existing.patientProfileId, context.profile._id) ||
            !idEquals(existing.summaryId, input.summaryId) ||
            existing.category !== input.category ||
            existing.description !== input.description ||
            existing.clarification !== input.clarification
          )
            throw conflict();
          return existing;
        }
        const [request] = await PatientCorrection.create(
          [
            {
              ...filter,
              ...input,
              patientProfileId: context.profile._id,
              status: 'PENDING',
            },
          ],
          { session },
        );
        await audit(
          req,
          'CORRECTION_SUBMITTED',
          'CORRECTION_REQUEST',
          request._id,
          session,
        );
        return request;
      });
      return ok(res, correctionView(row));
    }),
  );
  router.post(
    base + '/corrections/:correction/withdraw',
    ...patient,
    validateRequest('params', correctionParam),
    validateRequest('query', empty),
    validateRequest('body', z.strictObject({ version: z.int().nonnegative() })),
    handle(async (req, res) => {
      const result = await mongoose.connection.transaction(async (session) => {
        const row = requireValue(
          await PatientCorrection.findOne({
            _id: req.params.correction,
            patientProfileId: req.params.patient,
            requesterId: req.principal.userId,
          }).session(session),
        );
        const clinical = clinicalCategories.includes(row.category);
        const context = await access(
          req,
          clinical ? 'released' : 'admin',
          session,
        );
        if (clinical && context.relationship)
          requireValue(
            await PatientSummary.exists({
              _id: row.summaryId,
              ...releasedFilter(context),
            }).session(session),
          );
        if (
          row.__v !== res.locals.validated.body.version ||
          !transitions[row.status]
        )
          throw conflict();
        row.status = 'WITHDRAWN';
        await row.save({ session });
        await audit(
          req,
          'CORRECTION_WITHDRAWN',
          'CORRECTION_REQUEST',
          row._id,
          session,
        );
        return row;
      });
      return ok(res, correctionView(result));
    }),
  );
  router.get(
    base + '/notifications',
    ...patient,
    validateRequest('params', patientParam),
    validateRequest('query', empty),
    handle(async (req, res) => {
      const context = await access(req);
      const records = context.released
        ? await PatientSummary.find(releasedFilter(context))
            .select('releasedAt releaseVersion')
            .sort({ releasedAt: -1, _id: -1 })
            .limit(10)
            .maxTimeMS(time)
            .lean()
        : [];
      const changes = await allowedCorrections(req, context, 1);
      const filtered = await visibleCorrections(context, changes.rows);
      return ok(
        res,
        [
          ...records.map((row) => ({
            id: row._id,
            kind:
              row.releaseVersion > 1 ? 'SUMMARY_REVISED' : 'SUMMARY_RELEASED',
            at: row.releasedAt,
            summaryId: row._id,
          })),
          ...filtered
            .filter((row) => row.status !== 'PENDING')
            .map((row) => ({
              id: row._id,
              kind: 'CORRECTION_UPDATED',
              at: row.updatedAt,
            })),
          ...(context.relationship?.reviewedAt
            ? [
                {
                  id: context.relationship._id,
                  kind: 'GUARDIAN_UPDATED',
                  at: context.relationship.reviewedAt,
                },
              ]
            : []),
        ]
          .sort((a, b) => +new Date(b.at) - +new Date(a.at))
          .slice(0, 20),
      );
    }),
  );
  router.get(
    '/patient/records/guardian-updates',
    ...patient,
    validateRequest('query', empty),
    handle(async (req, res) => {
      if (!pilot) return ok(res, []);
      const rows = await GuardianRelationship.find({
        guardianAccountId: req.principal.userId,
        intakeReceipt: { $ne: true },
        status: { $in: ['APPROVED', 'REJECTED', 'REVOKED'] },
      })
        .select('reviewedAt revokedAt')
        .sort({ updatedAt: -1, _id: -1 })
        .limit(10)
        .maxTimeMS(time)
        .lean();
      return ok(
        res,
        rows
          .map((row) => ({
            id: row._id,
            kind: 'GUARDIAN_UPDATED',
            at: row.revokedAt ?? row.reviewedAt,
          }))
          .filter((row) => row.at),
      );
    }),
  );
  function queue(prefix, isClinical, auth) {
    const endpoint = '/' + prefix + '/record-corrections';
    const category = isClinical
      ? { $in: clinicalCategories }
      : { $nin: clinicalCategories };
    router.get(
      endpoint,
      ...auth,
      validateRequest(
        'query',
        pages.extend({ state: z.enum(correctionStates).optional() }),
      ),
      handle(async (req, res) => {
        const { page, state } = res.locals.validated.query;
        const filter = {
          category,
          ...(state
            ? { status: state }
            : { status: { $in: ['PENDING', 'UNDER_REVIEW'] } }),
        };
        if (isClinical) {
          const clinician = await DoctorProfile.findOne({
            accountId: req.principal.userId,
          })
            .select('_id')
            .lean();
          if (!clinician) return ok(res, { rows: [], hasNext: false });
          const now = new Date(clock());
          const [result] = await CareGrant.aggregate([
            {
              $match: {
                doctorId: clinician._id,
                scopes: 'READ_CLINICAL',
                revokedAt: { $exists: false },
                effectiveAt: { $lte: now },
                $or: [
                  { expiresAt: { $exists: false } },
                  { expiresAt: { $gt: now } },
                ],
              },
            },
            { $group: { _id: '$patientProfileId' } },
            {
              $lookup: {
                from: PatientProfile.collection.name,
                localField: '_id',
                foreignField: '_id',
                pipeline: [
                  { $match: { status: { $ne: 'ARCHIVED' } } },
                  { $project: { _id: 1 } },
                ],
                as: 'patient',
              },
            },
            { $unwind: '$patient' },
            {
              $lookup: {
                from: PatientCorrection.collection.name,
                localField: '_id',
                foreignField: 'patientProfileId',
                pipeline: [{ $match: filter }],
                as: 'row',
              },
            },
            { $unwind: '$row' },
            { $sort: { 'row.createdAt': -1, 'row._id': -1 } },
            { $skip: (page - 1) * pageSize },
            { $limit: pageSize + 1 },
            { $replaceWith: '$row' },
            { $group: { _id: null, rows: { $push: '$$ROOT' } } },
          ]).option({ maxTimeMS: time });
          const rows = result?.rows ?? [];
          const summaries = await PatientSummary.find({
            _id: {
              $in: rows.map(({ summaryId }) => summaryId).filter(Boolean),
            },
          })
            .select('encounterId patientProfileId')
            .lean();
          const byId = new Map(
            summaries.map((summary) => [String(summary._id), summary]),
          );
          return ok(res, {
            rows: rows.slice(0, pageSize).map((row) => {
              const related = byId.get(String(row.summaryId));
              return {
                ...correctionView(row),
                patientId: row.patientProfileId,
                consultationId:
                  related &&
                  idEquals(related.patientProfileId, row.patientProfileId)
                    ? related.encounterId
                    : undefined,
              };
            }),
            hasNext: rows.length > pageSize,
          });
        }
        const result = await paged(
          PatientCorrection,
          filter,
          'description clarification category status createdAt updatedAt patientProfileId __v',
          page,
        );
        return ok(res, {
          rows: result.rows.map((row) => ({
            ...correctionView(row),
            patientId: row.patientProfileId,
          })),
          hasNext: result.hasNext,
        });
      }),
    );
    router.post(
      endpoint + '/:correction/review',
      ...auth,
      validateRequest('params', correctionId),
      validateRequest('query', empty),
      validateRequest('body', review),
      ...(!isClinical ? [managementProof] : []),
      handle(async (req, res) => {
        const input = res.locals.validated.body;
        const row = await mongoose.connection.transaction(async (session) => {
          const entry = requireValue(
            await PatientCorrection.findOne({
              _id: req.params.correction,
              category,
            }).session(session),
          );
          if (isClinical) {
            await authorizeDoctor(
              req.principal,
              entry.patientProfileId,
              'WRITE_CLINICAL',
              session,
            );
            await authorizeDoctor(
              req.principal,
              entry.patientProfileId,
              'READ_CLINICAL',
              session,
            );
            requireValue(
              await PatientSummary.exists({
                _id: entry.summaryId,
                patientProfileId: entry.patientProfileId,
              }).session(session),
            );
          }
          if (
            entry.__v !== input.version ||
            !transitions[entry.status]?.includes(input.status)
          )
            throw conflict();
          entry.status = input.status;
          entry.reviewedAt = new Date(clock());
          entry.reviewedBy = req.principal.userId;
          entry.reviewReason = input.reason;
          await entry.save({ session });
          const event = {
            UNDER_REVIEW: 'CORRECTION_REVIEWED',
            RESOLVED: 'CORRECTION_RESOLVED',
            REJECTED: 'CORRECTION_REJECTED',
          }[input.status];
          await audit(req, event, 'CORRECTION_REQUEST', entry._id, session, {
            actionReason: input.reason,
          });
          return entry;
        });
        return ok(res, correctionView(row));
      }),
    );
  }
  queue('admin', false, admin);
  queue('doctor', true, doctor);
}
