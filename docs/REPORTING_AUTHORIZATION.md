# Reporting authorization and privacy

Both routes use the existing authenticated staff session and require `ADMIN`, completed MFA, and a current active account and security version. The aggregation snapshot revalidates the account and role. A local password-only Administrator session does not qualify. Anonymous or expired sessions follow the existing 401 contract. Doctor and Patient principals, including Patients acting as Guardians, receive 403. No separate role, extra recent MFA challenge or clinical privilege is introduced. A bounded, process-local quota defaults to 12 requests per minute per Administrator across both routes. It consumes no existing booking, session or messaging quota and creates no new operational database writes. Deployment-wide quota policy requires separate review.

Trusted metric IDs select fixed pipelines. A strict request schema permits only documented fields and rejects repeated metrics, unsupported fields and unapproved grouping. The API returns an allowlisted metric projection, buckets, integer counts and known condition codes. Queries never join consultations, notes, vital signs or diagnoses. The Doctor eligibility branch checks current professional completeness internally and returns a count. Names, clinical content, contact details, appointment reasons, license information, notification text and security material are excluded from the response and audit fields.

The private `sensitivePartition` utility takes an already approved fixed partition. For a threshold of five, a positive cell of one through four withholds every cell and the total. Safe fixed partitions can distinguish explicit zero from suppressed, unavailable and missing results. Unknown or unapproved partitions are withheld. Subtraction across totals, overlapping periods, nested filters and repeated queries can reconstruct small cells. Phase 8.1 exposes no demographic breakdown or segment filters. The threshold is a synthetic technical default. RHU disclosure policy and a real-data review would require separate approval before releasing any sensitive breakdown.

Reporting writes append-only `REPORTING_ACCESSED` events with the Administrator actor reference, request ID, operation, metric IDs and definition versions, validated period, timestamp, outcome and sanitized failure code. Access confirmation is committed with the snapshot before returning results. Once the current actor is verified, an execution failure can append a sanitized failure event after aborting the snapshot. If the required audit write fails, reporting returns 503 and withholds all counts. Invalid requests rejected before snapshot execution and unauthorized requests do not create a reporting access record. No payload, raw query, suppressed cell, source identifier or message body is stored in audit details. [Aggregation contract](REPORTING_AGGREGATION.md)

## Phase 8.2 reporting authorization

Both Patient report endpoints share the existing Administrator MFA, current security-version and reporting quota checks. The same snapshot procedure and mandatory audit cover the scoped report identity. `PATIENT_REPORT` audit operations contain report IDs and versions, approved period scope, and sanitized execution outcomes. Authorization, timeout and audit failure cases withhold results. Live demographic projections are independent of actual values, including availability and denominator. [Privacy release controls](REPORTING_PRIVACY_CONTROLS.md)

## Phase 8.3 appointment and service access

The new endpoints use the existing synthetic activation, Administrator MFA, session, quota and audit controls. The shared snapshot revalidates the account and runs related queries before committing its successful audit. `APPOINTMENT_REPORT` audit events record only the authorized actor, fixed report/version, approved date scope, outcome and correlation metadata. Clinician identities, appointment or recipient references, reasons and source values are never serialized. A required audit or snapshot failure withholds the report. [Verification](PHASE_8_3_VERIFICATION.md)

## Phase 8.4 Doctor reports

The three new routes use the existing isolated activation, Administrator role, active MFA session and separate per-Administrator quota. The snapshot revalidates current account authority. `DOCTOR_REPORT` access audits store only approved report identity and version, valid date scope, correlation metadata, actor and sanitized outcome. Required audit, timeout and readiness failures withhold the response. No clinical authorization or individual Doctor information is granted through aggregate access. [Verification](PHASE_8_4_VERIFICATION.md)

## Phase 8.5 export authorization

Export and print require recent MFA in addition to the existing test-only activation and Administrator checks. The live session and user eligibility are rechecked during preparation. [Report export security](REPORT_EXPORT_SECURITY.md)

## Checkpoint MFA and audit evidence

The isolated fixture verifies eligible delivery at 299 seconds and denial across CSV, PDF and print at 300 seconds. Audit and commit failure cases return sanitized errors before delivery. [Checkpoint](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Final release invalidation

Delivery checks the session and current account after the mandatory preparation audit and before response release. The targeted fixture revoked the Administrator version after commit. Print returned a sanitized 403, retained the previously committed preparation audit and appended a failure outcome without releasing content.

## Phase 8.6 final authorization

The read and delivery paths confirm the persisted session and current Administrator eligibility after audit commitment. Reads retain enrolled staff MFA without imposing the delivery freshness timer. Delivery retains the 300-second boundary. The guarded suite suspended the account or destroyed its session after commit and confirmed no protected response.
