import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Secret, TOTP } from 'otpauth';
import request from 'supertest';
import { reportingSelections } from '@manito/shared';
import { AuditLog, PatientProfile, User } from '../src/auth/models.js';
import { manilaDate } from '../src/auth/policy.js';
import { encryptMfaSecret } from '../src/auth/staff/mfa.js';
import { shiftDay } from '../src/scheduling/rules.js';

const root = '/admin/reporting';
const reads = [
  '/metrics',
  '/aggregate',
  '/patients/registrations',
  '/patients/demographics',
  '/appointments/activity',
  '/appointments/outcomes',
  '/services/utilization',
  '/doctors/workload',
  '/doctors/availability',
  '/doctors/consultation-duration',
];
const deliveries = ['/export/csv', '/export/pdf', '/print'];
const marker = 'SYNTHETIC_PHASE_86_INTERNAL_DIAGNOSTIC';
const buffer = (response, callback) => {
  const chunks = [];
  response.on('data', (chunk) => chunks.push(chunk));
  response.once('error', callback);
  response.once('end', () => callback(null, Buffer.concat(chunks)));
};

async function sessionFault(work, replaceCommit) {
  const startSession = mongoose.connection.startSession;
  try {
    mongoose.connection.startSession = async function (...args) {
      const session = await startSession.apply(this, args);
      const commit = session.commitTransaction.bind(session);
      session.commitTransaction = () => replaceCommit(commit);
      return session;
    };
    return await work();
  } finally {
    mongoose.connection.startSession = startSession;
  }
}

function awaitBarrier(signal) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Synthetic reporting barrier was not reached')),
      3000,
    );
  });
  return Promise.race([signal, deadline]).finally(() => clearTimeout(timer));
}

