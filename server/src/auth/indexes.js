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

export const staffIndexPlan = [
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
export const authIndexPlan = [
  [collectionName, registrationIndexes],
  ...[...authModels, DuplicateReview, PatientCorrection].map((model) => [
    model.collection.name,
    model.schema
      .indexes()
      .filter(([key]) => !(model.modelName === 'DoctorProfile' && key.doctorId))
      .map(([key, options]) => ({ key, ...options })),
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

export function inspectAuthIndexes(db) {
  return inspectIndexPlan(db, authIndexPlan);
}

// Atlas deployments may restrict the filter grammar for listCollections.
export async function listCollectionNames(db, options) {
  const rows = await db
    .listCollections({}, { nameOnly: true, ...options })
    .toArray();
  return new Set(rows.map(({ name }) => name));
}

export async function inspectIndexPlan(db, plan, options) {
  const names = await listCollectionNames(db, options);
  return Promise.all(
    plan.map(async ([collection, indexes]) => ({
      collection,
      existing: names.has(collection)
        ? await db.collection(collection).listIndexes(options).toArray()
        : [],
      planned: indexes.map(named),
    })),
  );
}

export async function installAuthIndexes(db, { staff = false } = {}) {
  return installIndexPlan(
    db,
    staff ? [...authIndexPlan, ...staffIndexPlan] : authIndexPlan,
  );
}

export async function installIndexPlan(db, plan) {
  for (const [collection, indexes] of plan) {
    if (indexes.length)
      await db.collection(collection).createIndexes(indexes.map(named));
  }
}
