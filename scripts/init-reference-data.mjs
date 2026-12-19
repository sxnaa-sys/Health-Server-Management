import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isAbsolute, relative, resolve } from 'node:path';
import mongoose from 'mongoose';
import { loadEnv } from '../server/src/config/env.js';
import { AuditLog, User } from '../server/src/auth/models.js';
import { ServiceCategory, Specialty } from '../server/src/catalog/models.js';
import {
  initializeReferenceData,
  proposedServiceCategories,
  proposedSpecialties,
  referenceInitializationPlan,
} from '../server/src/catalog/reference-data.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
};
const apply = flag('--apply');
const preview = flag('--preview') || !apply;
const databaseName = value('--database');
const uriFile = value('--uri-file');
const actorId = value('--actor');
const confirmed = value('--confirm');
if (apply) {
  throw new Error(
    'Direct CLI writes are disabled: this process cannot verify a recent MFA-authenticated Administrator session. Use a protected application workflow when one is available.',
  );
}
if (
  args.some(
    (arg) =>
      arg.startsWith('--') &&
      !['--apply', '--preview'].includes(arg) &&
      !['--database', '--uri-file', '--actor', '--confirm'].includes(arg),
  ) ||
  (apply && preview) ||
  (apply && (databaseName !== 'manito_health' || confirmed !== 'manito_health'))
) {
  throw new Error(
    'Usage: node scripts/init-reference-data.mjs --preview [--uri-file <owner-only-file>]',
  );
}

function printPlan(specialties, categories) {
  process.stdout.write(
    JSON.stringify(
      {
        database: 'manito_health',
        mutations: apply ? 'explicitly requested' : 'none (preview)',
        specialties,
        serviceCategories: categories,
      },
      null,
      2,
    ) + '\n',
  );
}

if (!uriFile) {
  if (apply)
    throw new Error('An owner-only Atlas maintenance URI file is required');
  printPlan(
    proposedSpecialties.map((row) => ({
      ...row,
      action: 'review-existing-before-create',
    })),
    proposedServiceCategories.map((row) => ({
      ...row,
      action: 'review-existing-before-create',
    })),
  );
  process.exit(0);
}

const credentialPath = resolve(uriFile);
if (
  !isAbsolute(uriFile) ||
  relative(root, credentialPath).split(/[\\/]/)[0] !== '..'
)
  throw new Error('The maintenance URI file must be outside the repository');
const metadata = await stat(credentialPath);
if ((metadata.mode & 0o077) !== 0)
  throw new Error('The maintenance URI file must be owner-only (mode 600)');
const uri = (await readFile(credentialPath, 'utf8')).trim();
if (!/^mongodb(?:\+srv)?:\/\//.test(uri))
  throw new Error('The maintenance URI file is invalid');
const appEnv = loadEnv();
const appUri = new URL(appEnv.MONGODB_URI);
const maintenanceUri = new URL(uri);
if (
  appEnv.MONGODB_DB_NAME !== 'manito_health' ||
  maintenanceUri.hostname !== appUri.hostname
)
  throw new Error(
    'The application and maintenance URIs must target ManitoHealth/manito_health',
  );
if (apply && maintenanceUri.username === appUri.username)
  throw new Error(
    'Active initialization requires a separate maintenance credential',
  );

try {
  await mongoose.connect(uri, {
    dbName: 'manito_health',
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 5000,
  });
  const [currentSpecialties, currentCategories] = await Promise.all([
    Specialty.find({}).select('code name status').lean(),
    ServiceCategory.find({}).select('code name status').lean(),
  ]);
  const specialtyPlan = referenceInitializationPlan(
    'SPECIALTY',
    proposedSpecialties,
    currentSpecialties,
  );
  const categoryPlan = referenceInitializationPlan(
    'SERVICE_CATEGORY',
    proposedServiceCategories,
    currentCategories,
  );
  if (preview) {
    printPlan(specialtyPlan, categoryPlan);
  } else {
    if (!actorId || !/^[a-f\d]{24}$/i.test(actorId))
      throw new Error(
        'An existing active Administrator account ID is required',
      );
    const result = await initializeReferenceData({
      Specialty,
      ServiceCategory,
      AuditLog,
      User,
      actorId,
      requestId: randomUUID(),
    });
    printPlan(result.specialties, result.serviceCategories);
    process.stdout.write(
      `Initialized ${result.created.length} new reference records; existing entries were preserved.\n`,
    );
  }
} finally {
  await mongoose.disconnect();
}
