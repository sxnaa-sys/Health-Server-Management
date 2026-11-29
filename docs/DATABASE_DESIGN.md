# Proposed MongoDB design

The target Atlas database is `manito_health`. Phase 1 defines connection and readiness behavior. Schema details and indexes below are proposals for later approvals.

| Collection              | Proposed purpose and relationships                                                    | Candidate indexes                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `users`                 | Account identity, credential hash, approved role, status                              | Unique normalized sign-in identifier                                                                         |
| `patients`              | Patient identity with an optional account reference for a guardian-assisted dependent | Unique RHU identifier, partial unique `accountId`                                                            |
| `doctors`               | Provider profile referencing a user                                                   | Unique `userId`                                                                                              |
| `services`              | RHU service catalog and active status                                                 | Unique service code                                                                                          |
| `doctor_schedules`      | Doctor availability rules and effective dates                                         | `doctorId + effectiveFrom`                                                                                   |
| `appointment_slots`     | Doctor, UTC interval, capacity and active reservation count                           | Unique `doctorId + startsAt` for canonical slots                                                             |
| `appointments`          | Patient, doctor, service and slot references, status and reservation flag             | Partial unique `patientId + slotId` for active reservations, plus patient/date and doctor/date query indexes |
| `appointment_history`   | Append-only appointment transition events and actor references                        | `appointmentId + createdAt`                                                                                  |
| `patient_records`       | Restricted visit information with patient, author and optional appointment references | `patientId + visitAt`                                                                                        |
| `sms_templates`         | Versioned, localized notification templates                                           | Unique `event + locale + version`                                                                            |
| `sms_logs`              | Minimal send metadata, attempts and provider state                                    | Unique idempotency key, partial unique provider receipt ID where supported                                   |
| `notifications`         | Future account notifications                                                          | `userId + createdAt`                                                                                         |
| `audit_logs`            | Restricted access and change events                                                   | `resourceType + resourceId + createdAt`, `actorId + createdAt`                                               |
| `password_reset_tokens` | Hashed one-time token and expiration                                                  | Unique token hash, TTL on expiration                                                                         |
| `system_settings`       | Validated, versioned configurable values                                              | Unique key                                                                                                   |

## Validation and relationships

Define explicit collection names, required fields, bounds, controlled enum values, timestamps and ObjectId references in Mongoose schemas. Select indexes using query patterns and verify plans with representative synthetic data. Define partial index filters and explicitly provision indexes after approval. Treat duplicate-key errors as conflict outcomes. MongoDB does not enforce cross-collection referential integrity. Validate referenced resources and lifecycle rules in service operations and use transactions for invariants spanning documents.

Store timestamp instants as BSON dates in UTC. Define recurring availability in Manila local time and convert each materialized interval to UTC. Preserve operational meaning for date-only fields explicitly.

## Capacity and double-booking

Represent shared doctor capacity with canonical, non-overlapping slots. Require all appointment paths to use the same inventory and reserve capacity with a conditional atomic increment that succeeds only when the slot is open and its count is below capacity. Use a transaction to couple that update with creation or change of the appointment and its history. Enforce one active patient reservation per slot using a partial unique index. To prevent patient overlaps across doctors, reserve canonical time buckets in a transactional guard with a unique patient/time-bucket index where overlapping bookings are disallowed. Agree on booking granularity and rule exceptions before schema implementation.

Cancellation releases a reservation exactly once under a conditional status transition. Rescheduling reserves the new interval and releases the old one in the same transaction. Retry transient transaction outcomes with bounded policy and stable idempotency keys. Validate behavior under concurrent approval attempts and interrupted processing.

## Privacy and lifecycle

Separate account identity, contact information and clinical content. Store only approved visit information. Define RHU-approved archival, retention and deletion rules per collection, including backups and audit history. Token TTL is cleanup only. Recovery must enforce expiration and single use when consuming the token. Avoid automatic expiry of clinical or audit records before retention approval.

## Phase 4.1 implemented patient collections

See [Patient records foundation](PATIENT_RECORDS_FOUNDATION.md) for the implemented MongoDB collection diagram, access and lifecycle constraints, index plan, and explicit backfill procedure. The existing `patients` collection remains the demographic source.

Phase 4.2 adds bounded directory search keys for normalized first, middle, last, full and first/last names. The existing additive patient migration backfills these keys. Successful changes preserve previous administrative values in the protected `patient_demographic_corrections` collection in the same transaction as profile and audit updates. Operational logs and directory responses exclude previous-value snapshots.

Phase 4.3 uses the existing care, clinical and amendment collections with an additive partial unique clinical entry key. The clinical amendment version index and transactional grant and profile checks protect writes. Effective clinical versions reference the original record, and no finalized clinical history is deleted by archive or revocation.

Phase 4.4 reuses the clinical encounter and amendment collections. Encounter records can pin up to eight finalized vital observations by record ID and revision. Drafts use the MongoDB document version, finalized corrections use append-only clinical revisions, and abandoned drafts retain their original content. Private summaries are constrained by encounter, author and source revision through a partial unique index.

Phase 4.5 extends `patient_summaries` with an explicit audience, release actor and timestamp, source-version snapshot, optional released history and vital-sign snapshots, release version and withdrawal fields. The partial unique released-summary index permits one live release per encounter. `patient_corrections` holds an idempotency UUID, category, requester, optional released-summary reference, status and reviewer metadata. It does not modify a patient profile or clinical record. Both collections use timestamps, Mongoose version checks and transactions for state transitions.
