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

Phase 4.6 hardens Patient Records Management with unit, isolated MongoDB and Chromium tests. See [Patient records security and integration](PATIENT_RECORDS_SECURITY.md) for scope, verification and RHU decisions. Phase 5 remains gated by explicit approval.

## Phase 5.1 Doctor and healthcare service foundation

Phase 5.1 extends the existing Doctor profile and adds internal specialty, service category, service and assignment services. Phase 5.2 and subsequent phases require separate approval. See [Doctor and healthcare service foundation](DOCTOR_SERVICE_FOUNDATION.md).

## Phase 5.2 Administrator Doctor management

Phase 5.2 connects the existing staff portal to Doctor and specialty services. See [Administrator Doctor management](ADMIN_DOCTOR_MANAGEMENT.md) for scope, access and index readiness. Phase 5.3 remains gated by explicit approval.

## Phase 5.3 Healthcare Service Management

Phase 5.3 adds MFA-protected service and category management, Doctor assignments and current delivery eligibility in the Administrator portal. See [Healthcare Service Management](HEALTHCARE_SERVICE_MANAGEMENT.md).

## Phase 5.4 Doctor Availability and Schedule Management

Phase 5.4 is complete for the isolated synthetic pilot. It adds effective-dated weekly schedules, exceptions, the Administrator availability calendar and an internal availability calculation. See [Doctor Availability and Schedule Management](DOCTOR_AVAILABILITY_SCHEDULE_MANAGEMENT.md).

## Phase 5.5 Doctor and Patient Service Access

Phase 5.5 is complete for the isolated synthetic pilot. It adds Doctor self-service professional profiles, schedules and service access, Administrator review and publication, and the authenticated Patient and Guardian directory. See [Doctor and Patient Service Access](DOCTOR_PATIENT_SERVICE_ACCESS.md).

## Phase 5.6 Doctor and Service Integration Testing

Phase 5.6 is complete for the isolated synthetic pilot. The [Phase 5.6 integration report](DOCTOR_SERVICE_INTEGRATION_TESTING.md) records the cross-module checks and fixes, read-only application readiness, and separate human acceptance. Phase 6 Appointment Scheduling and Management requires explicit approval.

## Phase 5 final maintenance checkpoint

Stage A technical preparation is complete. [The maintenance report](PHASE_5_FINAL_MAINTENANCE.md) records the owner-ready isolated acceptance app and the exact approval-gated index plan. Application installation and human acceptance remain pending. This checkpoint does not add a Phase 5 stage or start Phase 6.

## Phase 6.1 Appointment Foundation and Database Models

Phase 6.1 was approved for isolated synthetic development. The model, internal domain services, schedule and capacity checks, role restrictions, and index verification are covered in [Appointment Foundation](APPOINTMENT_FOUNDATION.md). Phase 6.2 availability and slot generation requires separate explicit approval. Phase 5 application indexes and human acceptance remain separate.

## Phase 6.2 Appointment Availability and Slot Generation

Phase 6.2 was approved for isolated synthetic development. It adds the dynamic availability engine, two protected read endpoints and a reusable interval validator. Phase 6.3 Patient and Guardian booking requires separate explicit approval. [Phase 6.2 report](APPOINTMENT_AVAILABILITY_SLOT_GENERATION.md)

## Phase 6.3 Patient and Guardian Appointment Booking

Phase 6.3 was approved for isolated synthetic development. It implements the Patient and Guardian booking workflow, tracking and pending withdrawal. Phase 6.4 Administrator appointment management requires separate approval. [Phase 6.3 implementation report](PATIENT_GUARDIAN_APPOINTMENT_BOOKING.md)

## Phase 6.4 Administrator Appointment Management

Phase 6.4 is complete for isolated synthetic development. Administrator workflows use the existing appointment lifecycle and reservation coordination. Phase 6 has completed four of six stages (66.7%). The major-phase roadmap remains five of ten (50%). Phase 6.5 Doctor appointment management requires separate approval. Phase 6.6 remains upcoming. [Phase 6.4 implementation and verification](ADMIN_APPOINTMENT_MANAGEMENT.md)

## Phase 6.5 Doctor Appointment Management

