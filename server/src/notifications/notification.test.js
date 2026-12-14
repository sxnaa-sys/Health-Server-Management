import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { formatCatalogId } from '../catalog/validation.js';
import {
  Notification,
  NotificationAttempt,
  NotificationPermission,
} from './models.js';
import {
  deliveryRequest,
  deliveryResult,
  notificationMode,
} from './provider-contract.js';
import {
  canTransition,
  createInput,
  finishInput,
  reminderIdentity,
  templates,
} from './rules.js';

const id = () => new mongoose.Types.ObjectId();
const now = new Date('2030-05-01T00:00:00Z');
const valid = () => ({
  reference: 'MH-N-000001',
  appointmentId: id(),
  appointmentReference: 'MH-A-000001',
  patientId: id(),
  recipientId: id(),
  recipientKind: 'PATIENT',
  sourceKind: 'APPOINTMENT_EVENT',
  sourceId: '0123456789abcdef01234567',
  appointmentVersion: 2,
  type: 'APPOINTMENT_CONFIRMED',
  channel: 'SMS',
  language: 'en',
  template: templates.APPOINTMENT_CONFIRMED,
  timing: { start: now, end: new Date(+now + 1_800_000) },
  contactBinding: '1'.repeat(64),
  digest: '2'.repeat(64),
  status: 'PENDING',
  createdAt: now,
  updatedAt: now,
});
const attempt = () => ({
  notificationId: id(),
  ownerId: id(),
  claimId: randomUUID(),
  number: 1,
  mode: 'simulation',
  startedAt: now,
  status: 'PROCESSING',
});
describe('notification foundation records', () => {
  it('uses the existing immutable reference format and private projection', async () => {
    expect(formatCatalogId('MH-N', 1)).toBe('MH-N-000001');
    const record = new Notification(valid());
    await expect(record.validate()).resolves.toBeUndefined();
    expect(Notification.schema.path('reference').options.immutable).toBe(true);
    expect(record.timing.start.toISOString()).toBe('2030-05-01T00:00:00.000Z');
    expect(record.toJSON()).not.toHaveProperty('contactBinding');
    expect(record.toJSON()).not.toHaveProperty('digest');
  });

  it('requires compatible source, template, channel, language and relationship', async () => {
    for (const fields of [
      { reference: 'MH-A-000001' },
      { language: 'es' },
      { channel: 'EMAIL' },
      { type: 'OTP' },
      { template: templates.APPOINTMENT_CANCELLED },
      { recipientKind: 'GUARDIAN' },
      { sourceKind: 'REMINDER_OCCURRENCE' },
      { timing: { start: now, end: now } },
      { timing: undefined },
      { status: 'FAILED' },
      { updatedAt: new Date(+now - 1) },
    ])
      await expect(
        new Notification({ ...valid(), ...fields }).validate(),
      ).rejects.toThrow();
    expect(
      () => new Notification({ ...valid(), messageBody: 'Synthetic' }),
    ).toThrow();
  });

  it('reserves predictable reminder identity without defining a schedule', async () => {
    const reminder = {
      kind: 'REMINDER_OCCURRENCE',
      id: randomUUID(),
      appointmentVersion: 2,
    };
    expect(reminderIdentity.safeParse(reminder).success).toBe(true);
    expect(
      reminderIdentity.safeParse({ ...reminder, runAt: now }).success,
    ).toBe(false);
    const row = new Notification({
      ...valid(),
      sourceKind: reminder.kind,
      sourceId: reminder.id,
      type: 'APPOINTMENT_REMINDER',
      template: templates.APPOINTMENT_REMINDER,
    });
    await expect(row.validate()).resolves.toBeUndefined();
  });

  it('keeps unknown consent separate from permission fixtures', async () => {
    const row = new NotificationPermission({
      patientId: id(),
      recipientId: id(),
      channel: 'SMS',
      type: 'APPOINTMENT_CONFIRMED',
      recordedAt: now,
      provenance: 'SYNTHETIC_FIXTURE',
    });
    await expect(row.validate()).rejects.toThrow();
    row.decision = 'WITHDRAWN';
    await expect(row.validate()).resolves.toBeUndefined();
  });

  it('limits attempt states, credential-free provider references and timestamps', async () => {
    const row = new NotificationAttempt(attempt());
    await expect(row.validate()).resolves.toBeUndefined();
    for (const fields of [
      { mode: 'twilio' },
      { number: 0 },
      { status: 'DELIVERED', finishedAt: now },
      {
        status: 'SIMULATED',
        finishedAt: now,
        providerReference: 'raw-contact',
      },
      { status: 'FAILED', finishedAt: now },
      {
        status: 'FAILED',
        finishedAt: new Date(+now - 1),
        outcomeCode: 'SIMULATION_FAILURE',
      },
    ])
      await expect(
        new NotificationAttempt({ ...attempt(), ...fields }).validate(),
      ).rejects.toThrow();
    expect(
      () => new NotificationAttempt({ ...attempt(), providerResponse: {} }),
    ).toThrow();
  });
});

