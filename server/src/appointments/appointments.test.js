import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { formatCatalogId } from '../catalog/validation.js';
import { Appointment } from './models.js';
import {
  acceptsWholeInterval,
  actions,
  decisions,
  digest,
  future,
  interval,
  overlaps,
  reserved,
  states,
  submission,
  validStoredInterval,
} from './rules.js';

const day = '2030-05-01';
const objectId = '52c4ecb57cd7550ae13a578a';
const at = (startMinute, duration = 30) =>
  interval({ date: day, startMinute }, duration);
const base = () => ({
  patientId: objectId,
  serviceId: objectId,
  requested: { date: day, startMinute: 540 },
  key: randomUUID(),
});
const create = (overrides = {}) =>
  new Appointment({
    ...base(),
    appointmentId: 'MH-A-000001',
    requesterId: objectId,
    requesterKind: 'PATIENT',
    timezone: 'Asia/Manila',
    requested: at(540),
    status: 'PENDING_APPROVAL',
    serviceSnapshot: {
      code: 'MH-S-000001',
      name: 'Synthetic service',
      duration: 30,
      version: 0,
    },
    digest: digest(base()),
    ...overrides,
  });

describe('appointment foundation', () => {
  it('uses a distinct padded sequence and rejects invalid counters', () => {
    expect(formatCatalogId('MH-A', 1)).toBe('MH-A-000001');
    expect(formatCatalogId('MH-A', 1000000)).toBe('MH-A-1000000');
    for (const sequence of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
      expect(() => formatCatalogId('MH-A', sequence)).toThrow();
  });

  it('defines the full lifecycle and only reserves confirmed and in-progress intervals', () => {
    expect(states).toEqual([
      'PENDING_APPROVAL',
      'CONFIRMED',
      'REJECTED',
      'CANCELLED',
      'IN_PROGRESS',
      'COMPLETED',
      'NO_SHOW',
    ]);
    expect(reserved).toEqual(['CONFIRMED', 'IN_PROGRESS']);
    expect(actions.approve).toMatchObject({
      from: ['PENDING_APPROVAL'],
      to: 'CONFIRMED',
      roles: ['ADMIN'],
    });
    expect(actions.begin).toMatchObject({
      from: ['CONFIRMED'],
      to: 'IN_PROGRESS',
      roles: ['DOCTOR'],
    });
    expect(actions.complete).toMatchObject({
      from: ['IN_PROGRESS'],
      to: 'COMPLETED',
      roles: ['DOCTOR'],
    });
    for (const state of ['REJECTED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'])
      expect(
        Object.values(actions).some(({ from }) => from.includes(state)),
      ).toBe(false);
    expect(
      decisions.reschedule.safeParse({
        version: 1,
        confirmed: true,
        doctorId: objectId,
        scheduled: { date: day, startMinute: 540 },
        reason: 'SCHEDULE_CHANGE',
        end: 900,
      }).success,
    ).toBe(false);
  });

  it('calculates Manila whole-minute intervals with exclusive midnight and fixed UTC dates', () => {
    expect(at(0)).toEqual({
      date: day,
      start: new Date('2030-04-30T16:00:00.000Z'),
      end: new Date('2030-04-30T16:30:00.000Z'),
    });
    expect(at(1439, 1).end.toISOString()).toBe('2030-05-01T16:00:00.000Z');
    expect(validStoredInterval(at(0, 1440), 1440)).toBe(true);
    for (const invalid of [0, -5, 0.5, 1441, '30'])
      expect(() => at(0, invalid)).toThrow(
        expect.objectContaining({
          code: 'INVALID_APPOINTMENT_TIME',
          status: 400,
        }),
      );
    expect(() => at(1439, 2)).toThrow();
    expect(() => at(1.5)).toThrow();
    expect(() =>
      interval({ date: '2030-02-29', startMinute: 0 }, 30),
    ).toThrow();
    expect(
      validStoredInterval(
        { ...at(0), start: new Date('2030-04-30T16:00:01Z') },
        30,
      ),
    ).toBe(false);
    expect(validStoredInterval({ ...at(0), date: '2030-04-30' }, 30)).toBe(
      false,
    );
  });

  it('accepts adjacent coverage and rejects overlap, gaps and elapsed starts', () => {
    expect(overlaps(at(0), at(30))).toBe(false);
    expect(overlaps(at(0), at(29))).toBe(true);
    const range = at(45);
    expect(
      acceptsWholeInterval(
        [
          { start: 40, end: 60 },
          { start: 60, end: 90 },
        ],
        range,
        30,
      ),
    ).toBe(true);
    expect(
      acceptsWholeInterval(
        [
          { start: 40, end: 60 },
          { start: 61, end: 90 },
        ],
        range,
        30,
      ),
    ).toBe(false);
    expect(() => future(range, range.start)).toThrow(
      expect.objectContaining({
        code: 'APPOINTMENT_TIME_ELAPSED',
        status: 409,
      }),
    );
    expect(() => future(range, new Date(+range.start - 1))).not.toThrow();
  });

  it('compares normalized submissions and rejects client-supplied ownership or lifecycle fields', () => {
    const input = base();
    const first = submission.parse({ ...input, reason: '  Cafe\u0301  ' });
    const equivalent = submission.parse({
      ...input,
      serviceId: objectId.toUpperCase(),
      reason: 'Café',
    });
    expect(digest(first)).toBe(digest(equivalent));
    expect(digest(first)).not.toBe(digest({ ...first, reason: 'Different' }));
    expect(digest(first)).not.toBe(
      digest({ ...first, preferredDoctorId: objectId }),
    );
    for (const extra of [
      { status: 'CONFIRMED' },
      { requesterId: objectId },
      { duration: 30 },
      { reason: '<script>' },
      { reason: { text: 'Structured' } },
    ])
      expect(submission.safeParse({ ...input, ...extra }).success).toBe(false);
  });

  it('validates persisted duration, reservation assignment, reason, and requester invariants', async () => {
    await expect(create().validate()).resolves.toBeUndefined();
    await expect(
      create({ requested: at(540, 20) }).validate(),
    ).rejects.toMatchObject({ errors: { requested: expect.anything() } });
    await expect(
      create({
        status: 'CONFIRMED',
        doctorId: new mongoose.Types.ObjectId(),
      }).validate(),
    ).rejects.toMatchObject({
      errors: {
        scheduled: expect.anything(),
        decision: expect.anything(),
      },
    });
    await expect(
      create({ requesterKind: 'GUARDIAN' }).validate(),
    ).rejects.toMatchObject({ errors: { guardianId: expect.anything() } });
    await expect(
      create({ reason: '<script>' }).validate(),
    ).rejects.toMatchObject({ errors: { reason: expect.anything() } });
  });
});
