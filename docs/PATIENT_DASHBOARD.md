# Patient dashboard

The patient workspace at `http://localhost:5173/dev/patient` opens with the active profile, a prominent booking action and the earliest future confirmed appointment. In-progress appointments take priority. Pending requests and schedule proposals have separate cards. An empty state explains the approval process. Shortcuts lead to My Appointments, My Records and My Family.

The preview selector demonstrates populated, empty, loading and failed states. Each mounted preview has isolated in-memory fixtures. Appointment, record and notification lists derive from the same active profile. The separate Administrator and Doctor previews share domain status definitions with this feature and maintain their own data and actions.

## Verification screenshots

See the [desktop dashboard](screenshots/phase-2-7-desktop.png), [mobile dashboard](screenshots/phase-2-7-mobile.png), [Filipino dashboard](screenshots/phase-2-7-filipino.png) and [booking review](screenshots/phase-2-7-booking-review.png). The remaining Phase 2.7 views are in [docs/screenshots](screenshots/).

## Authenticated dashboard restoration

The authenticated dashboard now restores the welcome, appointment, shortcut, reminder and help sections from the approved design. It uses the authenticated display name and availability messaging. The original preview grid areas are scoped to the preview grid. The authenticated header contains the account security links and sign-out.
