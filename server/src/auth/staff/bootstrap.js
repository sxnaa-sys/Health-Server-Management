import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { createAuditWriter } from '../audit.js';
import { AuditLog, User } from '../models.js';
import { hashPassword } from '../password.js';
import {
  adminUsername,
  localAdminPassword,
  newPassword,
} from '../validation.js';

const administratorInput = (password) =>
  z
    .strictObject({
      username: adminUsername,
      password,
      confirmation: z.string(),
    })
    .refine(({ password, confirmation }) => password === confirmation, {
      path: ['confirmation'],
    });

export const bootstrapInput = administratorInput(newPassword);
export const localBootstrapInput = administratorInput(localAdminPassword);

export class BootstrapUnavailable extends Error {}

function audit(session) {
  return createAuditWriter({
    append: (event) => AuditLog.create([event], { session }),
  });
}

export async function provisionFirstAdministrator(
  input,
  { localOnly = false, connection = mongoose.connection } = {},
) {
  const { username, password } = (
    localOnly ? localBootstrapInput : bootstrapInput
  ).parse(input);
  const passwordHash = await hashPassword(password, { localAdmin: localOnly });
  const guard = connection.db.collection('staff_bootstrap');
  const requestId = randomUUID();
  return connection.transaction(async (session) => {
    await guard.insertOne({ _id: 'first-administrator' }, { session });
    if (await User.exists({ role: 'ADMIN' }).session(session))
      throw new BootstrapUnavailable();
    const [account] = await User.create(
      [
        {
          role: 'ADMIN',
          username,
          adminLocalOnly: localOnly,
          status: localOnly ? 'ACTIVE' : 'PENDING_SETUP',
          ...(localOnly && { activatedAt: new Date() }),
          passwordHash,
        },
      ],
      { session },
    );
    await audit(session)({
      eventType: 'ADMIN_PROVISIONED',
      targetReference: account.id,
      outcome: 'SUCCESS',
      requestId,
      metadata: { role: 'ADMIN' },
    });
  });
}

export async function recoverAdministratorPassword(
  input,
  { allowLocalPassword = false, connection = mongoose.connection } = {},
) {
  const { username, password } = (
    allowLocalPassword ? localBootstrapInput : bootstrapInput
  ).parse(input);
  const filter = {
    username,
    role: 'ADMIN',
    status: { $in: ['ACTIVE', 'PENDING_SETUP'] },
  };
  const current = await User.findOne(filter).select('+adminLocalOnly').lean();
  if (!current) throw new BootstrapUnavailable();
  const localAdmin = allowLocalPassword && current.adminLocalOnly === true;
  const passwordHash = await hashPassword(password, { localAdmin });
  const requestId = randomUUID();
  return connection.transaction(async (session) => {
    const account = await User.findOneAndUpdate(
      {
        ...filter,
        _id: current._id,
        ...(localAdmin && { adminLocalOnly: true }),
      },
      {
        $set: { passwordHash, passwordChangedAt: new Date() },
        $inc: { securityVersion: 1 },
        $unset: { staffChallengeNonce: 1, staffPendingMfa: 1 },
      },
      { session },
    ).select('_id');
    if (!account) throw new BootstrapUnavailable();
    await audit(session)({
      eventType: 'PASSWORD_RESET',
      targetReference: account.id,
      outcome: 'SUCCESS',
      requestId,
      metadata: { role: 'ADMIN' },
    });
  });
}
