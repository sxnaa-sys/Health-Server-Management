import { registrationLegalVersions } from '@manito/shared';

const base = '/api/auth';
let bootstrap;
export async function registrationRequest(path, { token, body } = {}) {
  let response;
  let result;
  try {
    response = await fetch(base + path, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      headers: {
        Accept: 'application/json',
        ...(body && {
          'Content-Type': 'application/json',
          'X-CSRF-Token': token,
        }),
      },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    result = await response.json();
  } catch {
    throw new Error('NETWORK');
  }
  if (!response.ok || result.ok !== true)
    throw new Error(result.error?.code ?? 'SERVICE_UNAVAILABLE');
  return result.data;
}
export function registrationBootstrap() {
  bootstrap ??= registrationRequest('/registration').finally(() => {
    bootstrap = undefined;
  });
  return bootstrap;
}

export function registrationPayload(values, guardian, submissionId) {
  const person = (prefix) => ({
    firstName: values[prefix + 'first'],
    lastName: values[prefix + 'last'],
    dateOfBirth: values[prefix + 'birth'],
    ...(values[prefix + 'middle'].trim() && {
      middleName: values[prefix + 'middle'],
    }),
    ...(values[prefix + 'suffix'] && { suffix: values[prefix + 'suffix'] }),
  });
  const address = (prefix) => ({
    region: values[prefix + 'region'],
    ...(values[prefix + 'province'] && {
      province: values[prefix + 'province'],
    }),
    municipality: values[prefix + 'municipality'],
    barangay: values[prefix + 'barangay'],
    ...(values[prefix + 'detail'].trim() && {
      details: values[prefix + 'detail'],
    }),
  });
  return {
    submissionId,
    mode: guardian ? 'guardian' : 'self',
    patient: person('patient'),
    address: address('home'),
    mobileNumber: values.phone,
    ...(values.email.trim() && { email: values.email }),
    password: values.password,
    privacy: values.privacy,
    terms: values.terms,
    privacyVersion: registrationLegalVersions.privacy,
    termsVersion: registrationLegalVersions.terms,
    ...(guardian && {
      guardian: person('guardian'),
      relationship: values.relationship,
      authority: values.authority,
      ...(!values.shared && { dependentAddress: address('child') }),
    }),
  };
}
