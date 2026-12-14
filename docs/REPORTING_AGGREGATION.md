# Reporting API and aggregation

The guarded server exposes two read endpoints through its existing JSON envelope.

| Route                                     | Query                                                                                                    | Response data                                       |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `GET /api/auth/admin/reporting/metrics`   | No parameters                                                                                            | `metrics`, `generatedAt`, `timezone`                |
| `GET /api/auth/admin/reporting/aggregate` | Required comma-separated `metrics`. Optional `startDate`, `endDate` and `granularity` for dated metrics. | `results`, `generatedAt`, `timezone`, `consistency` |

Each result carries metric ID, definition version, kind, `result` and `dataQuality.warnings`. Dated rows also carry `period`, `granularity` and ordered `buckets`. A mixed request applies the period to its dated rows. Current-only requests with period parameters are rejected. A result contains unit, value and availability, with a reason code when applicable. A valid empty result is zero. Unavailable or suppressed values are null. `generatedAt` is a shared UTC timestamp and `timezone` is `Asia/Manila`. Either route uses `Cache-Control: no-store`.

Both date inputs are inclusive `YYYY-MM-DD` Manila dates. The server uses UTC instants from Manila midnight at the first date to the exclusive Manila midnight after the final date. Historical offset changes use the first instant of the Manila calendar date. For December 15, 2026 this is `2026-12-14T16:00:00.000Z` through but excluding `2026-12-15T16:00:00.000Z`. The default is today and the preceding 29 calendar days. A lone end date anchors the default window. A lone start date uses today as its end. Future, invalid, reversed or oversized periods are rejected. Weekly keys are Mondays. Monthly keys are first days. Bucket dates are clipped to the request at partial edges, with `partial: true`, and keys remain stable across adjacent requests.

The database applies fixed match predicates before grouping and projects only fields needed by subsequent aggregate steps. Distinct evidence groups by stable identity before joining existing parent keys. A MongoDB snapshot transaction gives a common operational view for one successful response. Results across separate requests may reflect intervening commits. Collection and index metadata are checked before payload aggregation. Readiness, timeouts or required audit failures abort the response. No background work or persistent cache is involved.

| Setting                                      | Default                                               |
| -------------------------------------------- | ----------------------------------------------------- |
| `REPORTING_ENABLED`                          | `false`, guarded test process only                    |
| `REPORTING_DEFAULT_RANGE_DAYS`               | 30                                                    |
| `REPORTING_MAX_RANGE_DAYS`                   | 366                                                   |
| `REPORTING_MAX_DAILY_BUCKETS`                | 366                                                   |
| Default granularity                          | `day`                                                 |
| `REPORTING_QUERY_TIMEOUT_MS`                 | 5000                                                  |
| `REPORTING_MAX_METRICS_PER_REQUEST`          | 10                                                    |
| `REPORTING_MAX_CATEGORY_BUCKETS`             | 100, reserved for future approved categorical outputs |
| `REPORTING_SMALL_CELL_THRESHOLD`             | 5, synthetic foundation                               |
| `REPORTING_REQUESTS_PER_MINUTE`              | 12, process-local                                     |
| Persistent caching and background generation | Disabled                                              |

The aggregation execution budget is shared across related queries, passed to MongoDB as a decreasing `maxTimeMS`, and disk spill is disabled. Commit and error-handling transport can add response latency. Validation limits a single request to ten distinct IDs and bounded buckets. The percentage helper preserves an explicit numerator and denominator, returns `not_applicable` with null for a zero denominator, and rounds results to two decimal places. Phase 8.1 exposes count metrics only.

Validation uses the existing 400 envelope. Authentication and authorization use 401 or 403, quota uses 429, and readiness, execution timeout and audit failures use sanitized 503 codes. An unsupported source condition for a supported metric returns its scoped unavailable result with no raw record or technical error text. [Authorization and privacy](REPORTING_AUTHORIZATION.md)

## Phase 8.2 Patient report endpoints

