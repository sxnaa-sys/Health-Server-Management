# Phase 7.3 appointment event notifications

Phase 7.3 connects committed appointments to the existing simulated SMS stack. The guarded synthetic fixture enables `APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED=true` and `NOTIFICATION_SMS_MODE=simulation`. It runs with a test process, an isolated single-node `manitoTest` replica set, and a randomized appointment test database. The event flag defaults to disabled. The standalone notification simulation remains usable under its Phase 7.2 settings.

| Authorized operation                                              | Event                     |
| ----------------------------------------------------------------- | ------------------------- |
| Administrator approves a pending request                          | `APPOINTMENT_CONFIRMED`   |
| Administrator rejects a pending request                           | `APPOINTMENT_REJECTED`    |
| Administrator cancels a pending or confirmed appointment          | `APPOINTMENT_CANCELLED`   |
| Administrator changes the start or end of a confirmed appointment | `APPOINTMENT_RESCHEDULED` |

Pending submissions and Patient or Guardian withdrawals produce zero events. Doctor reassignment with an unchanged interval, review changes, no-shows, clinical work, catalog and availability changes, and authentication actions are outside the trigger matrix.

The appointment transaction writes the appointment, reservation changes, append-only appointment audit, outbox event and capture audit together. The event uses the source audit ObjectId as its primary key. A retry of the MongoDB transaction uses the same allocated ID. Replaying an existing appointment command returns its existing response and creates zero additional events. Capture errors abort the entire transaction. Existing audit history is never backfilled.

The append-only audit is the source of truth for event type, actor, committed revision and interval. A dedicated `appointment_notification_events` collection stores immutable source and recipient facts and mutable recovery state. Separate processing state allows deterministic bounded recovery without editing history. A subsequent transaction can materialize a single notification for the original independent Patient or Guardian requester. The appointment response returns after its own commit. [Processing](NOTIFICATION_EVENT_PROCESSING.md) · [Authorization](NOTIFICATION_AUTHORIZATION.md)

The notification stores the selected language, V1 template identifier and committed schedule. The simulator reconstructs the text from those values each time. This release exposes no notification endpoints or interface. [Approved templates](NOTIFICATION_TEMPLATES.md) · [Isolated verification](PHASE_7_3_VERIFICATION.md)
