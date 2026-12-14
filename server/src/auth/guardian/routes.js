import { activeProfile } from '../../patients/fields.js';
import { prepareChildIntake, submitChildIntake } from './child-intake.js';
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
import { staffWorkflowEnvironment } from '../staff/local-admin.js';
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
const pendingStatuses = ['PENDING_REVIEW', 'IDENTITY_REVIEW'];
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
  relationshipType: z.enum(['mother', 'father', 'legalGuardian']),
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
  status: row.status === 'IDENTITY_REVIEW' ? 'PENDING_REVIEW' : row.status,
  relationshipType: row.relationshipType,
  requestedScopes: row.requestedScopes ?? ['ADMINISTRATIVE_PROFILE'],
  approvedScopes: row.approvedScopes ?? [],
  requestedAt: row.requestedAt,
  reviewRequired: Boolean(profile && isAdult(profile.dateOfBirth, at)),
});
const ok = (res, data) => res.json({ ok: true, data });
const error = (res, status, code) =>
  sendError(res, status, code, 'Guardian access could not continue.');
export async function authorizePatientContext(
  principal,
  id,
  pilot,
  at,
  session = null,
) {
  const personal = await PatientProfile.findOne({
    _id: id,
    accountId: principal.userId,
  })
    .select(profileFields)
    .session(session)
    .lean();
  if (personal && ownsProfile(principal, personal))
    return { ...projectProfile(personal), kind: 'own' };
  if (!pilot) return null;
  const row = await GuardianRelationship.findOne({
    guardianAccountId: principal.userId,
    dependentPatientProfileId: id,
    status: 'APPROVED',
    reviewMode: 'simulation',
    approvedScopes: { $in: ['ADMINISTRATIVE_PROFILE', 'REQUEST_APPOINTMENT'] },
  })
    .session(session)
    .lean();
  if (!row) return null;
  const profile = await PatientProfile.findById(id)
    .select(profileFields)
    .session(session)
    .lean();
  if (
    ['ADMINISTRATIVE_PROFILE', 'REQUEST_APPOINTMENT'].some((scope) =>
      guardianAllows(principal, row, profile, scope, pilot, at),
    )
  )
    return {
      ...projectProfile(profile),
      kind: 'dependent',
      approvedScopes: row.approvedScopes,
    };
  return null;
}

