# Phase 4.1 patient records foundation

Phase 4.1 provides MongoDB models, internal service contracts, and explicit migration tooling. Existing registration and guardian enrollment assign new patient identifiers as part of their existing transaction. New clinical and administrative patient routes begin in subsequent approved subphases. The dashboards and approved roles are unchanged.

## Collections

| Collection                                                 | Responsibility and indexes                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `patients`                                                 | Existing PatientProfile. Demographics, contact/address, optional account, original source, lifecycle status, version and archive metadata. Partial unique patient ID and account indexes. Compound DOB/name index for duplicate matching and status/creation index for later directory work. |
| `patient_counters`                                         | Single atomic sequence document. Its primary key is unique and allocation can leave gaps.                                                                                                                                                                                                    |
| `patient_duplicate_reviews`                                | One row per detected candidate pair. Indexed by candidate pair. The reviewer can confirm distinct records, confirm an existing patient, or leave the case open.                                                                                                                              |
| `patient_care_grants`                                      | Doctor, patient, scopes, source, grantor, effective time, expiry and revocation. Indexed for active patient/doctor checks.                                                                                                                                                                   |
| `patient_clinical_records`                                 | One document per allergy assessment, condition, medication history entry, encounter, or vital observation set. Indexed by patient, type, creation date, encounter date and Doctor.                                                                                                           |
| `patient_clinical_amendments`                              | Versioned clinical corrections with author, reason and UTC timestamp. A unique record/version index protects the revision chain.                                                                                                                                                             |
| `patient_clinical_summaries`                               | Separate patient-facing releases with encounter and source version. One released summary per encounter. Withdrawn bodies and replacement links preserve history.                                                                                                                             |
| `users`, `doctors`, `guardian_relationships`, `audit_logs` | Existing identity, Doctor, guardian approval and audit collections. Audit events include a resource type and controlled reason category where applicable.                                                                                                                                    |

```mermaid
erDiagram
    USERS o|--o| PATIENTS : owns
    USERS ||--o{ GUARDIAN_RELATIONSHIPS : requests
    PATIENTS ||--o{ GUARDIAN_RELATIONSHIPS : subject
    USERS ||--o| DOCTORS : identifies
    PATIENTS ||--o{ PATIENT_CARE_GRANTS : scopes
    DOCTORS ||--o{ PATIENT_CARE_GRANTS : receives
    PATIENTS ||--o{ PATIENT_CLINICAL_RECORDS : holds
    PATIENT_CLINICAL_RECORDS ||--o{ PATIENT_CLINICAL_AMENDMENTS : revisions
    PATIENT_CLINICAL_RECORDS ||--o{ PATIENT_CLINICAL_SUMMARIES : encounters
    PATIENTS ||--o{ PATIENT_DUPLICATE_REVIEWS : candidate
```

Collections separate independently growing clinical, review and access histories from demographic data. Embedded address, provenance and measurement data are bounded per document. Finalized content is retained, and amendments store a separate corrected payload. No records or history collections use TTL expiry. Estimate storage growth with synthetic encounter and revision volumes before rollout.

## Identity and administrative controls

Patient IDs use the `MH-000001` format and continue beyond six digits. The backend atomically increments a counter, skips values already held by legacy profiles, and commits the profile and audit writes in a replica set transaction. A partial unique index supports gradual backfill while enforcing uniqueness for assigned identifiers. Archiving keeps the identifier reserved. Identifiers carry no person details and provide no authorization.

Verified online adult and guardian workflows are the only profile creation paths. A guardian can enroll a dependent without creating a separate account for the child. Historical `WALK_IN` and `HISTORICAL_PAPER` registration sources remain readable on existing profiles. Civil dates use Asia/Manila for validation and allow Unicode names. Sex is optional; deployment terminology requires RHU review. Historical clinical entries use the provenance described below. Clinical documentation can still capture authorized encounters without an appointment.

