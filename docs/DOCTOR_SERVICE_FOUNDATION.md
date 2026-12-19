# Phase 5.1 Doctor and healthcare service foundation

Phase 5.1 implements internal backend services for the synthetic pilot. The existing application remains the entry point for account management and patient records. The catalog has no HTTP routes or management screens in this phase.

## Existing model and new relationships

The existing DoctorProfile model in the doctors collection remains the professional profile and the reference target of CareGrant, ClinicalRecord, amendments and summaries. The profile has its own MongoDB identifier. A unique accountId links it to one existing User with role DOCTOR. One account may have no profile, a legacy profile without professional details, or one completed profile. Authorization to treat an existing patient still comes from Phase 4 care scope. The Phase 4 lazy care-grant profile remains compatible with incomplete professional profiles.

The account name belongs to the authentication identity. Legacy profile creation may initialize the display name from the account. An authorized Administrator supplies the professional display name when completing the profile. Updates to either name do not synchronize automatically. The services neither provision accounts nor modify passwords, MFA, identity status or existing clinical history.

```mermaid
erDiagram
    User ||--o| DoctorProfile : owns
    DoctorProfile ||--o{ CareGrant : referenced_by
    DoctorProfile ||--o{ ClinicalRecord : authored
    DoctorProfile }o--o| Specialty : primary
    DoctorProfile }o--o{ Specialty : additional
    ServiceCategory ||--o{ HealthcareService : classifies
    DoctorProfile ||--o{ DoctorService : assigned
    HealthcareService ||--o{ DoctorService : offered
    User ||--o{ DoctorService : assigned_by
```

## Prioritized features and acceptance checks

| Feature                      | Implementation                                                                                                                                                   | Acceptance                                                                                                                                    |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and profile         | Extend DoctorProfile in place. Backend-generated Doctor number, Unicode display name, title, specialties, license and biography.                                 | Concurrent requests produce one profile per account. Legacy completion preserves the MongoDB reference and existing clinical access.          |
| Professional verification    | Administrators submit for review, verify or reject. A rejected or unverified profile can enter review. Changing the license resets verification and publication. | MFA, ownership, state transitions, reset and restricted projection assertions.                                                                |
| Configurable classifications | Unique normalized specialty and category codes. Active/inactive status and archival with historical references.                                                  | Archived specialties cannot be newly assigned. A category with active services cannot be made inactive or archived.                           |
| Services                     | Separate service identifier, category, facility-supplied name and description, optional preparation, and estimated duration.                                     | Inputs reject unexpected fields and durations outside 1–1,440 whole minutes. The bounds are technical safeguards.                             |
| Assignments and eligibility  | Explicit Administrator association. One active association per pair with many-to-many support.                                                                   | Concurrent duplicates fail and independent associations coexist. Current status and verification are evaluated independently of patient care. |
| Publication and archival     | Explicit publication review, approved response projections, transactional archive and restore.                                                                   | New and changed content is private. Archive and restore preserve identifiers and recorded relationships.                                      |

IDs follow MH-D-000001 and MH-S-000001 formats. The catalog_counters collection uses a separate atomic sequence per prefix, allocated in the same transaction as creation or legacy completion. IDs are independent of emails, mobile numbers and licenses. Database uniqueness covers both identifiers. Ordinary edits cannot change the Doctor ID or account association.

## Authorization, visibility and lifecycle

Internal management operations require a server-authenticated Administrator principal, completed MFA, and a current active matching account. Doctor own-profile retrieval and biography editing require equivalent Doctor authentication plus matching ownership. The password-only development Administrator exception does not authorize catalog operations. Callers must derive context from the established authentication middleware and supply a server correlation UUID.

Administrator projections may include the license and current review details. The Doctor own-profile projection excludes the full license and review notes. Public Doctor projections allow the approved professional display name, title, biography and specialty names/codes. A specialty content edit, including archive or restoration, invalidates the corresponding public projection until reapproved. Public service projections allow approved name, description, preparation and duration. Publication needs explicit approval, and profile and service content changes clear it. Treat approved biography and descriptions as plain text when building future interfaces. Public service associations on Doctor profiles are deferred.

Manual verification is an internal pilot decision. Review metadata stores the current decision, reviewer, UTC date and restricted notes. Audit events preserve the history of review transitions without storing license values or review notes. The pilot permits repeated license numbers because licensing namespaces and duplicate policy require RHU confirmation. License fields are excluded from ordinary queries and are restricted to explicit internal access. Field-level encryption and key management for real records require separate approval.

Doctor service delivery eligibility requires a current active Doctor account with MFA enrolled, complete active unarchived profile, verified license, active primary specialty, active unarchived service and category, and an active assignment. Additional specialties do not confer eligibility. Account suspension, inactive or unavailable operational status, incomplete verification and inactive relationships prevent eligibility. The check is a current database snapshot for catalog use. A future scheduling operation must recheck eligibility within its own transaction. Clinical permissions never derive from catalog status.

Archival preserves references and stores actor, reason and time. Archiving a Doctor profile or service deactivates its active assignments in the same transaction. Restoration is inactive and private, preserves the identifier, and does not restore verification or assignments. Inactive and archived assignment records remain available for administrative history. A new assignment creates a new historical row. Auth accounts, clinical documents and care grants are outside catalog lifecycle operations.

Audit events reuse audit_logs and include event, UTC time, actor and role, resource reference where appropriate, outcome, and correlation ID. Approved reason codes cover archive and restore. Mutation and audit persistence share transactions. Privileged database users can modify MongoDB data, as covered in the Phase 4.6 security report.

