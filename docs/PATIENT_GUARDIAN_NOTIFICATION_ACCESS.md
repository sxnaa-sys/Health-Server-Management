# Patient and Guardian notification access

Use the existing notification bell in the Patient header. The notification center includes appointment confirmations, rejections, cancellations, reschedules and due reminders for the active profile. The header shows appointment unread counts for the authorized profile. Existing account security notices and clinical record indicators keep their existing access rules.

Appointment notices write a minimal `appointment_inbox` row in the authoritative appointment transaction, using the appointment audit ID. Eligible reminders use their immutable schedule identity and write the inbox row in the reminder materialization transaction. Newly planned reminders carry the inbox activation boundary. Older appointments, events, schedules and SMS rows are not backfilled. Future reminder plans are invisible in the inbox until eligible processing occurs. Recipient-visible appointment notices do not require an SMS record, verified destination, permission or successful simulation.

Every inbox query uses the authenticated recipient, selected Patient profile and current original Guardian relationship where applicable. Archived profiles, revoked or expired relationships, suspended accounts and notices addressed to someone else fail authorization. Notification access confers no clinical or released-summary permissions. An appointment link leads to the separately authorized appointment endpoint.

Stored history remains fixed to its source. Notices show a historical indicator when the current status or scheduled interval differs or when a newer interval-changing reschedule supersedes their source. The appointment page provides the current status. The inbox contains no original private reasons or operational delivery data.

The UI sorts newest first and offers All and Unread filters with 20 items by default. Detail reads are read-only. The interface issues a separate idempotent mutation when an authorized detail opens. Mark as Unread clears the UTC read timestamp. Mark All as Read changes at most 100 currently unread entries in the selected profile, using the IDs selected in the first authorized snapshot. Later entries remain unread. The API reports whether additional unread entries remain.

A profile switch resets list, detail and count scopes and aborts outstanding reads. Foreground refresh and rejected operations clear detected revoked context. A suspended or offline browser only detects changes once it can communicate with the server.
