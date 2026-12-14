# Phase 8.3 verification and recovery

## Recovery and baseline

The interrupted workspace contained the three route drafts, the expanded discovery registry, production aggregation and withheld projections, and additive audit and readiness wiring. Git inspection found no staged changes, and found earlier phases in the unstaged and untracked working tree. Post-change verification, Phase 8.3 documents and the 220-row register were absent. The recovery retained working Phase 8.1 and 8.2 behavior, reviewed the original approved specification, and extended the guarded fixture instead of restarting implementation.

The pre-change baseline was **319 tests in 40 files** and **23 isolated MongoDB groups**. The prior ten Chromium groups and two synthetic timezone contexts were reconciled through post-change regression. The 54-index physical manifest was reproduced. Source review distinguishes operational appointment statuses, immutable request and service identities, current placement, committed transition audits and durable simulation receipts.

## Findings and remediation

- Earlier tests expected Phase 8.1 numeric output for arbitrary dates. The tests now verify version 2 withholding at the API and compare the independent fixture counts through internal isolated queries.
- The draft service lifecycle facet spread a single aggregation stage as an iterable. The corrected bounded projection passed both service reports.
- The extended fixture exceeded the existing Express HTTP quota and advanced the controlled clock beyond the earlier synthetic Administrator session. Separate local app instances preserve the same reporting router while isolating HTTP test quotas. The test obtains a fresh, real MFA session for the subsequent browser and Patient reporting cases. Production quota and MFA behavior continue to use their existing settings.
- Recovery added a cross-period evidence check. Conflicting timestamps, terminal events and inconsistent same-revision reschedule evidence cannot pass as an ordinary dated event. Successful exact duplicates still deduplicate.
- Expected failures injected into report audit, query and snapshot commit return sanitized errors without a successful partial response. The fixture observes successful audit counts across the failed call and a clean subsequent request.

## Verification commands

| Command                                                                                                             | Actual result                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                                                          | 328 tests in 41 files. Client 137 in 15 files. Server 191 in 26 files. Nine new Phase 8.3 unit cases.                                                                              |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:integration`                                                             | 23 isolated MongoDB groups passed, including the extended reporting fixture.                                                                                                       |
| `MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --reporting-demonstration`                     | Passed with independent appointment and service calculations, 54 physical scoped definitions, and zero actual outbound SMS calls.                                                  |
| `MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --reporting-demonstration --records-browser`   | Passed. New reports returned identical authenticated API responses in Asia/Manila and America/Los_Angeles with a controlled server clock. Existing Patient comparison also passed. |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:records:browser`                                                         | All ten existing Chromium groups passed.                                                                                                                                           |
| `NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js` | Standalone Guardian checks passed, including scope and revocation.                                                                                                                 |
| `MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --notification-demonstration`                  | Four existing guarded notification groups passed with zero actual outbound SMS calls.                                                                                              |
| `npm run lint`, `npm run format:check`, `git diff --check`                                                          | Passed.                                                                                                                                                                            |
| `npm run build`, `node scripts/check-frontend-build.mjs`                                                            | Passed. Frontend isolation checked 21 CSS and JavaScript assets. Existing Zod annotation and bundle-size warnings remain.                                                          |

## Approved demonstration scenarios

Internal observations are synthetic fixture values. Numeric appointment and service results stay withheld at the API.

