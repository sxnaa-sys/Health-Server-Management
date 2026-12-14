import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { AuditLog, User } from '../src/auth/models.js';

const privateDiagnostic = 'SYNTHETIC_DELIVERY_CLOSURE_DIAGNOSTIC';
const paths = ['/export/csv', '/export/pdf', '/print'];

function failure(response, code, status = 503) {
  assert.equal(
    response.status,
    status,
    response.body.subarray(0, 250).toString(),
  );
  assert.equal(JSON.parse(response.body).error.code, code);
  assert(!response.headers['content-disposition']);
  assert(!response.body.toString().includes(privateDiagnostic));
}

const auditsFor = (response) =>
  AuditLog.find(
    { requestId: response.headers['x-request-id'] },
    'outcome reportingAccess',
  ).lean();

export async function exerciseDeliveryClosure({
  signIn,
  advance,
  render,
  registration,
  adminId,
}) {
  const outcomes = [];
  advance();
  let { agent } = await signIn();
  const aggregate = AuditLog.aggregate;
  try {
    AuditLog.aggregate = function (...args) {
      const query = aggregate.apply(this, args);
      query.exec = async () => {
        throw Object.assign(new Error(privateDiagnostic), { code: 50 });
      };
      return query;
    };
    for (const path of paths) {
      const response = await render(agent, path, registration);
      failure(response, 'REPORTING_TIMEOUT');
      const rows = await auditsFor(response);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].outcome, 'FAILURE');
      assert.equal(rows[0].reportingAccess.failure, 'REPORTING_TIMEOUT');
      outcomes.push({
        path,
        injected: 'interrupted MongoDB aggregate deadline',
        response: response.status,
      });
    }
  } finally {
    AuditLog.aggregate = aggregate;
  }

  advance();
  const startSession = mongoose.connection.startSession;
  try {
    mongoose.connection.startSession = async function (...args) {
      const session = await startSession.apply(this, args);
      session.startTransaction = () => {
        throw new Error(privateDiagnostic);
      };
      return session;
    };
    for (const path of paths) {
      const response = await render(agent, path, registration);
      failure(response, 'REPORTING_UNAVAILABLE');
      assert.equal(
        (await auditsFor(response)).filter(
          ({ outcome }) => outcome === 'SUCCESS',
        ).length,
        0,
      );
      outcomes.push({
        path,
        injected: 'snapshot transaction start failure',
        response: response.status,
      });
    }
  } finally {
    mongoose.connection.startSession = startSession;
  }

  advance();
  const fromBytes = Buffer.from;
  try {
    let fault = 'csv';
    Buffer.from = function (input, ...args) {
      if (typeof input === 'string') {
        if (
          fault === 'csv' &&
          input.startsWith('report_id,report_version,metric_id,')
        )
          throw new Error(privateDiagnostic);
        if (
          fault === 'limit' &&
          input.startsWith('report_id,report_version,metric_id,')
        )
          return Buffer.alloc(2_097_153);
        if (fault === 'print' && input.startsWith('<!doctype html><html lang='))
          throw new Error(privateDiagnostic);
      }
      return fromBytes.call(this, input, ...args);
    };
    for (const [mode, path, code] of [
      ['csv', '/export/csv', 'REPORTING_EXPORT_GENERATION'],
      ['limit', '/export/csv', 'REPORTING_EXPORT_LIMIT'],
      ['print', '/print', 'REPORTING_EXPORT_GENERATION'],
    ]) {
      fault = mode;
      const response = await render(agent, path, registration);
      failure(response, code);
      const rows = await auditsFor(response);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].outcome, 'FAILURE');
      assert.equal(rows[0].reportingAccess.failure, code);
      outcomes.push({
        path,
        injected: 'isolated ' + mode + ' serialization fault',
        response: response.status,
      });
    }
  } finally {
    Buffer.from = fromBytes;
  }

  advance();
  try {
    mongoose.connection.startSession = async function (...args) {
      const session = await startSession.apply(this, args);
      const commit = session.commitTransaction.bind(session);
      session.commitTransaction = async () => {
        await commit();
        await User.collection.updateOne(
          { _id: new mongoose.Types.ObjectId(adminId) },
          { $inc: { securityVersion: 1 } },
        );
      };
      return session;
    };
    const response = await render(agent, '/print', registration);
    failure(response, 'REPORTING_DENIED', 403);
    const rows = await auditsFor(response);
    assert.deepEqual(rows.map(({ outcome }) => outcome).sort(), [
      'FAILURE',
      'SUCCESS',
    ]);
    assert(
      rows.every((row) => !JSON.stringify(row).includes(privateDiagnostic)),
    );
    assert.equal(
      rows.find(({ outcome }) => outcome === 'FAILURE').reportingAccess.failure,
      'REPORTING_DENIED',
    );
    outcomes.push({
      path: '/print',
      injected:
        'Administrator version revoked after successful preparation audit commit',
      response: response.status,
      preparationAudit: 'SUCCESS',
      deliveryFailureAudit: 'FAILURE',
    });
  } finally {
    mongoose.connection.startSession = startSession;
  }
  advance();
  ({ agent } = await signIn());
  assert.equal((await render(agent, '/print', registration)).status, 200);
  return outcomes;
}
