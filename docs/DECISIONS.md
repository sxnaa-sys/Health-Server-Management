# Architecture decisions

| Decision                                                              | Rationale and consequences                                                                                                                      |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Use MongoDB Atlas and Mongoose for `manito_health`, replacing MySQL   | MongoDB is the approved database. Compass is the administrative client. Application code owns relationship checks and transaction boundaries.   |
| Use npm workspaces, JavaScript ES modules, Git and Visual Studio Code | One root lockfile with client, server and shared packages.                                                                                      |
| Use React, Vite, Tailwind CSS, React Router and Lucide                | Responsive foundation within the approved visual tokens. Recharts is reserved for the reporting phase.                                          |
| Use i18next and react-i18next with English and Filipino               | English default and fallback, persisted preference, locale-aware dates and Manila operational time. UTC instants remain the storage convention. |
| Use Node.js, Express, Mongoose and Zod                                | Separate startup and app construction. Validate environment, route inputs and client status responses.                                          |
| Route API requests on the same origin                                 | Vite proxy for development and Express serving the compiled frontend in production mode. No CORS middleware is required with this topology.     |
| Use ADMIN, DOCTOR and PATIENT                                         | Shared constants define the complete role list. Object and clinical access require explicit authorization in later phases.                      |
| Simulate SMS locally, then use Twilio Programmable Messaging          | Simulation produces isolated receipts. Live messaging and callbacks require a later feature approval.                                           |
| Use FDD with explicit phase approval                                  | Complete acceptance checks and documentation within each phase.                                                                                 |
| Use Vitest, React Testing Library and Supertest                       | Cover rendering, localization and HTTP contracts without live credentials or external transport.                                                |
| Treat privacy as a design constraint                                  | Use synthetic data, least privilege and secure transport. Require RHU review before live data use.                                              |

## Phase 2.1 visual decisions

**Approved direction.** Use a modern professional healthcare style, teal/white/slate palette, heart/cross/community logo concept, Plus Jakarta Sans, light mode, subtle motion and an English/Filipino dropdown. Future administrator and doctor portals use collapsible sidebars with top navigation. The patient portal uses a responsive header and mobile bottom navigation. The public site will have a complete healthcare landing page.

**Finalized application identity.** The project owner approved Concept A, Shared care, as the official Manito Health logo. Preserve its heart, community figures and healthcare cross, the horizontal, stacked, compact, monochrome and favicon variants, the teal, white and slate palette, and Plus Jakarta Sans. Retain Concepts B and C in the design archive. Use solid light slate application surfaces, white cards and restrained borders and shadows. Preserve English and Filipino. The bilingual taglines remain provisional.

## Phase 2.2 component decisions

**Approved direction.** Reuse the approved Concept A identity, Plus Jakarta Sans, semantic light-mode tokens and bilingual text. Keep reusable components presentation-only and exclude synthetic demos from production.

**Implementation.** Use native form controls where practical, individual Radix primitives for modal focus and floating controls, and React DayPicker for keyboard-operable calendars. Table state stays with the caller. Toast state is local to its owner.

**Provisional display conventions.** Appointment, SMS and account badges are presentation mappings. Their labels, workflow rules, password policy and actual appointment timing require later domain decisions.

## Phase 2.3 public page

Use `/` for the public landing page and keep system status and component demonstrations in development routes. Reuse Concept A and locally hosted typography. Use original local SVGs for illustrative imagery. Keep service examples provisional, omit unverified contact fields, and explain sign-in, registration, booking, and legal availability through informational dialogs.

## Phase 2.3.1 visual refinement

Adapt the written reference's split-hero proportions, restrained white header and desktop workflow overlap using Manito Health's existing typography and color tokens. Reserve the photo area for an authorized image of the actual Manito RHU facility. Hide public services and their navigation until a verified service catalog is available.

## Phase 2.4 authentication interface decisions

Approved decisions include unified email or Philippine mobile sign-in, patient-only multi-step registration, guardian-assisted enrollment, separate legal acknowledgments, a 12-character minimum for new passwords, and recovery via a verified mobile number or email. The split layout shares the pending facility photo source.

