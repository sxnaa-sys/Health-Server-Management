# Phase 7.2 simulated SMS gateway

The existing notification foundation now has an explicit internal delivery service, a local simulator and a restricted demonstration harness. The simulator validates the Phase 7.1 provider-independent request and result shapes. It generates an outcome in process. It makes no network request, reads no messaging credentials and has no live fallback. The existing Twilio Verify authentication and simulated OTP flows are separate.

## Inputs, outcomes and settings

The service derives an opaque `fixture_` destination from an eligible synthetic account and private contact binding. It accepts an attempt identity, supported template identifier and English or Filipino language. Only the two predefined demonstration messages are used. Unicode is preserved, the limit counts Unicode code points, and control characters and Unicode line and paragraph separators are rejected. The CLI emits JSON plain text. The length limit is a technical fixture cap. Message templates, billing and SMS segment calculations remain future work.

| Harness scenario                    | Simulated result                                                                 |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `success`                           | `SIMULATED` with a deterministic `sim_` reference                                |
| `temporary-once`, `temporary-twice` | One or two `SIMULATION_TEMPORARY` failures followed by success                   |
| `temporary`                         | Retryable failures up to the attempt budget                                      |
| `timeout`                           | Known synthetic `SIMULATION_TIMEOUT`, retryable within budget                    |
| `permanent`                         | `SIMULATION_PERMANENT`, terminal                                                 |
| `unknown`                           | Durable `UNKNOWN`, recorded as a blocked terminal failure with `OUTCOME_UNKNOWN` |

An interruption before execution leaves a claim without a receipt. Interruption after durable execution leaves the result available for reconciliation. Scenario selection is a trusted harness option. No app route accepts message data or controls.

| Setting                                     | Default                        | Accepted bound                     |
| ------------------------------------------- | ------------------------------ | ---------------------------------- |
| `NOTIFICATION_SMS_MODE`                     | Explicit `simulation` required | Simulation only                    |
| `NOTIFICATION_LIVE_SMS_ENABLED`             | Unset                          | Unset or exactly `false`           |
| `NOTIFICATION_MAX_ATTEMPTS`                 | 3                              | 1–3, including the initial attempt |
| `NOTIFICATION_RETRY_DELAY_FIRST_SECONDS`    | 60                             | 1–86,400                           |
| `NOTIFICATION_RETRY_DELAY_SECOND_SECONDS`   | 300                            | 1–86,400                           |
| `NOTIFICATION_PROCESSING_LEASE_SECONDS`     | 60                             | 1–3,600                            |
| `NOTIFICATION_PROCESSING_BATCH_SIZE`        | 25                             | 1–25                               |
| `NOTIFICATION_SIMULATED_MESSAGE_MAX_LENGTH` | 480                            | 1–480                              |

Overrides use positive decimal strings. The current invocation’s validated policy sets a new lease and applies the attempt limit. A retry’s stored due time remains authoritative after a configuration change. A body cap below the selected fixture’s length is rejected before the claim. Invalid notification configuration affects only the isolated delivery capability.

## Verification record

The environment used a verified writable, single-node `manitoTest` replica set on loopback port `27559` and a randomly named disposable appointment test database. The existing fixture traps Fetch and both Node HTTP transports and observed zero outbound requests. Authentication uses simulated or mocked providers in regression tests. Atlas and the Phase 5 acceptance database were untouched.

| Check                | Command                                                                                                                     | Result                                                                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Phase 7.1 baseline   | Existing workspace, integration, Chromium and build commands below                                                          | 239 tests, 19 MongoDB suites, 23 Chromium workflows, build and bundle isolation passed.                                                   |
| Workspace            | `npm test`                                                                                                                  | 243 tests across 33 files passed, with four new policy and simulator tests.                                                               |
| Isolated MongoDB     | `MANITO_TEST_MONGO_PORT=27559 npm run test:integration`                                                                     | 19 suites passed, including the extended notification suite.                                                                              |
| Focused notification | `NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 node server/test/notification-foundation.integration.js` | Claims, due retries, attempt ownership, recovery, confidentiality, rollback and no outbound HTTP.                                         |
| Demonstration        | Append `--delivery-demo` to the focused command                                                                             | Eight curated synthetic previews, plus all fixture assertions.                                                                            |
| Existing browser     | `MANITO_TEST_MONGO_PORT=27559 npm run test:records:browser`                                                                 | 23 workflows across nine Chromium suites passed.                                                                                          |
| Targeted Guardian    | `NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js`         | Passed profile switching, state clearing and revocation.                                                                                  |
| Static and build     | `npm run lint`, `npm run format:check`, `git diff --check`, `npm run build`, `node scripts/check-frontend-build.mjs`        | All checks passed. Frontend isolation verified 19 CSS and JavaScript assets. The existing Zod annotation and bundle-size warnings remain. |

The first focused run surfaced a missing reference to the existing sanitized source error helper during extraction to the shared store. The corrected foundation preserves the expected source error; the same negative case and extended delivery suite passed on rerun. Controlled tests deliberately fail claim, receipt, recovery and settlement audit persistence. They verify rollback and durable recovery, including replay after a lost committed response. Browser checks cover the unchanged application interfaces. There is no provider delivery reliability claim for real SMS. [Delivery management](NOTIFICATION_DELIVERY_MANAGEMENT.md) · [Demonstration](NOTIFICATION_SIMULATION_DEMO.md) · [Readiness](PHASE_7_READINESS.md)
