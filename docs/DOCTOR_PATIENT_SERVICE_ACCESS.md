# Phase 5.5 Doctor and Patient Service Access

Phase 5.5 extends the isolated synthetic staff pilot. Doctors can view their professional profiles, schedules and service assignments, edit their biographies and submit schedule proposals. Administrators review proposals and control publication. Patients and authorized Guardians can browse an authenticated directory of approved services and professional profiles.

## Repository integration

Phase 5.4 already contained a schedule evaluator, Doctor eligibility, transactions and per-Doctor schedule revisions. The catalog already supported publication and invalidated publication on a biography or service edit. Phase 5.5 connects these services to the portals. The historical basic Doctor profile endpoint still serves its existing callers. Legacy staff accounts continue to authenticate and use their authorized clinical functionality. An incomplete professional profile directs the Doctor to an Administrator.

| Area                                                               | Files                                                                                                                                                            |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staff and directory routes and projections                         | `server/src/service-access/{routes,doctor,directory}.js`                                                                                                         |
| Request persistence, validation, decisions and readiness           | `server/src/service-access/{requests,indexes}.js`                                                                                                                |
| Existing authentication, Guardian context, Doctor and audit models | `server/src/auth/{login,models,policy}.js`, `server/src/auth/guardian/routes.js`                                                                                 |
| Existing catalog, service publication and scheduling integration   | `server/src/catalog/{models,service,service-directory,service-management}.js`, `server/src/scheduling/service.js`                                                |
| Staff self-service, request review and Patient directory screens   | `client/src/features/service-access/` with links in `StaffSetup.jsx`, `PatientPortal.jsx` and `PatientChrome.jsx`                                                |
| Shared schedule fields and service publication controls            | `client/src/features/admin/{DoctorSchedules,ServiceManagement}.jsx`                                                                                              |
| Localization                                                       | `client/src/locales/{en,fil}.json`                                                                                                                               |
| Verification                                                       | `server/src/service-access/requests.test.js`, `server/test/service-access.{integration,browser}.js`, `scripts/{check-catalog-indexes,test-auth-integration}.mjs` |

## Doctor self-service and publication

The Doctor workflow derives ownership from the MFA-verified account. The private projection shows professional name and title, business identifier, specialty names, biography, operational and license review status, publication state, and a masked license. The existing license reveal remains Administrator-only. Biography is the sole editable field. Writes compare the current professional version and record an audit event. An accepted edit withholds the public profile until explicit approval of the latest version. An approved biography snapshot is not retained.

My Schedule uses the established Manila interval engine. Schedule review status and present operational eligibility constrain usable hours. Configured intervals, breaks, effective intervals, and usable intervals are displayed separately. The schedule is read-only through the Doctor role. My Services lists that Doctor’s present and historical assignments, with eligibility recalculated from the current Doctor, service, category and assignment.

Administrators approve service content with a version for the service and its category. Publish and withdraw use the existing catalog transaction and audit. Services are private by default. Editing details, withdrawing approval, inactivation or archival clears visibility. Category changes invalidate approval until the current category version is reviewed. Restoration returns inactive and private. An approved active service with no eligible assigned Doctor stays visible with a Currently unavailable label.

Doctor publication binds current professional and specialty content. A biography revision or other change that invalidates the existing approval removes the affected profile from directory results. Current operational eligibility is independently required. Published relationships additionally require a current active assignment and passing publication checks on both endpoints. Deliverability may include eligible assigned Doctors with private profiles. Their identities and assignments remain private. Opaque UUID references are assigned when published. Legacy entries without such a reference require explicit publication approval before directory exposure.

## Availability request lifecycle

The new `doctor_availability_requests` collection links a request to the existing Doctor profile and submitting account. The request document keeps the validated immutable proposal, encountered schedule revision, inclusive Manila dates, restricted reason, status, concurrency version and attribution. An approved request references the resulting weekly version or exception in the existing schedule collections. Audit records use `AVAILABILITY_REQUEST` with a request reference and structured outcome. Full proposals and reasons remain outside logs and general audit summaries.

A request begins Pending. Approval, rejection and withdrawal are terminal. A Doctor may withdraw their own Pending request. The Administrator can reject a Pending request with a structured reason and may approve an eligible Doctor's still-current proposal. Submission, rejection and withdrawal do not change approved schedule records. A lifecycle change preserves pending history. A restored Doctor still needs Phase 5.4 schedule review. A stale proposal can be rejected or withdrawn and resubmitted.

