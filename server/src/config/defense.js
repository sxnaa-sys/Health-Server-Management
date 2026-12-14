export const defenseDatabaseName = 'manito_health_defense';
export const defenseHost = 'manitohealth.roslmia.mongodb.net';
export const defenseReplicaSet = 'atlas-1219xm-shard-0';

export function defenseEnabled(env) {
  if (
    env.DEFENSE_MODE !== 'true' ||
    env.NODE_ENV !== 'development' ||
    process.env.NODE_ENV === 'test' ||
    process.env.NODE_ENV === 'production' ||
    env.MONGODB_DB_NAME !== defenseDatabaseName ||
    !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(env.CLIENT_URL) ||
    env.TRUSTED_PROXY_ADDRESS ||
    env.OTP_PROVIDER !== 'simulation' ||
    env.SMS_MODE !== 'simulation' ||
    env.NOTIFICATION_SMS_MODE !== 'simulation' ||
    env.NOTIFICATION_LIVE_SMS_ENABLED !== 'false' ||
    env.LOGIN_ENABLED !== 'true' ||
    env.REGISTRATION_ENABLED !== 'true' ||
    env.STAFF_MFA_ENABLED !== 'true'
  )
    return false;
  try {
    const uri = new URL(env.MONGODB_URI);
    const allowed = new Set([
      'appname',
      'authsource',
      'retrywrites',
      'w',
      'tls',
    ]);
    return (
      uri.protocol === 'mongodb+srv:' &&
      uri.host === defenseHost &&
      Boolean(uri.username && uri.password) &&
      ['', '/', '/' + defenseDatabaseName].includes(uri.pathname) &&
      !uri.hash &&
      [...uri.searchParams].every(
        ([key, value]) =>
          allowed.has(key.toLowerCase()) &&
          (key.toLowerCase() !== 'tls' || value === 'true') &&
          (key.toLowerCase() !== 'authsource' || value === 'admin') &&
          (key.toLowerCase() !== 'w' || value === 'majority') &&
          (key.toLowerCase() !== 'retrywrites' || value === 'true'),
      )
    );
  } catch {
    return false;
  }
}

export function defenseDatabaseAllowed(env, db) {
  return (
    defenseEnabled(env) &&
    db?.databaseName === defenseDatabaseName &&
    db.client.options.srvHost === defenseHost &&
    db.client.options.tls === true
  );
}

export async function verifyDefenseDatabase(
  env,
  db,
  { application = true } = {},
) {
  if (!defenseDatabaseAllowed(env, db)) return false;
  const hello = await db.command({ hello: 1 }, { timeoutMS: 3000 });
  if (hello.setName !== defenseReplicaSet || hello.isWritablePrimary !== true)
    return false;
  if (!application) return true;
  const { authInfo } = await db.command(
    { connectionStatus: 1 },
    { timeoutMS: 3000 },
  );
  const roles = authInfo?.authenticatedUserRoles;
  return (
    roles?.length === 1 &&
    roles[0].db === defenseDatabaseName &&
    roles[0].role === 'readWrite'
  );
}
