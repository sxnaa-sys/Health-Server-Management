# Internal notification delivery management

The service uses the Phase 7.1 models, committed appointment audit sources, Administrator and MFA gate, and transaction infrastructure. It is enabled only for the isolated synthetic harness with both foundation and delivery indexes ready. No routes, workers, schedules, appointment hooks or outbox are registered.

## Commands and queue

`process` runs `claim`, `execute` and `settle` explicitly. `processBatch` reads at most its requested bound per indexed status branch, merges pending before due failed rows using due time then display reference, and processes at most the configured overall bound. Pending rows without a due time sort first. Claims use independent guarded transactions. A stale or rejected item reports its sanitized result and does not abort the remainder of the batch. The queue excludes active claims, future retries and terminal rows.

A claim requires the expected notification version, a current eligible source/recipient, and, for retries, a due stored time, a retryable prior receipt and remaining budget. It increments the attempt count, assigns a unique claim UUID and current owner, and writes both the claim and one attempt in the same transaction with audit. Claims are valid until their server-generated lease expiration, exclusive. The initial claim consumes an attempt. Recovery of the same attempt does not. The immutable attempt stores its original claimant and the notification and audit record takeover.

## Durable execution and reconciliation

The simulator runs after claim commit. Execution rechecks caller, current lease, notification version, claim UUID, attempt number, authority, contact, permission and source. It coordinates these checks with the write that seals the attempt’s embedded receipt and required audit. The receipt stores its attempt-bound digest, deterministic synthetic reference, outcome, optional bounded failure code and execution time. Repeated compatible requests reconcile that receipt. The digest binds the destination token, fixture, language, scenario and stable attempt identity across ownership changes. Incompatible replay fails. The receipt is immutable, and the attempt has a database-enforced unique parent and number. Retry of an aborted transaction can repeat pure computation without creating a second durable simulated execution.

Settlement checks current ownership and consumes the durable result in a separate transaction. The result timestamp and the settlement timestamp are stored separately. Success is terminal. A retryable failure becomes logical `FAILED` with a due time computed from the recorded execution timestamp, provided authority remains current and budget remains. Failure with no due time is terminal. Permanent and ambiguous outcomes are never automatically retried. A known historical success remains true after authority is revoked. A retryable historical failure can be retained on the attempt while the logical notification is suppressed.

`recover` requires an expired lease and the expected version. When a receipt exists it sets recovery ownership and reconciles the result without executing the simulator. When the attempt exists without a receipt it rechecks eligibility and leases the same attempt to the new owner. The new owner may explicitly execute and settle it. A processing row with no authoritative attempt is an inconsistency and fails closed. Active and stale owners cannot overwrite a newer result. An ambiguous durable receipt is retained as `OUTCOME_UNKNOWN` with no due retry, leaving investigation evidence. There is no remote provider reconciliation in this phase.

An authorized internal cancellation can close a pending or due-retry record, or interrupt an owned processing attempt before a receipt exists. A processing attempt with a receipt requires reconciliation. Suppression, cancellation, receipt creation, retry scheduling and terminal settlement append audit records in their protected transactions. No receipt body, destination token, full contact, credentials or other private data is copied to ordinary audit fields.

## Phase 7.3 automatic handoff

The appointment outbox supplies immutable V1 event content to the existing Phase 7.2 simulator. After commit, a bounded handoff may materialize and attempt one notification without delaying the appointment response for delivery. Explicit recovery remains responsible for interruptions and due retries. Existing defaults remain three attempts, 60 and 300 seconds between eligible attempts, a 60-second lease, a maximum batch of 25 and a 480-code-point message limit. Automatic simulation uses the same claim, eligibility, execution receipt and settlement transactions. [Event recovery](NOTIFICATION_EVENT_PROCESSING.md) · [Templates](NOTIFICATION_TEMPLATES.md)

## Phase 7.4 retries

The worker sends eligible reminders and processes eligible Phase 7.3 pending notifications, retries and expired claims using the shared simulator. Reminder retry scheduling respects the original expiry and rechecks review, appointment and recipient authority before execution. If an otherwise retryable reminder's next delay would reach or cross expiry, the notification is suppressed as expired while its failed simulated attempt remains recorded. Phase 7.3 event messages use their existing retry semantics and have no reminder expiry. [Processing cycle](NOTIFICATION_SCHEDULER.md)

## Phase 7.5 operational recovery

Administrator recovery is scoped to one existing notification. It requires a current Administrator with recent MFA, explicit confirmation, an allowlisted reason and the current version. An audited preview returns only the original versioned template text and masked fixture destination. Requests and results have append-only operational audits alongside the existing authoritative claim, transition and receipt audit records. [Administrator controls](ADMIN_NOTIFICATION_MANAGEMENT.md)