| No. | Scenario                                  | Executed evidence                                                                                                                                                          |
| --- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | New logical appointment                   | The reporting harness used real synthetic booking and an independent ten-request fixture.                                                                                  |
| 2   | Idempotent submission retry               | Reused the same key and verified the same reference and one stored row.                                                                                                    |
| 3   | Multiple Guardians                        | The combined fixture created a second Guardian relationship and reporting aggregated the appointment identity without a Guardian join.                                     |
| 4   | Confirmation                              | Six committed approvals after discarding exact duplicate evidence.                                                                                                         |
| 5   | Rejection                                 | One pending-to-rejected event.                                                                                                                                             |
| 6   | Pending withdrawal                        | Separate Patient and Guardian cancellation classifications.                                                                                                                |
| 7   | Confirmed cancellation                    | Committed Administrator cancellation classified as after confirmation.                                                                                                     |
| 8   | Failed cancellation                       | The unsuccessful audit did not add an outcome. Existing appointment mutation regressions also passed.                                                                      |
| 9   | Completion                                | Two distinct committed completions, including one exact duplicate fixture entry.                                                                                           |
| 10  | Clinical finalization without completion  | A linked synthetic finalized encounter left its in-progress appointment outside the completed cohort.                                                                      |
| 11  | Explicit no-show                          | One committed confirmed-to-no-show transition in the initial cohort.                                                                                                       |
| 12  | Elapsed confirmed                         | Still confirmed with no additional inferred no-show before the explicit transition.                                                                                        |
| 13  | Single rescheduling                       | Real isolated approval and rescheduling preserved the original appointment ID.                                                                                             |
| 14  | Multiple rescheduling events              | Three events and one distinct appointment.                                                                                                                                 |
| 15  | Doctor-only reassignment                  | Unchanged start and end excluded.                                                                                                                                          |
| 16  | Failed rescheduling                       | Failure audit excluded. Existing operational rescheduling regressions exercised rejected mutations.                                                                        |
| 17  | Service rename                            | Historical demand and utilization groups preserved.                                                                                                                        |
| 18  | Archive and restore service               | Same historical groups after catalog state changes.                                                                                                                        |
| 19  | Identical names                           | Separate immutable service identifiers.                                                                                                                                    |
| 20  | Missing historical snapshot               | One demand row classified to the private unknown group.                                                                                                                    |
| 21  | Malformed lifecycle time                  | Array-shaped audit date was rejected internally. A cross-period conflicting audit was classified invalid.                                                                  |
| 22  | Duplicate lifecycle evidence              | Same-event duplicates and repeated revision did not increase counts.                                                                                                       |
| 23  | Outcome denominator                       | Seven decided / ten, six confirmed / seven, two completed / three, one no-show / three, and three cancelled / ten.                                                         |
| 24  | Zero denominator                          | Internally not applicable, with null percentage.                                                                                                                           |
| 25  | Small service group                       | Four, five and one unknown withheld the entire private partition.                                                                                                          |
| 26  | Related endpoints and overlap             | Foundational and dedicated APIs withheld all counts for closed, clipped, daily and weekly requests.                                                                        |
| 27  | Concurrent appointment and receipt writes | In-flight outcome and receipt reports returned their pinned snapshot. The next outcomes read saw one additional completion, and simulation receipts moved from one to two. |
| 28  | Mandatory audit failure                   | Required audit and commit failures withheld protected values and did not persist success.                                                                                  |
| 29  | Missing required index                    | Removal and guarded restoration of the existing audit timestamp index verified fail-closed behavior.                                                                       |
| 30  | Simulated SMS regression                  | Reporting and notification demonstration transport guards observed zero actual outbound SMS API calls.                                                                     |

## Remaining limits and isolation

The controlled fixture verifies selected appointment and receipt interleavings. It does not exhaust every concurrent mutation, worker recovery boundary, legacy date or request-shape combination. Previously documented Phase 7 queue, recovery and verification gaps remain in the register. No critical authorization, source integrity, audit or disclosure failure remained during isolated verification.

MongoDB access used `127.0.0.1:27559`, a direct writable single-node `manitoTest` replica set, and randomized synthetic namespaces guarded before any fixture reads or writes. Atlas, Phase 5 acceptance database access, application-connected index mutations, and actual outbound SMS calls were zero. Twilio Verify simulation and simulated delivery passed. Reporting and the notification scheduler remain disabled by default. Operational source snapshots were unchanged by report execution, apart from explicit test-controlled mutations outside the reporting path. Mandatory access audits were observed separately.

Application-connected and production readiness remain unverified. Stage B, formal human acceptance and real-data disclosure review remain pending. [Exact decision register](PHASE_8_REQUIREMENTS_TRACEABILITY.md) · [Readiness](PHASE_8_READINESS.md)
