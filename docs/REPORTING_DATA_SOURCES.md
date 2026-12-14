# Reporting source contracts

## Patient and Guardian

`PatientProfile` is the unit of identity, independent of `User` or `GuardianRelationship`. A dependent can have multiple historical or current Guardian bindings. Neither the account nor Guardian collection is joined for Patient metrics. The current total respects Patient archival and the active legacy convention. Date-based creation uses the profile's own timestamp and includes subsequent archival. A missing timestamp receives no inferred date. Historical clinical encoding is an independent activity and its date cannot establish original registration.

## Doctor, service and schedule

`DoctorProfile` and its linked staff `User` have separate professional, employment, verification, lifecycle and MFA state. General eligibility uses the catalog predicate, including the linked primary specialty. `DoctorService` represents an assignment. No reporting metric counts its rows. Services are separate from categories, and their stored status and `archivedAt` are distinct from publication and service-specific eligibility. A historical appointment retains its own service snapshot.

`DoctorWeeklySchedule` stores effective-dated Manila working intervals and breaks. `DoctorScheduleException` records date-scoped availability adjustments including absences and replacement hours. Existing scheduling resolves precedence and overlaps before computing available slots. Availability, reservations and actual consultation duration are distinct quantities. Phase 8.1 reads no scheduling or clinical record documents for utilization. Complete historical availability requires a separate provenance review.

## Appointment

One appointment retains `_id` and its logical reference through retries and rescheduling. `createdAt` dates the original request. Requested intervals, assigned schedules and completed outcomes are separate. Current placement uses `scheduled.start` with explicit statuses. Completion uses successful append-only `APPOINTMENT_COMPLETED` transition audits written in the same transaction as the operational transition. Duplicate valid audit evidence for the same appointment in a selected result collapses to one. The report uses the earliest qualifying audit in that result. The existing lifecycle permits one completion. Archive or status inference, elapsed time and clinical notes cannot establish completion.

A legacy completed appointment without valid audit evidence makes completion unavailable conservatively because it has no reliable period attribution. An otherwise qualifying event with a missing parent also makes the metric unavailable. Otherwise a valid empty window reports zero.

## Notifications

A `Notification` is the logical record. `NotificationAttempt` links attempts by `notificationId`. A durable simulation receipt records the outcome and execution time before finalization when needed for recovery. Reporting reads its successful outcome and UTC execution field directly and counts the logical item once in a result. A failed attempt creates no successful outcome. An undated or potentially in-period terminal simulated attempt with incomplete receipt evidence makes the metric unavailable. A receipt with no logical parent also blocks the result. When more than one success record exists inside the selected period, the earliest qualifying timestamp supplies its bucket. Operational claim and completion fences govern single execution. Terminal attempt finish time only identifies uncertainty from legacy incomplete evidence.

`AppointmentReminder` schedules work and `AppointmentInbox` records independent recipient state. Neither is a materialized SMS logical record or a delivery receipt. Inbox read, actual carrier delivery and handset receipt cannot be derived from these simulation sources. [Phase 7 delivery](NOTIFICATION_DELIVERY_MANAGEMENT.md) · [Phase 7 readiness](PHASE_7_READINESS.md)

## Phase 8.2 Patient reporting sources

Recorded `sex` uses the Patient schema values `FEMALE`, `MALE` and `UNKNOWN`. Canonical date-only `dateOfBirth` is validated before computing completed years. The existing registration catalog provides authoritative synthetic province, municipality and barangay IDs. Free-text and conflicting parent relationships remain unclassified. Immutable registration provenance distinguishes online self-registration from Guardian-assisted profiles without reading Guardian relationship or account records. Profile creation accepts scalar BSON timestamps. Missing, malformed and future values are separate internal classifications. [Demographic definitions](PATIENT_DEMOGRAPHIC_REPORTS.md)

## Phase 8.3 appointment lifecycle evidence

Committed successful appointment transition audits establish event time. Valid previous and resulting lifecycle statuses and coherent revisions support distinct attribution. The original creation timestamp and current scheduled interval remain separate sources. Historical service grouping uses the immutable relationship and existing snapshot, with unknown evidence classified separately. Current catalog data supplies no historical labels or categories. Receipt quality now rejects non-scalar execution timestamps, future simulation success and malformed authoritative receipt relationships. [Appointment activity](APPOINTMENT_ACTIVITY_REPORTS.md) · [Historical service attribution](HEALTHCARE_SERVICE_REPORTS.md)

## Phase 8.4 Doctor evidence

`doctors._id` is the profile identity. Existing current eligibility resolves the staff account, verification, operational state, specialty and schedule review where applicable. `doctor_weekly_schedules` supplies retained effective-dated versions. `doctor_schedule_exceptions` supplies approved overrides and an effective cancellation date. Availability requests do not supply capacity. Current appointment reservations use their operational state, assigned Doctor, absolute interval and immutable duration snapshot. Historical Doctor workload comes from committed start, completion and no-show audit placement evidence. Actual elapsed duration reconciles these events to appointment `startedAt` and `completedAt`. Clinical sources are outside these queries. [Workload reporting](DOCTOR_WORKLOAD_REPORTS.md)

## Phase 8.5 report delivery sources

CSV, PDF and print reuse existing report reads on the same source collection snapshot. The only delivery write is the existing reporting access audit. The renderer receives an allowlisted presentation object. [Export security](REPORT_EXPORT_SECURITY.md)

## Checkpoint fixture isolation

Hypothetical chart and rate data exist only in component test source and do not enter aggregation routes, export APIs or deployed JavaScript assets. [Fixture evidence](REPORTING_PRESENTATION_VERIFICATION.md)

## Phase 8.6 provenance update

The releaseable Patient registration cohort uses the first committed system creation audit per Patient identity. Mutable profile timestamps remain useful as internal legacy quality evidence. Current population and Patient demographics still derive from eligible non-archived profiles.
