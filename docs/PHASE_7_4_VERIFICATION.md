# Phase 7.4 verification

## Baseline inspection

The existing appointment event flag is `APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED`. Environment validation accepts `true` or `false` and defaults to `false`. Activation requires a test process, notification SMS simulation, the guarded isolated staff environment, a direct single-node `manitoTest` primary, and the event indexes. The standalone Phase 7.2 simulator requires none of the event activation settings. Twilio Verify and OTP simulation use independent authentication configuration.

The scoped inventory comprises the previously verified 30 appointment and catalog definitions, four notification foundations, one delivery queue and two appointment event definitions. Existing delivery fencing writes the appointment, recipient authority and notification records in the transaction that commits an immutable simulated receipt.

The four open Phase 7.3 decisions are 7.3-018 (clinical exclusions without clinical writes in the event-enabled browser fixture), 7.3-078 (per-mutation ordering at the receipt boundary), 7.3-107 (controlled concurrency for Guardian and permission withdrawal with captured events) and 7.3-108 (the full fault matrix on captured events). Reminder scheduling reuses the existing authorization and fencing boundaries, so these cases require targeted verification wherever practical. Prior Phase 7.1 and 7.2 RHU policy, callbacks, live delivery, production and human acceptance deferrals remain open. Phase 7.2 appointment event template deferral 7.2-023 was resolved in Phase 7.3.

## Implementation and configuration

The appointment transaction creates the original Phase 7.3 event plus any eligible reminder plans and their audit entries. The new `appointment_reminders` collection protects immutable source identity, offsets and deadlines. Delivery uses the existing `notifications`, attempt and permission models. A separate Node.js scheduler performs bounded transactional materialization, active and expired plan selection, due reminders, Phase 7.3 pending and retry processing and expired delivery lease recovery. Administrative review temporarily defers work without reopening or extending the original window. Concurrent execution, eligibility changes and receipt commitment share appointment, permission and recipient write fences.

| Artifact                                                                                | Change                                                                                                            |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `reminder-policy.js`, `reminder-model.js`, `reminder-processing.js`                     | Validated offsets, immutable due and expiry policy, unique identity, bounded recovery and atomic materialization  |
| `scheduler.js`, `scripts/notification-scheduler.mjs`, `server/.env.example`             | Explicit activation, initial cycle, non-overlapping local timer, guarded standalone startup and graceful shutdown |
| `appointments/service.js`, `appointment-events.js`, `auth/models.js`                    | Transactional planning and sanitized append-only attribution                                                      |
| `delivery.js`, `store.js`, `templates.js`, `models.js`, `indexes.js`                    | Shared delivery processing, expiry and review checks, immutable bilingual text parameters and scoped indexes      |
| `reminder.test.js`, `appointment-reminders.js`, `appointment-management.integration.js` | Timing, activation and template units, controlled-clock fixture, and reminder integration harness                 |
| `doctor-appointments.integration.js`, `scripts/test-auth-integration.mjs`               | Event-enabled clinical browser coverage and guarded reminder suite execution                                      |

The scheduler is disabled by default. Its default cadence is 60 seconds, with 24-hour and two-hour offsets, a 30-minute lateness window, 25 records per category, a 60-second delivery lease and three total attempts with 60-second and 300-second retry delays. Separate due and expired plan selectors keep an expiry backlog from taking the due batch. Default limits allow selection of up to 175 records across seven categories. The original Phase 7.2 and 7.3 modes remain independently usable. [Configuration and lifecycle](NOTIFICATION_SCHEDULER.md) · [Reminder timing](APPOINTMENT_REMINDER_SCHEDULING.md) · [English and Filipino templates](NOTIFICATION_TEMPLATES.md)

## Executed verification

The pre-change baseline passed 271 tests in 34 files and 20 isolated MongoDB suites. The following commands were executed from the repository root using the existing guarded runner at loopback port 27559. Its test primary and isolated namespace checks were retained. The standalone scheduler separately validates its target before connection and confirms the primary topology before performing work.

