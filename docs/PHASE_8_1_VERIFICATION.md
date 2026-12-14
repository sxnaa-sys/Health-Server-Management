# Phase 8.1 implementation and verification

## Implementation status and baseline

Phase 8.1 is complete for isolated synthetic development. The repository already had a private npm workspace, Express authentication and MFA, Mongoose operational collections and explicit isolated readiness checks. It had no approved reporting module or aggregate endpoint. Its operational statistics, Doctor eligibility, appointment audits, and notification receipts provide source contracts. The pre-change workspace reproduced 289 tests in 38 files and 22 guarded MongoDB groups. The historical browser baseline recorded ten groups.

The historical notification browser rate-limit issue stemmed from a shared appointment booking quota. The previous fix gave notification workflows distinct scopes. Reporting uses its own bounded process-local quota and the reporting fixture checks continuing session access after that quota is exhausted. The Phase 7.6 test-only manual handoff prevents automatic notification work from taking the claim during a controlled fixture case. The prior stale-version protection and fixture handoff were preserved. Four isolated notification groups reran and the historical receipt, rollback and ownership evidence is retained. [Prior verification](PHASE_7_6_VERIFICATION.md)

## Commands and outcomes

| Command                                                                                                             | Result                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                                                          | 307 tests in 39 files passed. Client 137 in 15 files. Server 170 in 24 files, including 18 Phase 8.1 unit tests.          |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:integration`                                                             | 23 groups passed. This includes the prior 22 groups and one reporting group with five assertion categories.               |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:records:browser`                                                         | All 10 existing Chromium groups passed, including the three notification role paths.                                      |
| `NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js` | Standalone Guardian regression passed, including revocation and profile state clearing.                                   |
| `MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --reporting-demonstration`                     | Passed with 11 independent expected counts, 54 verified scoped indexes and zero outbound SMS API calls.                   |
| `MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --notification-demonstration`                  | Four isolated groups passed. The transport guards recorded zero actual outbound requests.                                 |
| `npm run lint`, `npm run format:check`, `git diff --check`                                                          | Passed after formatting the changed files.                                                                                |
| `npm run build`, `node scripts/check-frontend-build.mjs`                                                            | Passed. Existing Zod annotation and bundle size warnings remain. Frontend isolation covered 21 CSS and JavaScript assets. |

The fixture deliberately exercises an injected aggregation timeout, audit write failure and missing index. The expected sanitized HTTP errors leave no partial aggregate. Existing integration fixtures also log sanitized errors for intentional write rollbacks.

## Initial failures and remediation

- The sandbox denied existing HTTP test listeners and both timezone subprocess tests. The approved local-capable workspace rerun passed.
- ESLint initially found two unused fixture bindings and an unused destructured ID. These were removed.
- The first reporting fixture treated service archival as a status. Existing catalog models store `ACTIVE` or `INACTIVE` plus `archivedAt`. The corrected fixture passed without changing catalog behavior.
- The full run initially failed after the reporting fixture switched to an actual Doctor session. Mongoose correctly preserved an immutable username during an attempted fixture update. Direct fixture preparation set the synthetic identity and initialized its MFA counter for the existing compare-and-set verification. The real Doctor then signed in with MFA and both reports denied its access.
- The expanded week and month fixture initially expected eight requests. One creation timestamp was exactly at the exclusive next-day boundary. The corrected independent expected count of seven passed.

## Demonstration evidence

The fixture verifies metric discovery and authorized reporting through the existing Administrator session. Real Doctor, Patient and Guardian sessions and anonymous, expired or suspended requests are denied. Independently fixed expected values match entity counts with archived and legacy Patient profiles, an incomplete Doctor profile, multiple Doctor assignments and multiple Guardian relationships. The appointment fixture distinguishes request time, current scheduled placement after rescheduling, and committed completion at another time. Notification cases distinguish creation from simulation receipts, completion finalization, attempts, inbox activity and unmaterialized reminders.

The demonstration verifies local date boundaries, valid zero results, unavailable completion or receipt evidence, rejected invalid input and complementary suppression. It compares core operational documents before and after report reads, including synthetic clinical and notification permission records. Snapshot results remain stable across a concurrent service update and the next request sees the committed state. It verifies audit metadata, fail-closed audit error, timeout, missing-index behavior and separate quota. The synthetic counts are listed individually in the metric dictionary. [Metric results](REPORTING_METRIC_DICTIONARY.md) · [Physical indexes and execution plans](REPORTING_DATABASE_READINESS.md)

## Historical review and limitations

The traceability register preserves all 89 partial and 13 deferred Phase 7 decisions. Receipt and completion evidence are authoritative within the tested scope. Reports with missing qualifying evidence or missing source relationships withhold the affected value. Role gate, clinical exclusion and count-only projection address reporting-specific confidentiality. Upstream worker contention, delivery interleavings, rendering and consent coverage retain their original status. No reporting-critical blocker remains in the isolated synthetic scope.

Five Phase 8.1 decisions remain partially verified. Open evidence is the reporting-only browser timezone comparison, a separate Doctor-only legacy data-quality warning, exhaustive legacy timestamp validation, more synchronized appointment, receipt and profile transitions during reporting, and a comprehensive malformed-input and revoked-reporting-session matrix. The new reporting API has no browser-facing reporting UI. A separately authorized resilience or production assessment would need broader volumes, state permutations and multi-process quota evaluation. [Traceability](PHASE_8_REQUIREMENTS_TRACEABILITY.md)

## Environment and readiness

The runner verified the writable, direct single-node `manitoTest` replica set at `127.0.0.1:27559`, then created a fresh randomized namespace and removed it through the existing cleanup path. No Atlas connection, Phase 5 acceptance database access, application-connected index operation, live SMS API call or production configuration was used. `REPORTING_ENABLED` is false by default and restricted to guarded test execution. The existing notification scheduler is default-disabled and was not enabled by reporting. Twilio Verify authentication and its test simulation passed existing regressions.

Application-connected and production readiness remain unverified. Stage B work and formal acceptance remain pending. The next reporting stage requires separate approval. [Readiness](PHASE_8_READINESS.md) · [Pending human acceptance](PHASE_8_1_MANUAL_ACCEPTANCE.md)
