# Phase 5.4 Doctor Availability and Schedule Management

The isolated staff pilot adds Administrator-managed weekly schedules, exceptions and effective availability. The Administrator can review an individual week or compare multiple Doctors for one Manila date. The catalog remains the source for operational and service eligibility. Phase 5.5 Doctor and Patient Service Access requires separate approval.

## Repository integration

The existing `doctors` collection already owned Doctor identity and clinical references. The former schedules screen used synthetic preview data. This implementation reuses staff authentication, MFA, authorization and CSRF middleware, MongoDB transactions and audit events, Doctor catalog lifecycle and service assignments, Manila date helpers, paged catalog pickers, and the shared approach to forms, dialogs, and status feedback.

| Area                                                | Files                                                                                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scheduling rules, persistence, operations and reads | `server/src/scheduling/{rules,models,service,queries,indexes,routes}.js`                                                                               |
| Staff route mount, grants, audit fields and enums   | `server/src/auth/login.js`, `auth/guardian/permissions.js`, `auth/models.js`, `auth/policy.js` under `server/src`                                      |
| Operational eligibility and archive transitions     | `server/src/catalog/service.js`                                                                                                                        |
| Administrator interface and localization            | `client/src/features/admin/DoctorSchedules.jsx`, `DoctorManagement.jsx`, `client/src/features/auth/StaffSetup.jsx`, `client/src/locales/{en,fil}.json` |
| Index review and test entry points                  | `scripts/check-catalog-indexes.mjs`, `scripts/test-auth-integration.mjs`                                                                               |
| Tests                                               | `server/src/scheduling/rules.test.js`, `server/test/scheduling.{integration,browser}.js`                                                               |
| Specifications                                      | Development plan, changelog, API specification, database design, security and this report                                                              |

## Persistence and lifecycle

| Collection                   | Fields and relationships                                                                                                                  | Phase 5.4 indexes                                                   |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `doctors`                    | Existing profile ID. Adds `scheduleRevision` and `scheduleReviewRequired`. Missing revision on older profiles is treated as zero.         | Reuses existing indexes.                                            |
| `doctor_weekly_schedules`    | Many effective-dated versions per Doctor profile. Weekday intervals, original end date when superseded, and staff account references.     | `{ doctorId: 1, from: -1, _id: 1 }`                                 |
| `doctor_schedule_exceptions` | Many exceptions per Doctor profile. Type, reason category, optional restricted notes, cancellation boundary and staff account references. | `{ doctorId: 1, from: -1, _id: 1 }` and `{ doctorId: 1, until: 1 }` |
| `audit_logs`                 | Schedule events link to the Doctor by `targetReference` and optionally to the weekly version or exception by `scheduleRecordId`.          | Reuses the existing audit indexes.                                  |

The Doctor-and-start indexes support date-bounded reads and newest-first history. The Doctor-and-end index provides an additional path for exception range queries. Index readiness compares definitions and detects conflicting names or keys. The tests verify missing and conflicting definitions each block schedule mutations while existing staff and Patient workflows remain available. The per-Doctor transaction enforces overlap rules that an index by itself cannot represent.

A weekly record begins as `CURRENT`. A successor can shorten its effective period and mark it `SUPERSEDED`, or mark it `WITHDRAWN` when replacing a future version on the same start date. Supersession preserves the original end, hours, author and creation timestamp. Start and end dates are inclusive, with a null end for an open period. The oldest permitted recurring change begins tomorrow in Manila. Existing Doctors begin with an empty history.

An exception begins as `ACTIVE` and can take effect today or later. Full-day exceptions span up to 366 days. Partial and replacement exceptions apply to one date. Cancellation marks the record `CANCELLED`, retains the original fields, and records the actor, time, reason and effective cancellation date. Future exceptions cancel from their start date. Ongoing exceptions cancel from tomorrow, retaining their effect through today. Expired exceptions remain in history.

Weekly edits, exception changes and restoration review compare the Doctor revision and increment it inside the transaction. Successors and cancellations check the individual record version as well. Archive and restore update the same Doctor document and advance the revision. A failed audit insert rolls back the mutation. Archive blocks schedule mutations and usable intervals. Restore requires explicit schedule review. Review clears the schedule flag and leaves operational standing subject to existing Doctor eligibility.

## Interval rules and evaluation

The stored timezone is `Asia/Manila`. Operational dates are local ISO calendar dates, times are integer minutes from midnight, and intervals are half-open. An end of `24:00` represents the following midnight. The internal UTC conversion uses the corresponding Manila date; audit and mutation timestamps are MongoDB UTC dates. Weeks contain Monday through Sunday. Each day allows up to 12 working intervals and 12 breaks. Working intervals must be nonempty and disjoint. Breaks must be nonempty, disjoint and each contained in one working interval. Adjacent endpoints are allowed. Overnight work can be configured across consecutive dates.