Duplicate detection queries exact normalized first name, last name and birthday with a 25-candidate limit. Unicode normalization, case and common punctuation differences are handled. Middle name, suffix, shared mobile and locality help reviewers assess candidates. Similar names, spelling differences and stale or missing data can cause false positives or missed matches. A match creates an internal review and never merges profiles or exposes hints through public registration. Concurrent registrations may produce records requiring retrospective review. Backfill normalized keys before using the directory at scale.

Profile ownership is established during verified adult self-registration. Guardian authority is separate and requires review. Legacy account-link requests and previously established links are preserved. Duplicate review does not link or merge records.

Archiving retains the account and all record history. It blocks new clinical operations and access to released summaries, revokes existing care grants, and records an audit reason. Restoration is an audited explicit transition. It requires fresh grants for Doctors and applies current guardian permission and eligibility checks. Previously revoked guardian relationships stay revoked.

## Clinical controls

Every clinical operation uses a server-derived principal and an active patient profile. A Doctor must belong to the authenticated account and hold a current scoped grant for the patient. Scopes separate reading, documenting and summary release. Administrators can manage grants and project demographics, while clinical services deny access based on the Administrator role. Appointment references are reserved in the model, and the clinical service rejects them until authoritative assignments exist.

Allergy status distinguishes unknown, explicitly documented no known allergies, and a documented allergy. Conditions and medication history record clinical status and source without making treatment decisions. Vital sign fields have fixed units of mmHg, °C, beats per minute, breaths per minute, percentage, cm and kg. Missing measurements stay absent, numeric strings and non-finite numbers are rejected, and zero can be recorded. No normal-value defaults or clinical alert thresholds are applied.

Historical clinical entries preserve original source details separately from encoding clinician/time. Original dates and authors can be unknown. Draft edits require a matching version. Finalization preserves original clinical content. Corrections require an authorized clinician, a reason and a matching revision, and use an append-only amendment through the service. Underlying database credentials still need least-privilege controls.

Patient summaries use separately written text, an explicit Doctor release and a source version. A subsequent amendment never replaces a release automatically. Update an existing release by withdrawing it and approving a new one. Patients see their own released summaries. Guardians need current eligibility and explicit released-summary scope, and the current guardian review mode is development simulation only.

## Migration and verification

Run a read-only count and conflict inspection with the existing server database configuration.

```sh
node scripts/migrate-patients.mjs --dry-run
```

Before applying take and verify a backup, rehearse against an isolated copy, resolve every reported conflict, choose a maintenance window and pause application writes. Then use explicit operational approval and pass the exact configured database name.

```sh
node scripts/migrate-patients.mjs --apply <configured-database-name>
```

Apply creates additive indexes, raises the atomic counter to at least the highest observed sequence, and fills missing identifiers, names used for search, status and version. Existing identifiers and sources are preserved. Unknown provenance stays unknown. Conflict detection stops the apply path before writes. The operation is rerunnable and does not drop indexes or delete or merge profiles. For rollback, preserve issued identifiers where possible, stop new writes and restore a verified snapshot only using an approved recovery procedure. Startup does not run backfill.

`MANITO_TEST_MONGO_PORT=27489 npm run test:integration` runs the authentication regression suites plus the Phase 4.1 persistence suite against a dedicated loopback replica set named `manitoTest`. Its synthetic migration fixture reported three records, one missing identifier, one duplicate ID group and one broken reference. Apply failed closed until the test removed its deliberately invalid fixture, then updated two profiles. The repeated apply updated zero profiles.

## Release boundaries

Phase 4.2 — Administrator Patient Directory and Management — can build authorized directory, demographic correction, review and archival workflows after explicit approval and index and migration review. Later subphases require separate protected endpoint and browser verification. Before real data use, resolve institutional identity evidence and reconciliation of duplicate records, Doctor assignment, guardian confidentiality and transition to adulthood, release and withdrawal review, retention and lawful erasure, encryption at rest and field-level encryption, backup and incident response. Attachments require approved encrypted object storage, validated uploads, scanning, authorization, size limits, retention and audit coverage.