| Command                                                                                                                                    | Result                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                                                                                 | 278 tests in 35 files, including seven data-independent reminder tests and existing Twilio Verify, OTP, MFA, session and security regressions. |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:integration`                                                                                    | 21 isolated suites, including Phase 7.2, Phase 7.3 and the new Phase 7.4 reminder suite.                                                       |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:records:browser`                                                                                | Nine Chromium groups and 23 workflows, including feature-enabled Doctor clinical exclusions and Administrator appointment events.              |
| `NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js`                        | Standalone Guardian browser and authorization checks passed.                                                                                   |
| `NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 node server/test/appointment-management.integration.js --reminder-demo` | Controlled-clock demonstration passed with 14 labeled checks and zero observed outbound SMS API calls.                                         |
| `npm run lint`, `npm run format:check`, `git diff --check`                                                                                 | Passed.                                                                                                                                        |
| `npm run build` and `node scripts/check-frontend-build.mjs`                                                                                | Passed. Production isolation covered 19 CSS and JS assets. Existing Zod annotation and chunk-size notices remain open.                         |

The demonstration includes worker startup and SIGTERM, a real timer tick with a controlled clock, early checks, exact due and expiry tests, late confirmation, short and prolonged downtime, duplicate prevention, interval replacement, same-interval reassignment, cancellation during a blocked receipt transaction, review before and after materialization, Guardian revocation, denied permission, destination replacement, suspension and archival. It checks timer-driven retries, refuses a retry that would reach or exceed expiry, and settles an existing receipt after restart and expiry. Existing Phase 7.3 retry eligibility remains effective. The in-process guard intercepts Fetch and HTTPS and permits only loopback HTTP for the fixture.

## Database evidence and performance

The isolated inventory passed under the new total of 43 explicit definitions. Six new indexes serve tuple uniqueness, due and expired plan selection, reminder retry selection, bounded Phase 7.3 event selection and expired claim recovery. The test removes the unique planning definition and confirms no approval or plan commits. A separate missing delivery index leaves committed appointment work recoverable. Query planning selects the separate due and expiry indexes. [Ordered keys and options](NOTIFICATION_DATABASE_READINESS.md)

A controlled-clock run with 26 plans ended with 11 materialized, six cancelled, four suppressed, three expired and two still scheduled. The fixture exercised one blocked schedule and one blocked materialized notification, both without a new delivery attempt during the block. The parent process counted 6,980 MongoDB commands across fixture setup operations, application calls, index checks, cycles and assertions in that run. It completed in approximately 3.4 seconds under local synthetic conditions. The worker uses indexed bounded queries, with deliberate per-record transaction and authority checks. The aggregated figure is neither a steady-state query budget nor a production throughput result.

## Failures, remediation and remaining evidence

- The first missing-index check happened after the reminder source audit write. MongoDB rolled back, but Mongoose's reset of the strict nested document obscured the readiness error. Moving the uniqueness check ahead of appointment and audit writes restored the explicit fail-closed response. The separate injected planning audit failure still rolls back the complete transaction.
- The first browser attempt failed while reparsing numeric reminder settings already normalized by `parseEnv`. Validated settings now retain string representation until runtime calculation. The Chromium and isolated Guardian reruns passed.
- An intermediate expiry-queue rerun failed on an omitted policy constant import. The import was restored and the controlled fixture verified both query plans.
- The feature-enabled Doctor Chromium regression resolves the specific clinical browser evidence gap for 7.3-018. The exact prior 7.3-078, 7.3-107 and 7.3-108 gaps remain partially verified. The new demonstration supplies cancellation and competing-worker ordering evidence but does not repeat both orders for every Guardian, permission and contact change or inject a forced shutdown midway through each receipt boundary.
- The scheduler uses the original max-attempt, lease and message-length rules and preserves individual attempts. Per-record checks grow with selected work. Stress testing beyond the disposable fixture, production recovery, carrier delivery and human acceptance remain unexecuted.

The Phase 7.4 register covers all 150 decisions, with 137 Verified, 11 Partially verified and two Deferred. [Full decision register](PHASE_7_REQUIREMENTS_TRACEABILITY.md)

## Readiness and scope

Phase 7.4 is complete for isolated synthetic development. Application-connected operations and production are unverified. Stage B and Phase 5, 6 and 7 human acceptance remain open. The verification did not connect to Atlas, an application-connected database or the Phase 5 acceptance database. No actual Twilio SMS credentials or external SMS calls were used. Twilio Verify authentication and its mock coverage were preserved. Actual SMS delivery remains disabled.

Phase 7 stands at four of six stages (66.7%). The overall roadmap stands at six of ten phases (60%). Phase 7.5 remains gated by separate approval. [Readiness and Phase 7.5 prerequisites](PHASE_7_READINESS.md) · [Pending acceptance checklist](PHASE_7_4_MANUAL_ACCEPTANCE.md)
