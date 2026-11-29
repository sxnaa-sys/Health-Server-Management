# Administrator dashboard

Phase 2.5 is active at `/dev/admin`. It redirects to `/dev/admin/dashboard`. The preview uses an in-memory synthetic adapter with no network calls. The Dashboard shows six operational statistics, a bar chart and status donut, four quick actions, and the six most recent requests for scheduled appointments in the selected period. The scenario selector exercises populated, empty, loading and service-failure states.

The shared portal shell supports grouped navigation, a collapsible desktop sidebar, mobile drawer, search, notifications, language, and account actions. The preview includes administrative patients, appointments, doctors, services, reminders, reports, accounts, audit, settings, and profile screens. The review drawer provides explicit simulated approval, reschedule proposals and decline with a reason. Updates affect the same preview dataset used by charts, tables, metrics and notifications.

The production build excludes the development route, copy, fixtures, adapter and Recharts modules used only by the preview. Proposed production administrator routes remain unavailable. No patient data is stored, no messages are transmitted, and no database records are changed.

See the [metric definitions](DASHBOARD_METRICS.md), [module boundaries](ADMIN_PREVIEW_MODULES.md), [portal architecture](PORTAL_ARCHITECTURE.md), and [permission requirements](ADMIN_PERMISSIONS.md).
