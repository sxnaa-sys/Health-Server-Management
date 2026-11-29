# Feature-Driven Development plan

Maintain an overall domain model and a prioritized feature list. Plan by feature, then design and build each approved feature with a small acceptance test and a documentation update. Use the current phase's exit criteria as its acceptance gate. Obtain explicit approval before opening the next phase.

| Phase                               | Scope and acceptance focus                                                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Project Foundation               | Monorepo, runtime configuration, bilingual welcome, independent probes, simulation and local checks.                                   |
| 2. UI/UX Design System              | Approved brand and reusable accessible primitives, responsive patterns, bilingual review and keyboard checks.                          |
| 3. Authentication and Authorization | Identity, sessions, recovery, exactly three roles and route/object-level authorization tests.                                          |
| 4. Patient Record Management        | Online enrollment, administrative profile management, authorized clinical access, visit history, audit trail and synthetic-data tests. |
| 5. Doctor and Service Management    | Doctor accounts and service catalog, approved scheduling rules and management validation.                                              |
| 6. Appointment Scheduling           | Requests, assignment, review, status transitions, cancellations, rescheduling and concurrency tests.                                   |
| 7. SMS Integration                  | Approved Twilio adapter, reminders, preferences, idempotency, controlled retries and delivery tracking.                                |
| 8. Reports and Analytics            | Authorized operational summaries, Recharts and controlled exports.                                                                     |
| 9. Security and Testing             | Permission boundaries, privacy, vulnerability review, performance and restore drills.                                                  |
| 10. Deployment and Documentation    | Approved environment, observability, deployment validation, runbooks and handover.                                                     |

Phase 1 acceptance includes local HTTP and browser verification, tooling checks, and clear disclosure when Atlas credentials are unavailable.

## Phase 2 subphases

| Subphase | Scope                                      |
| -------- | ------------------------------------------ |
| 2.1      | Brand Identity and Visual Foundation       |
| 2.2      | Reusable UI Component Library              |
| 2.3      | Public Landing Page                        |
| 2.4      | Authentication Interfaces                  |
| 2.5      | Administrator Dashboard and Navigation     |
| 2.6      | Doctor Dashboard and Navigation            |
| 2.7      | Patient Dashboard and Navigation           |
| 2.8      | Responsive Design and Accessibility Review |

Each subphase requires explicit approval to begin.

Phase 2.2 delivers reusable presentation components and a development-only interactive showcase. Phase 2.3 delivers the bilingual public landing page and moves system status to a development-only route. Phase 2.3.1 refines the public hero and appointment workflow and defers public service listings until verified. Phase 2.4 authentication interface work requires explicit approval.

Phase 2.4 adds authentication interfaces and development simulations. Secure implementation belongs to Phase 3. Phase 2.5 administrator dashboard and navigation requires explicit approval.

Phase 2.5 builds the administrator dashboard and preview modules behind development-only routing. Production authorization and real operations remain in their respective phases. Phase 2.6 doctor dashboard work requires explicit approval.

## Phase 2.6 Doctor preview

Phase 2.6 adds the development Doctor portal and simulated workflows. Phase 2.7 requires explicit approval. Doctor account security and production authorization remain Phase 3 work.

## Phase 2.7 Patient preview

Phase 2.7 adds the independent Patient workspace, synthetic booking, family, released records, reminders and notifications. Phase 2.8 requires explicit approval. Production authentication and clinical persistence remain future work.

## Phase 2.8 frontend audit

Phase 2.8 reviews responsive design, accessibility, frontend regressions and preview isolation. Phase 3 remains gated by explicit approval and the documented authentication decisions.

## Phase 3 subphases

| Subphase | Approved boundary                                                   |
| -------- | ------------------------------------------------------------------- |
| 3.1      | Authentication foundation and isolated verification                 |
| 3.2      | Patient registration and mobile verification                        |
| 3.3      | Login, logout, current account and session handling                 |
| 3.4      | Secure Administrator provisioning, Doctor invitations and staff MFA |
| 3.5      | Password recovery, reset and sensitive changes                      |
| 3.6      | Server-side resource and guardian authorization                     |
| 3.7      | Authentication hardening and acceptance                             |

Each subphase requires explicit approval. Phase 3.1 adds no public account workflow.

Phase 3.2 connects enrollment and verification to the backend. Keep real account login and logout, authenticated session issuance, and protected portal integration outside this phase. Phase 3.3 requires explicit approval.

### Phase 3.3

Patient login, session restore, logout and route guards are implemented. Phase 3.4 requires explicit approval before staff invitations, controlled provisioning or MFA integration.

## Phase 3.4 pilot

Phase 3.4 includes a loopback staff pilot. Complete remaining Phase 3.4 acceptance checks and operational requirements before considering progression. Phase 3.5 requires explicit approval.

## Phase 3.5

Phase 3.5 adds the loopback recovery and contact pilot and authenticated account security controls. Production provider acceptance and institutional recovery policy remain open. Further phase work requires explicit approval.

## Phase 3.6 authorization

Implemented scoped Patient profiles, own Doctor profile projection, synthetic guardian review, auditable lifecycle transitions, and browser context switching. Phase 3.7 can validate and harden these interfaces when approved. Institutional verification and adult transition decisions remain open.

### Phase 4 subphases

1. Patient records foundation and database models.
2. Phase 4.2 — Administrator Patient Directory and Management.
3. Doctor patient records and medical history.
4. Consultation documentation and record management.
5. Patient and guardian records access.
6. Patient records security and integration testing.

Each subphase requires explicit approval. See [Phase 4.1 foundation](PATIENT_RECORDS_FOUNDATION.md).

Phase 4.2 implements the authenticated directory, administrative corrections, duplicate review, guardian review integration, and lifecycle management. See [Administrator Patient Directory and Management](ADMIN_PATIENT_DIRECTORY.md). Phase 4.3 requires explicit approval.

Phase 4.3 implements the scoped Doctor directory and medical history pilot. Phase 4.4 consultation documentation and record management requires explicit approval. See [Doctor Patient Records](DOCTOR_PATIENT_RECORDS.md).

Phase 4.4 adds the consultation documentation pilot with versioned drafts, explicit finalization, corrections, historical encoding, and private summary preparation. Release and Patient access require separate Phase 4.5 approval. See [Consultation documentation](CONSULTATION_DOCUMENTATION.md).

Phase 4.5 adds patient and guardian access to explicitly released health summaries, Doctor release and withdrawal review, safe event updates and partitioned correction-request queues. It does not add appointment scheduling, SMS delivery, public clinical exports or unrestricted guardian records. The next phase remains subject to explicit approval.
