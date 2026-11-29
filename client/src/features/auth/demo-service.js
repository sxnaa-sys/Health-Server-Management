import { ROLES } from '@manito/shared';

export const otpSettings = { lifetime: 300_000, cooldown: 60_000, attempts: 5 };
export function createChallenge(
  contact,
  previous,
  now = Date.now(),
  generate = randomCode,
) {
  let code = generate();
  if (code === previous?.code)
    code = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  return {
    contact,
    code,
    expires: now + otpSettings.lifetime,
    resendAt: now + otpSettings.cooldown,
    attempts: otpSettings.attempts,
  };
}
function randomCode() {
  return String(
    crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000,
  ).padStart(6, '0');
}
export function checkChallenge(challenge, value, now = Date.now()) {
  if (now >= challenge.expires) return { status: 'expired', challenge };
  if (challenge.attempts === 0) return { status: 'locked', challenge };
  if (value === challenge.code) return { status: 'accepted', challenge: null };
  const next = { ...challenge, attempts: challenge.attempts - 1 };
  return { status: next.attempts ? 'incorrect' : 'locked', challenge: next };
}
export function resendChallenge(challenge, now = Date.now()) {
  return now < challenge.resendAt
    ? challenge
    : createChallenge(challenge.contact, challenge, now);
}

export const demo = {
  createChallenge,
  checkChallenge,
  resendChallenge,
  places: [
    {
      id: 'fixture-province-a',
      label: 'demoProvince',
      cities: [
        {
          id: 'fixture-town-a',
          label: 'demoTown',
          barangays: [{ id: 'fixture-village-a', label: 'demoBarangay' }],
        },
        {
          id: 'fixture-town-b',
          label: 'demoTownB',
          barangays: [{ id: 'fixture-village-b', label: 'demoBarangayB' }],
        },
      ],
    },
    {
      id: 'fixture-independent',
      label: 'demoIndependent',
      cities: [
        {
          id: 'fixture-city',
          label: 'demoCity',
          barangays: [{ id: 'fixture-village-c', label: 'demoBarangayC' }],
        },
      ],
    },
  ],
  async signIn() {
    return 'failure';
  },
  async requestRecovery(contact) {
    return createChallenge(contact);
  },
  async resetPassword() {
    return 'completed';
  },
  roleResult(role) {
    const destinations = {
      [ROLES.ADMIN]: '/admin/dashboard',
      [ROLES.DOCTOR]: '/doctor/dashboard',
      [ROLES.PATIENT]: '/patient/dashboard',
    };
    return Object.hasOwn(destinations, role) ? destinations[role] : null;
  },
};
