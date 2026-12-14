# Appointment SMS templates

Phase 7.3 approves the following wording for isolated simulation. The `APPOINTMENT_<EVENT>_V1` identity and immutable selected language and schedule are recorded with the logical notification. A supported server-side `languagePreference` can contain `en` or `fil`. Existing accounts with no server-side preference use English. The browser's local language selector remains a browser preference.

| Event        | English                                                                                                                                         | Filipino                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Confirmation | Manito Health: Your appointment {appointmentReference} is confirmed for {appointmentDate}, at {appointmentTime}. Log in to view details.        | Manito Health: Kumpirmado na ang iyong appointment {appointmentReference} sa {appointmentDate}, {appointmentTime}. Mag-log in para sa detalye. |
| Rejection    | Manito Health: Your appointment request {appointmentReference} was not approved. Log in to view details.                                        | Manito Health: Hindi naaprubahan ang iyong kahilingan para sa appointment {appointmentReference}. Mag-log in para sa detalye.                  |
| Cancellation | Manito Health: Your appointment {appointmentReference} has been cancelled. Log in to view details.                                              | Manito Health: Nakansela ang iyong appointment {appointmentReference}. Mag-log in para sa detalye.                                             |
| Rescheduling | Manito Health: Your appointment {appointmentReference} has been rescheduled to {appointmentDate}, at {appointmentTime}. Log in to view details. | Manito Health: Nailipat ang iyong appointment {appointmentReference} sa {appointmentDate}, {appointmentTime}. Mag-log in para sa detalye.      |

The renderer accepts the server-issued appointment reference and, for schedule templates, the committed UTC start. It renders the calendar date and time in `Asia/Manila` using the selected language. Stored event, attempt, receipt and audit times use UTC. Unit verification covers midnight conversion with Node running under Manila, Los Angeles and UTC timezones.

The existing configurable limit defaults to 480 Unicode code points. Validation rejects malformed or unexpected parameters, controls and line separators. Bodies are reconstructed for simulated execution and authorized masked previews. The receipt digest binds the original attempt and rendered message. Administrative reasons, names, service details, clinical data, phone numbers and access credentials are excluded. Displayed character counts do not establish live segmentation or billing. Production copy and live use await approval.

## Phase 7.4 reminder V1

| Language | Wording                                                                                                                                 |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| English  | Manito Health: Reminder for your appointment {appointmentReference} on {appointmentDate}, at {appointmentTime}. Log in to view details. |
| Filipino | Manito Health: Paalala sa iyong appointment {appointmentReference} sa {appointmentDate}, {appointmentTime}. Mag-log in para sa detalye. |

Both offsets use `APPOINTMENT_REMINDER_V1`. The selected language, committed appointment interval and template identity are persisted with the logical notification so retries reconstruct identical content. The allowed parameters, text validation, English default and guarded masked preview reuse the existing simulator. [Reminder policy](APPOINTMENT_REMINDER_SCHEDULING.md)

## Phase 7.5 prospective language and protected preview

Account notification language affects newly materialized messages, and historical previews reconstruct the committed template identity and language. Protected preview requires current Administrator authorization, recent MFA and transactional audit. [Preference rules](NOTIFICATION_PREFERENCES.md) · [Administrator access](ADMIN_NOTIFICATION_MANAGEMENT.md)
