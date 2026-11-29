# Changelog

## 0.1.0 · Phase 1 foundation

- Established the private npm workspaces repository, shared roles and development commands.
- Added the responsive Manito Health welcome and not-found routes, bilingual content and preference persistence.
- Added Express liveness and database readiness endpoints, validation, safe logs and errors, and production-mode SPA serving.
- Added optional development Atlas connectivity, production startup configuration checks, graceful shutdown and local SMS simulation.
- Added frontend and backend automated tests and documented the proposed domain design, privacy requirements and FDD phases.

### Phase 1 verification

- Verified a live Mongoose ping to the configured development Atlas database and HTTP 200 for both probes directly and through Vite.
- Verified English and Filipino switching and persistence in Firefox, with live status rendering at desktop and mobile widths.
- Restricted Vite's server environment lookup to the development proxy so that a backend `NODE_ENV=development` setting cannot select development React for a production build.

## Phase 2.1 · Brand identity and visual foundation

- Added the provisional Shared care identity, alternative concepts, vector lockups and favicon exports.
- Replaced Inter with locally bundled Plus Jakarta Sans and introduced centralized Tailwind design tokens.
- Refreshed the bilingual development welcome screen while preserving live API and Atlas checks.
- Added a bilingual brand specimen route for Vite development and verified its exclusion from the production build.

### Phase 2.1 finalization

- Finalized Concept A, Shared care, as the official Manito Health application logo and archived Concepts B and C.
- Switched the welcome panel to solid light slate with a subtle border and a dark teal logo backdrop.

## Phase 2.2 · Reusable UI component library

- Added bilingual form, scheduling, table, feedback, overlay, navigation, layout and healthcare presentation components.
- Added calendar-date and Manila-time formatters, Philippine mobile format normalization, and behavior-based component tests.
- Added the development-only component showcase and kept real API and Atlas readiness on the welcome screen.

## Phase 2.3 · Public landing page

- Added a bilingual public landing page, responsive navigation, and original local healthcare illustrations.
- Added factual service and facility presentation, planned appointment and SMS explanations, a native FAQ, and informational action dialogs.
- Moved the technical welcome page to `/dev` and verified production exclusion of all development previews.

## Phase 2.3.1 · Public landing visual refinement

- Added a two-tone split hero, a replaceable facility-photo frame, and a responsive four-step workflow panel.
- Removed unverified service cards and their public navigation, and linked Learn More to the appointment workflow.
- Preserved the informational actions, bilingual content, and development-only connection checks.

## Phase 2.4 · Authentication interfaces

- Added split-screen unified login, patient and guardian enrollment, verification, recovery, reset and readable legal drafts.
- Linked public actions to interface routes with a fixed appointment intent.
- Added development-only synthetic address and role examples and an in-memory OTP service. Production credential submission remains disabled.

## Phase 2.5 · Administrator dashboard and navigation

- Added a reusable portal shell, administrator dashboard, grouped desktop and mobile navigation, account actions, search and notifications.
- Added Manila date filters, two charts, six derived metrics, and synthetic review and module workflows.
- Kept preview data, chart code and routes out of production.

## Phase 2.6 Doctor preview

Added the development-only bilingual Doctor workspace, assigned appointment and patient views, day and week schedules, availability requests, consultation drafting and finalization, no-show confirmation, scoped search and notifications. Shared appointment statuses gained the in-progress value. The reported OTP mismatch remains open.

## Phase 2.7 Patient preview

Added the development-only bilingual Patient portal with accessible booking, appointment changes, profile switching, family requests, released summary previews and scoped SMS preferences and notifications. The reported Phase 2.4 OTP mismatch remains unresolved.

## Phase 2.8 frontend audit

Fixed narrow reflow for Administrator charts and Doctor appointment tables, public footer contrast, visible-text matching in account menu names and route focus in the shared portal. Kept account menus inside their header landmarks and labeled the shared calendar in the active locale. Added bilingual parity, account focus, OTP rejection coverage and a production asset isolation check.

## Phase 3.1

Added account, profile, guardian, challenge, counter, audit and session models, strict credential schemas, Argon2id, opaque Mongo sessions, request protection, rate limiting, verification adapters and isolated Mongo integration tests. Existing public and preview routes were preserved.

