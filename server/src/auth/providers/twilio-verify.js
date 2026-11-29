import { mobile } from '../validation.js';

export class VerificationProviderError extends Error {
  constructor(code) {
    super('Verification provider request failed');
    this.code = code;
  }
}

export function createTwilioVerifyProvider({
  accountSid,
  token,
  serviceSid,
  request = fetch,
}) {
  if (
    !/^AC[a-f0-9]{32}$/i.test(accountSid ?? '') ||
    !/^VA[a-f0-9]{32}$/i.test(serviceSid ?? '') ||
    !token?.trim()
  )
    throw new Error('Invalid verification provider configuration');
  const base = `https://verify.twilio.com/v2/Services/${serviceSid}`;
  async function post(path, body) {
    try {
      const response = await request(`${base}/${path}`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${token}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(body),
      });
      if (response.status === 429)
        throw new VerificationProviderError('RATE_LIMIT_EXCEEDED');
      if (response.status === 404 && path === 'VerificationCheck')
        return { status: 'expired' };
      if (!response.ok)
        throw new VerificationProviderError('VERIFICATION_UNAVAILABLE');
      return await response.json();
    } catch (error) {
      if (error instanceof VerificationProviderError) throw error;
      throw new VerificationProviderError('VERIFICATION_UNAVAILABLE');
    }
  }
  return Object.freeze({
    name: 'twilio',
    async prepare({ destination }) {
      const normalized = mobile.parse(destination);
      const result = await post('Verifications', {
        To: normalized,
        Channel: 'sms',
      });
      if (
        result.status !== 'pending' ||
        (result.to && result.to !== normalized) ||
        !/^VE[a-f0-9]{32}$/i.test(result.sid ?? '')
      )
        throw new VerificationProviderError('VERIFICATION_UNAVAILABLE');
      return { providerReference: result.sid };
    },
    async check(challenge, { code, destination }) {
      if (
        !/^VE[a-f0-9]{32}$/i.test(challenge.providerReference ?? '') ||
        !/^[0-9]{6}$/.test(code)
      )
        return false;
      const result = await post('VerificationCheck', {
        VerificationSid: challenge.providerReference,
        Code: code,
      });
      return (
        result.status === 'approved' &&
        (!result.to || result.to === destination)
      );
    },
  });
}
