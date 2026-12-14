# Notification lifecycle and recovery

Notification states are separate from appointment states. Internal commands use the current optimistic version and persist their required audit in the same transaction as logical and attempt changes. The isolated fixture commands express synthetic outcomes and never execute a delivery operation.

| Current state                                                 | Allowed validation or controlled record operation | Requirements                                                                                                                                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PENDING`                                                     | `PROCESSING`                                      | Verify current source, recipient, contact and permission, claim explicitly under an authenticated Administrator, and atomically allocate the first attempt.                                                  |
| `PENDING`                                                     | `SUPPRESSED`                                      | Re-evaluation establishes a sanitized current obstruction.                                                                                                                                                   |
| `PENDING`                                                     | `CANCELLED`                                       | The existing appointment event is obsolete.                                                                                                                                                                  |
| `PROCESSING`                                                  | `SIMULATED`                                       | Current owner, claim UUID and version. Current eligibility is rechecked. A valid synthetic result code and opaque reference are required.                                                                    |
| `PROCESSING`                                                  | `FAILED`                                          | Current owner, claim UUID and version. The code is `SIMULATION_FAILURE` or `OUTCOME_UNKNOWN`.                                                                                                                |
| `PROCESSING`                                                  | `SUPPRESSED` or `CANCELLED`                       | The current owner, claim and version still match and no delivery was executed. The reason uses the same current-source or authorization validations as for pending. The same transaction closes the attempt. |
| `PROVIDER_ACCEPTED`                                           | Reserved for a future provider’s acceptance       | Acceptance means a provider received the request. Provider-confirmed delivery remains a distinct `DELIVERED` state. Both are outside the executable Phase 7.1 transition matrix.                             |
| `SIMULATED`, `DELIVERED`, `FAILED`, `SUPPRESSED`, `CANCELLED` | Terminal for Phase 7.1                            | Current operations cannot reopen terminal records or promote a simulation into actual delivery.                                                                                                              |

A processing claim carries a server-generated UUID, owner, claim time and attempt sequence. One controlled attempt is supported in this phase. Competing commands check the same record and version. Stale owners and wrong claim tokens fail without changing either record. Attempt history is immutable after completion through the guarded domain, and a loaded completed record rejects edits in its model validation. Start, claim, terminal and outcome timestamps use the authoritative server clock as UTC instants.

The existing audit collection records the actor, source event, references, notification type, previous and next states, version and optional sanitized outcome or attempt sequence. A failed attempt insert, append-only audit failure or failed transaction rolls back the logical and attempt updates. Creation replay re-evaluates authority before returning its prior receipt. Phase 7.2 requires separate design and approval for operational claims, recovery timing, retry eligibility, retry counts, and ambiguous outcomes. No lease duration, retry interval, or automated retry behavior is prescribed here.

## Phase 7.2 operational transitions

The table above describes the Phase 7.1 foundation and controlled legacy fixture records. Phase 7.2 adds isolated execution with a durable receipt on the existing attempt model, current ownership lease, attempt count and optional `nextAttemptAt`.

| Transition                                                                          | Operational rule                                                                                                                                                            |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pending → processing                                                                | Authorized current version, valid source and recipient, then atomic claim, attempt insert and audit.                                                                        |
| Failed → processing                                                                 | Retryable receipt, due time reached, remaining budget, and revalidated source and recipient. A failed row without a due time remains terminal.                              |
| Processing → processing                                                             | Explicit takeover after lease expiration for the same authoritative attempt. Inspect receipt and current eligibility as applicable.                                         |
| Processing → simulated                                                              | Reconcile durable success and preserve historical execution through later authorization changes.                                                                            |
| Processing → failed                                                                 | Reconcile failure. Only explicitly retryable outcomes within budget and current eligibility get a due time.                                                                 |
| Pending, retryable failed or safely interruptible processing → suppressed/cancelled | Suppression reflects an authorization or validity problem. Cancellation is deliberate and requires no processing receipt. Already executed processing must reconcile first. |

Reserved live acceptance and delivery states remain unavailable. [Operational detail and recovery](NOTIFICATION_DELIVERY_MANAGEMENT.md)

## Phase 7.3 event lifecycle

The outbox has its own `PENDING`, `MATERIALIZED`, `SUPPRESSED` and recoverable `FAILED` states. A materialization failure consumes zero SMS attempts. Schedule validity uses source audit identity and interval-changing audit history. Cancellation makes obsolete schedule messages ineligible at the next evaluation. Existing successful simulation receipts remain historical and can be reconciled after a cancellation. [Event processing and races](NOTIFICATION_EVENT_PROCESSING.md)

## Phase 7.4 reminder lifecycle

A reminder plan becomes blocked, materialized, expired, suppressed or cancelled according to its authority and original due window. A materialized notification continues through the existing delivery states. It is suppressed with `REMINDER_EXPIRED` when it can no longer run within the original window. Previously committed success receipts remain simulated outcomes after expiry. [State and transaction details](APPOINTMENT_REMINDER_SCHEDULING.md)

## Phase 7.5 inbox state

The in-app inbox has persistent UTC read state and immutable event facts. Read operations and mutations do not change delivery attempts, claims, receipts or schedules. The inbox is populated only for newly activated events or newly eligible reminders that were planned with the inbox flag. [Read-state rules](PATIENT_GUARDIAN_NOTIFICATION_ACCESS.md)
