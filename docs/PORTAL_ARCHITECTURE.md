# Portal architecture

Reusable navigation and header components are in `client/src/components/portal/PortalShell.jsx`. PortalLayout takes a base route, grouped navigation entries, labels, identity, search results, notification node and exit callback. It provides mobile drawer, desktop sidebar, account menu and keyboard-accessible search. The shell is available for reuse in a later approved phase.

`client/src/features/admin` owns the preview. AdminPreview composes the workspace and owns reporting range, scenario, notifications, and the in-memory dataset. Navigation defines routes and destination search. Dashboard, Charts, DateFilter, Appointments and Modules implement the views. Reporting provides date and aggregation rules, and preview-service supplies deterministic fixtures and in-memory review operations. Existing card, label, table, overlay, status and feedback controls are reused.

Routes, translations and module imports are guarded by Vite's development flag. Recharts 3.11.1 and its React 19 react-is 19.3.1 peer are used only behind that lazy route. Production output contains no administrator feature chunk. Sidebar preference is the only new persisted value. Leaving the admin preview releases its record and notification state.

Future integration will replace the development adapter with authenticated server services and a separately reviewed production shell entry.

## Phase 2.6 Doctor preview

The Doctor preview reuses PortalLayout with its own configuration, preference keys and synthetic adapter. It is lazy-loaded only in development. Consult [Doctor navigation](DOCTOR_NAVIGATION.md) and [Doctor permissions](DOCTOR_PERMISSIONS.md).

## Phase 2.7 Patient preview

The Patient preview uses a separate no-sidebar shell and reuses shared buttons, panels, forms, calendars, overlays, status badges and notification controls. See [Patient navigation](PATIENT_NAVIGATION.md).

## Phase 2.8 frontend audit

Phase 2.8 verifies the development preview routes and fixtures are absent from production. Use the [Phase 3 readiness guide](PHASE_3_READINESS.md) for future session and routing integration points.
