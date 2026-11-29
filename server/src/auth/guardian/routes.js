import { activeProfile } from '../../patients/fields.js';
import {
  allocatePatientId,
  createPatientProfile,
} from '../../patients/identity.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import { sendError } from '../../middleware/errors.js';
import { validateRequest } from '../../validators/request.js';
import { createAuditWriter, writeSecurityAudit } from '../audit.js';
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../models.js';
import { isAdult, manilaDate } from '../policy.js';
import { isolatedAdminEnvironment } from '../staff/local-admin.js';
import { birthDate, loginPassword, objectId } from '../validation.js';
import {
  guardianAllows,
  guardianScopes,
  ownsProfile,
  permits,
} from './permissions.js';

const empty = z.strictObject({});
const idParam = z.strictObject({ id: objectId });
const relationStatus = z.enum([
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'REVOKED',
]);
const scopes = z
  .array(z.enum(guardianScopes))
  .min(1)
  .max(guardianScopes.length)
  .refine((items) => new Set(items).size === items.length);
const reviewQuery = z.strictObject({
  status: relationStatus.optional(),
  search: z.string().trim().min(1).max(100).optional(),
  before: objectId.optional(),
});
const name = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u);
const requestBody = z.strictObject({
  submissionId: z.uuid(),
  firstName: name,
  lastName: name,
  dateOfBirth: birthDate,
  relationshipType: z.enum(['mother', 'father', 'legalGuardian', 'other']),
  requestedScopes: scopes,
  authorityConfirmed: z.literal(true),
});
const reviewBase = z.strictObject({
  confirmed: z.literal(true),
  currentPassword: loginPassword.optional(),
});
const approveBody = reviewBase.extend({
  verificationConfirmed: z.literal(true),
  approvedScopes: scopes,
});
const denialBody = reviewBase.extend({
  reason: z.enum([
    'INSUFFICIENT_VERIFICATION',
    'REQUEST_WITHDRAWN',
    'AUTHORITY_CHANGED',
  ]),
});
const profileFields = 'accountId firstName lastName dateOfBirth status';
const projectProfile = (profile) => ({
  id: String(profile._id),
  displayName: [profile.firstName, profile.lastName].join(' '),
});
const publicRelation = (row, profile, at) => ({
  id: String(row._id),
  status: row.status,
  relationshipType: row.relationshipType,
  requestedScopes: row.requestedScopes ?? ['ADMINISTRATIVE_PROFILE'],
  approvedScopes: row.approvedScopes ?? [],
  requestedAt: row.requestedAt,
  reviewRequired: Boolean(profile && isAdult(profile.dateOfBirth, at)),
});
const ok = (res, data) => res.json({ ok: true, data });
const error = (res, status, code) =>
  sendError(res, status, code, 'Guardian access could not continue.');
