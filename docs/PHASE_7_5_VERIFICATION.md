# Phase 7.5 verification

## Baseline and compatibility

The pre-change repository passed 278 workspace tests in 35 files and 21 isolated MongoDB suites. Earlier Chromium evidence recorded 23 workflows in nine groups and a standalone Guardian regression. The scoped index inventory was 43, comprising 30 through Phase 6, four Phase 7.1, one Phase 7.2, two Phase 7.3 and six Phase 7.4 definitions. Tests use an explicitly configured port and independently verify the writable single-node `manitoTest` topology at `127.0.0.1:27559`. The reserved acceptance port and namespaces remain excluded.

The existing `NOTIFICATION_SMS_MODE=simulation` operates by itself for standalone Phase 7.2. Appointment SMS capture still requires `APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED=true`. Automatic scheduling still requires `NOTIFICATION_SCHEDULER_ENABLED=true`, which defaults to `false`. The new `NOTIFICATION_MANAGEMENT_ENABLED` flag defaults to `false`, runs only in the synthetic test process, and has no dependency on the SMS mode for authorized inbox and preference access. `NOTIFICATION_MANAGEMENT_MAX_DAYS` defaults to 90 and may be set from 1 to 90. Recovery uses the existing simulated processing checks and respects independently disabled flags. Actual provider messaging and authentication verification remain separate.

### Exact Phase 7.4 partially verified decisions

| Decision | Approved requirement and current evidence                                                                                                                                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 7.4-016  | Do not execute reminders for rejected, cancelled, completed, or no-show appointments. Final regression covers the same lifecycle guards and clinical exclusions. Independently forcing an attempt after each terminal state was unexecuted.                                                            |
| 7.4-030  | Test Manila midnight, UTC date conversion, exact boundaries, and browser timezone independence. New range tests verify exact UTC conversion across Manila midnight. No separate multi-timezone Chromium reminder text comparison was executed.                                                         |
| 7.4-046  | Prevent further reminders after consultation start, completion, or no-show. Feature-enabled Doctor regression excludes new clinical notices and the confirmed appointment guard remains. No independent execution attempt was added after each clinical transition.                                    |
| 7.4-057  | Prevent overlapping scheduler cycles within the same process. The inherited scheduler fixture verifies shared cycle promises. A separate held timer-cycle fault was unexecuted.                                                                                                                        |
| 7.4-058  | Stop acquiring new work during shutdown and preserve recoverable interrupted work. Standalone startup, clean SIGTERM and receipt recovery pass. Forced shutdown during new acquisitions was unexecuted.                                                                                                |
| 7.4-069  | Reconcile an already materialized reminder to its existing notification. The existing link and receipt recover consistently. A separately committed orphan reminder-notification fixture was unexecuted.                                                                                               |
| 7.4-070  | Reject inconsistent payloads associated with an established reminder identity. Reminder materialization still validates its immutable source link. Separate corrupted reminder payload injection was unexecuted.                                                                                       |
| 7.4-080  | Recheck recipient, permission, contact, account, and appointment eligibility before every new simulated execution and retry. Phase 7.5 withdrawal suppresses a claimed notification at execution and contact changes invalidate the grant. Every mutation ordering on reminder retries was unexecuted. |
| 7.4-090  | Coordinate cancellation, rescheduling, and authorization changes with the authoritative simulated execution boundary. The existing controlled cancellation fence passes. The current permission and contact regression adds evidence without covering every interleaving.                              |
| 7.4-134  | Test competing scheduler instances, claims, materialization, and appointment mutation races. Competing schedulers and the cancellation fence still pass. New Administrator recovery races prove one simulated attempt. The full scheduler-versus-Administrator interleaving matrix was unexecuted.     |
| 7.4-135  | Inject interruptions during planning, claiming, materialization, execution, and receipt reconciliation. Previous planning and materialization faults and immutable receipt recovery pass. The new inbox readiness fault rolls back capture. Per-boundary process-kill coverage remains open.           |

The two deferred decisions are **7.4-009**, defer Stage B and outstanding human acceptance, and **7.4-150**, require approval before actual SMS. Both remain deferred.

### Earlier decisions

**7.3-018** covered clinical event exclusions and was addressed by the Phase 7.4 event-enabled Doctor Chromium fixture. **7.3-078** covered execution races and receipt reconciliation, **7.3-107** covered controlled concurrency, and **7.3-108** covered failure recovery. The targeted withdrawal and duplicate Administrator recovery assertions add evidence. Remaining controlled permission and Guardian interleavings and the complete receipt fault matrix remain open.