| Pending proposal combination            | Conflict rule                                                            |
| --------------------------------------- | ------------------------------------------------------------------------ |
| Weekly and weekly                       | Reject overlapping inclusive effective ranges.                           |
| Weekly and an exception                 | Compatible. The approved exception rules apply.                          |
| Two full-day exceptions                 | Reject intersecting dates.                                               |
| Two partial-day exceptions              | Reject time overlap on the same date. Adjacent endpoints are compatible. |
| Full-day and partial-day                | The full-day proposal must explicitly acknowledge the partial exception. |
| Replacement and replacement             | Reject two on the same date.                                             |
| Replacement and full-day or partial-day | Compatible under existing precedence.                                    |

Submission updates a separate coordination revision on the existing Doctor profile in the same transaction, serializing pending conflict validation without changing the approved schedule revision. It also checks current account and profile, date, interval and break validation, the submitted base revision, and conflicts with approved schedules and exceptions. Weekly changes start tomorrow or later. Exceptions can begin today. Same-day cancellation and history continue through Phase 5.4.

Approval checks Administrator MFA, Pending status and expected request version. It locks the request in the transaction, rechecks Doctor eligibility, review and current schedule revision, reparses the exact saved proposal, then calls the existing Phase 5.4 rule checks and write within that transaction. The Phase 5.4 write compares and advances the Doctor schedule revision, coordinating with direct edits and archival. Staff suspension also updates the Doctor profile, serializing with approval. The decision stores the resulting schedule reference, attribution and audit event, then commits together with the existing schedule events. A failed audit rolls back the entire operation. Expired dates fail validation and are never shifted.

## Authorization and API

All paths below are relative to `/api/auth`. New service access routes use the isolated staff pilot gate and the existing session, CSRF and rate-limit infrastructure. Successful writes use server-derived actors. API reads use role-specific projections and directory responses use `Cache-Control: no-store`.

| Role and route                                                                          | Operation                                                                   |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Doctor GET and POST `/doctor/professional-profile`                                      | Masked own profile and versioned biography edit.                            |
| Doctor GET `/doctor/schedule` and `/doctor/services`                                    | Own schedule window and paginated assignment history.                       |
| Doctor GET and POST `/doctor/availability-requests`                                     | Own filtered history or submission under the current schedule revision.     |
| Doctor GET `/doctor/availability-requests/:id`, POST `/:id/withdraw`                    | Own request detail or versioned withdrawal.                                 |
| Administrator GET `/admin/availability-requests` and `/:id`                             | Counts, filters and review detail with the first seven affected days.       |
| Administrator POST `/admin/availability-requests/:id/approve` and `/:id/reject`         | Confirmed, versioned decision.                                              |
| Administrator POST `/admin/services/:id/publication`                                    | Confirm current Patient-visible content or withdraw publication.            |
| Patient and authorized Guardian GET `/patient/directory/{services,doctors}` and `/:ref` | Published lists, safe filters and details, with optional `profile` context. |

Directory filters and relationship expansion are computed on the server. The directory uses 20 rows per page, bounded filter choices, and at most 20 linked entries on details. Patient projections contain display content and opaque references. Internal identifiers, license, private assignments and schedule details are excluded. The standalone directory is account-level. When the booking workflow supplies a child recipient, the server checks current Guardian authority on every scoped directory request. A removed or revoked child selection clears the child booking view. Directory access adds no clinical grant.

## Database and operation

The read-only check connected to the configured development target `manito_health_registration_dev`. The earlier eight catalog and three scheduling indexes remained missing. The new request and publication plans added five missing indexes. No application document, collection or index was changed.