Phase 6.5 is complete for isolated synthetic development. The Doctor workspace connects existing assigned appointments to authorized Phase 4 consultation documentation. Phase 6 has completed five of six stages (83.3%). The major-phase roadmap remains five of ten (50%). Phase 6.6 cross-role regression requires separate approval. [Implementation and verification](DOCTOR_APPOINTMENT_MANAGEMENT.md)

## Phase 6.6 Appointment Security and Integration Testing

Phase 6.6 is complete for isolated synthetic development. Phase 6 has completed all six stages (100%) and the overall roadmap has completed six of ten major phases (60%). This stage verified cross-role appointment and consultation workflows, scope and reservation consistency, replay and rollback, isolated index readiness and the earlier regressions. [Phase 6.6 implementation and verification](APPOINTMENT_SECURITY_INTEGRATION_TESTING.md)

Phase 7 notification integration requires separate approval. [Phase 7 prerequisites](PHASE_7_READINESS.md)

## Phase 7 SMS integration subphases

| Subphase | Scope                                         |
| -------- | --------------------------------------------- |
| 7.1      | Notification Foundation and Database Models   |
| 7.2      | Simulated SMS Gateway and Delivery Management |
| 7.3      | Appointment Event Notifications               |
| 7.4      | Automated Appointment Reminder Scheduling     |
| 7.5      | Notification Management and User Access       |
| 7.6      | Notification Security and Integration Testing |

Phase 7.1 is complete for isolated simulation-only development. Phase 7 has completed one of six stages (16.7%). The overall roadmap remains six of ten major phases (60%). Phase 7.2 and later subphases require separate approval. Actual SMS provider integration and verification are independently gated. [Implementation and verification](NOTIFICATION_FOUNDATION.md)

### Phase 7.2 Simulated SMS Gateway and Delivery Management

Phase 7.2 is complete for isolated synthetic development. It adds guarded explicit simulation processing, lease ownership, due retries and durable receipt recovery. Phase 7 has completed two of six stages (33.3%). Overall progress remains six of ten major phases (60%). Phase 7.3 requires separate approval. [Implementation and verification](SIMULATED_SMS_GATEWAY.md)

### Phase 7.3 Appointment Event Notifications

Phase 7.3 is complete for isolated synthetic development. It adds transactional appointment event capture, bilingual templates, bounded simulation handoff and recoverable notification materialization. Phase 7 has completed three of six stages (50%). Overall progress remains six of ten major phases (60%). Phase 7.4 requires separate approval. [Implementation](APPOINTMENT_EVENT_NOTIFICATIONS.md) · [Verification](PHASE_7_3_VERIFICATION.md)

### Phase 7.4 Automated Appointment Reminder Scheduling

Phase 7.4 implements isolated automatic reminder simulation with durable planning, bounded scheduling and recovery, and bilingual templates. See the verification report for the executed checks and open evidence. Phase 7 has implemented four of six stages (66.7%). Overall progress remains six of ten major phases (60%). Phase 7.5 requires separate approval. [Implementation](APPOINTMENT_REMINDER_SCHEDULING.md) · [Verification](PHASE_7_4_VERIFICATION.md)

### Phase 7.5 Notification Management and User Access

Phase 7.5 implements isolated notification administration, independent Patient and Guardian appointment notices, persisted read state and explicit notification preferences. Phase 7.5 is complete for isolated synthetic development. Phase 7 stands at five of six stages (83.3%). Overall progress remains six of ten major phases (60%). Phase 7.6 requires separate approval. [Verification](PHASE_7_5_VERIFICATION.md)

### Phase 7.6 Notification Security and Integration Testing

Phase 7.6 completes the approved isolated synthetic notification scope and documents remaining evidence. Phase 7 is six of six stages complete (100%). Overall progress is seven of ten major phases (70%). Phase 8 requires separate approval. [Verification](PHASE_7_6_VERIFICATION.md) · [Next-phase prerequisites](PHASE_8_READINESS.md)

## Phase 8.1 Reporting foundation and data aggregation