**7.1-30** retains the actual RHU policy, multiple-recipient, mandatory messaging and opt-out deferral. Phase 7.5 verifies synthetic self-service permission and original-recipient policy. **7.1-50** retains callbacks and live delivery as separately gated, with simulated retries and scheduling implemented in their approved stages. **7.1-60** and **7.2-100** continue to gate actual SMS integration. **7.2-023** remains verified for the Phase 7.3 appointment templates.

### Phase 7.4 demonstration reconciliation

The fixture's output labels group related assertions and also contain setup and authorization checks.

| Requested scenario                       | Actual evidence                                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1. Normal confirmation and two reminders | Two immutable offsets and automatic processing including a real timer tick on the controlled clock                            |
| 2. Late confirmation                     | The elapsed 24-hour offset is skipped                                                                                         |
| 3. Exact timing boundaries               | Exact due and expiry in integration, with appointment-start capping in unit coverage                                          |
| 4. Interval-changing rescheduling        | Distinct event identities, new due times and obsolete suppression when returning to a prior interval                          |
| 5. Doctor-only reassignment              | Existing two schedule IDs preserved                                                                                           |
| 6. Cancellation                          | Cancelled source and a controlled stale-claim fence both prevent new execution                                                |
| 7. Short downtime                        | Processing just before expiry delivers once. Another physical worker restart inside that same short window was not simulated. |
| 8. Prolonged downtime                    | New worker startup expires missed work                                                                                        |
| 9. Automatic retry                       | Scheduler delivers a due retry after the first transient simulated failure                                                    |
| 10. Retry expiration                     | Next retry would exceed expiry and the earlier failed attempt is preserved                                                    |
| 11. Revocation and withdrawal            | Separate assertions cover revoked Guardian and withdrawn permission                                                           |
| 12. Review blocking                      | Both unmaterialized and materialized work defer without consuming an attempt during the block                                 |
| 13. Concurrency                          | Two scheduler workers and an appointment fence produce one active delivery outcome                                            |
| 14. Interrupted receipt                  | Expired lease reconciliation retains the committed receipt                                                                    |
| 15. Existing event retries               | Phase 7.3 retry is processed by the same scheduler                                                                            |

The 14 labels are not a one-to-one scenario count. The workspace regression reruns the Phase 7.4 fixture.

## Implementation and boundaries

| Area                                 | Implementation                                                                                                                                                                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Durable project                      | `server/src/notifications/management/inbox-model.js` writes immutable appointment and reminder summaries. `inbox.js` enforces recipient, profile and relationship on every read and mutation.                                          |
| Appointment and reminder integration | `server/src/appointments/service.js` captures in-app notices in the appointment transaction even when SMS execution is off. The existing reminder materializer writes eligible marked reminders independently of permission.           |
| Administration                       | `management/admin.js` filters and totals logical notifications, projects chronological attempts and schedules, audits previews transactionally, and records recovery requests and outcomes while reusing delivery claims and receipts. |
| Preferences                          | `management/preferences.js` and the existing permission model bind explicit permission to the verified contact revision, enforce disclosure version, audit changes, and apply language prospectively.                                  |
| Interfaces                           | `client/src/features/notifications` integrates Administrator navigation, responsive directory, protected controls, Patient/Guardian inbox, account preferences and bilingual strings.                                                  |

Administrator GET directory and reminder filters use Manila dates converted to UTC. Recipient list, count and detail operations are authorized reads. Opening a detail triggers an idempotent mutation for the same profile. Mark All as Read captures a bounded selection of 100 IDs. The new routes use the existing session and CSRF middleware and separate rate-limit scopes for notification operations so inbox activity cannot consume booking limits. No preview body appears in an ordinary response.

Six verified explicit indexes bring the scoped inventory to **49**. The existing permission identity index also covers the account-wide null-profile and null-event scope. Missing inbox identity aborts capture. Readiness checks fail closed for affected routes and transaction paths. [Definitions and dependencies](NOTIFICATION_DATABASE_READINESS.md)

## Failures and remediation

- The first isolated integration run rejected the synthetic contact appointment because the fixture helper omitted the start minute. Its parameter was corrected and the rerun passed.
- An initial lint check identified browser globals inside the Playwright callback. The callback now uses its explicit browser global object.
- The first Chromium run used the shared booking rate-limit scope for notification requests. Separate notification scopes preserve the existing booking quota. The existing limit mechanism remains in place for every scope.
- A targeted Chromium attempt searched the Guardian option's display text before it was available. The fixture now waits for the requested profile's authoritative option identity.

## Routes and projections

All operations below are under `/api/auth`. Delivery statistics use the same filtered logical rows as the delivery directory. Reminder statistics use the reminder due-date filter.

