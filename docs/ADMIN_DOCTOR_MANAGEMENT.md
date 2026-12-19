# Phase 5.2 Administrator Doctor management

## Scope and repository review

The existing Administrator portal, staff invitation and account lifecycle routes, TOTP session controls, DoctorProfile model, generated IDs and Phase 5.1 catalog services are reused. The Doctor directory is at /admin/doctors, invitation management is at /admin/doctors/invitations, and specialty management is at /admin/specialties. Authentication, patient records and care grants continue through their existing services. Phase 5.1 catalog services remain the source of truth for verification, specialty eligibility, status, publication and archival.

New specialty creation offers bilingual RHU-oriented suggestions or a custom entry. A selection fills the editable code and display name; new specialties default to `INACTIVE`, and deliberate activation remains a separate authorized operation. Suggestions do not verify a Doctor's credentials. External NUCC taxonomy records are not copied into the system. See [reference source review](REFERENCE_DATA_AUTOMATION.md).

| Feature     | Implementation                                                                                                                                                                                                                                                                                                                                                   |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Directory   | Query Doctors by professional or account name and Doctor ID. Filter by specialty, account status, operational status, verification, completeness and archive scope. Results use a stable account-key tie-breaker, 20 records per page and a 999-page maximum. The directory uses an account-based lookup to include Doctors without profiles.                    |
| Statistics  | Current total counts Doctor accounts excluding those with archived profiles. Operationally active counts current profiles marked ACTIVE. Pending counts PENDING_REVIEW. Incomplete counts missing profiles or absent required professional fields. Counts represent the current directory before any search or filters and may overlap.                          |
| Onboarding  | Existing invitation issue, revoke, setup and TOTP flows remain authoritative. Profile completion creates a missing profile or updates a legacy profile in place, retaining the MongoDB and account references. Account and MFA indicators reflect stored account status.                                                                                         |
| Profile     | Overview, Professional Details, Verification, Authentication Account, Publication and Activity. Professional edits use explicit fields. License replacement is optional for existing profiles, and verified license changes require confirmation and reset verification.                                                                                         |
| Specialties | Configurable code, name, description, status and lifecycle. The list indicates existing Doctor references. A confirmed specialty archive preserves those references, prevents new assignment, and invalidates publication or primary-specialty eligibility where applicable. Restoration returns inactive.                                                       |
| Publication | The preview uses the allowed professional display name, title, biography and specialty data from the public projection helper. Approval binds the current profile version and specialty content versions. A profile edit invalidates approval. Suspending a Doctor account clears approval transactionally. Reactivation requires separate publication approval. |
| Archive     | Current and archived directories are separate scopes. Archive and restore require confirmation, reason and current version. Restoration remains inactive and private and preserves profile, account and clinical references. Prior care revocations and inactive service assignments stay in effect.                                                             |
| Activity    | Doctor-specific pagination shows approved event names, timestamp, actor display name, outcome and reason codes. Verification activity is a narrower view. The timeline excludes full audit documents, raw reasons, secrets and unrelated clinical or account events.                                                                                             |

Professional license values are masked by default. Ordinary directory and detail responses only indicate whether a license is present. Reveal uses an explicit POST, a fully authenticated active Administrator, the existing catalog license permission and the existing five-minute recent staff MFA window. To renew the window, sign out and sign back in with staff MFA. The route uses the existing session, CORS, CSRF and rate limit protections. Reveal returns the value only after audit persistence. Responses use no-store. The modal holds the value in memory for up to 20 seconds and clears on close, route or session unmount, or window blur. Browser access cannot retract screenshots or text already copied.

Professional review remains an internal decision. Review reasons are entered separately from the audit reason code. Current restricted notes stay with the profile. Historical review decisions and sanitized reason codes appear in the audit trail. A Doctor may have operational status ACTIVE without being eligible for services or scheduling.

## API and concurrency

