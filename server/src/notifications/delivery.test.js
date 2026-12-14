import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deliveryPolicy, retryAt } from './delivery-policy.js';
import { canTransition, templates } from './rules.js';
import { prepareSimulation, simulationMessage } from './simulator.js';

const env = { NOTIFICATION_SMS_MODE: 'simulation' };
const policy = deliveryPolicy(env);
const request = {
  reference: 'MH-N-000001',
  attemptId: '0123456789abcdef01234567',
  claimId: randomUUID(),
  attempt: 1,
  mode: 'simulation',
  destination: { kind: 'synthetic', token: 'fixture_' + 'a'.repeat(32) },
  message: { template: templates.APPOINTMENT_CONFIRMED, language: 'en' },
};
describe('delivery simulation policy', () => {
  it('uses bounded technical defaults and rejects invalid live or numeric configuration', () => {
    expect(policy).toEqual({
      maxAttempts: 3,
      retrySeconds: [60, 300],
      leaseSeconds: 60,
      batchSize: 25,
      messageLimit: 480,
    });
    for (const overrides of [
      { NOTIFICATION_MAX_ATTEMPTS: '4' },
      { NOTIFICATION_RETRY_DELAY_FIRST_SECONDS: '-1' },
      { NOTIFICATION_PROCESSING_LEASE_SECONDS: 'Infinity' },
      { NOTIFICATION_PROCESSING_BATCH_SIZE: '26' },
      { NOTIFICATION_SIMULATED_MESSAGE_MAX_LENGTH: '481' },
      { NOTIFICATION_LIVE_SMS_ENABLED: 'true' },
      { NOTIFICATION_SMS_MODE: 'twilio' },
    ])
      expect(() => deliveryPolicy({ ...env, ...overrides })).toThrow(
        'Notification operation unavailable',
      );
  });
  it('calculates retries from the authoritative failure timestamp and excludes ambiguous outcomes', () => {
    const at = new Date('2030-04-25T00:00:00Z');
    const failed = { outcome: 'FAILED', failureCode: 'SIMULATION_TEMPORARY' };
    expect(retryAt(policy, 1, failed, at)).toEqual(new Date(+at + 60_000));
    expect(retryAt(policy, 2, failed, at)).toEqual(new Date(+at + 300_000));
    expect(retryAt(policy, 3, failed, at)).toBeUndefined();
    expect(
      retryAt(
        policy,
        1,
        { outcome: 'UNKNOWN', failureCode: 'OUTCOME_UNKNOWN' },
        at,
      ),
    ).toBeUndefined();
    expect(canTransition('FAILED', 'PROCESSING')).toBe(false);
    expect(canTransition('FAILED', 'PROCESSING', { retryable: true })).toBe(
      true,
    );
  });
  it('uses preapproved Unicode fixtures and rejects uncontrolled content and destinations', () => {
    const fil = simulationMessage('fil', 480);
    expect(fil).toContain('—');
    expect(simulationMessage('fil', Array.from(fil).length)).toBe(fil);
    expect(() =>
      simulationMessage('fil', Array.from(fil).length - 1),
    ).toThrow();
    expect(() => simulationMessage('es', 480)).toThrow();
    expect(() =>
      prepareSimulation(
        { ...request, message: { ...request.message, body: 'test\n' } },
        'success',
        policy,
      ),
    ).toThrow();
    expect(() =>
      prepareSimulation(
        {
          ...request,
          destination: { kind: 'synthetic', token: '+639000000000' },
        },
        'success',
        policy,
      ),
    ).toThrow();
  });
  it('produces deterministic outcomes and binds replay to stable attempt input across owner changes', () => {
    const accepted = prepareSimulation(request, 'success', policy);
    expect(accepted.deliver()).toEqual({
      mode: 'simulation',
      outcome: 'SIMULATED',
      providerReference: 'sim_00000000' + request.attemptId,
    });
    expect(
      prepareSimulation(
        { ...request, claimId: randomUUID() },
        'success',
        policy,
      ).digest,
    ).toBe(accepted.digest);
    expect(prepareSimulation(request, 'permanent', policy).digest).not.toBe(
      accepted.digest,
    );
    for (const [scenario, outcome, failureCode] of [
      ['temporary-once', 'FAILED', 'SIMULATION_TEMPORARY'],
      ['permanent', 'FAILED', 'SIMULATION_PERMANENT'],
      ['timeout', 'FAILED', 'SIMULATION_TIMEOUT'],
      ['unknown', 'UNKNOWN', 'OUTCOME_UNKNOWN'],
    ])
      expect(
        prepareSimulation(request, scenario, policy).deliver(),
      ).toMatchObject({ outcome, failureCode });
    expect(
      prepareSimulation(
        { ...request, attempt: 2 },
        'temporary-once',
        policy,
      ).deliver().outcome,
    ).toBe('SIMULATED');
    expect(
      prepareSimulation(
        { ...request, attempt: 2 },
        'temporary-twice',
        policy,
      ).deliver().failureCode,
    ).toBe('SIMULATION_TEMPORARY');
  });
});
