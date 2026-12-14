# Phase 6.6 Appointment Security and Integration Testing

Phase 6.6 exercises the existing appointment lifecycle across independently enrolled Patients, authorized Guardians, Administrators, assigned Doctors and Phase 4 consultation documentation. It adds cross-role verification, reconciles index requirements and strengthens the isolation checks on the existing test runner. Appointment rules, permissions, clinical flows, delivery configuration and frontend behavior stay within the previously approved implementation.

## Environment and baseline

The test runner verified a writable, single-node `manitoTest` replica set on loopback port `27559`. The cross-role suite creates a random synthetic appointment database, checks the exact generated name and verifies its topology before installing fixtures or enabling cleanup. The auth runner derives its connection from the explicit test port, excludes the default MongoDB and Phase 5 acceptance ports, and stops before starting any suite when the topology differs. The Phase 5 acceptance target uses a separate replica set. A dry run with its reserved port was rejected before a connection. Enrollment used simulated verification and all people, care records and catalog entries were synthetic. Atlas, Stage A and external communications were outside execution.

Before edits, the existing workspace tests passed (230 tests across 31 files), as did 18 MongoDB suites and 21 Chromium workflows. Baseline build, lint, formatting and asset isolation passed. The build emitted the established Zod annotation and chunk-size warnings.

## Cross-role, security and recovery evidence

- Both a newly enrolled Patient and an authorized Guardian selected a published service and available interval and submitted a pending request. Each request stayed non-reserving until an Administrator selected and approved the eligible Doctor. HTTP also verified the approved slot disappeared from availability.
- The assigned Doctor started and opened the independent Phase 4 draft, documented the consultation, finalized it, and completed the appointment explicitly. The original requested and scheduled intervals agreed. Tracking showed the committed status without clinical data or automatic release.
- Isolated reconciliation verified actual Patient and requester references, current assignment, a single clinical consultation, author, timestamps, four ordered appointment events, and the separate clinical creation and finalization audits. The test checks that the private administrative context and clinical text stay outside appointment history and tracking.
- Ordinary authenticated and unauthenticated route tests cover the Patient, Administrator and Doctor read and mutation families. Representative resource tests cover assigned and unassigned Doctor access, preferred-only pending access, approved dependent scope, revocation, and expired or suspended sessions. Strict input contracts and their existing tests cover authorization-sensitive fields, pagination and date limits. This verification covers the exercised application contracts in isolation.
- Existing suites verified half-open placement, Doctor and Patient contention, withdrawal versus approval, lifecycle and schedule races, failed replacement rollback, newer review revisions, and simultaneous clinical starts and completion. The Doctor fixture deliberately revoked a grant during a guarded write, raced finalization against an edit and injected audit failures. A dropped committed completion response recovered via the same key. Existing Chromium flows exercised Guardian context clearing and a delayed response after Doctor reassignment.
- The current build exercises English and Filipino, keyboard activation, dialog focus restoration, labels and status announcements, and representative narrow, tablet and desktop widths. These checks support the separately pending human walkthrough.

## Reconciled indexes and query observations

Thirty distinct explicit indexes matched the Phase 5 and Phase 6 repository plans in isolated MongoDB. Existing suites verified unique appointment identity, submission and decision scoping, one linked encounter, partial reservation constraints and fail-closed checks for missing or incompatible definitions. Phase 6.6 introduced no new index definitions. The historical Phase 5 Stage A record still reports 16 missing application indexes. The current Atlas inventory is unverified. [Exact definitions and dependencies](APPOINTMENT_DATABASE_READINESS.md)

The cross-role performance fixture used two Doctor profiles, one service and synthetic Patient and Guardian profiles with the Phase 6.5 appointment sample. The counts include authentication and readiness. Existing focused samples cover different fixtures and first or second pages.

| Operation                                                           | Representative local MongoDB read commands |
| ------------------------------------------------------------------- | -----------------------------------------: |
| Available dates and daily slots                                     | 23 for the Patient and 26 for the Guardian |
| Administrator daily and weekly calendars                            |                                          8 |
| Administrator statistics, directory, pending queue and review queue |                                          8 |
| Administrator Doctor candidates                                     |                                         15 |
| Doctor directory and daily or weekly calendar                       |                                         11 |
| Doctor statistics                                                   |                                         10 |
| Patient and Guardian tracking                                       |                     10 and 13 respectively |