Phase 8.1 establishes isolated synthetic Administrator reporting with a versioned metric registry, on-demand MongoDB aggregation, Manila periods, conservative privacy utilities, access audit and index readiness. Stage B and formal human acceptance remain separately gated. Phase 8 progress is one of six stages, approximately 16.7%. The overall roadmap remains seven of ten major phases, or 70%. Phase 8.2 and subsequent stages require explicit approval. [Foundation](REPORTING_FOUNDATION.md) · [Readiness](PHASE_8_READINESS.md)

## Phase 8.2 Patient Registration and Demographic Reports

Phase 8.2 extends the guarded reporting foundation with Patient population, creation and demographic calculations, shared canonical registration release, and temporal disclosure safeguards. The isolated scope includes two protected report contracts and reuse of the 54 previously verified indexes. [Patient reporting verification](PHASE_8_2_VERIFICATION.md) · [Readiness](PHASE_8_READINESS.md)

## Phase 8.3 Appointment and Healthcare Service Reports

Phase 8.3 extends the guarded server reporting foundation with appointment lifecycle activity, compatible outcome cohorts, and historical service demand and utilization. Numeric release stays withheld under the shared policy for these appointment and service reports. Phase 8.4 remains gated by separate authorization. [Verification](PHASE_8_3_VERIFICATION.md) · [Readiness](PHASE_8_READINESS.md)

## Phase 8.4 Doctor Workload and Availability Analytics

Phase 8.4 extends guarded reporting with Doctor workload, recorded and current usable capacity, compatible occupancy rates and elapsed consultation evidence. Doctor numeric releases require a future approved privacy decision. Phase 8.5 was separately approved for isolated synthetic implementation. [Verification](PHASE_8_4_VERIFICATION.md) · [Readiness](PHASE_8_READINESS.md)

## Phase 8.5 Administrator Analytics Dashboard

Phase 8.5 is approved for guarded synthetic dashboard presentation, controlled delivery and publication readiness assessment. The implementation and verification ledger record the current evidence and remaining gaps. Phase 8.6 requires separate approval. [Verification](PHASE_8_5_VERIFICATION.md) · [Readiness](PHASE_8_READINESS.md)

## Phase 8.5 final verification checkpoint

The checkpoint is part of Phase 8.5. Phase 8.6 remains gated by explicit project-owner approval. [Checkpoint gate](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Phase 8.5 isolated synthetic closure

Phase 8.5 passed the targeted critical-path gate for isolated synthetic development. Phase 8.6 requires explicit project-owner approval. [Checkpoint and readiness](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Phase 8.6 isolated synthetic closure

The project owner approved Phase 8.6 reporting security and integration testing. The final synthetic verification gate is satisfied. Phase 9 requires separate explicit approval. [Phase 8.6 evidence](PHASE_8_6_VERIFICATION.md) · [Phase 9 readiness](PHASE_9_READINESS.md)

## Child Appointments scope alignment

The project owner approved this refinement as a separate activity after Phase 8. It replaces portal-wide profile switching and My Family with a child-specific appointment workflow, updates the starting point for new Patient enrollment, and preserves existing scoped Guardian access and historical records. [Implementation, traceability, and acceptance](CHILD_APPOINTMENTS_REFINEMENT.md)

## Atlas defense preparation

The Atlas defense runbook contains historical evidence for the retired `manito_health_defense` rehearsal. Current application operations target `manito_health`; the old database and legacy users have been retired. Do not use the historical defense profile as current configuration. The reference-data activity below remains preview-only until a protected initialization workflow and RHU-approved catalog decisions are in place.

## Authoritative reference data integration

The project owner approved a separate, isolated reference-data activity. It pins the PSA 2026 Q3 PSGC hierarchy for address selection and validation, updates patient and guardian address forms, and prepares configurable specialty and service-category records. This activity does not authorize active Atlas reference writes, new service publication, Phase 9, or deployment. See [address data](ADDRESS_DATA.md) for source and update steps. Preview with `npm run reference-data:init`; active initialization requires a separate explicit approval and the command documented in the implementation report.

## Authorized final local development

The owner approved Phase 9.1–9.7 and the local refinement, handover and documentation work of Phase 10. The [final development report](FINAL_DEVELOPMENT.md) tracks scope, verification and open decisions. Earlier gates above record the historical sequence. Active database writes, live delivery, real records, deployment and publication remain outside this approval.