| Proposed exception | Existing full-day                    | Existing partial                                                                                  | Existing replacement                                             |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Full-day           | Reject intersecting dates.           | Require explicit acknowledgment. The impact read returns the count and up to 25 affected entries. | Retain the replacement as history and apply full-day precedence. |
| Partial-day        | Reject.                              | Reject intersecting times.                                                                        | Subtract from the replacement hours when present.                |
| Replacement hours  | Retain under the full-day exception. | Subtract partial time from the replacement.                                                       | Reject a second replacement on the same date.                    |

The evaluation selects the applicable weekly version, uses replacement hours and breaks when present, subtracts breaks, then subtracts partial unavailability. Full-day leave clears the result. Ambiguous or invalid active configuration produces an integrity state and empty intervals. The response exposes configured hours, effective intervals, operational intervals after Doctor and review checks, and usable intervals after the optional service check. It reports a missing schedule, non-working date, leave, working time, or integrity issue. A partial exception that makes no change to the resulting work can be flagged.

Usable intervals require current operational eligibility and cleared schedule review. Supplying a service further requires an active service and category and a current assignment. The daily comparison can show all Doctors, only eligible Doctors, or only ineligible Doctors for the chosen service. Service eligibility filtering runs before pagination. Ineligible Doctors in the comparison retain their configured hours and show empty service-specific usable intervals. Clinical permissions and Doctor authentication continue through their existing independent checks.

## API and authorization

All endpoints are under `/api/auth/admin/schedules` in the isolated staff MFA pilot. Administrator schedule permission is required for directory, availability, configuration and exception details. Activity requires the catalog audit permission. Doctor and Patient principals are denied, including patients with guardian access. State-changing requests use the existing CSRF protection. Mutations return a conflict for stale state and a service-unavailable envelope when schedule indexes are unverified.

| Method and path                          | Operation                                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| GET `/`                                  | Paged Doctor directory, with name or ID, specialty, operational status and archive filters. |
| GET `/daily`                             | One Manila date for the same paged directory, with optional service and eligibility filter. |
| GET `/readiness`                         | Boolean schedule-index readiness.                                                           |
| GET `/:id/calendar`                      | Inclusive range of up to 31 days, with optional service.                                    |
| GET and POST `/:id/weekly`               | Paged history and create a recurring version.                                               |
| GET `/:id/exception-impact`              | Preview partial exceptions retained under proposed full-day leave.                          |
| GET and POST `/:id/exceptions`           | Paged history and create an exception.                                                      |
| GET `/:id/exceptions/:exception`         | Administrator detail with restricted notes.                                                 |
| POST `/:id/exceptions/:exception/cancel` | Reasoned, versioned cancellation.                                                           |
| POST `/:id/review`                       | Explicit restoration review confirmation.                                                   |
| GET `/:id/activity`                      | Paged, permission-checked schedule audit events.                                            |

Exception history, calendars, daily comparisons and audit responses exclude notes. The protected exception detail fetch is tied to both the Doctor and exception IDs. The frontend loads the note only in the dedicated detail dialog and drops its state when closed. Audit events capture actor, time, request, reason category where applicable, and safe references. The API carries no clinical payload, credential, or appointment data. Leave, unavailability, schedule change and other are provisional technical reason codes for the synthetic pilot.

## Isolated database and local startup

Check the configured application database from the repository root with the read-only command below. The observed development target was `manito_health_registration_dev`. Connection and index metadata reads succeeded. The catalog reported eight missing indexes and the schedule plan reported all three missing. The default invocation reported that the isolated staff pilot was disabled. No application data, collection or index was changed.

```bash
node scripts/check-catalog-indexes.mjs --dry-run
```

For an explicitly approved synthetic application target, load the existing staff-local configuration, review the target and both plans, and apply additive index creation only after verifying the database name and isolation. The script refuses mismatched targets, a disabled isolation gate, conflicting indexes, and duplicate findings. Rerun the dry-run and verify both readiness results after an approved installation.

```bash
# Historical isolated-pilot command retired. Use MANITO_TEST_MONGO_PORT=27563 npm run test:integration for current test coverage.
# Historical database/index installation command retired; do not run against current Atlas configuration.
```

The automated run used a dedicated loopback replica set on port 27554 and randomly named test databases. The separate port kept this replica set independent of the earlier 27551 test configuration. Chromium uses the repository’s loopback server on port 27347. The scheduling tests generate Doctor accounts and MFA, service assignments, dates and hours, and restricted notes from synthetic fixtures.

```bash
test_dir=$(mktemp -d /tmp/manito54-mongo.XXXXXX)
mongod --dbpath "$test_dir" --bind_ip 127.0.0.1 --port 27554 --replSet manitoTest
```

