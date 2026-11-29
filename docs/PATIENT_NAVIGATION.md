# Patient navigation

Desktop uses a horizontal header with Home, My Appointments, My Records, My Family, notifications, language and an account menu. Mobile places Home, Appointments, Records and Profile in a fixed, four-tab bottom bar with safe-area spacing. The Profile page provides secondary destinations.

Under `/dev/patient`, route suffixes are `dashboard`, `appointments`, `appointments/new`, `appointments/:appointmentId`, `records`, `records/:recordId`, `family`, `notifications`, `profile`, `settings`, `settings/reminders` and `help`. A future protected `/patient` namespace may mirror these paths. The production build excludes the preview, fixtures and strings.

Exit Preview clears the mounted workspace and blocks returning to its visited history entries in the same application instance. Reloading a development preview starts with fresh fictional data. Account settings and language stay separate from patient selection.
