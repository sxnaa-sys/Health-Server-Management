# API specification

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