export function mountGuardianRoutes(
  router,
  { env, limits, authenticated, clock, managementProof },
) {
  const pilot =
    env.GUARDIAN_REVIEW_ENABLED === 'true' && staffWorkflowEnvironment(env);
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
      metadata: { role: req.principal.role },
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

  router.get(
    '/patient/profiles',
    ...patient,
    validateRequest('query', empty),
    async (req, res) => {
      const id = req.principal.userId;
      const personal = await owned(id);
      return ok(
        res,
        personal ? [{ ...projectProfile(personal), kind: 'own' }] : [],
      );
    },
  );

  router.all(
    [
      '/patient/profiles/:id',
      '/patient/profiles/:id/select',
      '/patient/guardian-relationships',
      '/patient/records/family-updates',
    ],
    ...patient,
    (_req, res) => error(res, 404, 'NOT_FOUND'),
  );

  router.get(
    '/patient/child-appointments',
    ...guardian,
    validateRequest('query', empty),
    async (req, res) => {
      const guardianAccountId = req.principal.userId;
      const at = now();
      const appointmentScopes = ['REQUEST_APPOINTMENT', 'VIEW_APPOINTMENTS'];
      const [rows, bookingRelationships, requestAvailable] = await Promise.all([
        GuardianRelationship.find({
          guardianAccountId,
          intakeReceipt: { $ne: true },
        })
          .sort({ requestedAt: -1, _id: -1 })
          .limit(100)
          .lean(),
        pilot
          ? GuardianRelationship.find({
              guardianAccountId,
              status: 'APPROVED',
              reviewMode: 'simulation',
              identityReviewRequired: { $ne: true },
              approvedScopes: { $in: appointmentScopes },
            })
              .sort({ requestedAt: -1, _id: -1 })
              .limit(100)
              .lean()
          : [],
        pilot && eligible(guardianAccountId),
      ]);
      const profiles = await PatientProfile.find({
        _id: {
          $in: [
            ...rows.filter(
              (row) => row.status === 'APPROVED' && !row.identityReviewRequired,
            ),
            ...bookingRelationships,
          ].map((row) => row.dependentPatientProfileId),
        },
      })
        .select(profileFields)
        .lean();
      const indexed = new Map(
        profiles.map((profile) => [String(profile._id), profile]),
      );
      return ok(res, {
        requestAvailable,
        profiles: bookingRelationships.flatMap((row) => {
          const profile = indexed.get(String(row.dependentPatientProfileId));
          const approvedScopes = appointmentScopes.filter((scope) =>
            guardianAllows(req.principal, row, profile, scope, pilot, at),
          );
          return approvedScopes.length
            ? [
                {
                  ...projectProfile(profile),
                  kind: 'dependent',
                  approvedScopes,
                },
              ]
            : [];
        }),
        rows: rows.map((row) => {
          const profile = indexed.get(String(row.dependentPatientProfileId));
          return {
            ...publicRelation(
              row,
              row.status === 'APPROVED' && !row.identityReviewRequired
                ? profile
                : null,
              at,
            ),
            ...(guardianAllows(
              req.principal,
              row,
              profile,
              'ADMINISTRATIVE_PROFILE',
              pilot,
              at,
            ) && { profile: projectProfile(profile) }),
          };
        }),
      });
    },
  );
  router.post(
    '/patient/child-appointments',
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
        submissionId,
      } = res.locals.validated.body;
      if (
        dateOfBirth <= '0000-12-31' ||
        dateOfBirth > manilaDate(now()) ||
        isAdult(dateOfBirth, now())
      )
        return error(res, 400, 'DEPENDENT_AGE_INVALID');
      const db = mongoose.connection.db;
      await prepareChildIntake(db);
      await mongoose.connection.transaction(async (session) => {
        const { relationship, created } = await submitChildIntake(
          db,
          {
            child: { firstName, lastName, dateOfBirth },
            guardianAccountId: id,
            relationshipType,
            requestedScopes: [
              'REQUEST_APPOINTMENT',
              'VIEW_APPOINTMENTS',
              'REMINDER_PREFERENCES',
            ],
            submissionId,
            requestId: req.requestId,
            now: now(),
          },
          session,
        );
        if (created)
          await record(
            req,
            'GUARDIAN_REQUESTED',
            'SUCCESS',
            relationship.id,
            session,
          );
      });
      return res
        .status(202)
        .json({ ok: true, data: { status: 'PENDING_REVIEW' } });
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
      identityReviewRequired: Boolean(row.identityReviewRequired),
      dependentName: row.submittedChild
        ? [row.submittedChild.firstName, row.submittedChild.lastName].join(' ')
        : profile
          ? projectProfile(profile).displayName
          : null,
      dependentBirthDate:
        row.submittedChild?.dateOfBirth ?? profile?.dateOfBirth,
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
        intakeReceipt: { $ne: true },
        ...(status && {
          status:
            status === 'PENDING_REVIEW' ? { $in: pendingStatuses } : status,
        }),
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
          {
            $match: {
              status: { $in: pendingStatuses },
              intakeReceipt: { $ne: true },
            },
          },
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
      return row &&
        !row.intakeReceipt &&
        (await syntheticGuardian(row.guardianAccountId))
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
        const from = {
          revoke: 'APPROVED',
          approve: 'PENDING_REVIEW',
          reject: { $in: pendingStatuses },
        }[action];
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
              if (row.identityReviewRequired) return null;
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
