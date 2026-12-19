import mongoose from 'mongoose';
import { z } from 'zod';
import { createAuditWriter } from '../audit.js';
import { AuditLog, DoctorProfile, User } from '../models.js';
import { accountStatus, objectId, loginPassword } from '../validation.js';

export const accountListQuery = z.strictObject({
  after: objectId.optional(),
  status: accountStatus.optional(),
  role: z.enum(['ADMIN', 'DOCTOR', 'PATIENT']).optional(),
  search: z.string().trim().min(1).max(100).optional(),
});
export const lifecycleBody = z.strictObject({
  id: objectId,
  reason: z.enum(['ACCESS_REVIEW', 'EMPLOYMENT_CHANGE', 'SECURITY_REVIEW']),
  confirmed: z.literal(true),
  currentPassword: loginPassword.optional(),
});
export async function listStaff({ after, status, role, search }) {
  const escaped = search?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return User.find({
    ...(role && { role }),
    ...(status && { status }),
    ...(after && { _id: { $gt: after } }),
    ...(escaped && {
      $or: [
        { firstName: { $regex: '^' + escaped, $options: 'i' } },
        { lastName: { $regex: '^' + escaped, $options: 'i' } },
        { emailNormalized: search.toLowerCase() },
        { username: search.toLowerCase() },
      ],
    }),
  })
    .sort({ _id: 1 })
    .limit(25)
    .select('role status username firstName lastName')
    .lean();
}

export async function changeDoctorStatus(req, { id, reason }, target, clock) {
  return mongoose.connection.transaction(async (session) => {
    const result = await User.updateOne(
      {
        _id: id,
        role: 'DOCTOR',
        staffSetupProvenance: 'simulation',
        status: target === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED',
        mfaEnabled: true,
        activatedAt: { $type: 'date' },
      },
      {
        $set: {
          status: target,
          ...(target === 'SUSPENDED' && {
            suspendedAt: new Date(clock()),
            suspendedBy: req.principal.userId,
            suspensionReason: reason,
          }),
        },
        $inc: { securityVersion: 1 },
        $unset: {
          staffChallengeNonce: 1,
          staffPendingMfa: 1,
          ...(target === 'ACTIVE' && {
            suspendedAt: 1,
            suspendedBy: 1,
            suspensionReason: 1,
          }),
        },
      },
      { session },
    );
    if (!result.modifiedCount) return false;
    if (target === 'SUSPENDED') {
      // Serialize suspension with publication approval on the profile.
      const profile = await DoctorProfile.findOneAndUpdate(
        { accountId: id },
        { $set: { published: false }, $inc: { __v: 1 } },
        { session, timestamps: false },
      ).select('published');
      if (profile?.published)
        await AuditLog.create(
          [
            {
              actorAccountId: req.principal.userId,
              metadata: { role: req.principal.role },
              targetReference: profile._id,
              resourceType: 'DOCTOR_PROFILE',
              eventType: 'CATALOG_PUBLICATION_CHANGED',
              reasonCode: reason,
              requestId: req.requestId,
              occurredAt: new Date(clock()),
              outcome: 'SUCCESS',
            },
          ],
          { session },
        );
    }
    await createAuditWriter({
      append: (event) => AuditLog.create([event], { session }),
      clock,
    })({
      actorAccountId: req.principal.userId,
      targetReference: id,
      eventType:
        target === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_REACTIVATED',
      reasonCode: reason,
      requestId: req.requestId,
      outcome: 'SUCCESS',
    });
    return true;
  });
}

export const listStaffAudit = () =>
  AuditLog.find({
    eventType: {
      $in: [
        'ADMIN_PROVISIONED',
        'DOCTOR_INVITATION',
        'DOCTOR_INVITATIONS_VIEWED',
        'DOCTOR_INVITATION_LINK_REGENERATED',
        'DOCTOR_INVITATION_REVOKED',
        'DOCTOR_INVITATION_ACCEPTED',
        'ACCOUNT_SUSPENDED',
        'ACCOUNT_REACTIVATED',
        'MFA_ENROLLED',
        'MFA_VERIFIED',
        'MFA_RECOVERY_REGENERATED',
      ],
    },
  })
    .sort({ occurredAt: -1 })
    .limit(50)
    .select('eventType occurredAt outcome requestId reasonCode -_id')
    .lean();

export const countActiveDoctors = () =>
  User.countDocuments({ role: 'DOCTOR', status: 'ACTIVE' });