export function mountGuardianRoutes(
  router,
  { env, limits, authenticated, clock, managementProof },
) {
  const pilot =
    env.GUARDIAN_REVIEW_ENABLED === 'true' && isolatedAdminEnvironment(env);
  const now = () => new Date(clock());
  const record = (req, eventType, outcome, targetReference, session) =>
    (session
      ? createAuditWriter({
          append: (item) => AuditLog.create([item], { session }),
          clock,
        })
      : writeSecurityAudit)({
      eventType,
      outcome,
      targetReference,
      requestId: req.requestId,
      actorAccountId: req.principal.userId,
    });

  const required = (permission) => async (req, res, next) => {
    if (permits(req.principal, permission)) return next();
    await record(req, 'AUTHORIZATION_DENIED', 'DENIED');
    return error(res, 403, 'ACCESS_DENIED');
  };
  const patient = [...authenticated, required('patient:profile')];
  const guardian = [...authenticated, required('guardian:request')];
  const admin = [...authenticated, required('guardian:review')];
  async function owned(id) {
    return PatientProfile.findOne({ accountId: id, ...activeProfile })
      .select(profileFields)
      .lean();
  }
  async function eligible(id) {
    const account = await User.findOne({
      _id: id,
      role: 'PATIENT',
      status: 'ACTIVE',
      mobileVerifiedAt: { $type: 'date' },
      ...(pilot && { mobileVerificationProvider: 'simulation' }),
    })
      .select('+guardianEligibilityVerifiedAt')
      .lean();
    if (!account) return false;
    return (
      Boolean(account.guardianEligibilityVerifiedAt) ||
      isAdult((await owned(id))?.dateOfBirth, now())
    );
  }
  async function access(req, id) {
    const personal = await PatientProfile.findOne({
      _id: id,
      accountId: req.principal.userId,
    })
      .select(profileFields)
      .lean();
    if (personal && ownsProfile(req.principal, personal))
      return { ...projectProfile(personal), kind: 'own' };
    if (!pilot) return null;
    const row = await GuardianRelationship.findOne({
      guardianAccountId: req.principal.userId,
      dependentPatientProfileId: id,
      status: 'APPROVED',
      reviewMode: 'simulation',
      approvedScopes: 'ADMINISTRATIVE_PROFILE',
    }).lean();
    if (!row) return null;
    const profile = await PatientProfile.findById(id)
      .select(profileFields)
      .lean();
    if (
      guardianAllows(
        req.principal,
        row,
        profile,
        'ADMINISTRATIVE_PROFILE',
        pilot,
        now(),
      )
    )
      return {
        ...projectProfile(profile),
        kind: 'dependent',
        approvedScopes: row.approvedScopes,
      };
    return null;
  }

  router.get(
    '/patient/profiles',
    ...patient,
    validateRequest('query', empty),
    async (req, res) => {
      const id = req.principal.userId;
      const personal = await owned(id);
      const rows = pilot
        ? await GuardianRelationship.find({
            guardianAccountId: id,
            status: 'APPROVED',
            reviewMode: 'simulation',
            approvedScopes: 'ADMINISTRATIVE_PROFILE',
          })
            .limit(100)
            .lean()
        : [];
      const profiles = await PatientProfile.find({
        _id: { $in: rows.map((row) => row.dependentPatientProfileId) },
      })
        .select(profileFields)
        .lean();
      const byId = new Map(
        rows.map((row) => [String(row.dependentPatientProfileId), row]),
      );
      return ok(res, [
        ...(personal ? [{ ...projectProfile(personal), kind: 'own' }] : []),
        ...profiles
          .filter((profile) =>
            guardianAllows(
              req.principal,
              byId.get(String(profile._id)),
              profile,
              'ADMINISTRATIVE_PROFILE',
              pilot,
              now(),
            ),
          )
          .map((profile) => ({
            ...projectProfile(profile),
            kind: 'dependent',
          })),
      ]);
    },
  );
  for (const method of ['get', 'post']) {
    const route =
      method === 'get'
        ? '/patient/profiles/:id'
        : '/patient/profiles/:id/select';
    router[method](
      route,
      ...patient,
      validateRequest('params', idParam),
      validateRequest('query', empty),
      ...(method === 'post'
        ? [validateRequest('body', empty), limits.middleware('guardian')]
        : []),
      async (req, res) => {
        const { id } = res.locals.validated.params;
        const data = await access(req, id);
        if (!data) {
          await record(req, 'AUTHORIZATION_DENIED', 'DENIED', id);
          return error(res, 404, 'PROFILE_UNAVAILABLE');
        }
        if (method === 'post')
          await record(req, 'PATIENT_CONTEXT_SELECTED', 'SUCCESS', id);
        return ok(res, data);
      },
    );
  }

  router.get(
    '/patient/guardian-relationships',
    ...guardian,
    validateRequest('query', empty),
    async (req, res) => {
      const rows = await GuardianRelationship.find({
        guardianAccountId: req.principal.userId,
      })
        .sort({ requestedAt: -1 })
        .limit(100)
        .lean();
      const profiles = await PatientProfile.find({
        _id: { $in: rows.map((row) => row.dependentPatientProfileId) },
      })
        .select(profileFields)
        .lean();
      const indexed = new Map(
        profiles.map((profile) => [String(profile._id), profile]),
      );
      return ok(res, {
        requestAvailable: pilot && (await eligible(req.principal.userId)),
        rows: rows.map((row) => {
          const profile = indexed.get(String(row.dependentPatientProfileId));
          return {
            ...publicRelation(
              row,
              row.status === 'APPROVED' ? profile : null,
              now(),
            ),
            ...(guardianAllows(
              req.principal,
              row,
              profile,
              'ADMINISTRATIVE_PROFILE',
              pilot,
              now(),
            ) && { profile: projectProfile(profile) }),
          };
        }),
      });
    },
  );
  router.post(
    '/patient/guardian-relationships',
    ...guardian,
    validateRequest('query', empty),
    validateRequest('body', requestBody),
    limits.middleware('guardian'),
    async (req, res) => {
      const id = req.principal.userId;
      if (!pilot || !(await eligible(id)))
        return error(res, 403, 'GUARDIAN_UNAVAILABLE');
      const rate = await limits.forBinding('guardian', id);
      if (!rate.allowed) return error(res, 429, 'RATE_LIMIT_EXCEEDED');
      const {
        firstName,
        lastName,
        dateOfBirth,
        relationshipType,
        requestedScopes,
        submissionId,
      } = res.locals.validated.body;
      if (
        dateOfBirth <= '0000-12-31' ||
        dateOfBirth > manilaDate(now()) ||
        isAdult(dateOfBirth, now())
      )
        return error(res, 400, 'DEPENDENT_AGE_INVALID');
      try {
        const patientId = await allocatePatientId(mongoose.connection.db);
        const row = await mongoose.connection.transaction(async (session) => {
          const profile = await createPatientProfile(
            { firstName, lastName, dateOfBirth },
            {
              session,
              patientId,
              registrationSource: 'GUARDIAN_ASSISTED',
              actorAccountId: id,
              requestId: req.requestId,
            },
          );
          const [relationship] = await GuardianRelationship.create(
            [
              {
                guardianAccountId: id,
                dependentPatientProfileId: profile._id,
                relationshipType,
                requestedScopes,
                submissionId,
                status: 'PENDING_REVIEW',
              },
            ],
            { session },
          );
          await record(
            req,
            'GUARDIAN_REQUESTED',
            'SUCCESS',
            relationship.id,
            session,
          );
          return relationship;
        });
        return res
          .status(201)
          .json({ ok: true, data: publicRelation(row, null, now()) });
      } catch (failure) {
        if (failure.code === 11000)
          return error(res, 409, 'GUARDIAN_DUPLICATE');
        throw failure;
      }
    },
  );

  router.get(
    '/doctor/profile',
    ...authenticated,
    required('doctor:own-profile'),
    validateRequest('query', empty),
    async (req, res) => {
      const profile = await DoctorProfile.findOne({
        accountId: req.principal.userId,
      })
        .select('displayName professionalTitle -_id')
        .lean();
      return ok(res, profile ?? null);
    },
  );
  const syntheticGuardian = (id) =>
    User.exists({
      _id: id,
      role: 'PATIENT',
      mobileVerificationProvider: 'simulation',
    });
  const reviewScope = [
    {
      $lookup: {
        from: 'users',
        localField: 'guardianAccountId',
        foreignField: '_id',
        pipeline: [
          {
            $match: {
              role: 'PATIENT',
              mobileVerificationProvider: 'simulation',
            },
          },
          { $project: { firstName: 1, lastName: 1 } },
        ],
        as: 'guardian',
      },
    },
    { $match: { 'guardian.0': { $exists: true } } },
  ];
  const reviewView = async (row) => {
    const [account, profile] = await Promise.all([
      User.findOne({
        _id: row.guardianAccountId,
        role: 'PATIENT',
        mobileVerificationProvider: 'simulation',
      })
        .select('firstName lastName')
        .lean(),
      PatientProfile.findById(row.dependentPatientProfileId)
        .select(profileFields)
        .lean(),
    ]);
    return {
      ...publicRelation(row, profile, now()),
      guardianName: account
        ? [account.firstName, account.lastName].join(' ')
        : null,
      dependentName: profile ? projectProfile(profile).displayName : null,
      dependentBirthDate: profile?.dateOfBirth,
      reviewedAt: row.reviewedAt,
      revokedAt: row.revokedAt,
      reviewReason: row.reviewReason,
      revocationReason: row.revocationReason,
    };
  };
  const pilotOnly = (_req, res, next) =>
    pilot ? next() : error(res, 403, 'GUARDIAN_UNAVAILABLE');
  router.get(
    '/admin/guardian-relationships',
    ...admin,
    pilotOnly,
    validateRequest('query', reviewQuery),
    async (_req, res) => {
      const { status, search, before } = res.locals.validated.query;
      const match = {
        ...(status && { status }),
        ...(before && { _id: { $lt: new mongoose.Types.ObjectId(before) } }),
      };
      const pipeline = [
        { $match: match },
        ...reviewScope,
        ...(search
          ? [
              {
                $lookup: {
                  from: 'patients',
                  localField: 'dependentPatientProfileId',
                  foreignField: '_id',
                  as: 'dependent',
                },
              },
              {
                $match: {
                  $or: [
                    'guardian.firstName',
                    'guardian.lastName',
                    'dependent.firstName',
                    'dependent.lastName',
                  ].map((key) => ({
                    [key]: {
                      $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
                      $options: 'i',
                    },
                  })),
                },
              },
            ]
          : []),
        { $sort: { _id: -1 } },
        { $limit: 25 },
        { $project: { guardian: 0, dependent: 0 } },
      ];
      const [rows, counts] = await Promise.all([
        GuardianRelationship.aggregate(pipeline),
        GuardianRelationship.aggregate([
          { $match: { status: 'PENDING_REVIEW' } },
          ...reviewScope,
          { $count: 'pending' },
        ]),
      ]);
      return ok(res, {
        pending: counts[0]?.pending ?? 0,
        rows: await Promise.all(rows.map(reviewView)),
      });
    },
  );
  router.get(
    '/admin/guardian-relationships/:id',
    ...admin,
    pilotOnly,
    validateRequest('params', idParam),
    validateRequest('query', empty),
    async (_req, res) => {
      const row = await GuardianRelationship.findById(
        res.locals.validated.params.id,
      ).lean();
      return row && (await syntheticGuardian(row.guardianAccountId))
        ? ok(res, await reviewView(row))
        : error(res, 404, 'GUARDIAN_UNAVAILABLE');
    },
  );
  for (const [action, status, event] of [
    ['approve', 'APPROVED', 'GUARDIAN_APPROVED'],
    ['reject', 'REJECTED', 'GUARDIAN_REJECTED'],
    ['revoke', 'REVOKED', 'GUARDIAN_REVOKED'],
  ]) {
    router.post(
      '/admin/guardian-relationships/:id/' + action,
      ...admin,
      pilotOnly,
      validateRequest('params', idParam),
      validateRequest('query', empty),
      validateRequest('body', action === 'approve' ? approveBody : denialBody),
      limits.middleware('guardian'),
      managementProof,
      async (req, res) => {
        const { id } = res.locals.validated.params;
        const { approvedScopes, reason } = res.locals.validated.body;
        const from = action === 'revoke' ? 'APPROVED' : 'PENDING_REVIEW';
        const changed = await mongoose.connection.transaction(
          async (session) => {
            const row = await GuardianRelationship.findOne({
              _id: id,
              status: from,
            })
              .session(session)
              .lean();
            if (
              !row ||
              !(await syntheticGuardian(row.guardianAccountId).session(session))
            )
              return null;
            if (action === 'approve') {
              const requested = row.requestedScopes ?? [
                'ADMINISTRATIVE_PROFILE',
              ];
              const profile = await PatientProfile.findById(
                row.dependentPatientProfileId,
              )
                .select(profileFields)
                .session(session)
                .lean();
              if (
                !profile ||
                profile.status === 'ARCHIVED' ||
                isAdult(profile.dateOfBirth, now()) ||
                !(await eligible(String(row.guardianAccountId))) ||
                !approvedScopes.every((scope) => requested.includes(scope))
              )
                return null;
            }
            const patch =
              action === 'revoke'
                ? {
                    revokedAt: now(),
                    revokedBy: req.principal.userId,
                    revocationReason: reason,
                  }
                : {
                    reviewedAt: now(),
                    reviewedBy: req.principal.userId,
                    ...(reason && { reviewReason: reason }),
                  };
            const result = await GuardianRelationship.findOneAndUpdate(
              { _id: id, status: from },
              {
                $set: {
                  status,
                  ...patch,
                  ...(approvedScopes && {
                    approvedScopes,
                    reviewMode: 'simulation',
                  }),
                },
              },
              { session, returnDocument: 'after', runValidators: true },
            ).lean();
            if (result) await record(req, event, 'SUCCESS', id, session);
            return result;
          },
        );
        return changed
          ? ok(res, await reviewView(changed))
          : error(res, 409, 'GUARDIAN_TRANSITION_DENIED');
      },
    );
  }
}
