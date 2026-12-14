import mongoose from 'mongoose';
import {
  defenseEnabled,
  verifyDefenseDatabase,
} from '../server/src/config/defense.js';
import { inspectDefenseIndexes } from '../server/src/config/defense-indexes.js';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { stdin, stdout } from 'node:process';
import {
  bootstrapInput,
  localBootstrapInput,
  BootstrapUnavailable,
  provisionFirstAdministrator,
  recoverAdministratorPassword,
} from '../server/src/auth/staff/bootstrap.js';
import {
  connectDatabase,
  disconnectDatabase,
} from '../server/src/config/database.js';
import {
  isolatedAdminEnvironment,
  localAdminPasswordEnabled,
} from '../server/src/auth/staff/local-admin.js';
import { loadEnv } from '../server/src/config/env.js';

async function main() {
  const recovery =
    process.argv.length === 3 && process.argv[2] === '--reset-password';
  if (!stdin.isTTY || !stdout.isTTY || (process.argv.length !== 2 && !recovery))
    throw new Error('Run interactively without credential arguments.');
  const env = loadEnv();
  const localOnly = localAdminPasswordEnabled(env);
  const defense = defenseEnabled(env);
  if (!isolatedAdminEnvironment(env) && !(defense && !recovery))
    throw new Error(
      'Administrator maintenance requires the isolated loopback development database.',
    );
  if (
    recovery
      ? env.ADMIN_PASSWORD_RESET_ALLOWED !== 'true'
      : env.STAFF_BOOTSTRAP_ALLOWED !== 'true' ||
        (!localOnly && env.STAFF_MFA_ENABLED !== 'true')
  )
    throw new Error(
      recovery
        ? 'Set ADMIN_PASSWORD_RESET_ALLOWED=true for this terminal.'
        : 'Set STAFF_BOOTSTRAP_ALLOWED=true and enable local Administrator password login or the staff MFA pilot.',
    );
  let hidden = false;
  const output = new Writable({
    write(chunk, encoding, callback) {
      if (hidden) callback();
      else stdout.write(chunk, encoding, callback);
    },
  });
  output.isTTY = true;
  const terminal = createInterface({ input: stdin, output, terminal: true });
  const abort = new AbortController();
  terminal.once('SIGINT', () => abort.abort());
  const ask = (label) => terminal.question(label, { signal: abort.signal });
  const secret = async (label) => {
    stdout.write(label);
    hidden = true;
    try {
      return await ask('');
    } finally {
      hidden = false;
      stdout.write('\n');
    }
  };
  let input;
  try {
    const confirmationWord = recovery ? 'RESET' : 'PROVISION';
    if (
      (await ask(`Type ${confirmationWord} to continue: `)) !== confirmationWord
    )
      return;
    input = {
      username: await ask('Username: '),
      password: await secret('Password: '),
      confirmation: await secret('Confirm password: '),
    };
  } finally {
    terminal.close();
  }
  const parsed = (localOnly ? localBootstrapInput : bootstrapInput).safeParse(
    input,
  );
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map(({ path }) => path[0]))];
    throw new Error(`Invalid provisioning fields: ${fields.join(', ')}`);
  }
  try {
    await connectDatabase(env);
    if (
      defense &&
      (!(await verifyDefenseDatabase(env, mongoose.connection.db)) ||
        (await inspectDefenseIndexes(mongoose.connection.db)).some(
          ({ status }) => status !== 'compatible',
        ))
    )
      throw new Error('Defense target is not ready');
    if (recovery) {
      await recoverAdministratorPassword(input, {
        allowLocalPassword: localOnly,
      });
      stdout.write(
        'Administrator password reset. Previous sessions revoked.\n',
      );
    } else {
      await provisionFirstAdministrator(input, { localOnly });
      stdout.write(
        localOnly
          ? 'Local Administrator created.\n'
          : 'Administrator created in pending MFA setup.\n',
      );
    }
  } catch (error) {
    if (recovery && error.name === 'ZodError')
      throw new Error(
        'This Administrator account requires a password of at least 15 characters.',
      );
    if (error instanceof BootstrapUnavailable || error?.code === 11000)
      throw new Error(
        recovery
          ? 'No eligible Administrator matches that username.'
          : 'An Administrator or account identifier already exists.',
      );
    throw new Error(
      'Provisioning failed. Check MongoDB access and transaction support.',
    );
  } finally {
    await disconnectDatabase();
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(
    `${error.name === 'AbortError' ? 'Provisioning canceled.' : error.message}\n`,
  );
  process.exitCode = 1;
}