In a second terminal, initialize the isolated replica set. For interactive review with a prepared, index-ready synthetic staff pilot, start the server and Vite in separate terminals.

```bash
mongosh --norc --host 127.0.0.1 --port 27554 --eval 'rs.initiate({_id:"manitoTest",members:[{_id:0,host:"127.0.0.1:27554"}]})'
# Historical staff-local startup command retired. Current local app startup is npm run dev.
PORT=5000 npm run dev -w client -- --port 5174 --strictPort
```

## Administrator interface and verification

The staff portal links the scheduling directory from navigation and individual Doctor profiles. It provides a weekly agenda with date navigation, week editing and copy controls, current and historical versions, an exception impact preview and cancellation, and audit activity. Mobile and desktop use the same agenda content. The 135 schedule translation keys match across English and Filipino. Native controls and focus restoration support keyboard use.

### Automated checks

| Command                                                     | Result                                          |                                                                                   Passed | Failed | Skipped |
| ----------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------: | -----: | ------: |
| `npm test`                                                  | Passed                                          |                                                                187 tests across 22 files |      0 |       0 |
| `MANITO_TEST_MONGO_PORT=27554 npm run test:integration`     | Passed                                          |                                                                                12 suites |      0 |       0 |
| `MANITO_TEST_MONGO_PORT=27554 npm run test:records:browser` | Passed                                          | 5 suites, covering the 8 existing role and catalog workflows plus 2 scheduling workflows |      0 |       0 |
| `npm run lint`                                              | Passed                                          |                                                                                        — |      — |       — |
| `npm run format:check`                                      | Passed                                          |                                                                                        — |      — |       — |
| `git diff --check`                                          | Passed                                          |                                                                                        — |      — |       — |
| `npm run build`                                             | Passed with existing warnings                   |                                                                                        — |      — |       — |
| `node scripts/check-frontend-build.mjs`                     | Passed                                          |                                                                      11 assets inspected |      — |       — |
| `node scripts/check-catalog-indexes.mjs --dry-run`          | Connected and returned index readiness findings |                                                                                        — |      — |       — |

Chromium exercised scheduling edits, future and previous weekly hours, exception validation and conflict feedback, cancellation, Doctor and Patient role denial, service eligibility, archival, restoration review, keyboard dialog handling, and English and Filipino layouts at 390 and 1280 CSS pixels. The isolated scheduling API suite checked concurrent write protection, stale revisions, transactional rollback, notes restrictions and missing or conflicting indexes. The deliberate audit failure generates one sanitized HTTP 500 log during a successful suite.

Rollup still reports Zod purity-comment placement warnings and a chunk larger than 500 kB. The repository has no type-check script. Separate manual acceptance, application index installation, live RHU workflows and production verification were unexecuted. The pilot uses a paged agenda, with availability calculated on demand. Older periods represent configuration history and availability is always evaluated against current operational standing.

### Phase status

The isolated synthetic pilot completes Phase 5.4. Phase 5 has completed four of six subphases at 66.7%. Four of ten major roadmap phases are complete at 40%. Application index installation remains pending approval.

## Manual checklist

The following interactive checks are available to an authorized synthetic Administrator. No separate manual pass was conducted.

- [ ] Sign in as Administrator and Doctor with MFA. Check Patient and Guardian access, clinical grants and patient records, existing Doctor and service management, and staffing assignments.
- [ ] Open a Doctor with no schedule. Create a week with multiple intervals, multiple breaks and a non-working day. Copy hours between days. Attempt overlapping hours and an invalid break.
- [ ] Create a future successor. Verify earlier and historical dates, and reject potential effective-date overlap.
- [ ] Exercise full-day and multi-day leave, partial absence and replacement hours. Try a replacement on a non-working day and for a Doctor without a recurring schedule. Verify conflicts, precedence, cancellation, and retained history.
- [ ] Compare active, suspended, unverified, operationally unavailable and service-ineligible Doctors. Archive and restore; verify review is required and clinical permissions are preserved.
- [ ] Check unauthorized access, stale edits, concurrent edits, audit durability, note isolation, missing-index behavior, and the application database modification restrictions.
- [ ] Review the desktop week, mobile agenda and daily overview. Switch English and Filipino. Use keyboard navigation and dialogs. Check loading, empty, conflict and error states.

## Outstanding policy and later integration

RHU staff must confirm facility and individual working hours, breaks, weekend services, holidays, leave recording and approval, emergency staffing, notice periods, same-day change practices, historical corrections and retention, service staffing, and access to restricted leave information. Production use requires approval and a production security review.

Phase 5.5 may reuse the evaluation behind separate Doctor own-schedule and public service projections. Phase 5.6 can expand cross-role regression coverage. Phase 6 can combine the internal date-range availability with service duration, appointment conflicts, capacity, booking rules and approvals. Phase 5.4 exposes time intervals and stores only schedule configuration and exceptions.
