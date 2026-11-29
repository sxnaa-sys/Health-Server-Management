import { createHmac, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { User, AuditLog } from '../models.js';
import { createAuditWriter } from '../audit.js';
import { hashPassword } from '../password.js';
import {
  email,
  mobile,
  newPassword,
  staffUsername,
  loginPassword,
} from '../validation.js';

const invitationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const invitationInput = z.strictObject({
  username: staffUsername,
  currentPassword: loginPassword.optional(),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).optional(),
  suffix: z.string().trim().max(24).optional(),
  email: email.optional(),
  mobileNumber: mobile.optional(),
});
export const invitationAcceptance = z.strictObject({
  token: z.string().max(128),
  password: z.string().max(2048),
});
const invitationId = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const invitationRevocation = z.strictObject({
  id: invitationId,
  currentPassword: loginPassword.optional(),
});

class Unavailable extends Error {}

export function createInvitations({ env, clock, audit }) {
  const collection = () =>
    mongoose.connection.db.collection('staff_invitations');
  const digest = (value) =>
    createHmac('sha256', env.STAFF_INVITATION_KEY)
      .update(JSON.stringify(['doctor-invitation', value]))
      .digest('base64url');
  const date = () => new Date(clock());
  async function tokenState(value, options) {
    const row = await collection().findOne(
      { $or: [{ digest: value }, { acceptedDigest: value }] },
      { ...options, projection: { _id: 1, status: 1, expiresAt: 1 } },
    );
    if (!row || row.status === 'REVOKED') return { code: 'INVITATION_INVALID' };
    if (row.status === 'ACCEPTED') return { code: 'INVITATION_USED' };
    if (row.status === 'EXPIRED' || row.expiresAt <= date())
      return { code: 'INVITATION_EXPIRED' };
    return { row };
  }

  return {
    async issue(req, input) {
      const secret = randomBytes(32).toString('base64url');
      const id = randomBytes(32).toString('base64url');
      const expiresAt = new Date(
        clock() + env.STAFF_INVITATION_HOURS * 3_600_000,
      );
      await mongoose.connection.transaction(async (session) => {
        const duplicate = await User.exists({
          $or: [
            { username: input.username },
            ...(input.email ? [{ emailNormalized: input.email }] : []),
            ...(input.mobileNumber
              ? [{ mobileNumber: input.mobileNumber }]
              : []),
          ],
        }).session(session);
        if (duplicate) throw new Unavailable();
        await collection().updateMany(
          {
            'input.username': input.username,
            status: 'INVITED',
            expiresAt: { $lte: date() },
          },
          { $set: { status: 'EXPIRED' } },
          { session },
        );
        await collection().insertOne(
          {
            _id: id,
            digest: digest(secret),
            status: 'INVITED',
            input,
            expiresAt,
            createdAt: date(),
            createdBy: req.principal.userId,
          },
          { session },
        );
        await createAuditWriter({
          append: (event) => AuditLog.create([event], { session }),
        })({
          eventType: 'DOCTOR_INVITATION',
          actorAccountId: req.principal.userId,
          requestId: req.requestId,
          outcome: 'SUCCESS',
        });
      });
      return {
        id,
        expiresAt,
        simulation: true,
        link: `${env.CLIENT_URL}/staff/setup#invite=${secret}`,
      };
    },
    async list() {
      return collection()
        .find(
          {},
          {
            projection: {
              status: 1,
              expiresAt: 1,
              'input.username': 1,
              'input.firstName': 1,
              'input.lastName': 1,
            },
          },
        )
        .sort({ createdAt: -1 })
        .limit(50)
        .toArray();
    },
    async revoke(req, id) {
      const match = await collection().updateOne(
        { _id: id, status: 'INVITED', expiresAt: { $gt: date() } },
        { $set: { status: 'REVOKED', revokedAt: date() } },
      );
      if (match.modifiedCount)
        await audit({
          eventType: 'DOCTOR_INVITATION_REVOKED',
          actorAccountId: req.principal.userId,
          requestId: req.requestId,
          outcome: 'SUCCESS',
        });
      return match.modifiedCount === 1;
    },
    async accept(req, { token, password }) {
      if (!invitationToken.safeParse(token).success)
        return { code: 'INVITATION_INVALID' };
      const value = digest(token);
      const check = await tokenState(value);
      if (check.code) return check;
      if (!newPassword.safeParse(password).success)
        return { code: 'INVITATION_PASSWORD_INVALID' };
      const filter = { digest: value, status: 'INVITED' };
      const passwordHash = await hashPassword(password);
      try {
        return await mongoose.connection.transaction(async (session) => {
          const invitation = await collection().findOneAndUpdate(
            { ...filter, _id: check.row._id, expiresAt: { $gt: date() } },
            {
              $set: {
                status: 'ACCEPTED',
                acceptedAt: date(),
                acceptedDigest: value,
              },
              $unset: { digest: 1 },
            },
            { session },
          );
          if (!invitation) {
            const failed = await tokenState(value, { session });
            return { code: failed.code ?? 'INVITATION_INVALID' };
          }
          const [account] = await User.create(
            [
              {
                ...invitation.input,
                role: 'DOCTOR',
                status: 'PENDING_SETUP',
                staffSetupProvenance: 'simulation',
                passwordHash,
              },
            ],
            { session },
          );
          await createAuditWriter({
            append: (event) => AuditLog.create([event], { session }),
          })({
            eventType: 'DOCTOR_INVITATION_ACCEPTED',
            actorAccountId: account.id,
            requestId: req.requestId,
            outcome: 'SUCCESS',
          });
          return { _id: account._id, securityVersion: account.securityVersion };
        });
      } catch (error) {
        if (error?.code === 11000) return { code: 'INVITATION_INVALID' };
        throw error;
      }
    },
  };
}

export const invitationConflict = (error) =>
  error instanceof Unavailable || error?.code === 11000;