| Method | Path                                                                                               | Scope                                                                                               |
| ------ | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| GET    | `/admin/notifications`, `/admin/notifications/reminders`, `/admin/notifications/:reference`        | Authorized Administrator in the verified synthetic environment                                      |
| GET    | `/admin/notifications/capability`                                                                  | Server navigation capability for the Administrator                                                  |
| POST   | `/admin/notifications/:reference/preview`, `/admin/notifications/:reference/recover`               | Administrator MFA within five minutes, current appointment notification scope, audited action, CSRF |
| GET    | `/patient/notifications`, `/patient/notifications/unread`, `/patient/notifications/:id`            | Original recipient and current authorized Patient or Guardian context                               |
| PATCH  | `/patient/notifications/:id/read`                                                                  | Idempotent boolean read mutation for the same authorized recipient and profile                      |
| POST   | `/patient/notifications/read-all`                                                                  | Bounded current-profile mutation with remaining-unread indicator                                    |
| GET    | `/patient/notification-preferences`                                                                | Current Patient or Guardian's own account                                                           |
| POST   | `/patient/notification-preferences/grant`, `/patient/notification-preferences/withdraw`            | Explicit account-level permission and CSRF                                                          |
| PATCH  | `/patient/notification-preferences/language`, `/patient/notification-preferences/display-language` | Current account's allowed notification override and interface-language fallback                     |

Operational outputs are allowlisted. The preview returns the original rendered message and a synthetic destination mask. The recovery return contains only the reference, current result and applicable sanitized reason.

## Executed verification

| Command                                                                                                                                      | Result                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm test`                                                                                                                                   | 287 tests passed in 37 files, including nine new notification management, compatibility, locale and route-contract tests.                                                                              |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:integration`                                                                                      | 22 isolated MongoDB suites passed. The new suite exercises durable capture, SMS independence, scoped reads, cross-recipient denial, explicit permission and contact revision, and concurrent recovery. |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:records:browser`                                                                                  | Ten Chromium suite groups passed, covering the existing 23 workflows plus the integrated Administrator, Patient and Guardian notification journey.                                                     |
| `NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js`                          | Standalone Guardian browser and authorization regression passed.                                                                                                                                       |
| `NODE_ENV=test TZ=America/Los_Angeles MANITO_TEST_MONGO_PORT=27559 node server/test/appointment-management.integration.js --management-demo` | Five labeled API and persistence scenarios passed and recorded zero outbound SMS requests. The browser-enabled run also exercised the three-role journey.                                              |
| `npm run lint`, `npm run format:check`, `git diff --check`                                                                                   | Passed after the browser global and permission timestamp checks were corrected.                                                                                                                        |
| `npm run build`, `node scripts/check-frontend-build.mjs`                                                                                     | Passed. Frontend isolation covered 21 CSS and JavaScript assets. The existing Zod annotations and large bundle notices remain.                                                                         |

The isolation checks occur before staging MongoDB fixture writes. Tested SMS execution is local simulation. The integration guard blocks external Fetch and HTTPS and permits only loopback HTTP. Administrator preview and recovery were exercised with true fixture MFA. Twilio Verify mock coverage, OTP simulation, session guards and clinical regressions passed. No actual messaging credentials, external SMS calls, actual email, Atlas access, application-connected database or indexes, or Phase 5 acceptance database access were used.

## Remaining evidence and readiness

The new Chromium journey exercises a keyboard-accessed preview, mobile layout, Filipino disclosure, and detected Guardian revocation. It does not measure screen reader output or run every failure state and race through the browser. The persistent read-all batch is bounded, but its beyond-cap backlog and a held cross-profile browser response are not repeated in the new fixture. Prior delivery suites continue to cover receipt reconciliation and retry boundaries. The new Administrator recovery fixture starts from pending work and does not repeat every scheduler/Administrator ordering or reminder expiry at the route boundary. Human acceptance remains pending.

Phase 7.5 classifies **156 verified, 22 partially verified, and two deferred** across 180 approved decisions. [Decision register](PHASE_7_REQUIREMENTS_TRACEABILITY.md)

Isolated synthetic development is complete. Application-connected operation and production remain unverified. Stage B and Phase 5, 6 and 7 human acceptance remain pending. Actual SMS delivery remains disabled. Phase 7 is five of six stages complete (83.3%). Overall progress is six of ten major phases (60%). Phase 7.6 awaits separate approval. [Readiness and scope](PHASE_7_READINESS.md) · [Pending acceptance](PHASE_7_5_MANUAL_ACCEPTANCE.md)
