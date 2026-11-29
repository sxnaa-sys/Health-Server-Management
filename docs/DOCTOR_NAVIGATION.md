# Doctor navigation

| Clinical workspace                                                                | Account                 |
| --------------------------------------------------------------------------------- | ----------------------- |
| Dashboard, My Appointments, My Schedule, Patient Records and Consultation History | My Profile and Settings |

The reused portal shell provides a collapsible sidebar, accessible tooltips, responsive mobile drawer, active navigation, search, notifications and an account menu. The account menu exits to the public landing page and clears the preview state. Sidebar and calendar display preferences are role-scoped and contain no encounter information.

The development base is `/dev/doctor`. The proposed production base is `/doctor`, pending real authentication and resource authorization. Both use these planned suffixes: `dashboard`, `appointments`, `appointments/:appointmentId`, `schedule`, `patients`, `patients/:patientId`, `consultations`, `consultations/:consultationId`, `profile`, and `settings`. The production build has no doctor preview route.

Global search lists modules and permitted patient, appointment and consultation identifiers and names. Clinical note text is outside the search index. The notification drawer offers filtering, unread counts, read actions and navigation for sample assignments, schedule changes and authorized outstanding documentation.
