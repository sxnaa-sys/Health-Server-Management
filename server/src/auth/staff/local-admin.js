import { defenseEnabled } from '../../config/defense.js';

export function isolatedAdminEnvironment(env) {
  return (
    env.NODE_ENV === 'development' &&
    env.MONGODB_DB_NAME === 'manito_health_registration_dev' &&
    /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(env.MONGODB_URI ?? '') &&
    /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(
      env.CLIENT_URL ?? '',
    ) &&
    env.LOGIN_ENABLED === 'true' &&
    env.REGISTRATION_ENABLED === 'true' &&
    env.OTP_PROVIDER === 'simulation' &&
    !env.TRUSTED_PROXY_ADDRESS
  );
}

export const staffWorkflowEnvironment = (env) =>
  isolatedAdminEnvironment(env) || defenseEnabled(env);

export function localAdminPasswordEnabled(env) {
  return (
    env?.ADMIN_LOCAL_PASSWORD_LOGIN === 'true' && isolatedAdminEnvironment(env)
  );
}

export function localAdminRequest(req, account, env) {
  return (
    localAdminPasswordEnabled(env) &&
    account?.role === 'ADMIN' &&
    account.adminLocalOnly === true &&
    Boolean(account.username) &&
    ['127.0.0.1', 'localhost'].includes(req.hostname) &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(
      req.socket?.remoteAddress,
    ) &&
    ![
      'forwarded',
      'x-forwarded-for',
      'x-forwarded-host',
      'x-forwarded-proto',
    ].some((name) => req.get(name))
  );
}