describe('notification contracts', () => {
  it('normalizes internal IDs and keeps payload and actor fields server-owned', () => {
    const reference = 'ABCDEF0123456789ABCDEF01';
    const input = {
      appointmentId: 'MH-A-000001',
      patientId: reference,
      recipientId: reference,
      sourceEventId: reference,
      type: 'APPOINTMENT_CONFIRMED',
      channel: 'SMS',
      language: 'fil',
      template: templates.APPOINTMENT_CONFIRMED,
    };
    expect(createInput.parse(input).recipientId).toBe(reference.toLowerCase());
    for (const field of [
      'reference',
      'body',
      'state',
      'approved',
      'consent',
      'actor',
      'providerReference',
      'metadata',
    ])
      expect(createInput.safeParse({ ...input, [field]: true }).success).toBe(
        false,
      );
    expect(
      createInput.safeParse({ ...input, template: 'x'.repeat(4096) }).success,
    ).toBe(false);
  });

  it('requires ownership for safe processing interruption and reserves live states', () => {
    expect(canTransition('PENDING', 'PROCESSING')).toBe(true);
    expect(canTransition('PROCESSING', 'SIMULATED')).toBe(true);
    expect(canTransition('PROCESSING', 'CANCELLED')).toBe(false);
    expect(
      canTransition('PROCESSING', 'CANCELLED', { interruptible: true }),
    ).toBe(true);
    expect(canTransition('constructor', 'DELIVERED')).toBe(false);
    expect(
      canTransition('PROCESSING', 'SUPPRESSED', { interruptible: true }),
    ).toBe(true);
    for (const pair of [
      ['PROCESSING', 'DELIVERED'],
      ['PROCESSING', 'PROVIDER_ACCEPTED'],
      ['SIMULATED', 'DELIVERED'],
      ['FAILED', 'PENDING'],
    ])
      expect(canTransition(...pair)).toBe(false);
    expect(
      finishInput.safeParse({
        reference: 'MH-N-000001',
        version: 1,
        claimId: randomUUID(),
        outcome: 'DELIVERED',
      }).success,
    ).toBe(false);
  });

  it('accepts only opaque synthetic destinations and results within the simulation contract', () => {
    const request = {
      reference: 'MH-N-000001',
      claimId: randomUUID(),
      attempt: 1,
      mode: 'simulation',
      destination: { kind: 'synthetic', token: 'fixture_' + 'a'.repeat(32) },
      message: { template: templates.APPOINTMENT_REMINDER, language: 'en' },
    };
    expect(deliveryRequest.safeParse(request).success).toBe(true);
    expect(
      deliveryRequest.safeParse({
        ...request,
        destination: { kind: 'synthetic', token: '+639000000000' },
      }).success,
    ).toBe(false);
    expect(
      deliveryRequest.safeParse({
        ...request,
        message: { ...request.message, body: 'Synthetic' },
      }).success,
    ).toBe(false);
    expect(
      deliveryResult.safeParse({
        mode: 'simulation',
        outcome: 'UNKNOWN',
        failureCode: 'OUTCOME_UNKNOWN',
      }).success,
    ).toBe(true);
    expect(
      deliveryResult.safeParse({ mode: 'twilio', outcome: 'DELIVERED' })
        .success,
    ).toBe(false);
  });

  it('fails closed for live enabling or unsupported provider configuration', () => {
    expect(notificationMode({})).toBe('disabled');
    expect(notificationMode({ NOTIFICATION_SMS_MODE: 'simulation' })).toBe(
      'simulation',
    );
    expect(notificationMode({ NOTIFICATION_SMS_MODE: 'twilio' })).toBe(
      'unavailable',
    );
    expect(
      notificationMode({
        NOTIFICATION_SMS_MODE: 'simulation',
        NOTIFICATION_LIVE_SMS_ENABLED: 'true',
      }),
    ).toBe('unavailable');
  });
});
