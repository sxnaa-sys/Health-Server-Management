import { defenseEnabled } from '../../config/defense.js';
import { readFile } from 'node:fs/promises';
import { createVerificationRuntime } from '../runtime.js';
import { installAuthIndexes } from '../indexes.js';
import { createRegistrationRoutes } from './routes.js';
import { catalogSchema } from './validation.js';

export async function loadRegistrationCatalog(env) {
  const simulation = env.OTP_PROVIDER === 'simulation';
  const source = simulation
    ? new URL('./simulation-places.json', import.meta.url)
    : env.REGISTRATION_CATALOG_PATH;
  const catalog = catalogSchema.parse(
    JSON.parse(await readFile(source, 'utf8')),
  );
  if (!simulation && catalog.some(({ id }) => id.startsWith('fixture-')))
    throw new Error('Live registration requires an approved address catalog');
  return catalog;
}

export async function configureRegistration(env, connection) {
  if (env.REGISTRATION_ENABLED !== 'true') return undefined;
  const simulation = env.OTP_PROVIDER === 'simulation';
  const defense = defenseEnabled(env);
  if (
    simulation &&
    !defense &&
    !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(env.MONGODB_URI)
  )
    throw new Error(
      'Simulated registration requires an approved database target',
    );
  const capabilities = await connection.db.admin().command({ hello: 1 });
  if (!capabilities.setName && capabilities.msg !== 'isdbgrid')
    throw new Error('Registration requires transaction-capable MongoDB');
  const catalog = await loadRegistrationCatalog(env);
  // Explicit simulation is confined to its isolated development namespace.
  // Persistent live enrollment requires an operator-installed index plan.
  if (simulation && !defense)
    await installAuthIndexes(connection.db, {
      staff: env.STAFF_MFA_ENABLED === 'true',
    });
  else if (!defense) {
    const { inspectAuthIndexes } = await import('../indexes.js');
    const plan = await inspectAuthIndexes(connection.db);
    if (
      plan.some(({ existing, planned }) =>
        planned.some(
          (index) => !existing.some(({ name }) => name === index.name),
        ),
      )
    )
      throw new Error(
        'Registration indexes must be installed before enabling enrollment',
      );
  }
  const codes = new Map();
  const deliver = simulation
    ? ({ challengeId, code }) => {
        const now = Date.now();
        for (const [id, row] of codes)
          if (row.expiresAt <= now) codes.delete(id);
        if (codes.size >= 512) codes.delete(codes.keys().next().value);
        codes.set(challengeId, { code, expiresAt: now + 300_000 });
      }
    : undefined;
  const codeFor = (id) => {
    const row = codes.get(id);
    if (!row || row.expiresAt <= Date.now()) {
      codes.delete(id);
      return undefined;
    }
    return row.code;
  };
  const verifier = createVerificationRuntime(env, { deliver });
  return createRegistrationRoutes({ env, catalog, verifier, codeFor });
}
