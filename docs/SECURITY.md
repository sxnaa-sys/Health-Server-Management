# Security and privacy

## Final local verification boundary

Read the [local assessment](FINAL_DEVELOPMENT.md) before using historical phase instructions. The application readiness probe checks metadata only. Run writes, restoration, replay, concurrency and audit failure exercises exclusively on the disposable test primary. Keep capture directories private and ignored. Use only synthetic accounts, never record MFA keys or copy bearer links into a report. The development verification provides no authority to process real records, deliver messages or deploy.

## Phase 1 safeguards

- Helmet security headers, with HSTS enabled in production mode. Vite and Express expose loopback listeners in development.
- Same-origin browser requests, a 16 KB JSON parser limit and a 120-requests-per-minute in-memory API limit per IP.
- Validated request query shapes and server environment settings. API errors use safe messages. Logs use fixed events and allowlisted metadata with redaction as a second layer.
- Server-only MongoDB credentials, bounded connection pooling, TLS with certificate and hostname verification, and database readiness based on a ping.
- No patient data, authentication routes, SMS delivery endpoints or patient caches. The language preference is the only application data stored in local storage.

## Requirements before real data

Design with the Philippine Data Privacy Act of 2012 (RA 10173) in mind. Real patient data processing requires RHU authorization, appropriate privacy safeguards and a production security review. Confirm data handling purposes, access assignments, retention, exports, processor arrangements, and incident response with the RHU and appropriate privacy personnel. Phase 1 makes no compliance or production readiness determination. Use synthetic data for all development and demos. [National Privacy Commission text of RA 10173](https://privacy.gov.ph/data-privacy-act/)

Implement secure password hashing, server-managed sessions with secure cookie settings and session rotation, secure account recovery, role-based and object-level authorization, anti-CSRF controls where applicable, and context-sensitive output handling against XSS. Validate every supported operation, reject unexpected fields, construct safe MongoDB filters and updates explicitly, and prevent NoSQL injection and mass assignment. Keep administrative and clinical permissions separate.

Minimize sensitive collection fields and audit authorized reads, writes and exports. Restrict export generation, handling and access. Protect logs and backups, verify restore procedures, and enforce retention and archival policies. Never store patient records in local storage or service worker caches.

Provision HTTPS, scoped Atlas access, secret rotation, production monitoring and backup/restore before deployment. If deployed behind a reverse proxy, set Express proxy trust for the verified topology before relying on per-client IP rate limits. Add a shared limiter store for multiple instances and consider separate limits for account recovery and authentication. Confirm secure browser headers and proxy forwarding in the target environment.

## Phase 4.1 patient records foundation

The server separates demographics from clinical records. Internal services check server-derived principals and active, scoped care relationships. Finalized corrections use versions and protected clinical storage. The audit trail records resource references and bounded reasons without clinical payloads. The models use no healthcare record TTL. Institutional identity verification, deployment encryption and key management, retention, and actual clinical access authorization remain release prerequisites. See [Patient records foundation](PATIENT_RECORDS_FOUNDATION.md).

Phase 4.3 rechecks the Doctor's current patient-specific care grant on every clinical operation. The isolated staff MFA pilot is the only environment enabled for care administration and Doctor clinical reads and writes. Model version history carries confidential clinical values and reasons. General audit events carry only safe references. Production requires separately approved grant, amendment and archived-record access policies.

Phase 4.4 separates private drafts, finalized originals, amendments and unreleased summary drafts. Consultation operations recheck the current care scope, and mutation transactions serialize against archive and grant revocation. Clinical reasons and content remain in protected clinical collections. General audit events identify the operation and resource without recording clinical text.

Phase 4.5 adds an explicit release boundary. Patient and guardian APIs query only summaries with `RELEASED` status and apply current owner, guardian, archive and scope checks on every request. Guardian projections require an audience that explicitly includes guardians. Administrative and clinical correction queues are separated server-side. Event notifications include no clinical payload. This development control is not a legal determination of disclosure authority. RHU policy, privacy review, retention policy and production security review remain required before real records are processed.

### Phase 4.6 record verification

Patient record routes share a structured request audit boundary for authenticated role decisions. Production credentialed API traffic requires trusted HTTPS ingress. See [Patient records security and integration](PATIENT_RECORDS_SECURITY.md) for audit coverage, deployment boundaries and tests.

### Phase 5.1 professional catalog

Catalog mutations require a current MFA-verified staff principal and the applicable role and ownership. License fields and decision notes are restricted to the administrative projection. Approved publication and service eligibility confer no patient care permissions. See [Doctor and healthcare service foundation](DOCTOR_SERVICE_FOUNDATION.md).

### Phase 5.2 Administrator Doctor management

Catalog mutations verify MongoDB index readiness and optimistic versions. Full professional license reveal requires recent MFA and a durable audit entry. See [Administrator Doctor management](ADMIN_DOCTOR_MANAGEMENT.md).

### Phase 5.3 Healthcare Service Management

Administrative service and category writes require MFA, validated catalog index readiness and applicable version checks. Service staffing eligibility uses current account and professional data independently of clinical authorization. See [Healthcare Service Management](HEALTHCARE_SERVICE_MANAGEMENT.md).

### Phase 5.4 Doctor schedules

Schedule management requires a current Administrator MFA session in the isolated staff pilot. Schedule activities use the catalog audit scope. Dates and hours are separated from restricted leave notes, which require the protected detail route. Schedule mutation, lifecycle coordination and audit storage are transactional. Current Doctor and service eligibility constrain availability independently of clinical grants. See [Phase 5.4 authorization](DOCTOR_AVAILABILITY_SCHEDULE_MANAGEMENT.md#api-and-authorization).

### Phase 5.5 Doctor and Patient service access

Doctor reads and biography changes derive ownership from the staff MFA session. Schedule proposals are separately persisted, and approval, schedule changes and audit events share one transaction. The authenticated Patient directory enforces current publication, eligibility and Guardian context before returning allowlisted content. These operations confer no clinical permissions. See [Phase 5.5 authorization and API](DOCTOR_PATIENT_SERVICE_ACCESS.md#authorization-and-api).

### Phase 5.6 integrated verification

Synthetic fixtures verify that Doctor publication honors directory index readiness, a failed schedule or license audit prevents incomplete outcomes, and scoped Guardian access clears after revocation. Rate counters distinguish an unblocked window from backoff when requests arrive out of timestamp order. See [Phase 5.6 integration testing](DOCTOR_SERVICE_INTEGRATION_TESTING.md).

### Phase 6.1 appointment foundation

Internal appointment services validate the authenticated account version, staff MFA, and current ownership, Guardian scope or Doctor assignment. The service separates visit reasons, restricted Administrator notes and structured audit metadata. Appointment placement does not create clinical permission. The foundation is restricted to the isolated development gate and verified on synthetic loopback databases. See [appointment lifecycle and authority](APPOINTMENT_FOUNDATION.md#lifecycle-and-authority).

### Phase 6.2 appointment availability

The isolated availability API checks live identity, authorized Patient context and relevant indexes. It returns bounded, private, read-only results and rechecks authority after evaluating any dependent availability in a consistent snapshot. Existing rate and audit controls continue to apply. [Availability security and confidentiality](APPOINTMENT_AVAILABILITY_SLOT_GENERATION.md#authorization-privacy-and-freshness)

### Phase 6.3 Patient and Guardian booking

The isolated Patient routes use current session, Patient ownership or Guardian scope, scoped idempotency, CSRF and existing rate limiting. Appointment submission revalidates the selected slot in the booking transaction. Appointment and audit integrity share one transaction. The booking and tracking projections exclude protected staff data and grant no clinical access. [Booking authorization and history](PATIENT_GUARDIAN_APPOINTMENT_BOOKING.md#ownership-transactions-and-retained-history)

### Phase 6.4 Administrator appointment management

The isolated module requires an active Administrator with MFA and recent MFA proof on decisions. Separate safe Patient reasons, private administrative notes and structured activity preserve appointment confidentiality. The assignment and review workflow grants no clinical permission. [Management authorization and history](ADMIN_APPOINTMENT_MANAGEMENT.md#lifecycle-and-confidentiality)

## Phase 6.5 Doctor appointment authorization

Current Doctor account, MFA, profile and assignment determine operational appointment access. Recent MFA, CSRF and rate limits protect Doctor decisions. Phase 4 care grants separately govern consultation reads and writes, and clinical access is checked again before returning a linked outcome on replay. Start verifies current care in the same transaction as appointment start and consultation creation. Clinical finalization stays in Phase 4, and completion verifies the same Patient’s finalized consultation. Lists and activity exclude clinical content, restricted notes and link identifiers. Patient and Guardian tracking retain their existing scope. [Clinical integration and recovery](APPOINTMENT_CLINICAL_INTEGRATION.md)

## Phase 7.1 notification foundation

The isolated internal notification commands independently verify current Administrator and MFA context, recipient account, Patient or Guardian authority, explicit SMS permission and a verified contact binding. Audit metadata excludes contact values, clinical content, rendered messages and provider secrets. Notification configuration has no live mode. [Recipient authorization](NOTIFICATION_AUTHORIZATION.md)

## Phase 7.2 simulated delivery

The isolated internal gate checks current Administrator MFA, synthetic database topology, existing delivery readiness and current recipient authority before sealing a receipt. Contact, consent and appointment changes can suppress new execution. Durable historical outcomes remain auditable and lease ownership prevents stale writes. No public processing, demonstration or provider endpoint is registered. [Delivery authorization](NOTIFICATION_AUTHORIZATION.md)

## Phase 8.1 reporting authorization

Guarded synthetic reporting revalidates an active Administrator MFA session, uses fixed aggregate projections, withholds eligible results if their mandatory audit fails, and keeps the separate clinical permission model. Sensitive demographic measures require a separately approved privacy policy. [Authorization, suppression and audit](REPORTING_AUTHORIZATION.md)

## Phase 8.2 Patient reporting disclosure controls

Guarded Administrator reporting uses one release policy for the dedicated registration API and the foundational Patient creation metric. Fixed closed-month release and complementary suppression constrain numeric outputs. Live demographic values are withheld due to temporal disclosure risk. [Policy and evidence](REPORTING_PRIVACY_CONTROLS.md)

## Phase 8.5 report delivery

Administrator export and print preparation require recent staff MFA, current eligibility and committed audit writes before content release. The authorized projection excludes protected values from all delivery formats. [Report export security](REPORT_EXPORT_SECURITY.md)

## Phase 8.5 checkpoint

PDF generation now requires sandboxed Chromium and an offline, script-free context. Withholding reasons take precedence over contradictory source values at the shared reporting presentation boundary. [Checkpoint](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Targeted Phase 8.5 export controls

The export path propagates HTTP cancellation to the sandboxed PDF renderer. Independent Linux process and local resource-policy checks verified renderer isolation, controlled crash, recovery and cleanup. Print preparation remains script-restricted. [Targeted checkpoint](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Phase 8.6 reporting release checks

Reporting confirmed that account suspension or session destruction after audit commit blocks the response. Closed-month creation totals use the first committed Patient creation event and exclude profile-only backdating. Real renderer termination, cleanup and recovery were exercised with local synthetic tests.

## Child Appointments scope alignment

The authenticated adult remains the account holder. The server checks current appointment authority per child on reads and writes. Potential identity matches receive a neutral response and require staff review without a grant or ID allocation. Released summaries and simulated SMS continue to require their own authorization and lifecycle checks. Institutional verification and adulthood account claims remain gated. [Security decisions and verification](CHILD_APPOINTMENTS_REFINEMENT.md#security-and-policy)
