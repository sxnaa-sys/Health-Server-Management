import { createHmac } from 'node:crypto';
import { GuardianRelationship, PatientProfile, User } from '../auth/models.js';
import { guardianAllows, ownsProfile } from '../auth/guardian/permissions.js';
import { mobile } from '../auth/validation.js';
import { isAdult } from '../auth/policy.js';
import {
  patientIsActive,
  patientSource,
  same,
  source,
} from '../appointments/access.js';
import { NotificationPermission } from './models.js';
import { preferredLanguage } from './templates.js';

const ineligible = (reason) => ({ eligible: false, reason });

export function verifiedContactBinding(account, { now, secret }) {
  const number = mobile.safeParse(account.mobileNumber);
  if (
    !number.success ||
    number.data !== account.mobileNumber ||
    account.mobileVerificationProvider !== 'simulation' ||
    !(
      account.mobileVerifiedAt instanceof Date &&
      account.mobileVerifiedAt <= now
    )
  )
    return undefined;
  return createHmac('sha256', secret)
    .update(
      JSON.stringify([
        'manito-notification-contact-v1',
        String(account._id),
        number.data,
        account.mobileVerifiedAt.toISOString(),
      ]),
    )
    .digest('hex');
}

// Used within an already guarded snapshot. The private binding is never projected.
export async function evaluateRecipient(row, options) {
  const { session, now, pilot, lock, accountPermission } = options;
  const patient = await patientSource(row.patientId, session, lock);
  if (!patientIsActive(patient)) return ineligible('PATIENT_UNAVAILABLE');
  const account = await source(
    User,
    row.recipientId,
    'role status mobileNumber mobileVerifiedAt mobileVerificationProvider guardianEligibilityVerifiedAt languagePreference applicationLanguage',
    session,
    lock,
  );
  if (account?.role !== 'PATIENT' || account.status !== 'ACTIVE')
    return ineligible('RECIPIENT_UNAVAILABLE');
  const principal = {
    role: 'PATIENT',
    userId: String(account._id),
    accountStatus: account.status,
  };
  let recipientKind = 'PATIENT';
  let guardianId;
  if (!ownsProfile(principal, patient)) {
    const relation =
      row.guardianId ??
      (
        await GuardianRelationship.findOne({
          guardianAccountId: account._id,
          dependentPatientProfileId: patient._id,
          status: 'APPROVED',
        })
          .select('_id')
          .session(session)
          .lean()
      )?._id;
    const guardian = await source(
      GuardianRelationship,
      relation,
      'guardianAccountId dependentPatientProfileId status identityReviewRequired approvedScopes expiresAt revokedAt reviewMode',
      session,
      lock,
    );
    if (
      !guardianAllows(
        principal,
        guardian,
        patient,
        'VIEW_APPOINTMENTS',
        pilot,
        now,
      ) ||
      !guardianAllows(
        principal,
        guardian,
        patient,
        'REMINDER_PREFERENCES',
        pilot,
        now,
      )
    )
      return ineligible('AUTHORITY_UNAVAILABLE');
    const verified = account.guardianEligibilityVerifiedAt;
    if (!(verified instanceof Date && verified <= now)) {
      const owned = await PatientProfile.findOne({
        accountId: account._id,
        status: { $ne: 'ARCHIVED' },
        archivedAt: { $exists: false },
      })
        .select('_id')
        .session(session)
        .lean();
      const adult = await patientSource(owned?._id, session, lock);
      if (
        !ownsProfile(principal, adult) ||
        !patientIsActive(adult) ||
        !isAdult(adult.dateOfBirth, now)
      )
        return ineligible('AUTHORITY_UNAVAILABLE');
    }
    recipientKind = 'GUARDIAN';
    guardianId = guardian._id;
  }
  if (
    (row.recipientKind && row.recipientKind !== recipientKind) ||
    (row.guardianId && !same(row.guardianId, guardianId))
  )
    return ineligible('AUTHORITY_UNAVAILABLE');

  const contactBinding = verifiedContactBinding(account, options);
  if (!contactBinding) return ineligible('CONTACT_UNAVAILABLE');
  if (row.contactBinding && row.contactBinding !== contactBinding)
    return ineligible('CONTACT_CHANGED');

  const accountGrant = await NotificationPermission.findOne({
    patientId: null,
    recipientId: account._id,
    type: null,
    channel: row.channel,
  })
    .select('_id')
    .session(session)
    .maxTimeMS(2000)
    .lean();
  const explicit =
    accountPermission || row.requiresAccountPermission || Boolean(accountGrant);
  const permission = explicit
    ? accountGrant
    : await NotificationPermission.findOne({
        patientId: patient._id,
        recipientId: account._id,
        type: row.type,
        channel: row.channel,
      })
        .select('_id')
        .session(session)
        .maxTimeMS(2000)
        .lean();
  const current = await source(
    NotificationPermission,
    permission?._id,
    'decision provenance recordedAt contactBinding disclosureVersion',
    session,
    lock,
  );
  if (
    !current ||
    current.provenance !==
      (explicit ? 'SYNTHETIC_RECIPIENT' : 'SYNTHETIC_FIXTURE') ||
    !(current.recordedAt instanceof Date && current.recordedAt <= now)
  )
    return ineligible('PERMISSION_REQUIRED');
  if (current.decision !== 'GRANTED') return ineligible('PERMISSION_WITHDRAWN');
  if (
    explicit &&
    (current.contactBinding !== contactBinding ||
      current.disclosureVersion !== 'APPOINTMENT_SMS_V1')
  )
    return ineligible('PERMISSION_REQUIRED');
  return {
    eligible: true,
    requiresAccountPermission: explicit,
    recipientKind,
    guardianId,
    contactBinding,
    language: preferredLanguage(
      account.languagePreference ?? account.applicationLanguage,
    ),
  };
}