| Collection                          | New requirements                                                                                                                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doctor_availability_requests`      | `{ doctorId: 1, createdAt: -1, _id: -1 }` for own history, `{ status: 1, createdAt: -1, _id: -1 }` for status review, and `{ doctorId: 1, status: 1, from: 1 }` for pending overlap validation. |
| `doctors` and `healthcare_services` | One unique `{ directoryRef: 1 }` on each, with a partial filter for string references. Missing legacy references are excluded from the index.                                                   |
| `service_categories`                | A content version in the existing classification record. No new index.                                                                                                                          |

Directory reads require both reference indexes. Request writes require the request indexes. Submission and approval also require the scheduling indexes. Service publication uses the existing catalog guard and verifies directory indexes on approval. Biography writes use the existing Doctor catalog guard. The plans are independent so these checks do not gate unrelated authentication and clinical workflows.

```bash
node scripts/check-catalog-indexes.mjs --dry-run
```

For a separately approved synthetic application target, check the exact database name and approve additive index installation before using `--apply`. Review all four plans and resolve conflicts before installing. The command refuses mismatched targets and non-isolated environments. Run the dry-run again after any approved installation.

```bash
# Historical isolated-pilot command retired. Use MANITO_TEST_MONGO_PORT=27563 npm run test:integration for current test coverage.
# Historical database/index installation command retired; do not run against current Atlas configuration.
```

The automated suites used randomly named databases on a dedicated loopback replica set. Initialize a fresh equivalent locally, then start the staff development server and Vite in separate terminals for a manual pilot. The existing staff-local setup guides cover the required MFA and synthetic Guardian switches.

```bash
test_dir=$(mktemp -d /tmp/manito55-mongo.XXXXXX)
mongod --dbpath "$test_dir" --bind_ip 127.0.0.1 --port 27554 --replSet manitoTest
mongosh --norc --host 127.0.0.1 --port 27554 --eval 'rs.initiate({_id:"manitoTest",members:[{_id:0,host:"127.0.0.1:27554"}]})'
# Historical staff-local startup command retired. Current local app startup is npm run dev.
PORT=5000 npm run dev -w client -- --port 5174 --strictPort
```

## Verification and manual checklist

The 97 new keys match across English and Filipino and cover labels, status messages and validation feedback. User-entered content remains in the original language. Dialogs use the shared keyboard and focus behavior. The Patient directory uses the existing portal and responsive navigation.

| Command                                                     | Result                                 |                               Passed | Failed | Skipped |
| ----------------------------------------------------------- | -------------------------------------- | -----------------------------------: | -----: | ------: |
| `npm test`                                                  | Passed                                 |            193 tests across 23 files |      0 |       0 |
| `MANITO_TEST_MONGO_PORT=27554 npm run test:integration`     | Passed                                 |                            13 suites |      0 |       0 |
| `MANITO_TEST_MONGO_PORT=27554 npm run test:records:browser` | Passed                                 | 12 grouped workflows across 6 suites |      0 |       0 |
| `npm run lint`                                              | Passed                                 |                                    — |      — |       — |
| `npm run format:check`                                      | Passed                                 |                                    — |      — |       — |
| `git diff --check`                                          | Passed                                 |                                    — |      — |       — |
| `npm run build`                                             | Passed with existing warnings          |                                    — |      — |       — |
| `node scripts/check-frontend-build.mjs`                     | Passed                                 |                    14 assets checked |      — |       — |
| `node scripts/check-catalog-indexes.mjs --dry-run`          | Connected and reported missing indexes |                                    — |      — |       — |

The final Chromium run passed all existing and new workflows. The preceding full attempt encountered a transient rate-limit response during the existing Guardian fixture. The focused Chromium command also passed both new grouped workflows.

```bash
NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27554 MANITO_RECORD_BROWSER=1 node server/test/service-access.integration.js
```

The workspace build still emits Zod annotation placement and bundle-size warnings. The rollback fixture deliberately generates a sanitized HTTP 500 log. There is no workspace type-check script. Separate manual acceptance, application index installation, live RHU verification and production rollout were unexecuted. Directory relations and filter choices are bounded. Staff may need to refresh after a stale edit and Doctors must withdraw and resubmit stale proposals.

No separate manual acceptance was performed.

- [ ] Sign in as Administrator, Doctor and Patient. Confirm missing professional profile guidance, masked license, read-only protected fields, biography editing, and Administrator reapproval.
- [ ] Review the Doctor’s historical and future schedule, Manila dates, breaks and exceptions. Compare configured, effective and usable hours.
- [ ] Submit each proposal type. Check invalid dates and intervals, conflicting proposals, history, withdrawal and preservation of approved hours.
- [ ] Review affected hours as Administrator. Approve, reject, exercise stale revision feedback, and confirm an archived Doctor’s proposal cannot be approved.
- [ ] Inspect current and historical assignments, and check eligibility after revocation.
- [ ] Publish, withdraw and edit services. Check unavailable messaging, category changes, and published Doctor links. Test Patient search and filters.
- [ ] Switch and revoke authorized Guardian context. Check identity, profile and clinical confidentiality across roles.
- [ ] Review desktop and mobile layouts, English and Filipino labels, keyboard operation, dialog focus, empty states and failures. Check index readiness without applying changes.

## Phase status and RHU decisions

Phase 5.5 is complete for the isolated synthetic pilot. Phase 5 is at five of six subphases, or 83.3%. Four of ten major roadmap phases are complete, or 40%.

RHU approval remains necessary for permitted professional fields, biography review, publication procedures, actual services, professional verification, staffing eligibility, notice periods, schedule review responsibility, working hours, leave rules, Patient terminology, request retention, restricted access, and audit access and retention. Legal and production readiness review remain separate. Appointment slots, booking, walk-in registration, payments, insurance, payroll, leave balances, and new notification channels are deferred. Phase 5.6 Doctor and Service Integration Testing requires separate approval.