## Index initialization

| Collection          | Index plan                                                                                                              |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| doctors             | Existing unique accountId and new partial unique Doctor ID for string values. Legacy profiles without an ID stay valid. |
| doctor_specialties  | Unique normalized code.                                                                                                 |
| service_categories  | Unique normalized code.                                                                                                 |
| healthcare_services | Unique service ID and category/status lookup for active dependencies.                                                   |
| doctor_services     | Partial unique Doctor/service pair for ACTIVE rows and separate Doctor/status and service/status relationship queries.  |
| catalog_counters    | Default unique MongoDB _id for each counter.                                                                            |

Phase 5.1 adds no startup seeding, account backfill or clinical migration. Install indexes before introducing catalog write entry points. Use an existing synthetic loopback pilot configuration from the [authentication test guide](AUTHENTICATION_TEST_GUIDE.md). Run inspection first, review conflicts, then explicitly apply the additive index plan. The apply command is gated to the existing isolated simulated development configuration and requires the exact database name.

```sh
# Historical isolated-pilot command retired. Use MANITO_TEST_MONGO_PORT=27563 npm run test:integration for current test coverage.
# Historical database/index installation command retired; do not run against current Atlas configuration.
```

Index creation is additive and can be rerun. Conflicts stop the operation without rewriting documents or dropping indexes. The catalog services are independent of registration startup. For rollback, keep the additive indexes and data while disabling any future catalog caller. Existing accounts and clinical references remain usable without the catalog.

## Run and verify

Start the synthetic local pilot with the development API on port 5000 and the client origin set for port 5174 in the pilot configuration.

```sh
# Historical staff-local startup command retired. Current local app startup is npm run dev.
PORT=5000 npm run dev -w client -- --port 5174 --strictPort
```

Use a fresh loopback replica set with an unused port. As in the [Phase 4.6 guide](PATIENT_RECORDS_SECURITY.md), the name is manitoTest. Substitute 27551 for the MongoDB port in those setup commands. Keep the Chromium fixture port 27347 free.

```sh
npm run lint
npm run format:check
git diff --check
npm test
npm run build
node scripts/check-frontend-build.mjs
MANITO_TEST_MONGO_PORT=27551 npm run test:integration
MANITO_TEST_MONGO_PORT=27551 npm run test:records:browser
```

To exercise only the catalog in an isolated process, run NODE_ENV=test MANITO_TEST_MONGO_PORT=27551 node server/test/catalog.integration.js. The suite installs and rechecks indexes, uses random synthetic namespaces, and verifies profile completion, assignments, and lifecycle through the internal service API. There is no UI to enter catalog data. In the application, manually verify existing staff logins with TOTP and authorized Doctor record access as described in the Phase 4.6 guide.

## Later integration and RHU policy

Phase 5.2 will need approved administrative routes, fresh proof where applicable, field-level display rules, and an explicit Administrator workflow to complete existing accounts in place. Phase 5.4 can link future availability records to DoctorProfile using Asia/Manila for facility-local interpretation and UTC for ordinary event timestamps. Phase 6 will need a scheduling policy and transactional rechecks. Estimated service minutes do not represent reserved capacity. Services that need different staffing arrangements require scope and policy decisions.

RHU confirmation is required for license review, duplicate license namespaces, professional titles and retention, specialty classification, actual service categories and offerings, duration and preparation guidance, non-Doctor staffing, public content, eligibility, and archive and restore policy. Walk-in registration, booking and scheduling remain outside Phase 5.1. The synthetic pilot results neither establish eligibility in an external licensing registry nor authorize handling real records.

## Completion and file inventory

The synthetic foundation passed 175 workspace tests across 19 files, nine isolated MongoDB integration suites and the Chromium regression workflows for Administrator, Doctor, Patient and guardian. The final runs had zero failures or skipped tests. Lint, formatting, whitespace checks, production build and preview isolation passed. The build repeated the Phase 4.6 Zod annotation and chunk-size warnings. No separate type-check command exists. The catalog index functions were verified against the isolated replica set. The operator index command remains for an approved target.

The separate [reference-data initialization](ADDRESS_DATA.md#rhu-reference-catalog-preview) prepares General Practice as the proposed initial active specialty and keeps other proposed specialties and all proposed service categories inactive. It does not verify credentials, activate service offerings, or replace the existing specialty catalog. No records are written to Atlas without explicit approval.

| Change                                              | Files                                                                                                                |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| New catalog implementation and tests                | server/src/catalog/validation.js, models.js, indexes.js, service.js and catalog.test.js                              |
| New tooling, integration and documentation          | scripts/check-catalog-indexes.mjs, server/test/catalog.integration.js and docs/DOCTOR_SERVICE_FOUNDATION.md          |
| Updated authentication and integration registration | server/src/auth/models.js, indexes.js, policy.js and guardian/permissions.js, plus scripts/test-auth-integration.mjs |
| Updated documentation                               | docs/DEVELOPMENT_PLAN.md, CHANGELOG.md, DATABASE_DESIGN.md and SECURITY.md                                           |
| Files removed                                       | None                                                                                                                 |
| Environment configuration or dependencies changed   | None                                                                                                                 |

Phase 5.2 can build on the verified internal services after explicit approval. For authorization and disclosure, the first management routes must use the existing staff session and MFA middleware and the catalog's allowlisted operations. Production enablement and license verification procedures remain separate decisions.
