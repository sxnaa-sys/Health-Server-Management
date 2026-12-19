import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { Secret, TOTP } from 'otpauth';
import { registrationLegalVersions } from '@manito/shared';
import { PatientProfile } from '../server/src/auth/models.js';
import { provisionFirstAdministrator } from '../server/src/auth/staff/bootstrap.js';
import { manilaDate } from '../server/src/auth/policy.js';
import { shiftDay, weekday, weekdays } from '../server/src/scheduling/rules.js';

function account(identifier, displayName) {
  return {
    identifier,
    displayName,
    password: 'Synthetic-1-' + randomBytes(19).toString('base64url') + '!',
  };
}

export async function seedAcceptanceFixtures({
  newApp,
  origin,
  clock,
  advanceClock,
}) {
  const identities = {
    admin: account('acceptance.admin', 'Synthetic Administrator'),
    doctor: account('acceptance.doctor', 'Synthetic Avery'),
    otherDoctor: account('acceptance.second', 'Synthetic Rowan'),
    patient: account('09170001821', 'Synthetic Ellis'),
    guardian: account('09170001822', 'Synthetic Morgan'),
  };
  const firstApp = newApp();
  const agents = Object.fromEntries(
    Object.keys(identities).map((role) => [role, request.agent(firstApp)]),
  );
  const nextStage = () => {
    const app = newApp();
    for (const agent of Object.values(agents)) agent.app = app;
  };
  const root = '/api/auth';
  const authData = (response, route, expected) => {
    if (response.status !== expected || !response.body.ok)
      throw new Error(
        'Fixture API ' +
          route +
          ' returned ' +
          response.status +
          ' (' +
          (response.body.error?.code ?? 'UNEXPECTED_RESPONSE') +
          ')',
      );
    return response.body.data;
  };
  const read = async (role, path) =>
    authData(await agents[role].get(root + path), path, 200);
  async function write(role, path, body, status = 200, method = 'post') {
    const { csrfToken } = await read(role, '/csrf');
    const response = await agents[role][method](root + path)
      .set('Origin', origin)
      .set('X-CSRF-Token', csrfToken)
      .send(body);
    return authData(response, path, status);
  }
  async function login(role) {
    const { identifier, password } = identities[role];
    return write(role, '/login', { identifier, password });
  }
  async function enroll(role) {
    const enrollment = await write(role, '/mfa/enrollment/start', {});
    identities[role].authenticatorSecret = enrollment.secret;
    const authenticator = new TOTP({
      secret: Secret.fromBase32(enrollment.secret),
    });
    await write(role, '/mfa/enrollment/confirm', {
      code: authenticator.generate({ timestamp: clock() }),
    });
    return authenticator;
  }
  const admin = identities.admin;
  await provisionFirstAdministrator({
    username: admin.identifier,
    password: admin.password,
    confirmation: admin.password,
  });
  await login('admin');
  await enroll('admin');

  async function invite(role) {
    const who = identities[role];
    const link = await write('admin', '/staff/invitations', {
      username: who.identifier,
      firstName: 'Synthetic',
      lastName: who.displayName.split(' ').at(-1),
    });
    const token = new URLSearchParams(new URL(link.link).hash.slice(1)).get(
      'invite',
    );
    await write(role, '/staff/invitations/accept', {
      token,
      password: who.password,
    });
    const authenticator = await enroll(role);
    if (role === 'doctor') {
      await login(role);
      advanceClock();
      const signed = await write(role, '/mfa/verify', {
        code: authenticator.generate({ timestamp: clock() }),
      });
      return signed.user.id;
    }
    const accounts = await read('admin', '/staff/accounts');
    const record = (accounts.items ?? accounts.rows ?? accounts).find(
      ({ username }) => username === who.identifier,
    );
    if (!record?._id)
      throw new Error('Fixture API /staff/accounts omitted the second Doctor.');
    return record._id;
  }
  const doctorAccount = await invite('doctor');
  const otherDoctorAccount = await invite('otherDoctor');
  const today = manilaDate(new Date());
  const syntheticPerson = (lastName, age) => ({
    firstName: 'Synthetic',
    lastName,
    dateOfBirth: shiftDay(today, -365 * age),
  });
  const place = {
    province: 'fixture-province-a',
    municipality: 'fixture-town-a',
    barangay: 'fixture-village-a',
  };
  for (const role of ['patient', 'guardian']) {
    const { identifier, password, displayName } = identities[role];
    const { challengeId } = await write(
      role,
      '/register',
      {
        mode: 'self',
        submissionId: randomUUID(),
        patient: syntheticPerson(displayName.split(' ').at(-1), 35),
        address: place,
        mobileNumber: identifier,
        password,
        privacy: true,
        terms: true,
        privacyVersion: registrationLegalVersions.privacy,
        termsVersion: registrationLegalVersions.terms,
      },
      201,
    );
    const { code } = await write(role, '/registration/simulation', {
      challengeId,
    });
    await write(role, '/verification/check', { challengeId, code });
    identities[role].accountId = (await login(role)).user.id;
  }

  const patient = await PatientProfile.findOne({
    accountId: identities.patient.accountId,
  }).lean();
  const dependents = {};
  const scopes = ['ADMINISTRATIVE_PROFILE', 'RELEASED_SUMMARIES'];
  for (const [key, lastName] of [
    ['authorized', 'Harbor'],
    ['revoked', 'Meadow'],
  ]) {
    const child = syntheticPerson(lastName, 8);
    const relationship = await write(
      'guardian',
      '/patient/guardian-relationships',
      {
        ...child,
        submissionId: randomUUID(),
        relationshipType: 'legalGuardian',
        requestedScopes: scopes,
        authorityConfirmed: true,
      },
      201,
    );
    const path = '/admin/guardian-relationships/' + relationship.id;
    await write('admin', path + '/approve', {
      confirmed: true,
      verificationConfirmed: true,
      approvedScopes: scopes,
    });
    if (key === 'revoked')
      await write('admin', path + '/revoke', {
        confirmed: true,
        reason: 'AUTHORITY_CHANGED',
      });
    dependents[key] = { name: child.firstName + ' ' + child.lastName, path };
  }

  nextStage();
  await write('admin', '/admin/specialties', {
    code: 'ACCEPT_GENERAL',
    name: 'Synthetic specialty',
  });
  const specialty = (await read('admin', '/admin/specialties')).rows[0];
  const doctorPath = '/admin/doctors/' + doctorAccount;
  const profileVersion = async () =>
    (await read('admin', doctorPath)).profile.version;
  await write('admin', doctorPath + '/profile', {
    version: null,
    details: {
      displayName: 'Synthetic Avery',
      professionalTitle: 'Synthetic clinician',
      primarySpecialtyId: specialty._id,
      licenseNumber: 'ACCEPTANCE-AVERY-5241',
      biography: 'Synthetic biography for acceptance only.',
    },
  });
  for (const status of ['PENDING_REVIEW', 'VERIFIED']) {
    await write('admin', doctorPath + '/verification', {
      version: await profileVersion(),
      confirmed: true,
      decision: { status, notes: 'Synthetic verification exercise' },
    });
  }
  await write('admin', doctorPath + '/operational-status', {
    version: await profileVersion(),
    confirmed: true,
    status: 'ACTIVE',
  });
  const preview = await read('admin', doctorPath + '/preview');
  await write('admin', doctorPath + '/publication', {
    version: preview.version,
    token: preview.token,
    confirmed: true,
    published: true,
  });
  const doctorProfile = (await read('admin', doctorPath)).profile._id;
  const category = await write('admin', '/admin/service-categories', {
    code: 'ACCEPT_SERVICES',
    name: 'Synthetic acceptance category',
  });
  const services = {};
  for (const [kind, name] of [
    ['assigned', 'Synthetic staffed service'],
    ['unavailable', 'Synthetic unstaffed service'],
    ['private', 'Synthetic private service'],
  ]) {
    const entry = await write('admin', '/admin/services', {
      name,
      categoryId: category.id,
      durationMinutes: 25,
      description: 'Fictional offering for acceptance only.',
      preparation: 'Synthetic preparation text for interface review.',
    });
    const path = '/admin/services/' + entry.id;
    const version = async () => (await read('admin', path)).version;
    if (kind !== 'private') {
      await write('admin', path + '/status', {
        version: await version(),
        confirmed: true,
        status: 'ACTIVE',
        reason: 'OTHER',
      });
      if (kind === 'assigned')
        await write('admin', path + '/assign', {
          version: await version(),
          confirmed: true,
          doctorId: doctorProfile,
          reason: 'CARE_ASSIGNMENT',
        });
      await write('admin', path + '/publication', {
        version: await version(),
        categoryVersion: 0,
        confirmed: true,
        published: true,
      });
    }
    services[kind] = { name, path };
  }

  nextStage();
  const day = {
    work: [
      { start: 480, end: 720 },
      { start: 780, end: 960 },
    ],
    breaks: [{ start: 600, end: 615 }],
  };
  const schedule = '/admin/schedules/' + doctorProfile;
  const days = Object.fromEntries(
    weekdays.map((name, i) => [name, i < 5 ? day : { work: [], breaks: [] }]),
  );
  const firstWorkday = (offset) => {
    let value = shiftDay(today, offset);
    while (['sat', 'sun'].includes(weekday(value))) value = shiftDay(value, 1);
    return value;
  };
  const start = firstWorkday(1);
  const exceptionDate = firstWorkday(8);
  await write('admin', schedule + '/weekly', {
    revision: 0,
    confirmed: true,
    from: start,
    until: null,
    days,
  });
  await write('admin', schedule + '/exceptions', {
    revision: 1,
    confirmed: true,
    type: 'PARTIAL_DAY',
    from: exceptionDate,
    interval: { start: 540, end: 570 },
    reason: 'OTHER',
    notes: 'SYNTHETIC restricted acceptance note',
  });
  for (const [offset, purpose] of [
    [15, 'approve or reject'],
    [19, 'withdraw or compare stale revision'],
  ]) {
    await write('doctor', '/doctor/availability-requests', {
      reason: 'Synthetic pending request to ' + purpose,
      proposal: {
        revision: 2,
        confirmed: true,
        type: 'PARTIAL_DAY',
        from: firstWorkday(offset),
        interval: { start: 510, end: 540 },
        reason: 'OTHER',
      },
    });
  }
  await write('admin', '/admin/patients/' + patient.patientId + '/care', {
    accountId: doctorAccount,
    scopes: ['READ_CLINICAL', 'WRITE_CLINICAL', 'RELEASE_SUMMARY'],
    reason: 'CARE_ASSIGNMENT',
  });
  const encounter = await write('doctor', '/doctor/consultations', {
    patient: patient.patientId,
    source: 'WALK_IN',
    entryKey: randomUUID(),
  });
  const consultation = '/doctor/consultations/' + encounter.id;
  const saved = await write(
    'doctor',
    consultation + '/draft',
    {
      version: 0,
      clinical: {
        encounteredAt: new Date(clock() - 600_000).toISOString(),
        concern: 'Synthetic teaching example',
        assessment: 'Synthetic review only',
      },
    },
    200,
    'patch',
  );
  await write('doctor', consultation + '/finalize', {
    version: saved.version,
    confirmed: true,
  });
  await write('doctor', consultation + '/summaries', {
    sourceVersion: 0,
    summary: 'Synthetic released summary for acceptance.',
  });
  const { drafts } = await read('doctor', consultation + '/summaries');
  await write('doctor', consultation + '/summaries/release', {
    summaryId: drafts[0].id,
    version: drafts[0].version,
    confirmed: true,
  });
  return {
    accounts: identities,
    fixtures: {
      doctorPath,
      otherDoctorAccount,
      schedule,
      start,
      exceptionDate,
      services,
      dependents,
      consultation,
      patientId: patient.patientId,
    },
  };
}