Development choices include labeled synthetic addresses, an isolated role example, a five-minute OTP, a 60-second cooldown, and five incorrect attempts. Review production password policy, guardian eligibility and consent, PSGC coverage, legal wording and SMS recovery controls with the appropriate owners.

## Phase 2.5 administrator decisions

Approved decisions include the balanced operational dashboard, six statistics, bar and donut charts, grouped sidebar, mobile drawer, quick actions, notification categories, date filters, and administrative-only patient information. The development implementation uses synthetic in-memory data, Monday-start Manila weeks, and reschedule proposals that retain pending review status. Review reporting definitions and actual permission rules with the RHU before production.

## Phase 2.6 Doctor preview

Approved product choices include a daily doctor workflow, four metrics, assigned patient access with separate clinical permission, clinician-authored documentation, day and week schedules and availability requests. Implementation choices include an isolated in-memory workspace, immutable public projections, strict overlap checks, and a summary required only for preview completion. Confirm metrics, status transitions, clinical fields, scheduling rules and guardian policy with the RHU.

## Phase 2.7 Patient preview

Use separate account and active profile identities, resource-level clinical release, horizontal desktop and four-tab mobile navigation, pending booking and change requests, and in-memory state only. RHU approval is required for guardian verification, record release, appointment workflow, and communication policy.

## Phase 2.8 frontend audit

Use constrained chart and table regions, preserve all preview service boundaries, and keep bilingual key and placeholder parity under test. Browser axe was run from a temporary package without adding a workspace dependency.

## Phase 3.1

Use Argon2id, Mongo-backed opaque cookie sessions, verified patient activation, staff TOTP gating, a local simulation adapter, and a separate Twilio Verify adapter for authenticating mobile ownership. Preserve Twilio Programmable Messaging for future appointment reminders. Rate windows and absolute session timeouts are provisional engineering defaults.

## Phase 3.2 registration decisions

Hold incomplete enrollments separately from user accounts. Use a provisional 24-hour pending lifetime, session-bound ownership, normalized identifier reservations, a transaction for activation, and restart for contact correction. Separate simulation into the development database and mark its verification provenance. Require approved live configuration and address data before enabling real registration.

### Phase 3.3

Enable Patient login explicitly. Require approved mobile verification provenance and verified email for email-based login. Preserve the Mongo-backed session and deny staff session issuance until approved MFA integration.

## Phase 3.4 pilot

Keep the first Administrator bootstrap transactional and operationally gated. Staff authentication requires TOTP or a single-use recovery code after password validation. Development invitation delivery cannot establish genuine contact ownership.

## Phase 3.5

Keep recovery and contact confirmation on loopback until real delivery can be approved and verified. Preserve staff MFA after password actions. Use scoped audit events for in-app security notices.

## Administrator provisioning revision

Password-only Administrator sessions are restricted to intentionally provisioned local accounts, loopback development configuration and loopback requests. Doctor MFA and production staff MFA remain required.

## Phase 3.7 authentication security

Bind each pending TOTP enrollment to its current staff challenge. Retry responses render the existing setup and a new challenge can assign a new setup. Limit staff bootstrap and pilot activation to the established isolated development environment. Treat the production account verification page as a sensitive route for browser caching.

## Phase 4.1 patient records

Keep the existing PatientProfile as the demographic source. Generate human-readable identifiers from an atomic MongoDB sequence. Keep duplicate review independent of account ownership. Verified online self-registration and guardian-assisted registration are the only creation paths. Legacy provenance remains readable. Keep clinical amendments and explicitly released summaries in separate collections. Require scoped Doctor grants and gated staged rollout.

## Child Appointments scope decisions

The project owner approved adult-account-first enrollment, session-bound completion of valid older Guardian drafts, and neutral staff review of potential existing identities before allocation. Legacy accounts keep approved child access while personal linking awaits a separate verification workflow. Child selection is local to appointments. Existing independent records and notifications grants remain scoped. Institutional verification and adulthood account claims remain fail-closed. [Implementation and RHU policy questions](CHILD_APPOINTMENTS_REFINEMENT.md)
