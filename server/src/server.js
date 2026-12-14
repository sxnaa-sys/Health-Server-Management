import { defenseEnabled, verifyDefenseDatabase } from './config/defense.js';
import { inspectDefenseIndexes } from './config/defense-indexes.js';
import { notificationScheduler } from './notifications/scheduler.js';
import { createRecoveryRoutes } from './auth/recovery/routes.js';
import { createLoginRoutes } from './auth/login.js';
import { configureRegistration } from './auth/registration/runtime.js';
import mongoose from 'mongoose';
import { createMongoSessionStore, sessionMiddleware } from './auth/session.js';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import {
  connectDatabase,
  disconnectDatabase,
  monitorDatabase,
} from './config/database.js';
import { logger } from './config/logger.js';

function listen(app, port, host) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host);
    server.once('error', reject);
    server.once('listening', () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}

async function start() {
  const env = loadEnv();
  const defense = defenseEnabled(env);
  const production = env.NODE_ENV === 'production';
  if (
    env.REGISTRATION_ENABLED === 'true' &&
    env.OTP_PROVIDER === 'simulation' &&
    !defense &&
    !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(env.MONGODB_URI)
  )
    throw new Error(
      'Simulated registration requires an approved database target',
    );
  monitorDatabase(logger);
  try {
    await connectDatabase(env);
  } catch {
    if (production || defense)
      throw new Error('Required database connection failed');
    logger.warn(
      'Initial database connection failed. Restart after correcting configuration',
    );
  }

  async function defenseReady() {
    if (mongoose.connection.readyState !== 1) return false;
    try {
      return (
        (await verifyDefenseDatabase(env, mongoose.connection.db)) &&
        (await inspectDefenseIndexes(mongoose.connection.db)).every(
          ({ status }) => status === 'compatible',
        )
      );
    } catch {
      return false;
    }
  }
  if (defense && !(await defenseReady()))
    throw new Error(
      'Atlas defense connection, credential, or index verification failed',
    );
  const scheduler = defense ? notificationScheduler(env) : null;

  const auth =
    env.SESSION_SECRET && mongoose.connection.readyState === 1
      ? {
          origin: env.CLIENT_URL,
          sessions: sessionMiddleware(
            env,
            createMongoSessionStore(mongoose.connection, env),
          ),
        }
      : undefined;

  if (env.REGISTRATION_ENABLED === 'true') {
    if (!auth) throw new Error('Registration database is unavailable');
    auth.registration = await configureRegistration(env, mongoose.connection);
  }
  if (env.LOGIN_ENABLED === 'true') {
    if (!auth) throw new Error('Login database is unavailable');
    auth.login = await createLoginRoutes({ env });
    if (env.PASSWORD_RECOVERY_ENABLED === 'true')
      auth.recovery = createRecoveryRoutes({ env });
  }
  const server = await listen(
    createApp({
      production,
      auth,
      trustProxy: env.TRUSTED_PROXY_ADDRESS,
      ...(defense && { isReady: defenseReady }),
    }),
    env.PORT,
    production ? '0.0.0.0' : '127.0.0.1',
  );
  try {
    await scheduler?.start();
  } catch {
    server.close();
    throw new Error('Atlas defense notification scheduler could not start');
  }
  logger.info({ port: env.PORT }, 'HTTP server listening');

  let stopping = false;
  function shutdown(signal) {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Shutting down');
    const deadline = setTimeout(() => {
      server.closeAllConnections();
      process.exit(1);
    }, 15_000);
    deadline.unref();
    server.close(async (error) => {
      try {
        await scheduler?.stop();
        await disconnectDatabase();
        if (error) process.exitCode = 1;
      } catch {
        logger.error('Database shutdown failed');
        process.exitCode = 1;
      } finally {
        clearTimeout(deadline);
      }
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  server.on('error', () => {
    process.exitCode = 1;
    shutdown('HTTP_SERVER_ERROR');
  });
}

start().catch(async (error) => {
  // Only allowlisted environment field names are included in configuration errors.
  const message =
    /^(Invalid environment settings: [A-Z_, ]+|Required database connection failed|Atlas defense connection, credential, or index verification failed|Atlas defense notification scheduler could not start|Simulated registration requires an approved database target)$/.test(
      error.message,
    )
      ? error.message
      : 'Server startup failed';
  logger.error(message);
  process.exitCode = 1;
  await disconnectDatabase().catch(() =>
    logger.error('Database shutdown failed'),
  );
});