export async function exercisePhase86({
  read,
  post,
  result,
  username,
  password,
  code,
  clock,
  setClock,
  env,
  adminContext,
  disabledApp,
  phase86App,
  phase86QuotaApp,
}) {
  const advance = (seconds = 61) => setClock(clock() + seconds * 1000);
  const closed = shiftDay(
    manilaDate(new Date(clock())).slice(0, 7) + '-01',
    -1,
  );
  const dates = {
    startDate: closed.slice(0, 7) + '-01',
    endDate: closed,
    granularity: 'month',
  };
  const auditRows = (response) =>
    AuditLog.find(
      {
        requestId: response.headers['x-request-id'],
        eventType: 'REPORTING_ACCESSED',
      },
      'outcome reportingAccess',
    ).lean();

  async function login(app = phase86App, identifier = username, proof = code) {
    const agent = request.agent(app);
    result(await post(agent, '/login', { identifier, password }));
    result(await post(agent, '/mfa/verify', { code: proof() }));
    return agent;
  }
  async function download(
    agent,
    path,
    body = { report: 'overview_current', locale: 'en' },
  ) {
    const { csrfToken } = result(await read(agent, '/csrf').expect(200));
    return agent
      .post('/api/auth' + root + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrfToken)
      .send(body)
      .buffer(true)
      .parse(buffer);
  }

  advance();
  let admin = await login();
  const readAudit = [];
  for (const path of reads) {
    const input = ['/metrics', '/patients/demographics'].includes(path)
      ? {}
      : path === '/aggregate'
        ? { metrics: 'patient_profiles_total' }
        : dates;
    const response = await read(admin, root + path)
      .query(input)
      .expect(200);
    assert.equal(response.headers['cache-control'], 'no-store');
    const rows = await auditRows(response);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].outcome, 'SUCCESS');
    assert(!Object.hasOwn(rows[0].reportingAccess, 'value'));
    readAudit.push(path);
  }
  advance();
  for (const path of deliveries) {
    const response = await download(admin, path);
    assert.equal(
      response.status,
      200,
      response.body.subarray(0, 180).toString(),
    );
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.match(
      response.headers['content-disposition'],
      /^attachment; filename="manito-overview_current\.(?:csv|pdf|html)"$/,
    );
    const rows = await auditRows(response);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].outcome, 'SUCCESS');
  }
  for (const path of reads)
    await read(request(disabledApp), root + path).expect(404);
  for (const path of deliveries)
    assert.equal(
      (await download(request.agent(disabledApp), path)).status,
      404,
    );

  advance();
  for (const path of reads) {
    const response = await read(admin, root + path).query({
      unexpected: marker,
    });
    assert.equal(response.status, 400);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert(!response.body.data);
    assert(!JSON.stringify(response.body).includes(marker));
    assert.equal((await auditRows(response)).length, 0);
  }
  advance();
  const insertAudit = AuditLog.create;
  try {
    AuditLog.create = function (events, ...args) {
      if (events[0]?.eventType === 'REPORTING_ACCESSED')
        throw new Error(marker);
      return insertAudit.call(this, events, ...args);
    };
    for (const path of reads) {
      const input = ['/metrics', '/patients/demographics'].includes(path)
        ? {}
        : path === '/aggregate'
          ? { metrics: 'patient_profiles_total' }
          : dates;
      const response = await read(admin, root + path).query(input);
      assert.equal(response.status, 503);
      assert.equal(response.body.error.code, 'REPORTING_AUDIT_UNAVAILABLE');
      assert(!response.body.data);
      assert(!JSON.stringify(response.body).includes(marker));
      assert.equal((await auditRows(response)).length, 0);
    }
  } finally {
    AuditLog.create = insertAudit;
  }
  advance();

  const discovery = result(await read(admin, root + '/metrics').expect(200));
  const definitions = Object.entries({
    scalar: discovery.metrics,
    patient: discovery.patientReports,
    appointment: discovery.appointmentReports,
    doctor: discovery.doctorReports,
  }).flatMap(([family, rows]) => rows.map((row) => ({ ...row, family })));
  assert.equal(discovery.metrics.length, 11);
  assert.equal(definitions.length, 36);
  assert.equal(
    new Set(definitions.map((row) => row.metric ?? row.reportId)).size,
    36,
  );
  assert(
    definitions.every(
      (row) =>
        row.label.en &&
        row.label.fil &&
        Number.isInteger(row.definitionVersion),
    ),
  );
  assert.equal(
    definitions.find(({ metric }) => metric === 'patient_profiles_registered')
      .definitionVersion,
    3,
  );
  assert.equal(
    definitions.find(
      ({ reportId }) => reportId === 'patient_registration_trend',
    ).definitionVersion,
    2,
  );
  assert.deepEqual(
    definitions
      .filter(({ reportId }) => reportId)
      .map(({ reportId }) => reportId)
      .sort(),
    reportingSelections
      .slice(1)
      .map(({ id }) => id)
      .sort(),
  );

  // Hold a successful commit, then invalidate the live context before the response can leave.
  const account = new mongoose.Types.ObjectId(adminContext.principal.userId);
  advance();
  const suspendedRead = await sessionFault(
    () =>
      read(admin, root + '/aggregate').query({
        metrics: 'patient_profiles_total',
      }),
    async (commit) => {
      await commit();
      await User.collection.updateOne(
        { _id: account },
        { $set: { status: 'SUSPENDED' } },
      );
    },
  );
  try {
    assert.equal(suspendedRead.status, 403);
    assert.equal(suspendedRead.body.error.code, 'REPORTING_DENIED');
    assert(!suspendedRead.body.data);
    assert.deepEqual(
      (await auditRows(suspendedRead)).map(({ outcome }) => outcome).sort(),
      ['FAILURE', 'SUCCESS'],
    );
  } finally {
    await User.collection.updateOne(
      { _id: account },
      { $set: { status: 'ACTIVE' } },
    );
  }

  const destroyedRead = await sessionFault(
    () => read(admin, root + '/metrics'),
    async (commit) => {
      await commit();
      result(await post(admin, '/logout', {}), 204);
    },
  );
  assert.equal(destroyedRead.status, 403);
  assert.equal(destroyedRead.body.error.code, 'REPORTING_DENIED');
  assert(!destroyedRead.body.data);
  assert.deepEqual(
    (await auditRows(destroyedRead)).map(({ outcome }) => outcome).sort(),
    ['FAILURE', 'SUCCESS'],
  );

  advance();
  admin = await login();
  advance(300);
  await read(admin, root + '/metrics').expect(200);
  const expiredProof = await download(admin, '/export/csv');
  assert.equal(expiredProof.status, 403);
  assert.equal(JSON.parse(expiredProof.body).error.code, 'MFA_REQUIRED');
  advance();
  admin = await login();
  const ambiguous = [];
  for (const [path, committed] of [
    ['/metrics', false],
    ['/aggregate', true],
    ['/export/csv', false],
    ['/export/pdf', true],
    ['/print', true],
  ]) {
    const output = await sessionFault(
      () =>
        deliveries.includes(path)
          ? download(admin, path)
          : read(admin, root + path).query(
              path === '/aggregate'
                ? { metrics: 'patient_profiles_total' }
                : {},
            ),
      async (commit) => {
        if (committed) await commit();
        throw Object.assign(new Error(marker), {
          hasErrorLabel: (label) => label === 'UnknownTransactionCommitResult',
        });
      },
    );
    const body = Buffer.isBuffer(output.body)
      ? JSON.parse(output.body)
      : output.body;
    assert.equal(output.status, 503);
    assert.equal(body.error.code, 'REPORTING_COMMIT_UNCERTAIN');
    assert(!body.data);
    assert(!output.headers['content-disposition']);
    assert(!JSON.stringify(body).includes(marker));
    const rows = await auditRows(output);
    assert.deepEqual(
      rows.map(({ outcome }) => outcome).sort(),
      committed ? ['FAILURE', 'SUCCESS'] : ['FAILURE'],
    );
    assert.equal(
      rows.find(({ outcome }) => outcome === 'FAILURE').reportingAccess.failure,
      'REPORTING_COMMIT_UNCERTAIN',
    );
    ambiguous.push({
      path,
      committed,
      status: output.status,
      auditOutcomes: rows.map(({ outcome }) => outcome).sort(),
    });
  }
  advance();
  const recovery = await download(admin, '/export/csv');
  assert.equal(recovery.status, 200);

  // The same router instance must enforce its aggregate delivery capacity across different eligible Administrators.
  const template = await User.findById(account).select('+passwordHash').lean();
  const others = [];
  for (let index = 0; index < 2; index++) {
    const identifier = 'reporting.86.' + index;
    const secret = new Secret({ size: 20 });
    const id = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: id,
      username: identifier,
      firstName: 'Synthetic',
      lastName: 'Reporter',
      status: 'ACTIVE',
      role: 'ADMIN',
      securityVersion: 0,
      staffSetupProvenance: 'simulation',
      passwordHash: template.passwordHash,
      mfaEnabled: true,
      staffMfaCounter: -1,
      staffMfaSecret: encryptMfaSecret(secret.base32, {
        accountId: String(id),
        keyring: new Map([
          [
            env.STAFF_MFA_KEY_VERSION,
            Buffer.from(env.STAFF_MFA_ENCRYPTION_KEY, 'base64url'),
          ],
        ]),
        version: env.STAFF_MFA_KEY_VERSION,
      }),
    });
    const totp = new TOTP({ secret });
    others.push(
      await login(phase86QuotaApp, identifier, () =>
        totp.generate({ timestamp: clock() }),
      ),
    );
  }
  advance();
  const primary = await login(phase86QuotaApp);
  const opened = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const aggregate = PatientProfile.aggregate;
  let blocked = 0;
  let active = [];
  try {
    PatientProfile.aggregate = function (...args) {
      const query = aggregate.apply(this, args);
      const exec = query.exec.bind(query);
      query.exec = async () => {
        const rows = await exec();
        assert(query.options.session.inTransaction());
        if (++blocked === 2) opened.resolve();
        await resume.promise;
        return rows;
      };
      return query;
    };
    active = [primary, others[0]].map((actor) =>
      download(actor, '/export/pdf'),
    );
    await awaitBarrier(opened.promise);
    const over = await download(others[1], '/export/pdf');
    assert.equal(over.status, 429);
    assert.equal(JSON.parse(over.body).error.code, 'REPORTING_EXPORT_LIMIT');
    assert.equal(over.headers['retry-after'], '60');
    assert(!over.headers['content-disposition']);
    assert.equal((await auditRows(over)).length, 0);
  } finally {
    resume.resolve();
    PatientProfile.aggregate = aggregate;
    const released = await Promise.all(active);
    for (const response of released) {
      assert.equal(
        response.status,
        200,
        response.body.subarray(0, 180).toString(),
      );
      assert.equal(response.body.subarray(0, 5).toString(), '%PDF-');
      assert.equal((await auditRows(response))[0].outcome, 'SUCCESS');
    }
  }
  const third = await download(others[1], '/export/pdf');
  assert.equal(third.status, 200);
  return {
    definitions,
    eligibleReads: readAudit,
    eligibleDeliveries: deliveries,
    deniedWhenDisabled: reads.length + deliveries.length,
    readsRejectUnknownFields: reads.length,
    readsBlockWithoutAudit: reads.length,
    finalReadChecks: [
      'current account suspended',
      'live session destroyed',
      'reads still allowed after export MFA freshness expires',
    ],
    ambiguous,
    multipleAdministrators: {
      acceptedConcurrently: 2,
      thirdStatus: 429,
      thirdRecovered: third.status,
    },
  };
}
