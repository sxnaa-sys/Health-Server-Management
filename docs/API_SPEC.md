# API specification

## Final local contracts

Under `/api/auth`, Administrator dashboard reads use `GET /staff/overview` and, where authorized, `GET /admin/appointments/stats`. Staff paging sends the previous last account ID as `after` to `GET /staff/accounts`. Search resets the cursor. `GET /doctor/appointments/options` returns up to 100 assigned service snapshots and a capped indicator. Missing appointment indexes fail closed. An empty successful result is distinct from a failed read. An inaccessible appointment detail remains indistinguishable from a missing one.

`POST /staff/invitations/revoke` takes the invitation ID as `id`, requires Administrator management proof and returns 204 on committed revocation or 409 for an unavailable invitation. The issuance MFA gate remains separate. See [invitation handling](DOCTOR_INVITATIONS.md) and [password recovery](PASSWORD_RECOVERY.md).

## Implemented in Phase 1

| Method and path   | Outcome                                                                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health` | HTTP 200 with `{"ok":true,"data":{"status":"operational"}}` when the HTTP process is serving requests.                                                          |
| `GET /api/ready`  | HTTP 200 with `{"ok":true,"data":{"status":"ready"}}` after a successful MongoDB ping. HTTP 503 and `DATABASE_UNAVAILABLE` when disconnected or the ping fails. |

Health and readiness accept no query parameters. Responses under `/api` use `Cache-Control: no-store`. Unknown API routes return a JSON HTTP 404. Both probes return only status and safe error information.

```json
{
  "ok": false,
  "error": {
    "code": "DATABASE_UNAVAILABLE",
    "message": "The database is unavailable."
  }
}
```

| Code                              | HTTP |
| --------------------------------- | ---- |
| `INVALID_REQUEST`, `INVALID_JSON` | 400  |
| `NOT_FOUND`                       | 404  |
| `PAYLOAD_TOO_LARGE`               | 413  |
| `UNSUPPORTED_ENCODING`            | 415  |
| `RATE_LIMITED`                    | 429  |
| `INTERNAL_ERROR`                  | 500  |
| `DATABASE_UNAVAILABLE`            | 503  |

Frontend translations use machine-readable outcome codes. API messages contain no configuration or raw exception text.

## Proposed after Phase 1

Candidate resource groups include sessions and recovery, patients, records, doctors, services, availability, appointments, notification preferences, SMS delivery callbacks, reports and audits. Define access rules, field allowlists, pagination, state transitions and contract tests before adding routes. Future callbacks require provider signature verification. SMS delivery is initiated by authorized workflows and scheduled jobs.

## Phase 4.1 patient records boundary

Existing account registration and guardian requests assign patient identifiers internally without changing public response contracts. New profiles are created only by verified online enrollment. Administrator sessions cannot create patients, set their credentials, or bypass verification. Phase 4.2 — Administrator Patient Directory and Management — covers authorized read, search, demographic correction, review, archive and restore contracts. There are no clinical history, amendment, linking, or summary endpoints in this foundation. Future administrative directory requests must use an Administrator principal, a bounded search, and an administrative projection. Future clinical requests must check the current patient, Doctor and scope on every operation. Summary reads must match ownership or an eligible current guardian relationship and an explicit release.

## Phase 4.5 released health records

Implemented Patient endpoints are `GET /patient/records/profiles`, `GET /patient/records/:patient/overview`, `personal`, `summaries`, `summaries/:summary`, `history`, `vitals`, `follow-up`, `corrections` and `notifications`. Reads require the authenticated owner or an approved, current guardian scope. All record details are safe released projections.

`POST /patient/records/:patient/corrections` creates an idempotent correction request with a client UUID. Clinical categories require a currently visible released summary. `POST /patient/records/:patient/corrections/:correction/withdraw` withdraws a pending request with its current version.

Doctors use the existing `POST /doctor/consultations/:id/summaries` draft endpoint and the newly implemented `POST /doctor/consultations/:id/summaries/release` or `withdraw` endpoints. Both state transitions require an explicit confirmation, version and the active `RELEASE_SUMMARY` care scope. Administrators use `GET` and `POST /admin/record-corrections`, while Doctors use the parallel `/doctor/record-corrections` queue. The queues intentionally partition administrative and clinical correction content.

## Phase 4.2 Administrator patient records

All routes below are under `/api/auth/admin` and require an active Administrator session. Mutations require CSRF and current staff management proof. The protected search POST is read-only and uses CSRF so names and address filters can stay out of query strings.

| Method and path                                       | Purpose                                                                           |
| ----------------------------------------------------- | --------------------------------------------------------------------------------- |
| GET `/patients`                                       | Paged directory without demographic search filters.                               |
| POST `/patients/search`                               | Paged search with allowlisted filters and sorting.                                |
| GET `/patients/statistics`                            | Manila calendar-month and lifecycle totals.                                       |
| GET `/patients/address-catalog`                       | Approved registration localities for correction.                                  |
| GET `/patients/:id`                                   | Administrative profile, verification indicators and guardian relationship status. |
| GET `/patients/:id/activity`                          | Paged administrative audit timeline.                                              |
| PATCH `/patients/:id`                                 | Administrative correction with reason and current version.                        |
| POST `/patients/:id/archive`, `/patients/:id/restore` | Reasoned, versioned lifecycle transitions.                                        |
| GET `/patient-duplicates`                             | Paged duplicate reviews and administrative comparison.                            |
| POST `/patient-duplicates/:id/review`                 | Record a duplicate review outcome and reason.                                     |

No create, delete, account transfer or clinical endpoints are exposed. See [Administrator patient directory](ADMIN_PATIENT_DIRECTORY.md).

## Phase 4.3 Doctor patient records

These endpoints are under `/api/auth` and restricted to the isolated staff MFA pilot. Doctor endpoints require current patient-specific access. Clinical mutations require write access, CSRF and, for amendments, original authorship. Administrator care mutations require management proof.

| Method and path                                                                          | Purpose                                                                                |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| GET `/doctor/patients`, GET `/doctor/patients/statistics`                                | Scoped directory and distinct authorized totals.                                       |
| POST `/doctor/patients/search`                                                           | Paged clinical directory search using a protected request body.                        |
| GET `/doctor/patients/:patient`                                                          | Scoped demographics, allergy status, and recent clinical overview.                     |
| GET `/doctor/patients/:patient/:section`                                                 | Paged allergies, conditions, medications, vitals, or read-only encounter history.      |
| POST `/doctor/patients/:patient/:section`                                                | Idempotent clinical entry creation for allergies, conditions, medications, and vitals. |
| GET `/doctor/patients/:patient/:section/:record/versions`                                | Original and versioned clinical data within scope.                                     |
| POST `/doctor/patients/:patient/:section/:record/amend`                                  | Reasoned, version-checked correction by the original documenting Doctor.               |
| GET `/admin/care-doctors`, GET `/admin/patients/:patient/care`                           | Eligible Doctor roster and grant metadata.                                             |
| POST `/admin/patients/:patient/care`, POST `/admin/patients/:patient/care/:grant/revoke` | Explicit, reasoned grant and revocation.                                               |

See [Doctor Patient Records](DOCTOR_PATIENT_RECORDS.md) for access rules and rollout limits.

## Phase 4.4 consultation documentation

These routes use `/api/auth/doctor/consultations` and the existing isolated staff MFA pilot. The Doctor's grant is checked for each request. Draft and amendment writes are bound to the original Doctor and require current versions.

| Method and path                            | Purpose                                                                                 |
| ------------------------------------------ | --------------------------------------------------------------------------------------- |
| GET `/`, GET `/statistics`, POST `/search` | Scoped directory, Manila counters, and filtered search.                                 |
| POST `/`                                   | Idempotent creation of an appointment-free or historical draft for an existing patient. |
| GET `/:id`, PATCH `/:id/draft`             | Authorized detail and versioned draft save.                                             |
| POST `/:id/finalize`, POST `/:id/abandon`  | Confirmed, audited transitions that preserve the record.                                |
| GET and POST `/:id/amendments`             | Original and corrected clinical versions.                                               |
| GET and POST `/:id/summaries`              | Private drafts with explicit consultation source version, author, and staleness.        |

See [Consultation documentation](CONSULTATION_DOCUMENTATION.md).

### Phase 4.6 record access

The Patient record selector and resource endpoints require active profiles for owners and guardians. Guardian access requires both a current scope and an explicitly shared release. Archived profiles are available through authorized administrative management. Record authorization failures use generic envelopes. Production authentication routes require HTTPS through trusted ingress. See [Patient records security and integration](PATIENT_RECORDS_SECURITY.md).

### Phase 5.2 Administrator Doctor management

The isolated staff pilot provides authenticated Doctor and specialty management under /api/auth/admin. See the protected routes, version and readiness contracts in [Administrator Doctor management](ADMIN_DOCTOR_MANAGEMENT.md).

### Phase 5.3 Healthcare Service Management

The isolated staff MFA pilot provides Administrator service, category and Doctor assignment management under /api/auth/admin. Read models calculate delivery eligibility before filtering and pagination. See the [Healthcare Service Management API and authorization contract](HEALTHCARE_SERVICE_MANAGEMENT.md).

### Phase 5.4 Doctor availability and schedule management

The isolated staff MFA pilot mounts Administrator schedule directory, weekly history, protected exceptions, availability and activity under `/api/auth/admin/schedules`. Effective availability uses Manila dates and can apply current service eligibility. Schedule mutations require verified indexes and a current Doctor schedule revision. See the [Phase 5.4 API inventory](DOCTOR_AVAILABILITY_SCHEDULE_MANAGEMENT.md#api-and-authorization).

### Phase 5.5 Doctor and Patient service access

The isolated staff pilot adds the Doctor’s own professional profile, schedule, assignments and availability requests, Administrator decisions and service publication, and the authenticated Patient and Guardian directory. See [Phase 5.5 authorization and API](DOCTOR_PATIENT_SERVICE_ACCESS.md#authorization-and-api).

### Phase 5.6 publication readiness and integrity

Doctor publication approval now verifies the directory reference indexes, matching service publication. The read and write shapes stay compatible. Stale, conflicting or unauthorized scheduling proposals retain the existing response contracts. See [Phase 5.6 integration testing](DOCTOR_SERVICE_INTEGRATION_TESTING.md).

## Phase 6.1 appointment foundation

Phase 6.1 adds internal appointment submission, read and lifecycle commands. The HTTP contract has no appointment endpoints in this phase. The internal contracts, role projections and safe error outcomes are in [Appointment Foundation](APPOINTMENT_FOUNDATION.md).

## Phase 6.2 appointment availability

The authenticated isolated pilot offers `GET /api/auth/patient/appointments/availability/dates` and `GET /api/auth/patient/appointments/availability/daily` to an owning Patient or a Guardian with current appointment-request scope. Responses report informational opportunities and use `Cache-Control: no-store`. See the [availability API contract](APPOINTMENT_AVAILABILITY_SLOT_GENERATION.md#protected-api).

## Phase 6.3 Patient and Guardian appointment booking

The isolated Patient workspace uses `GET` and `POST` at `/api/auth/patient/appointments`, `GET /:appointmentId`, and `POST /:appointmentId/withdraw`. Appointment reads and writes require the selected Patient profile and current ownership or Guardian scope. Submission creates a pending request using Phase 6.1 idempotency. Withdrawal is pending-only with explicit confirmation and the current version. [Booking endpoint contracts](PATIENT_GUARDIAN_APPOINTMENT_BOOKING.md#protected-api)

## Phase 6.4 Administrator appointment management

The isolated MFA-protected Administrator appointment API provides a directory, summary, calendars, detail, candidate preview, activity and versioned decisions. Appointment mutations use current MFA proof, scoped replay keys and the existing transactional lifecycle. [Management contracts](ADMIN_APPOINTMENT_MANAGEMENT.md#protected-api)

## Phase 6.5 Doctor appointment management

The isolated Doctor workspace exposes `GET /api/auth/doctor/appointments`, `/stats`, `/options`, `/calendar` and scoped detail, history and consultation reads. It accepts explicit JSON start, completion and no-show decisions with acknowledged versions and UUID keys. The server verifies current assignment and applicable Phase 4 clinical grants, derives the consultation relationship and dates, and reuses the existing clinical routes for documentation and finalization. [Doctor appointment API and scopes](DOCTOR_APPOINTMENT_MANAGEMENT.md#interface-and-api)

## Phase 7.1 notification foundation

Phase 7.1 defines internal notification commands and provider-independent validation for isolated simulation. The public API surface remains unchanged. [Notification foundation](NOTIFICATION_FOUNDATION.md)

## Phase 8.1 reporting foundation

Guarded synthetic tests expose `GET /api/auth/admin/reporting/metrics` and `GET /api/auth/admin/reporting/aggregate` for eligible Administrators with MFA. Aggregate requests select up to ten approved metric IDs and can include bounded Manila calendar dates for dated measures. [Request and response contracts](REPORTING_AGGREGATION.md)

## Phase 8.2 Patient reporting

Two guarded Administrator-only endpoints provide versioned Patient profile creation trends and demographic report definitions. Registration values require a complete closed Manila month. Demographic counts and denominators are withheld for the live cohort. The existing profile-creation metric version 2 enforces the same registration release rules. [Exact routes and options](REPORTING_AGGREGATION.md#phase-82-patient-report-endpoints)

## Phase 8.3 appointment and healthcare service reports

Guarded Administrator routes provide appointment activity, cohort outcome rates, and healthcare service demand and completed utilization. Current policy withholds the protected counts through dedicated and foundational paths. [Routes and response metadata](REPORTING_AGGREGATION.md#phase-83-appointment-and-service-routes)

## Phase 8.4 Doctor workload and availability analytics

The guarded Administrator API adds Doctor workload, availability and consultation-duration routes. Each returns versioned metadata and applies the shared temporal withholding policy. The availability route accepts bounded explicit future periods. [Exact contracts](REPORTING_AGGREGATION.md#phase-84-doctor-reports)

## Phase 8.5 report delivery

The isolated Administrator reporting API adds POST `/api/auth/admin/reporting/export/csv`, `/api/auth/admin/reporting/export/pdf`, and `/api/auth/admin/reporting/print`. Requests are explicitly initiated, CSRF-protected, strictly scoped and subject to recent staff MFA. Success returns a no-store attachment from the authorized report snapshot. [Report contract](REPORT_EXPORTS.md)

## Phase 8.5 checkpoint

The 13 reporting contracts retain their registered routes and transport shapes. Export generation is fail-closed under renderer timeout or transaction failure. [Export security](REPORT_EXPORT_SECURITY.md)

## Reporting delivery disconnect behavior

The existing CSV, PDF and print route contracts are preserved. An HTTP client disconnect cancels export preparation and releases associated renderer resources. The server records the reporting-export cancellation outcome when a current authorized request stops before delivery.

## Phase 8.6 reporting contract

The 13 reporting routes preserve their paths. Patient registration versioning reflects committed creation evidence. Live session and Administrator eligibility gate final release. An ambiguous audit commit returns sanitized 503 REPORTING_COMMIT_UNCERTAIN without data or an attachment.

## Child Appointments scope alignment

`GET /api/auth/patient/child-appointments` returns current, account-scoped appointment recipients and review summaries. `POST` accepts the child's first and last names, date of birth, parent or legal Guardian relationship, confirmation of authority, and a UUID submission key. It returns a neutral `202 PENDING_REVIEW` for accepted intake and retry. Review controls remain under `/api/auth/admin/guardian-relationships`. `GET /api/auth/patient/profiles` identifies the caller's own profile, when present. Generic profile detail and selection and the patient-side Guardian management routes are retired. `GET /api/auth/patient/records/guardian-updates` provides the minimal account review notices. [Route details and access](CHILD_APPOINTMENTS_REFINEMENT.md#workflows-and-api)
