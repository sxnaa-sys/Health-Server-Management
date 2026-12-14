import { createHash } from 'node:crypto';
import { z } from 'zod';
import { deliveryRequest, deliveryResult } from './provider-contract.js';
import { checked, identity } from './rules.js';
import { renderAppointmentMessage, validatedMessage } from './templates.js';

const fixtures = Object.freeze({
  en: 'SIMULATED SMS • Synthetic appointment fixture only.',
  fil: 'SIMULATED SMS • Halimbawang appointment lamang — para sa pagsubok.',
});
export const scenarios = [
  'success',
  'temporary-once',
  'temporary-twice',
  'temporary',
  'permanent',
  'timeout',
  'unknown',
];
export const scenarioInput = z.enum(scenarios).default('success');
const requestSchema = deliveryRequest.extend({ attemptId: identity });

export function simulationMessage(language, limit) {
  return validatedMessage(
    Object.hasOwn(fixtures, language) ? fixtures[language] : undefined,
    limit,
  );
}

// Pure local simulator. A logical execution exists only when its result is
// durably recorded on the attempt by the guarded delivery transaction.
export function prepareSimulation(input, scenario, policy, event) {
  const data = checked(requestSchema, input);
  const selected = checked(scenarioInput, scenario);
  const message =
    event === undefined
      ? simulationMessage(data.message.language, policy.messageLimit)
      : renderAppointmentMessage(
          { ...event, ...data.message },
          policy.messageLimit,
        );
  const reference = 'sim_00000000' + data.attemptId;
  const temporary =
    selected === 'temporary' ||
    (selected === 'temporary-once' && data.attempt === 1) ||
    (selected === 'temporary-twice' && data.attempt <= 2);
  const failureCode = temporary
    ? 'SIMULATION_TEMPORARY'
    : selected === 'permanent'
      ? 'SIMULATION_PERMANENT'
      : selected === 'timeout'
        ? 'SIMULATION_TIMEOUT'
        : selected === 'unknown'
          ? 'OUTCOME_UNKNOWN'
          : undefined;
  const outcome =
    failureCode === 'OUTCOME_UNKNOWN'
      ? 'UNKNOWN'
      : failureCode
        ? 'FAILED'
        : 'SIMULATED';
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        data.reference,
        data.attemptId,
        data.attempt,
        data.mode,
        data.destination,
        data.message,
        message,
        selected,
      ]),
    )
    .digest('hex');
  return {
    digest,
    reference,
    message,
    deliver: () =>
      checked(deliveryResult, {
        mode: data.mode,
        outcome,
        ...(failureCode ? { failureCode } : { providerReference: reference }),
      }),
  };
}
