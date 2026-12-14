# Appointment reminder scheduling

Phase 7.4 adds isolated automatic simulation for newly confirmed appointment schedules. Each confirmation or interval-changing Administrator reschedule can create up to two reminders. At the default offsets, the due times are 24 hours and two hours before the committed appointment start. A reminder is created only when its due time is at or after the source event timestamp. Each window closes 30 minutes after the due time or at appointment start, whichever comes first.

```text
dueAt     = committedStart - offset
expiresAt = min(dueAt + latenessTolerance, committedStart)
eligible  = dueAt <= trustedServerTime < expiresAt
```

These calculations use elapsed durations and UTC instants. Text renders the confirmed date and time in Asia/Manila. An appointment confirmed twelve hours before its start receives only the two-hour reminder. A recovered plan retains its original window. At exact expiry, execution is ineligible.

The existing approval or rescheduling transaction commits appointment placement, reservations, append-only appointment audit, Phase 7.3 outbox event, reminder plans and planning audits together. Planning index or write failure rolls back the appointment transaction. This transaction writes the schedules themselves, so a crash after appointment commit leaves no separate planning backlog to reconstruct. Historical appointments and event documents are untouched when activation changes.

Each immutable schedule identity combines the appointment ObjectId, authoritative schedule audit ObjectId, and the offset in minutes. A UUID is deterministically derived from that tuple, and a compound unique index independently enforces the tuple. The policy version, original event time, start, end, due time and expiry are immutable. Configuration changes apply to future plans. Rescheduling back to an original interval defines a new source audit. An unchanged interval, reassignment, operational review flag, or unrelated update creates no new schedule.

| Schedule state | Meaning                                                                               |
| -------------- | ------------------------------------------------------------------------------------- |
| Scheduled      | Waiting for its due time or for materialization recovery                              |
| Blocked        | Current administrative review requires reconsideration within the original window     |
| Materialized   | References one logical reminder notification. Delivery has its own state and receipt. |
| Suppressed     | Recipient, permission or verified contact was ineligible at materialization           |
| Expired        | A due plan reached the end of its original window before it could be materialized     |
| Cancelled      | The source schedule no longer applies                                                 |

Rescheduling, cancellation, consultation start, completion and no-show invalidate execution eligibility at commit. Pending plan rows are marked terminal when selected. Existing logical notifications keep their independent state. Receipt settlement preserves an earlier simulated result following cancellation or expiry. Eligibility is rechecked against the original requester, current authority, account and Patient state, explicit reminder permission, current verified contact and bound destination. An unresolved administrative review blocks both queued plans and already materialized reminders, with bounded reconsideration.

[Scheduler configuration and recovery](NOTIFICATION_SCHEDULER.md) · [Templates](NOTIFICATION_TEMPLATES.md) · [Verification](PHASE_7_4_VERIFICATION.md)
