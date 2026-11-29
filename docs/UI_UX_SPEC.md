# UI and UX specification

Phase 2.1 uses a modern healthcare style with teal, white and slate, the official Shared care heart/cross/community symbol, locally bundled Plus Jakarta Sans, light mode and restrained motion. The development welcome page at `/dev` provides live API and Atlas readiness. The development-only `/dev/brand` route shows brand specimens and never ships as a production route.

The language control is a labeled native English/Filipino dropdown with a Lucide globe. Selection updates the page in place, updates HTML language and persists in browser storage. English is the default and fallback. Responsive text wraps without changing user-entered content.

## Planned portal navigation

| Portal        | Future layout                                                                                                                                   | Provisional navigation                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Administrator | Collapsible desktop sidebar, top navigation, page heading, contextual breadcrumbs, notifications, account menu and responsive mobile navigation | Dashboard, Patients, Doctors, Appointments, Services, SMS Notifications, Reports, Audit Logs, Settings |
| Doctor        | Collapsible desktop sidebar, top navigation, appointment-focused interface, account menu and responsive mobile navigation                       | Dashboard, Appointments, Patient Records, My Schedule, Notifications, Profile                          |
| Patient       | Responsive desktop header, mobile bottom navigation, clear account navigation and accessible primary actions                                    | Home, Appointments, Services, Notifications, Profile                                                   |

## Public landing page

Phase 2.3 delivers the public route at `/` with responsive navigation, a split hero and replaceable photograph, a four-step planned appointment panel and SMS updates, about, contact, emergency information, FAQ, and footer. Account, appointment, and legal actions open informational previews. Phase 2.3.1 removes the public services section until the RHU verifies the catalog. Other verified operational details and policy review are pending. See the [public landing page specification](PUBLIC_LANDING_PAGE.md).

## Implemented in Phase 2.2

The reusable component library supplies forms, date and time controls, tables, feedback, accessible overlays, navigation primitives, layout foundations and healthcare presentation cards. The bilingual development-only `/dev/components` showcase exercises them with synthetic data. See the [component contracts](COMPONENT_LIBRARY.md). Portal layouts, authentication and database-backed scheduling remain future work.

## Authentication interfaces

Phase 2.4 adds a bilingual split-screen authentication layout, unified sign-in, patient and guardian enrollment, a code entry and recovery sequence, and legal drafts. Landing actions route to these interfaces. Production submission is disabled. See [authentication interfaces](AUTH_INTERFACES.md).

## Phase 2.5 administrator preview

The administrator preview uses the approved light-mode branding, shared portal shell and component library. It includes the dashboard, grouped navigation and operational module previews. See [administrator dashboard](ADMIN_DASHBOARD.md).

## Phase 2.6 Doctor preview

Phase 2.6 uses a daily clinical workflow, a chronological timeline, appointment and authorized record detail pages, and a focused clinician-authored consultation form. The doctor preview uses day and week schedules and the existing responsive portal shell. See [Doctor dashboard](DOCTOR_DASHBOARD.md).

## Phase 2.7 Patient preview

The Patient portal presents horizontal desktop navigation, four mobile tabs, a prominent booking action and readable cards for visits and released information. See [Patient dashboard](PATIENT_DASHBOARD.md).

## Phase 2.8 frontend audit

The Phase 2.8 audit retained the approved visual identity and refined shared reflow, focus and contrast. See [Responsive design](RESPONSIVE_DESIGN.md).
