import { z } from 'zod';

const timestamp = z.number().int().nonnegative();
export const authResponse = z.object({
  authenticationState: z.literal('AUTHENTICATED'),
  user: z.object({
    id: z.string().regex(/^[a-f0-9]{24}$/i),
    role: z.enum(['PATIENT', 'ADMIN', 'DOCTOR']),
    displayName: z.string(),
    maskedMobile: z.string().nullable(),
    emailVerified: z.boolean(),
    localPasswordOnly: z.literal(true).optional(),
  }),
  recoveryCodes: z.array(z.string()).optional(),
  session: z.object({
    idleExpiresAt: timestamp,
    absoluteExpiresAt: timestamp,
    serverTime: timestamp,
  }),
});
export class AuthError extends Error {
  constructor(code, status, retryAfter) {
    super(code);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
async function call(path, { body, token, signal, method = 'POST' } = {}) {
  let response;
  let result;
  try {
    response = await fetch('/api/auth' + path, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(15000)])
        : AbortSignal.timeout(15000),
      headers: {
        Accept: 'application/json',
        ...(body && {
          'Content-Type': 'application/json',
          'X-CSRF-Token': token,
        }),
      },
      ...(body && { method, body: JSON.stringify(body) }),
    });
    if ([202, 204].includes(response.status)) return undefined;
    result = await response.json();
  } catch {
    throw new AuthError('SERVICE_UNAVAILABLE');
  }
  if (!response.ok || result?.ok !== true)
    throw new AuthError(
      result?.error?.code ?? 'SERVICE_UNAVAILABLE',
      response.status,
      Number(response.headers.get('Retry-After')) || 0,
    );
  return result.data;
}
let currentRequest;
export function currentAccount() {
  currentRequest ??= call('/me')
    .then((data) => authResponse.parse(data))
    .finally(() => {
      currentRequest = undefined;
    });
  return currentRequest;
}
const staffChallenge = z.object({
  authenticationState: z.enum([
    'MFA_ENROLLMENT_REQUIRED',
    'MFA_VERIFICATION_REQUIRED',
  ]),
});

export const staffStatus = () => call('/mfa/status').then(staffChallenge.parse);
export async function startStaffEnrollment() {
  const { csrfToken } = await call('/csrf');
  return z
    .object({
      secret: z.string(),
      qrImage: z.string().startsWith('data:image/png;base64,'),
    })
    .parse(await call('/mfa/enrollment/start', { body: {}, token: csrfToken }));
}

export const listInvitations = () => call('/staff/invitations');
export async function invitationWrite(path, body) {
  const { csrfToken } = await call('/csrf');
  return call('/staff/invitations' + path, { body, token: csrfToken });
}

const doctorSetupComplete = z.object({
  authenticationState: z.literal('DOCTOR_SETUP_COMPLETE'),
  recoveryCodes: z.array(z.string()).length(10),
});

export async function authWrite(path, body = {}) {
  const { csrfToken } = await call('/csrf');
  const result = await call(path, { body, token: csrfToken });
  if (path === '/logout') return;
  if (path === '/mfa/enrollment/confirm')
    return z.union([authResponse, doctorSetupComplete]).parse(result);
  return path === '/login'
    ? z.union([authResponse, staffChallenge]).parse(result)
    : authResponse.parse(result);
}

export async function regenerateStaffRecovery(body) {
  const { csrfToken } = await call('/csrf');
  const result = await call('/mfa/recovery/regenerate', {
    body,
    token: csrfToken,
  });
  return z
    .object({ recoveryCodes: z.array(z.string()).length(10) })
    .parse(result).recoveryCodes;
}

export const staffAccounts = (query) =>
  call('/staff/accounts?' + new URLSearchParams(query));
export const staffOverview = () => call('/staff/overview');
export const staffAudit = () => call('/staff/audit');
export async function changeStaffStatus(action, body) {
  const { csrfToken } = await call('/csrf');
  await call('/staff/accounts/' + action, { body, token: csrfToken });
}

export const recoveryRead = (path = '/status') => call('/recovery' + path);
export async function recoveryWrite(path, body) {
  const { csrfToken } = await call('/csrf');
  return call('/recovery' + path, { body, token: csrfToken });
}

export const securityRead = (path) => call('/security' + path);
export async function securityWrite(path, body) {
  const { csrfToken } = await call('/csrf');
  return call('/security' + path, { body, token: csrfToken });
}

export async function authenticatorReplacement(action, body) {
  const { csrfToken } = await call('/csrf');
  return call('/mfa/replace/' + action, { body, token: csrfToken });
}

export const guardianRead = (path, query) =>
  call(path + (query ? '?' + new URLSearchParams(query) : ''));
export async function guardianWrite(path, body) {
  const { csrfToken } = await call('/csrf');
  return call(path, { body, token: csrfToken });
}

export const patientAdminRead = (path, signal) => call(path, { signal });
export async function appointmentWrite(path, body, signal) {
  const { csrfToken } = await call('/csrf', { signal });
  return call(path, { body, token: csrfToken, signal });
}
export async function patientAdminWrite(path, body, method, signal) {
  const { csrfToken } = await call('/csrf', { signal });
  return call(path, { body, token: csrfToken, method, signal });
}
