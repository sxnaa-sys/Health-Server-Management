# Proposed MongoDB design

## Implemented inventory

Use the explicit model collections and the compatibility inventory in `server/src/config/defense-indexes.js` for current definitions. The early proposal below is historical. Run `node scripts/check-application-readiness.mjs` for a bounded configuration, database role and index metadata check. It neither seeds the catalog nor repairs indexes. Compatibility cannot establish record counts, eligibility or publication.

Invitation revocation matches an unexpired pending invitation, clears the digest and appends the audit event in one transaction. The [restore drill](FINAL_DEVELOPMENT.md) compares documents and ordered appointment index definitions in generated loopback namespaces only.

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

## Phase 5.1 Doctor and service collections

The existing doctors collection retains its account and clinical relationship keys. Doctor specialties, service categories, healthcare services and Doctor-service assignments use dedicated collections and an independent catalog counter for generated identifiers. See the implemented relationships, indexes and initialization in [Doctor and healthcare service foundation](DOCTOR_SERVICE_FOUNDATION.md).

## Phase 5.3 service assignment history

Doctor-service associations retain a validated deactivation reason for explicit revocation. Phase 5.3 reuses the existing collections, atomic counters, version tokens and partial active-relationship index. See [Healthcare Service Management](HEALTHCARE_SERVICE_MANAGEMENT.md).

## Phase 5.4 Doctor schedule records

`doctor_weekly_schedules` and `doctor_schedule_exceptions` reference the existing Doctor profile. Each write locks the Doctor through a versioned schedule revision, including archive and restore coordination, and persists the matching audit event in the same transaction. See [Phase 5.4 persistence and lifecycle](DOCTOR_AVAILABILITY_SCHEDULE_MANAGEMENT.md#persistence-and-lifecycle).

## Phase 5.5 availability requests and directory references

`doctor_availability_requests` links a Doctor profile and a submitted proposal to its eventual approved schedule reference. A separate coordination revision on the Doctor profile serializes submissions without changing the approved schedule revision. The existing Doctor and service collections use unique partial indexes for opaque directory references. See [Phase 5.5 database and operation](DOCTOR_PATIENT_SERVICE_ACCESS.md#database-and-operation).

## Phase 5.6 index inventory and transaction retry

Phase 5.6 reuses the existing Phase 5 index plans. The consolidated read-only inventory records ordered keys and options for the catalog, scheduling, request and directory plans. Embedded audit metadata and Doctor publication specialty entries specify their non-versioned representation for safe transaction retries. See [Phase 5 database readiness](PHASE_5_DATABASE_READINESS.md).

## Phase 6.1 appointments

The `appointments` collection references existing Patient, requester, optional Guardian, HealthcareService and Doctor records. The service stores the requested interval, current or last assigned interval, lifecycle version and essential historical service facts. It reuses `catalog_counters` for display IDs and `audit_logs` for placement and decision history. See the [appointment constraints and readiness](APPOINTMENT_FOUNDATION.md#index-inventory-and-readiness) for exact keys and transaction boundaries.

## Phase 6.2 availability reads

Availability derives from approved schedules, their exceptions, current visible catalog records and occupied intervals in the Phase 6.1 `appointments` collection. The read snapshot uses existing indexes and keeps generated opportunities ephemeral. [Availability index dependencies](APPOINTMENT_AVAILABILITY_SLOT_GENERATION.md#bounds-and-reused-indexes)

## Phase 6.3 Patient appointment tracking

The existing appointment collection stores optional historical preparation and Doctor display names. The Patient-facing list uses the non-unique `patientId_1_requested.start_-1__id_-1` index and the existing appointment ID supports scoped detail and withdrawal. [Booking persistence and readiness](PATIENT_GUARDIAN_APPOINTMENT_BOOKING.md#database-and-environment-boundaries)

## Phase 6.4 operational appointment queries

The existing appointment collection supports operational date and status queries. Scoped decision recovery uses a unique partial key on append-only audit events, written in the appointment transaction. [Appointment database readiness](APPOINTMENT_DATABASE_READINESS.md)

## Phase 6.5 Doctor appointments and consultations

The existing `patient_clinical_records.payload.encounter.appointmentId` reference is authoritative for `ENCOUNTER` documents with appointment provenance. A partial unique ObjectId index allows one primary consultation per appointment while preserving unlinked records, absent and null fields, and amendments. The appointment stores actual `startedAt` and `completedAt` separately from the scheduled interval. A Doctor and scheduled-time index supports assigned reads. See the [appointment and consultation relationship](APPOINTMENT_CLINICAL_INTEGRATION.md) and [index inventory](APPOINTMENT_DATABASE_READINESS.md).

## Phase 7.1 notification foundation

Three server-only collections record logical notifications, controlled delivery attempts, and explicit type-scoped permission. The logical notification preserves separate Appointment, Patient and recipient account relationships and uses an immutable reference and committed audit event identity. It keeps minimal scheduling metadata and a private contact binding. Unique reference, logical identity, attempt sequence and permission indexes are verified in the isolated fixture. [Models](NOTIFICATION_FOUNDATION.md) · [Index definitions](NOTIFICATION_DATABASE_READINESS.md)

## Phase 7.2 simulated notification delivery

Notifications store a processing lease, attempt count and due retry time. The existing unique delivery attempt holds one immutable embedded synthetic receipt. A status, retry time and reference index supports bounded invocation. [Readiness and index definitions](NOTIFICATION_DATABASE_READINESS.md)

## Phase 8.1 reporting sources and indexes

Reporting aggregates existing operational collections and appends access audits in `audit_logs`. Five isolated indexes support profile creation, appointment requests, scheduled placement, completion audits and successful simulation receipts. No reporting collection or materialized cache is introduced. [Definitions and readiness](REPORTING_DATABASE_READINESS.md)

## Phase 8.2 Patient reporting

Current demographics group minimal attributes from the existing Patient profile collection. The original profile creation index supports registration ranges. The Phase 8.1 inventory of 54 scoped definitions was reused and reverified. [Database readiness](REPORTING_DATABASE_READINESS.md)

## Phase 8.5 reporting access audit metadata

The existing reporting audit projection adds `REPORT_EXPORT` and optional allowlisted format and locale. Reporting continues to use existing source collections and indexes. [Database readiness](REPORTING_DATABASE_READINESS.md)

## Child Appointments compatibility

Child intake reuses `patients`, `guardian_relationships`, `patient_counters` and `audit_logs`. Optional Guardian review/receipt fields distinguish a potential identity match from actual representation. A transaction updates the existing counter document before matching and reserves a Patient ID only when allocating a distinct child profile. No index definition, backfill, or destructive migration is required. [Compatibility and existing indexes](CHILD_APPOINTMENTS_REFINEMENT.md#database-compatibility)