Protected routes are under /api/auth. The catalog endpoints are mounted only in the existing isolated staff MFA pilot. The password-only Administrator path keeps its existing account and invitation interactions and cannot use this catalog. Doctor and Patient sessions are denied. The existing staff account management endpoints retain their own recent proof and session revocation behavior.

- GET /admin/doctors, /admin/doctors/statistics and /admin/doctors/readiness provide paginated results, global current counts and the Doctor write-readiness flag.
- GET /admin/doctors/:id reads an existing Doctor account with its optional profile. The account identifier in the URL is scoped to Doctor accounts. The preview and activity children use their own output allowlists.
- POST /admin/doctors/:id/profile, /verification, /operational-status, /publication, /archive and /restore accept strict request shapes and a version. POST /reveal requires recent proof.
- GET /admin/specialties lists current or archived specialties. POST /admin/specialties creates. POST /admin/specialties/:id updates, and POST /admin/specialties/:id/archive or /restore applies a lifecycle transition.
- Existing /staff/invitations and /staff/accounts actions handle invitation and account lifecycle changes.

Catalog writes reuse the Phase 5.1 transactions. The existing Mongoose version is the compare-and-set token. A missing profile uses a null token, and a legacy profile without a version begins at zero. Version checks happen inside transactions and stale operations return 409. Specialty and profile locks preserve eligibility against racing archive and publication decisions. Review history and audit entries retain allowlisted metadata without license values. The application exposes read-only activity, and privileged database operators retain their database-level capabilities.

## Index readiness and initialization

The read-only checker compares ordered keys, uniqueness, sparse and hidden state, partial-filter semantics as stored, and collation against the Phase 5.1 Doctor, specialty, service category, healthcare service and assignment plans. It checks the standard counter collection _id index when the collection exists. MongoDB initializes the default _id index on a new counter collection. The explicit inspection also checks duplicate indicators for planned unique indexes and reports collection, index and issue codes without returning duplicate values.

Phase 5.2 verifies the Doctor profile, specialty and counter constraints before each management mutation. This fresh metadata check never runs the duplicate aggregation on ordinary requests. A missing or conflicting required definition, or an unavailable check, returns a localized 503 for affected mutations. Catalog reads, authentication and patient records remain available when their own dependencies are satisfied. The unrelated service indexes are included in the operator report.

The isolated replica set verified missing and conflicting indexes, a duplicate indicator, and the ready state after applying the additive plan. The read-only check against the configured application database stopped at database connection. Application index readiness remains unverified, and no application index installation or migration was performed.

Run the read-only check first using the approved local pilot environment. Review privileges, duplicate and conflict indicators, and take or verify a recoverable backup before applying. The apply operation requires explicit approval for the named isolated development target and stops on conflicts or duplicate indicators. It adds indexes through the existing maintenance plan. It does not replace, drop or synchronize indexes. Preserve existing data and resolve conflicts using an approved database change.

```sh
# Historical isolated-pilot command retired. Use MANITO_TEST_MONGO_PORT=27563 npm run test:integration for current test coverage.
# Historical database/index installation command retired; do not run against current Atlas configuration.
```

## Run and verify

Set up the approved synthetic staff pilot from the [authentication test guide](AUTHENTICATION_TEST_GUIDE.md). Use API port 5000, client port 5174, and the matching CLIENT_URL. Use the account bootstrap and TOTP enrollment already described in that guide.

```sh
# Historical staff-local startup command retired. Current local app startup is npm run dev.
PORT=5000 npm run dev -w client -- --port 5174 --strictPort
```

For isolated automated tests use a new directory, unused port and replica set named manitoTest. The following commands use port 27551. Browser fixtures also reserve port 27347.

```sh
test_dir=$(mktemp -d /tmp/manito-doctor-test.XXXXXX)
mongod --dbpath "$test_dir" --bind_ip 127.0.0.1 --port 27551 --replSet manitoTest
```

In a separate terminal run the initialization and tests after the replica set has a writable primary.

