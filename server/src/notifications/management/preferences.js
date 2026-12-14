import { AuditLog, User } from '../../auth/models.js';
import { mobile } from '../../auth/validation.js';
import { source } from '../../appointments/access.js';
import { verifiedContactBinding } from '../authorization.js';
import { NotificationPermission } from '../models.js';
import { notificationMode } from '../provider-contract.js';
import { fail } from '../rules.js';
import { disclosureVersion } from './config.js';
import { notificationManagementStore } from './store.js';

export function notificationPreferences(env, clock) {
  const transact = notificationManagementStore(env, clock);
  const use = (ctx, work, lock = false) =>
    transact(
      'PATIENT',
      ctx,
      async (options) => {
        const { principal, session } = options;
        const account = await source(
          User,
          principal.userId,
          'mobileNumber mobileVerifiedAt mobileVerificationProvider languagePreference applicationLanguage',
          session,
          false,
          2000,
        );
        const scope = {
          recipientId: principal.userId,
          channel: 'SMS',
          patientId: null,
          type: null,
        };
        const permission = await NotificationPermission.findOne(scope)
          .select('+contactBinding')
          .session(session)
          .maxTimeMS(2000);
        const binding = verifiedContactBinding(account, options);
        return work({ ...options, account, scope, permission, binding });
      },
      { lock, readiness: 'preferences' },
    );

  const status = ({ account, permission, binding, now }) => ({
    maskedDestination: mobile.safeParse(account.mobileNumber).success
      ? '•••• ' + account.mobileNumber.slice(-4)
      : undefined,
    verified:
      account.mobileVerifiedAt instanceof Date &&
      account.mobileVerifiedAt <= now,
    eligibleDestination: Boolean(binding),
    permissionGranted: Boolean(
      binding &&
      permission?.decision === 'GRANTED' &&
      permission.provenance === 'SYNTHETIC_RECIPIENT' &&
      permission.recordedAt instanceof Date &&
      permission.recordedAt <= now &&
      permission.disclosureVersion === disclosureVersion &&
      permission.contactBinding === binding,
    ),
    disclosureVersion,
    language: account.languagePreference ?? null,
    applicationLanguage: account.applicationLanguage ?? 'en',
    simulation: notificationMode(env) === 'simulation',
  });

  const audit = (
    ctx,
    { session, now, principal },
    eventType,
    notificationPreference,
  ) =>
    AuditLog.create(
      [
        {
          eventType,
          resourceType: 'NOTIFICATION_PREFERENCE',
          actorAccountId: principal.userId,
          targetReference: principal.userId,
          requestId: ctx.requestId,
          occurredAt: now,
          outcome: 'SUCCESS',
          metadata: { role: 'PATIENT' },
          notificationPreference,
        },
      ],
      { session },
    );

  return {
    read: (ctx) => use(ctx, status),
    permission(ctx, grant) {
      return use(
        ctx,
        async (options) => {
          const { scope, binding, now, session } = options;
          if (grant && !binding) fail('NOTIFICATION_CONTACT_UNAVAILABLE');
          if (
            grant
              ? status(options).permissionGranted
              : options.permission?.decision === 'WITHDRAWN'
          )
            return status(options);
          const permission =
            options.permission ??
            new NotificationPermission({
              recipientId: scope.recipientId,
              channel: scope.channel,
              provenance: 'SYNTHETIC_RECIPIENT',
            });
          permission.decision = grant ? 'GRANTED' : 'WITHDRAWN';
          permission.disclosureVersion = disclosureVersion;
          permission.contactBinding = grant
            ? binding
            : permission.contactBinding;
          permission.recordedAt = now;
          await permission.save({ session });
          await audit(ctx, options, 'NOTIFICATION_PERMISSION_CHANGED', {
            decision: permission.decision,
            disclosureVersion,
            permissionId: permission._id,
            ...(permission.contactBinding && {
              contactBinding: permission.contactBinding,
            }),
          });
          return status({ ...options, permission });
        },
        true,
      );
    },
    language(ctx, language, field = 'languagePreference') {
      return use(
        ctx,
        async (options) => {
          const { account, session, principal } = options;
          if ((account[field] ?? null) === language) return status(options);
          await User.updateOne(
            { _id: principal.userId },
            language
              ? { $set: { [field]: language } }
              : { $unset: { [field]: '' } },
            { session, runValidators: true },
          );
          await audit(ctx, options, 'NOTIFICATION_LANGUAGE_CHANGED', {
            language: language ?? 'DEFAULT',
            languageScope:
              field === 'applicationLanguage' ? 'APPLICATION' : 'NOTIFICATION',
          });
          return status({
            ...options,
            account: { ...account, [field]: language },
          });
        },
        true,
      );
    },
  };
}
