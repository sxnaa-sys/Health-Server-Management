import mongoose from 'mongoose';

let connecting;
let checking;

export async function connectDatabase(env) {
  if (!env.MONGODB_URI || mongoose.connection.readyState === 1) return;
  connecting ??= mongoose
    .connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB_NAME,
      tls: !(
        env.OTP_PROVIDER === 'simulation' &&
        env.MONGODB_DB_NAME === 'manito_health_registration_dev' &&
        /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(env.MONGODB_URI)
      ),
      tlsAllowInvalidCertificates: false,
      tlsAllowInvalidHostnames: false,
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      socketTimeoutMS: 10000,
      waitQueueTimeoutMS: 2000,
      autoIndex: false,
      autoCreate: false,
      bufferCommands: false,
    })
    .finally(() => {
      connecting = undefined;
    });
  await connecting;
}

export async function isDatabaseReady(connection = mongoose.connection) {
  if (connection.readyState !== 1 || !connection.db) return false;
  checking ??= connection.db
    .command({ ping: 1 }, { timeoutMS: 2000 })
    .then(
      ({ ok }) => ok === 1 && connection.readyState === 1,
      () => false,
    )
    .finally(() => {
      checking = undefined;
    });
  return checking;
}

export function monitorDatabase(logger) {
  mongoose.connection.on('connected', () => logger.info('Database connected'));
  mongoose.connection.on('disconnected', () =>
    logger.warn('Database disconnected'),
  );
  mongoose.connection.on('error', () =>
    logger.warn('Database connection error'),
  );
}

export async function disconnectDatabase() {
  await connecting?.catch(() => {});
  await mongoose.disconnect();
}