In a successful focused run, the cross-role reads completed in roughly 5–31 ms. The 71-record Administrator and 80-record Doctor fixtures also measured directory and queue behavior with stable pagination. Server date, page and query budgets remained in effect. These measurements describe the local fixtures and do not establish production throughput.

## Defects and verification corrections

| Observed issue                                                                                                                                                                                            | Correction and evidence                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The shared regression runner formerly rejected the default MongoDB port only and had no topology check. The Doctor fixture could attempt cleanup after a failed topology assertion.                       | The runner now rejects the reserved acceptance port before a connection and verifies the exact loopback node and replica set. The Doctor fixture enables cleanup only after verifying the random namespace and topology. The acceptance-port dry run failed closed and the final regressions exercised the allowed path. |
| Early cross-role fixture runs failed with two synthetic Patient ID collisions. The manually selected IDs collided first with an existing dependent and then with the registration service’s allocated ID. | The new Guardian uses a distinct fixture identifier. The independently enrolled Patient continues through the unmodified allocator. The HTTP and Chromium journeys and the repeated tests passed after correction.                                                                                                       |

Controlled transaction and audit failures intentionally generate sanitized error entries in integration logs. Only test-runner and fixture corrections were needed in the exercised flows.

## Verification record

Run database commands only against the verified isolated test replica set. The final repeated browser runs share the local browser fixture port and execute serially.

| Verification         | Exact command                                                                                                              | Result                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Workspace tests      | `npm test`                                                                                                                 | 230 tests in 31 files passed. No failed or skipped tests.                                                                |
| MongoDB regression   | `MANITO_TEST_MONGO_PORT=27559 npm run test:integration`                                                                    | 18 suites passed.                                                                                                        |
| Complete Chromium    | `MANITO_TEST_MONGO_PORT=27559 npm run test:records:browser`                                                                | Run 1 passed 23 workflows across nine suites. Run 2 passed the same 23 workflows consecutively.                          |
| Guardian repeat      | `NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js`        | Three consecutive targeted runs passed.                                                                                  |
| Administrator repeat | `NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 node server/test/appointment-management.integration.js` | Three runs passed. Approval, replacement, review and rollback evidence repeated.                                         |
| Doctor repeat        | `NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 node server/test/doctor-appointments.integration.js`    | Three runs passed with the cross-role, linking, completion recovery, and index checks.                                   |
| Static checks        | `npm run lint`, `npm run format:check`, `git diff --check`                                                                 | Passed.                                                                                                                  |
| Production artifact  | `npm run build`, `node scripts/check-frontend-build.mjs`                                                                   | Build and isolation passed across 19 CSS and JavaScript assets. Existing Zod annotation and bundle-size warnings remain. |

## Acceptance and readiness

Phase 6.6 and Phase 6 are complete for isolated synthetic development. Phase 6 has completed six of six stages (100%). The roadmap has completed six of ten major phases (60%). All 100 current decisions are mapped and verified within the exercised automated and repository review scope. The separately pending human acceptance, current application index inventory and RHU operational gates are beyond this verification result.

Phase 5 Stage B, the 16 historically missing Phase 5 indexes, the current Phase 6 application-connected inventory, and Phase 5 and Phase 6 human acceptance remain outstanding. The existing Administrator dashboard subtitle, initial Doctor directory filters, professional license reveal and audit, keyboard-only booking and Browser Back with an incomplete booking draft stay deferred to their separate checks. Staff-pilot gating remains in effect.

Application-connected operation remains blocked by the staff-pilot and index readiness. Production readiness and RHU operational policies remain unverified. Policies for booking limits, notice, arrivals and overruns, cancellation, rescheduling, staffing consent, no-show and future notification delivery require RHU decisions. Phase 7 requires separate approval. [Traceability](PHASE_6_REQUIREMENTS_TRACEABILITY.md) · [Consolidated acceptance](PHASE_6_MANUAL_ACCEPTANCE.md) · [Phase 6 readiness](PHASE_6_READINESS.md) · [Phase 7 prerequisites](PHASE_7_READINESS.md)
