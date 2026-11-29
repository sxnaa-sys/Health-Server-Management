# Authentication database models

| Collection                | Purpose and indexes                                                                                                                                                                |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                   | Account identity and lifecycle. Partial unique indexes enforce normalized mobile and optional email. Hashes and security version are excluded from normal reads and serialization. |
| `patients`                | Patient demographics, separate optional account ID and calendar-date birth date. Partial unique account reference.                                                                 |
| `doctors`                 | Professional display profile with unique account reference.                                                                                                                        |
| `guardian_relationships`  | Account-to-dependent relationship. Partial unique compound key covers pending and approved relationships.                                                                          |
| `verification_challenges` | One active row per keyed scope, with a distinct challenge UUID. TTL on `purgeAt` deletes temporary metadata after the application or provider window.                              |
| `auth_sessions`           | Express session records and TTL on `expires`. Authenticated requests also check logical expiration.                                                                                |
| `auth_rate_counters`      | Atomic marked request windows using keyed identifiers. TTL on `resetAt`.                                                                                                           |
| `audit_logs`              | Allowlisted append operations. Indexes on time and actor/time. Retention remains pending.                                                                                          |

MongoDB references require service-layer verification of account role and authority. Schema definitions include explicit collection names and automatic index creation is disabled. Run `node scripts/check-auth-indexes.mjs` for a read-only comparison before scheduling additive indexes. The existing Atlas database had no matching indexed authentication collections during inspection. No Atlas changes were made. The additive installer successfully created and verified all definitions on isolated MongoDB 8.0.20.

Phase 3.2 adds `pending_registrations`. A unique keyed owner reference binds it to pre-auth state. Partial unique mobile and optional email reservation indexes apply to pending rows, and a 24-hour provisional expiry removes temporary rows only. Activation creates the account and profiles in a MongoDB transaction and clears sensitive pending fields. The user stores the verification provider and server-generated legal acknowledgments. Production authentication rejects a simulated verification provenance.

## Phase 3.4 pilot

The pilot uses `staff_bootstrap` with a unique singleton key and `staff_invitations` with a partial unique digest index. User documents hold select-hidden, redacted MFA ciphertext, pending enrollment, accepted counter, challenge nonce, recovery digests, and Doctor simulation provenance.

## Phase 3.5

Recovery and contact proof digests are bound to the existing session store. Structured sessions index owner, security version and management reference. Audit projection uses actor and target indexes. User documents record private email verification provenance. Apply additive indexes following the existing read-only index review process before rollout.

## Administrator provisioning revision

The User model has an additive partial unique username index, lowercase Administrator identifiers, and a private local-only provenance flag. Existing user documents require no backfill.
