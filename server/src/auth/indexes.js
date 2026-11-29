import {
  CareGrant,
  ClinicalRecord,
  ClinicalAmendment,
  DuplicateReview,
  PatientSummary,
  PatientCorrection,
} from '../patients/models.js';
import {
  collectionName,
  indexes as registrationIndexes,
} from './registration/storage.js';
import { authModels } from './models.js';
import { sessionCollection } from './session.js';

const staffDefinitions = [
  ...[CareGrant, ClinicalRecord, ClinicalAmendment, PatientSummary].map(
    (model) => [
      model.collection.name,
      model.schema.indexes().map(([key, options]) => ({ key, ...options })),
    ],
  ),
  [
    'staff_invitations',
    [
      {
        key: { digest: 1 },
        unique: true,
        partialFilterExpression: { digest: { $type: 'string' } },
      },
      { key: { createdAt: -1 } },
      {
        key: { acceptedDigest: 1 },
        unique: true,
        partialFilterExpression: { acceptedDigest: { $type: 'string' } },
      },
      {
        key: { 'input.username': 1 },
        unique: true,
        partialFilterExpression: {
          status: 'INVITED',
          'input.username': { $type: 'string' },
        },
      },
    ],
  ],
];
const definitions = [
  [collectionName, registrationIndexes],
  ...[...authModels, DuplicateReview, PatientCorrection].map((model) => [
    model.collection.name,
    model.schema.indexes().map(([key, options]) => ({ key, ...options })),
  ]),
  [
    sessionCollection,
    [
      { key: { expires: 1 }, expireAfterSeconds: 0 },
      {
        key: {
          'session.auth.userId': 1,
          'session.auth.securityVersion': 1,
          'session.auth.managementRef': 1,
        },
      },
    ],
  ],
];

function named({ key, ...options }) {
  return {
    ...options,
    key,
    name:
      options.name ??
      Object.entries(key)
        .map(([field, order]) => `${field}_${order}`)
        .join('_'),
  };
}

export async function inspectAuthIndexes(db) {
  const names = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map(
      ({ name }) => name,
    ),
  );
  return Promise.all(
    definitions.map(async ([collection, indexes]) => ({
      collection,
      existing: names.has(collection)
        ? await db.collection(collection).listIndexes().toArray()
        : [],
      planned: indexes.map(named),
    })),
  );
}

export async function installAuthIndexes(db, { staff = false } = {}) {
  const plan = staff ? [...definitions, ...staffDefinitions] : definitions;
  for (const [collection, indexes] of plan) {
    if (indexes.length)
      await db.collection(collection).createIndexes(indexes.map(named));
  }
}
