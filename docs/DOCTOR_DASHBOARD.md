# Doctor dashboard

The Phase 2.6 entry point is `http://localhost:5173/dev/doctor`. The dashboard is designed around the day's visits and outstanding documentation. It uses the approved Manito Health brand, shared portal shell, and bilingual light-mode components.

- Confirmed appointments today include approved, in-progress, completed and no-show visits scheduled on the Manila date. Cancelled visits can appear in the timeline for context. Pending and declined visits remain in My Appointments.
- Upcoming visits today are confirmed, unstarted visits with a start strictly after the current instant.
- Completed today counts completion events on the Manila date, regardless of the appointment date.
- Pending documentation counts authorized, unfinalized consultation records across dates. The same records drive the dashboard list and documentation reminders.

The chronological timeline marks the current time. A separate card shows an active consultation for today, the earliest future confirmed appointment can be on another day, and overdue unstarted appointments are shown separately. Time passing never changes appointment status.

Quick actions open My Schedule, Patient Records and Consultation History filtered to outstanding documentation. The workspace scenario control demonstrates populated, empty, loading and simulated error states. Restricted patient and consultation URLs demonstrate denial. The preview fixture snapshot is created at entry relative to the Manila date, and the active workspace clock updates every 15 seconds.

## Verification screenshots

The Phase 2.6 Firefox captures are in [docs/screenshots](screenshots/). Start with the [desktop dashboard](screenshots/phase-2-6-desktop.png), [mobile navigation](screenshots/phase-2-6-mobile-navigation.png), and [Filipino dashboard](screenshots/phase-2-6-filipino.png).