```sh
mongosh --norc --host 127.0.0.1 --port 27551 --eval 'rs.initiate({_id:"manitoTest",members:[{_id:0,host:"127.0.0.1:27551"}]})'
mongosh --norc --host 127.0.0.1 --port 27551 --eval 'db.hello().isWritablePrimary'
npm run lint
npm run format:check
git diff --check
npm test
npm run build
node scripts/check-frontend-build.mjs
npm exec -- playwright install chromium
NODE_ENV=test MANITO_TEST_MONGO_PORT=27551 node server/test/doctor-management.integration.js
MANITO_TEST_MONGO_PORT=27551 npm run test:integration
MANITO_TEST_MONGO_PORT=27551 npm run test:records:browser
```

Manually use separate browser sessions for the Administrator and a synthetic Doctor. Verify directory statistics and filters, create and assign a synthetic specialty, complete a legacy Doctor profile, confirm fields are masked, and reveal a test license after recent MFA. Verify review, license replacement, publication preview and withdrawal. Submit concurrent edits to see a conflict. Suspend and reactivate the Doctor using the account tab and verify separate operational state and TOTP on the next login. Archive and restore the Doctor using the archived directory and review the activity list. Check keyboards, narrow and wide layouts, and both supported languages.

## Follow-on work and RHU decisions

Confirm actual license review procedure, reason taxonomy, eligible roles, specialty classifications, names and titles, retention, archiving and approved public professional content before real-record use. Deployment and the configured application database index check remain separate operational work. Phase 5.3 remains gated by explicit approval. Healthcare service management, Doctor schedules, self-service, Patient-facing directories and appointments are deferred. Walk-in registration, billing and payments remain excluded.

## Completion report and file inventory

The synthetic checks cover staff TOTP, authenticated Doctor and Patient denials, readiness and duplicate fixtures, legacy completion, masked detail responses, audited reveal, review and replacement, publication invalidation, stale edits and archive/restore. Chromium exercises the Administrator Doctor workflow and specialty, invitation and account workflows, including a separate stale-edit session, Escape and focus return, English and Filipino, and 390 and 1280 CSS pixel layouts. Institutional verification, assistive technology and deployment infrastructure were outside this synthetic run.

| Change                                                                               | Files                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Created                                                                              | client/src/features/admin/DoctorManagement.jsx, server/src/catalog/doctor-directory.js, doctor-management.js and doctor-management.test.js, server/test/doctor-management.integration.js and doctor-management.browser.js, docs/ADMIN_DOCTOR_MANAGEMENT.md |
| Client updates                                                                       | client/src/features/auth/StaffSetup.jsx and client/src/locales/en.json and fil.json                                                                                                                                                                        |
| Server updates                                                                       | server/src/auth/login.js, policy.js, guardian/permissions.js and staff/accounts.js, server/src/catalog/indexes.js and service.js                                                                                                                           |
| Tooling and documentation updates                                                    | scripts/check-catalog-indexes.mjs, scripts/test-auth-integration.mjs, docs/API_SPEC.md, CHANGELOG.md, DEVELOPMENT_PLAN.md and SECURITY.md                                                                                                                  |
| Files removed                                                                        | None                                                                                                                                                                                                                                                       |
| Dependencies, environment variables, database collections or index definitions added | None                                                                                                                                                                                                                                                       |

The catalog uses the pre-existing Mongoose version and Phase 5.1 index plan. The application database remains unchanged. No production migration or configuration change is required for the isolated verification.

Final verification passed with 177 workspace tests across 20 files, all ten isolated MongoDB integration suites, the four Phase 4.6 Chromium role workflows and both new Doctor management Chromium workflows. No tests failed or were skipped in the final runs. Lint, formatting, Git whitespace, production build and preview isolation passed. The build repeated the existing Zod annotation and chunk-size warnings. All 142 Doctor management translation keys match across English and Filipino. The repository has no separate type-check script.

The read-only default application check identified the development database target as manito_health_registration_dev and stopped during database connection. The isolated readiness test independently verified that the write gate distinguishes missing, conflicting and ready index definitions.
