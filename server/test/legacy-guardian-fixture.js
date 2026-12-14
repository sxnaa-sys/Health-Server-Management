import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { collectionName } from '../src/auth/registration/storage.js';

// Create a valid session-bound OTP challenge with the public API, then replace
// the synthetic draft with the shape saved by the previous enrollment flow.
export async function restoreLegacyGuardianDraft(agent, path, input) {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(
    mongoose.connection.db.databaseName,
    /^manito_(guardian|health_registration)_test_/,
  );
  const { guardian, ...values } = input;
  for (const key of ['patient', 'relationship', 'authority'])
    delete values[key];
  const initial = await path(agent, '/register', {
    ...values,
    mode: 'self',
    patient: guardian,
  });
  assert.equal(initial.status, 201);
  const { submissionId, ...data } = input;
  delete data.password;
  const restored = await mongoose.connection.db
    .collection(collectionName)
    .updateOne(
      { submissionId, mode: 'self', status: 'PENDING' },
      { $set: { mode: 'guardian', data } },
    );
  assert.equal(restored.modifiedCount, 1);
  return initial.body.data;
}
