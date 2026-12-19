import {
  catalogServiceCategorySuggestions,
  catalogSpecialtySuggestions,
} from '@manito/shared';

export const proposedSpecialties = [
  ...catalogSpecialtySuggestions.map(({ code, en }) => ({
    code,
    name: en,
    description:
      code === 'GENERAL_PRACTICE'
        ? 'RHU-oriented catalog term; it does not establish or verify a Doctor qualification.'
        : null,
    status: 'INACTIVE',
  })),
];

const categoryWarning =
  'Proposed category only; RHU service offerings require Administrator confirmation before activation.';
export const proposedServiceCategories = [
  ...catalogServiceCategorySuggestions.map(({ code, en }) => ({
    code,
    name: en,
    description: categoryWarning,
    status: 'INACTIVE',
  })),
];

const normalize = (value) =>
  value
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[^a-z0-9]/g, '');
const specialtyAliases = new Map([
  ['GENERAL_PRACTICE', new Set(['generalpractice', 'generalmedicine'])],
]);

export function referenceInitializationPlan(kind, proposed, current) {
  const aliases = kind === 'SPECIALTY' ? specialtyAliases : new Map();
  return proposed.map((candidate) => {
    const byCode = current.find((row) => row.code === candidate.code);
    if (byCode)
      return {
        ...candidate,
        action: 'preserve-existing-code',
        existingCode: byCode.code,
        existingName: byCode.name,
        existingStatus: byCode.status,
      };
    const equivalentNames =
      aliases.get(candidate.code) ?? new Set([normalize(candidate.name)]);
    const equivalent = current.find((row) =>
      equivalentNames.has(normalize(row.name)),
    );
    if (equivalent)
      return {
        ...candidate,
        action: 'reuse-equivalent-existing-name',
        existingCode: equivalent.code,
        existingName: equivalent.name,
        existingStatus: equivalent.status,
      };
    return { ...candidate, action: 'create-if-missing' };
  });
}

export async function initializeReferenceData({
  Specialty,
  ServiceCategory,
  AuditLog,
  User,
  actorId,
  requestId,
}) {
  const actor = await User.findOne({
    _id: actorId,
    role: 'ADMIN',
    status: 'ACTIVE',
    mfaEnabled: true,
  })
    .select('_id role')
    .lean();
  if (!actor) throw new Error('Active MFA-enabled Administrator required');

  for (const Model of [Specialty, ServiceCategory]) {
    const indexes = await Model.collection.indexes();
    if (!indexes.some((index) => index.key?.code === 1 && index.unique))
      throw new Error('Existing unique catalog code index required');
  }

  const [specialtyRows, categoryRows] = await Promise.all([
    Specialty.find({}).select('code name status').lean(),
    ServiceCategory.find({}).select('code name status').lean(),
  ]);
  const plan = [
    ...referenceInitializationPlan(
      'SPECIALTY',
      proposedSpecialties,
      specialtyRows,
    ).map((row) => ({ ...row, Model: Specialty, resourceType: 'SPECIALTY' })),
    ...referenceInitializationPlan(
      'SERVICE_CATEGORY',
      proposedServiceCategories,
      categoryRows,
    ).map((row) => ({
      ...row,
      Model: ServiceCategory,
      resourceType: 'SERVICE_CATEGORY',
    })),
  ];

  const created = await Specialty.db.transaction(async (session) => {
    const inserted = [];
    for (const row of plan) {
      if (row.action !== 'create-if-missing') continue;
      const result = await row.Model.updateOne(
        { code: row.code },
        {
          $setOnInsert: {
            code: row.code,
            name: row.name,
            description: row.description,
            status: row.status,
          },
        },
        { upsert: true, session, runValidators: true },
      );
      if (!result.upsertedId) continue;
      inserted.push({
        id: result.upsertedId,
        code: row.code,
        resourceType: row.resourceType,
      });
    }
    if (inserted.length)
      await AuditLog.create(
        inserted.map(({ id, resourceType }) => ({
          eventType: 'CATALOG_CREATED',
          actorAccountId: actor._id,
          metadata: { role: 'ADMIN', source: 'REFERENCE_DATA_INITIALIZATION' },
          requestId,
          resourceType,
          targetReference: id,
          outcome: 'SUCCESS',
          occurredAt: new Date(),
        })),
        { session },
      );
    return inserted;
  });
  return {
    specialties: referenceInitializationPlan(
      'SPECIALTY',
      proposedSpecialties,
      specialtyRows,
    ),
    serviceCategories: referenceInitializationPlan(
      'SERVICE_CATEGORY',
      proposedServiceCategories,
      categoryRows,
    ),
    created: created.map(({ code, resourceType }) => ({ code, resourceType })),
  };
}