| Route                                                  | Query                                                               | Public response                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth/admin/reporting/patients/registrations` | Optional `startDate`, `endDate`, `granularity`                      | A numeric count and bucket for eligible closed Manila months. Other shapes carry null values and explicit availability. |
| `GET /api/auth/admin/reporting/patients/demographics`  | Optional fixed `report` ID. Defaults to `patient_age_distribution`. | Fixed versioned definitions, a server Manila reference date and unavailable live aggregate values.                      |

The metric discovery response also lists structured Patient reports and localized privacy and coverage terms. `patient_profiles_registered` version 2 preserves creation evidence and uses the dedicated route's release policy. Unknown fields, multiple report selectors, private grouping, custom reference dates and invalid calendar inputs are rejected. The 30-day default and 366-day maximum remain validation limits. The stricter release policy applies afterward. [Registration contract](PATIENT_REGISTRATION_REPORTS.md) · [Demographic contract](PATIENT_DEMOGRAPHIC_REPORTS.md)

## Phase 8.3 appointment and service routes

| Route                                                 | Approved query                                                                                                                                                                                       |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth/admin/reporting/appointments/activity` | Optional fixed `report` defaulting to `appointment_request_activity`, and bounded `startDate`, `endDate` and `granularity` for dated reports. Current status and data-quality views accept no dates. |
| `GET /api/auth/admin/reporting/appointments/outcomes` | Optional `startDate`, `endDate` and `granularity`. The observation cutoff is set by the server.                                                                                                      |
| `GET /api/auth/admin/reporting/services/utilization`  | Fixed `report` selection for demand, utilization or outcomes, with the same bounded date parameters. Defaults to `healthcare_service_utilization`.                                                   |

Each response carries report ID and version, cohort, attribution, generation time, and applicable period or cutoff. Withheld values are null. Current reports exclude date fields. Dated reports retain a shape derived solely from the requested calendar period. Discovery adds `appointmentReports`. Readiness, unauthorized access, audit and aggregation errors retain sanitized existing envelopes. [Outcome contracts](APPOINTMENT_OUTCOME_REPORTS.md) · [Shared disclosure policy](REPORTING_PRIVACY_CONTROLS.md)

## Phase 8.4 Doctor reports

| Route                                                         | Accepted query and contract                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `GET /api/auth/admin/reporting/doctors/workload`              | Optional `startDate`, `endDate`, `granularity` for assigned and committed outcome cohorts.       |
| `GET /api/auth/admin/reporting/doctors/availability`          | Same fields. An explicitly selected future range is permitted for current eligible availability. |
| `GET /api/auth/admin/reporting/doctors/consultation-duration` | Same fields for eligible completion events and compatible actual elapsed time.                   |

Workload and duration ranges cannot end in the future. All three reuse the default 30 Manila dates and maximum 366 days. Strict output exposes report version, bilingual definitions, declared cohort and attribution, observation cutoff, requested dates, availability and null measures. The rules reject arbitrary grouping and individual filters. Calculations share the existing five-second execution budget and one snapshot. Technical bounds allow at most 128 profile candidates, 2,000 rows per working source, 8,000 Doctor-days and 30,000 outcome or assignment row-and-bucket examinations. Larger scopes fail closed. These are computational limits. Discovery now includes `doctorReports`. [Definitions and source contracts](DOCTOR_WORKLOAD_REPORTS.md)

## Phase 8.5 shared presentation projection

Delivery routes compute the selected existing aggregate, validate the shared presentation projection, render the document, and finish the mandatory audit before any attachment is sent. [Export contracts](REPORT_EXPORTS.md)

## Checkpoint fail-closed projection

The shared presentation boundary treats explicit withholding as authoritative even if a contradictory row is labeled available. The export transaction, audit and final session validation still precede response delivery. [Checkpoint](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Targeted pinned-read evidence

Synchronization after the actual first aggregation held report data consistent across appointment lifecycle transitions, assignment, interval changes, separate clinical finalization and explicit completion. The cancellation signal is checked between read, generation, audit and delivery stages.

## Phase 8.6 release boundary

Reads and delivery operations now check the live staff session and active Administrator account after the required audit commitment. A commit labeled UnknownTransactionCommitResult releases no content. An independent failure event records uncertainty while any committed preparation record remains intact.