## Phase 3.2 enrollment and verification

Added adult and guardian registration with server validation, a separate temporary enrollment collection, transactional account activation, backend-generated OTP, resume, resend and restart. Added bilingual verification and completion views, a local-only code panel, simulation provenance, and isolated replica-set tests. Existing login remains an interface preview.

### Phase 3.3

Added opt-in Patient login and logout, MongoDB session restoration and continuation, scoped rate limiting, protected routes, and a bilingual Patient portal connected to current-account data.

## Phase 3.4 pilot

Added the loopback staff account pilot, Administrator bootstrap, Doctor invitations, authenticator MFA, one-time recovery codes, minimal protected staff dashboards, and staff lifecycle and audit APIs.

## Phase 3.5

Added Patient recovery and contact verification simulation, account security actions, session management, security activity and notifications, and staff authenticator replacement with current-factor proof.

## Administrator provisioning revision

Simplified Administrator bootstrap to username and password. Added explicitly gated loopback password sign-in and an audited terminal recovery command. Existing staff MFA and Patient workflows retain their controls.

## Authenticated dashboard restoration

Restored the authenticated Patient dashboard and fixed the zero-width implicit grid track. Reused the approved staff portal shell for authenticated Administrator and Doctor pages, while retaining the existing role gates and available controls.

## Authenticated staff workspace restoration

Restored the Phase 2.5 Administrator navigation, metric cards and operational overview with current data availability. Added username-based Doctor invitations to the authenticated Doctors page, scoped local Administrator reauthentication, and protected account and audit pages. Restored the Doctor dashboard layout and retained mandatory Doctor MFA.

## Phase 3.6 guardian authorization

Added protected Patient profiles and guardian requests, the Administrator review queue, scoped development approval and revocation, and Manila calendar age restrictions. New guardian registrations retain separate account and dependent identity. Existing Patient and staff authentication flows remain in place.

## Phase 3.7 authentication security review

- Made repeated staff authenticator setup return the same credential for the active challenge.
- Limited staff bootstrap and MFA pilot configuration to isolated development.
- Applied no-store caching to the production verification page.
- Added a loopback MongoDB authentication integration command and expanded TOTP verification.

## Phase 4.1 patient records foundation

- Extended the existing PatientProfile and registration paths with permanent patient identifiers and creation provenance.
- Added internal administrative and clinical services, scoped Doctor grants, separate clinical summary releases, and additive migration tooling.
- Added isolated MongoDB coverage for migration, duplicates, authorization, amendments, summary releases, and archive and restore.

### Phase 4.1 scope correction

- Removed Administrator walk-in profile creation and the legacy account-linking workflow.
- Restricted new profiles to verified adult self-registration and guardian-assisted dependent enrollment.
- Preserved historical provenance and consultations without appointments.

## Phase 4.2 Administrator Patient Directory and Management

- Connected the live Administrator dashboard and directory to MongoDB patient profiles and Manila-based statistics.
- Added protected directory search, administrative details, versioned correction, duplicate review, and archive and restore.
- Connected patient details to existing guardian review and safe activity projections.

## Phase 4.3 Doctor Patient Records and Medical History

- Added an MFA-protected Doctor directory and scoped clinical workflows for allergies, conditions, medication history and vital signs.
- Added isolated Administrator care grant management, paper transcription, read-only consultation history, and clinical amendment views.
- Added isolated MongoDB verification for the clinical authorization and persistence boundaries.

## Phase 4.4 consultation documentation

- Added the scoped consultation directory, versioned editor, review and finalization, and preserved draft abandonment.
- Added version-pinned vital references, historical paper consultation encoding, append-only amendments, and private summary drafts.
- Added MongoDB regression coverage for consultation permissions, finalized immutability, stale summary handling, and source-version preservation.

## Phase 4.5 patient and guardian released records

- Added explicit, versioned Doctor summary release and withdrawal controls with patient-only and guardian-inclusive audiences.
- Added protected Patient and guardian released-record APIs, profile switching, safe event updates and correction-request workflows.
- Added server-separated Administrator administrative and Doctor clinical correction queues without exposing raw clinical records to Administrators.
