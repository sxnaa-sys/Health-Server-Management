# Changelog

## 2026-12-19 · Settings layout

- Grouped account actions and two-step verification in a single responsive panel. Restored section headings on the security subpage and aligned the development contact section. Added bilingual Chromium checks for the action grids and expandable forms.

## 2026-12-19 · Schedule and filter alignment

- Aligned schedule buttons with the Manila date input, kept period navigation together on compact screens and separated results from filters. Corrected similar search and filter rows in Administrator and Patient views.
- Hid inactive single-page controls and retained navigation on later pages. Added bilingual layout regression coverage in `scripts/test-toolbar-layout.mjs`.

## 2026-12-19 · Composite control follow-up

- Removed the nested language border and made the whole selector clickable. Separated field and action focus in search and password controls. Added [Chromium checks at four widths](FINAL_DEVELOPMENT.md#follow-up-verification--composite-controls).

## 2026-12-19 · Final local development

- Preserved the third replacement link's revocation path and made digest removal and audit transactional. Distinguished disabled recovery, temporary failure and missing proof.
- Reworked live dashboards, appointment feedback, bilingual records, staff paging, dialogs and correction review actions. Deferred staff code loading and removed stale placeholder copy.
- Added opt-in route evidence, recovery browser coverage, read-only readiness checks and a synthetic restore drill. See the [verification report](FINAL_DEVELOPMENT.md) and [role guides](USER_GUIDE.md).

## System-wide interface refinement correction

- Restored visible shared borders, control surfaces, padding, and minimum heights after Tailwind's native form reset conflicted with the transparent `.mh-control` treatment.
- Refined Doctor appointment directory, daily, weekly, unfinished, and detail views with grouped filters, selected navigation, bounded results, and explicit loading, empty, and retryable error states.
- Corrected partial catalog edits so an omitted status preserves the current operational state. Added regression coverage for specialty/category edits and active-by-default fixture assumptions.
- Expanded isolated browser screenshots and route workflow verification; see [Pre-Phase 9 UI/UX refinement](PRE_PHASE_9_UI_UX_REFINEMENT.md) for the coverage inventory and limits.

## Authoritative reference data integration

- Pinned the PSA 2026 Q3 PSGC hierarchy locally and replaced real registration and administration address choices with cascading code-based selections.
- Added server-side parent-child validation, Manito defaults, historical address preservation, code-based reporting, and proposed reference catalog terms.
- Simplified the Doctor directory specialty filter to one accessible dropdown and documented proposed inactive RHU service categories.
- Active Atlas catalog initialization remains approval-gated; no new service offerings were activated.

## Reference suggestions and reduced catalog entry

- Added bilingual specialty and service-category suggestions with custom entry and automatic code fill in the existing Administrator workflows.
- New specialties and service categories now default to `INACTIVE` in the interface and backend validation.
- Kept catalog writes inside the existing Administrator authorization, MFA, validation, transaction, and audit paths. The standalone CLI apply operation remains disabled.
- Reviewed source licensing, currency, and operational suitability; no external healthcare terminology or holiday records were copied into the application. See [Reference automation and manual-input reduction](REFERENCE_DATA_AUTOMATION.md).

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

## Phase 4.6 · Patient records security and integration

- Unified released-summary audience filtering, excluded archived profiles from ordinary record access, and tightened clinical authorship and finalized-state checks.
- Added structured auditing for administrative record reads and authenticated role denials. Required HTTPS for production authentication requests through trusted ingress.
- Cleared stale Patient record state after access changes and added bilingual summary withdrawal reasons in the Doctor portal.
- Expanded isolated unit and MongoDB integration tests and added Chromium workflows for all four users. See [Patient records security and integration](PATIENT_RECORDS_SECURITY.md).

## Phase 5.1 · Doctor and healthcare service foundation

- Extended Doctor profiles in place with backend identifiers, professional fields, explicit license review and separate operational and publication controls.
- Added specialty, category and service configuration, estimated service duration, and transactionally audited Doctor-service assignments.
- Added additive index tooling and isolated coverage for profile completion, concurrent uniqueness, eligibility, disclosure and archive/restore. See [Doctor and healthcare service foundation](DOCTOR_SERVICE_FOUNDATION.md).

## Phase 5.2 · Administrator Doctor management

- Added a bilingual Doctor directory, profile workspace and specialty management in the MFA staff pilot.
- Reused existing staff invitation and suspension flows and added field-restricted preview, recent-MFA license reveal and Doctor activity.
- Required verified catalog indexes and optimistic versions for management writes. See [Administrator Doctor management](ADMIN_DOCTOR_MANAGEMENT.md).

## Phase 5.3 · Healthcare Service Management

- Added bilingual Administrator service and category directories, detail pages, readiness gating, and versioned lifecycle actions.
- Added Doctor assignment, revocation and explicit reassignment with current eligibility and transactional activity.
- Added isolated catalog API and Chromium scenarios. See [Healthcare Service Management](HEALTHCARE_SERVICE_MANAGEMENT.md).

## Phase 5.4 · Doctor Availability and Schedule Management

- Added effective-dated weekly schedules, multiple work and break intervals, and full-day, partial-day and replacement exceptions with preserved history.
- Added bilingual Administrator weekly and daily availability, service eligibility evaluation, exception review and schedule activity.
- Added Doctor-level concurrency control, index readiness, restricted note projection and transactional schedule auditing.

## Phase 5.5 · Doctor and Patient Service Access

- Added Doctor professional profiles with masked licenses, biography review, personal schedules and read-only service assignments.
- Added availability proposals and Administrator decisions with revision checks and atomic schedule application and auditing.
- Added versioned service publication and the bilingual authenticated Patient and Guardian directory.

## Phase 5.6 · Doctor and Service Integration Testing

- Verified the synthetic Doctor, service, schedule, publication, availability request and Guardian workflows across roles and concurrent changes.
- Corrected out-of-order rate counter admission, Mongoose transaction retry state, Doctor publication readiness and current publication status.
- Verified read-only application index reporting, protected audit behavior, bilingual browser workflows and mobile navigation.

## Phase 6.1 Appointment Foundation and Database Models

- Added the isolated Appointment model, generated display IDs, Manila-time duration snapshots, scoped submission idempotency and internal lifecycle commands.
- Added transactional Doctor and Patient overlap protection, reservation replacement, review after source changes, version checks, appointment permission boundaries and structured audits.
- Verified the new appointment index requirements and failure cases on a dedicated synthetic loopback replica set. Public booking, availability search and slot generation remain outside Phase 6.1.

## Phase 6.2 Appointment Availability and Slot Generation

- Added protected available-date and daily availability reads with preferred and combined Doctor modes, Manila-aligned slots and shared proposed-interval validation.
- Reused schedule versions, exceptions, current service durations, public eligibility and existing Doctor and Patient reservations.
- Added bounded snapshot reads, role and Guardian revalidation, safe no-store responses, and isolated unit, HTTP, performance and MongoDB regression coverage.

## Phase 6.3 Patient and Guardian Appointment Booking

- Added the bilingual booking wizard, live appointment list, authorized detail view, pending-only withdrawal and booking entry points in the existing Patient portal.
- Added protected booking, tracking and withdrawal routes using Phase 6.1 idempotency, transactional audits and Phase 6.2 revalidation.
- Added isolated booking tests, a history query index, and separate human acceptance and Phase 6.4 handoff documentation.

## Phase 6.4 Administrator Appointment Management

- Activated the Administrator appointment directory, statistics, pending and review queues, Manila calendar, detail and lifecycle activity.
- Connected protected, transactional approval, rejection, cancellation, rescheduling, reassignment, review resolution and explicit no-show to the existing appointment domain.
- Added structured Patient reasons, scoped decision replay, isolated query and command indexes, bilingual interfaces and automated tests.

## Phase 6.5 Doctor Appointment Management

- Added bilingual assigned appointment counts, directory, Manila schedules, detail, history and an unfinished consultation queue to the existing Doctor portal.
- Connected Doctor start, completion and explicit no-show to the appointment lifecycle. Start atomically creates or reuses the independently authorized Phase 4 consultation. Completion requires finalization through the existing clinical workspace.
- Added scoped replay, linked encounter uniqueness, readiness, synthetic transaction and browser checks, and a separate pending human acceptance checklist.

## Phase 6.6 Appointment Security and Integration Testing

- Added real Patient and Guardian booking-to-completion journeys across the existing Patient, Administrator, Doctor and Phase 4 interfaces, with reservation, clinical link, tracking and audit reconciliation.
- Added role-boundary and private-response assertions and reconciled the isolated appointment index inventory with the repository’s Phase 5 and Phase 6 plans.
- Hardened test-runner topology verification and synthetic cleanup. Consolidated outstanding Phase 6 human acceptance and documented separately gated Phase 7 prerequisites.

## Phase 7.1 Notification Foundation and Database Models

- Added server-only notification, delivery attempt and explicit permission models, atomic references and committed appointment event validation.
- Added isolated simulation configuration, recipient and contact revalidation, guarded lifecycle contracts, scoped replay, transactional audit and fail-closed index checks.
- Verified the isolated contracts and rollback behavior and documented separately approved delivery and operational prerequisites.

## Phase 7.2 Simulated SMS Gateway and Delivery Management

- Added explicit internal simulation processing, lease-bound attempt claims, bounded due retries and expired claim recovery.
- Persisted immutable synthetic receipts on the existing attempts and revalidated recipient authority and contact before execution.
- Added the isolated processing index, repeatable masked demonstration output and a pending human acceptance checklist.

## Phase 7.3 · Appointment event notifications

- Added transactional event capture for Administrator confirmation, rejection, cancellation and actual interval rescheduling.
- Added a guarded outbox, bounded post-commit simulation, and restricted explicit recovery.
- Added V1 appointment templates in English and Filipino, rendered with committed Manila schedule times, and current requester, permission and contact checks.
- Added deterministic supersession and tests for interruption, rollback, recovery, concurrency and simulation network isolation.
- Preserved the standalone Phase 7.2 simulator, authentication, appointment and clinical behavior. Stage B, human acceptance, live SMS and reminder scheduling remain open.

## Phase 7.4 · Automated appointment reminder scheduling

- Added transactional appointment reminder schedules and a separately activated isolated scheduler.
- Added configurable 24-hour and two-hour offsets, exclusive delivery windows, current review and authorization checks, and bilingual V1 reminder text.
- Added bounded automatic processing for reminders and event retries, plus recovery through existing claims and immutable synthetic receipts.

## Phase 7.5 · Notification management and user access

- Added guarded Administrator delivery and reminder directories, protected previews and restricted audited recovery.
- Added SMS-independent Patient and Guardian appointment notices with persisted read state and current profile authorization.
- Added explicit account-wide synthetic SMS permission bound to verified contact revisions, plus prospective notification language preferences.

## Phase 7.6 · Notification security and integration testing

- Added controlled permission and language rollback, consent ordering, bounded read-state recovery, foreground refresh and Guardian transition checks.
- Reconciled the physical isolated index inventory and added the repeatable consolidated simulation command.
- Removed a fixture race between manual claim verification and the automatic post-commit delivery handoff.

## Phase 8.1 · Reporting foundation and data aggregation

- Added two guarded, MFA-protected Administrator reporting endpoints and a versioned registry of 11 operational counts.
- Added Manila reporting dates and time buckets, evidence-based completion and simulated-delivery counts, conservative suppression utilities, sanitized access audits and isolated index readiness.
- Added a repeatable demonstration, verification evidence and traceability for 180 decisions and 102 historical Phase 7 gaps. Dashboard and reporting features in subsequent phases remain gated by explicit approval.

## Phase 8.2 · Patient registration and demographic reporting

- Added protected Patient profile creation and demographic report contracts, fixed source classifications and localized category metadata.
- Applied the same closed-month release to the dedicated registration route and version 2 of the foundational metric. Added complementary suppression and withheld numeric live demographic disclosures.
- Added guarded synthetic tests for source quality, archive and restoration, request overlap, snapshot behavior, session revocation, and browser timezone independence.

## Phase 8.3 · Appointment and healthcare service reports

- Added guarded Administrator activity, outcome and service report contracts using committed appointment events and immutable historical service attribution.
- Versioned the three foundational appointment metrics to share the same temporal and cross-endpoint disclosure restrictions.
- Added deterministic verification for deduplication, outcome denominators, historical changes, audit failure, appointment and receipt snapshots, and privacy metadata.

## Phase 8.4 · Doctor workload and availability analytics

- Added guarded Doctor workload, working capacity, reservation and elapsed consultation reports with bilingual definitions.
- Reused effective schedule rules, committed appointment proof, snapshot reads and mandatory audits.
- Added distinct contributor suppression and fixed temporal withholding for Doctor report values.

## Phase 8.5 Administrator analytics

Added guarded Administrator analytics for the existing reporting definitions, Manila date filters, English and Filipino data views, and audited on-demand CSV, PDF and A4 preparation. Added an assessment and optional design for controlled aggregate publication. [Verification](PHASE_8_5_VERIFICATION.md)

## Phase 8.5 final verification checkpoint

Hardened isolated PDF rendering, tightened contradictory reporting projection handling, and added authorized chart and rate fixtures alongside accessibility and export verification. [Checkpoint](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Phase 8.5 targeted critical-path closure

Added abort propagation for report delivery and verified concurrent snapshots, export failure behavior, real Chromium crash recovery, resource cleanup, and the print preview sandbox. [Targeted checkpoint](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Phase 8.6 reporting security and integration

Added final read and export authorization, explicit fail-closed handling of the unknown-commit response, and an audit-anchored Patient creation cohort. Added integrated per-endpoint verification, multiple-Administrator concurrency, and reporting readiness evidence.

## Child Appointments scope alignment

- Added bilingual Child Appointments with local child selection, child intake, appointment booking, tracking, and pending withdrawal through the existing engine.
- Changed new public enrollment to adult-account-first while honoring valid in-progress legacy Guardian verification.
- Added transactional duplicate review before issuing a child Patient ID and retained scoped access for legacy Guardian-only accounts.
- Retired My Family and global patient-profile selection. Kept separately authorized health records and notifications accessible through their respective views.

## Atlas defense profile

- Added explicit local startup for the pinned Atlas defense target, with database-scoped runtime credentials, simulation-only delivery, MFA, and a bilingual synthetic demonstration notice.
- Added a guarded inventory and additive operator procedure covering 95 repository index definitions, including the two publication-reference indexes declared outside the models.
- Preserved the disposable loopback test environment and documented the connected rehearsal, recovery, and cutover gates.
- Completed the Atlas cutover for the synthetic defense profile. Verified all 95 indexes and 15 connected workflows, including persistence after restart. Retired the old local application namespace after verifying a restorable private backup.
- Set new, changed, and reset passwords to a minimum of eight characters with a letter and a number. Patient and Doctor passwords also require an uppercase letter. Existing credentials and MFA behavior are preserved.
- Removed the appointment-intent banner from sign-in and moved sign-in errors beside the form. Clearing the password after a failed request also clears its field validation state.

## Final local project cleanup

- Standardized operational guidance on the single Atlas database `manito_health`, application user `manito_health_app`, `server/.env`, `server/.env.example`, and `npm run dev`.
- Retired the redundant `dev:defense` startup alias. Preserved older phase reports as historical evidence and replaced removed staff-local command invocations with current isolated-test guidance.
- Encrypted and verified a local recovery archive before removing obsolete `staff-local` and `phase41` MongoDB working copies. Preserved the reusable `authorized-manitoTest` infrastructure and browser verification logs.

## Pre-Phase 9 UI/UX refinement checkpoint

- Grouped Patient appointment actions, filters, results, and appointment cards into a consistent responsive layout with localized, context-specific empty states.
- Removed pagination controls when no adjacent page exists and added a named pagination landmark when paging is available.
- Reused shared card and feedback components; added an optional semantic icon override to the shared feedback state.
- Corrected Doctor portal navigation labels for Consultation history and Correction requests in both languages.
- Verified that the Patient appointment view has no horizontal overflow at 360, 390, 768, 1024, 1366, and 1920 pixels. Phase 9 remains gated.
- Recorded UI review results and remaining catalog-integration blockers in [the Pre-Phase 9 UI/UX refinement report](PRE_PHASE_9_UI_UX_REFINEMENT.md).
- Improved Doctor invitation management with safe metadata reload, recent-MFA requirements for link creation and bounded regeneration, atomic previous-token invalidation, localized status and date presentation, confirmations, and secret-free audit events. Details and verification are recorded in [the refinement report](PRE_PHASE_9_UI_UX_REFINEMENT.md) and [Doctor invitations](DOCTOR_INVITATIONS.md).
