# Phase 8.2 reporting privacy controls

Phase 8.2 uses the approved synthetic technical threshold of five. A positive count below the threshold is suppressed. A count at or above the threshold is eligible for further checks. In a fixed partition with a small positive cell, the internal release helper withholds every cell and the total. Corresponding percentages are null. Fixed category order and labels do not depend on counts. A valid zero, a suppressed value, an unavailable release, and an unknown classification have distinct meanings.

## Shared registration release boundary

Both the established `/aggregate` metric and the dedicated registrations route call the same release function. Numeric registration values require one full closed Manila calendar month. The underlying query selects only scalar BSON timestamps, including profiles archived or restored later. Daily and weekly grouping remain part of the date contract, with null public values. Clipped or overlapping windows, several months in one request, and alternate granularities cannot expose an additional overlapping total. The default 30-day range remains valid input and is subject to the same release rule.

The fixture tests a six-profile month against overlapping endpoints, partial months and alternate granularities, and tests a separate small month whose count and single monthly bucket are suppressed. The current Patient population is a broad operational total in the existing synthetic contract. It reflects the current cohort and does not serve as a registration period or demographic denominator in public output.

## Live demographic releases

Every demographic dimension returns the same unavailable status for a valid fixed report shape, irrespective of the actual distribution, unknown count or cohort size. Category labels use approved fixed keys. Counts, denominators, percentages and affected-record warnings are null or absent. No result indicates whether the private partition had zero, one or several small cells. Geography never releases related municipality or barangay counts for subtraction. Cross-tabs, profile filters and arbitrary reference dates are excluded. Availability is a function of the release policy and static category bounds.

The isolated fixture compares responses before and after a controlled profile state change. Server-clock tests compare two browser timezones. Rate limits protect resources and do not establish disclosure safety. Differences across future live releases, auxiliary information, historical corrections, and source timing remain relevant risks. Real-data activation requires authorized validation of release stability, complementary disclosures, governance and threat models. No new release-history store or real RHU policy is introduced.

## Projection, diagnostics and audit

Routes build explicit output objects and set `Cache-Control: no-store` before sending a report. Unrestricted fields, raw Patient values, affected-record IDs and hidden counts are excluded from responses, errors and audit metadata. Fixed coverage caveats avoid a data-dependent warning side channel. Audit contains the authorized actor, timestamp, report identity and version, sanitized period where applicable, and outcome. Audit failure withholds results. [Authorization contract](REPORTING_AUTHORIZATION.md) · [Verification](PHASE_8_2_VERIFICATION.md)

## Phase 8.3 appointment and service releases

The three protected appointment and healthcare service routes apply the same release rule as version 2 of the foundational appointment request, current placement and completion metrics. One complete closed Manila calendar month qualifies as a candidate for historical release. It does not establish temporal safety. Appointment status and placement change over time. Delayed or corrected historical evidence can change closed-month totals and related service or outcome counts.

Phase 8.3 calculates the values internally and withholds all appointment and service activity numerics, including zero or potentially releasable counts, percentages, denominators, membership, rankings and quality incidence. Current catalog entity totals remain the existing catalog-only aggregates. Patient-level, Doctor-level and demographic combinations are outside the scope. Existing Phase 8.2 Patient registration and demographic release rules still apply.

Response reasons depend on the approved request shape, never a particular count or protected category. Comparison tests cover current status and service responses across confirmation, cancellation, completion, no-show, interval changes, catalog rename and archival, and late conflicting historical evidence. The same fixed result shape applies through metric and dedicated endpoints. No data-dependent release history is stored. [Verification](PHASE_8_3_VERIFICATION.md)

## Phase 8.4 Doctor reports

Doctor workload, availability and elapsed-duration contracts protect distinct Doctor contributors and, where applicable, distinct logical appointment contributors. The synthetic positive small-cell threshold remains five. A large duration from one Doctor remains a small cell. Complementary suppression protects working, reserved, unreserved and remaining durations, resolved outcomes, duration coverage and related denominators.

Current and historical snapshots remain vulnerable to disclosure through differences after eligibility, schedule, leave, reservation or history changes. A closed local month is a candidate only. Phase 8.4 always withholds numeric Doctor workload and availability reports. The same fixed response shape excludes data-dependent quality and group presence, rankings, individual IDs, leave reasons and percentages. Phase 8.2 Patient and Phase 8.3 appointment/service policies still apply. A separate review and approval are required before any real-data release. [Doctor availability](DOCTOR_AVAILABILITY_ANALYTICS.md)

## Phase 8.5 cross-format controls

The public presentation projection transmits only released numeric cells and privacy-safe report statuses. The dashboard, CSV, PDF and print inherit the existing threshold, fixed cohort and temporal withholding. An optional publication proposal awaits separate approval. [Publication assessment](REPORTING_PUBLICATION_READINESS.md)

## Checkpoint presentation boundary

Protected availability wins when an internal observation contradicts its release reason. Generic chart capability verified with test-only data cannot authorize otherwise protected membership or release. [Presentation verification](REPORTING_PRESENTATION_VERIFICATION.md)

## Targeted disclosure evidence

JSON and the three delivery formats preserved withholding through thirteen synchronized appointment and consultation source cases. Authorized English and Filipino PDF samples excluded contradictory protected cells and contributor markers from extracted content. The existing disclosure and publication policies remain authoritative.

## Audit-anchored Patient release

Phase 8.6 closes the tested raw backdated profile and timestamp-correction differencing path by anchoring closed-period counts to first committed creation evidence. Duplicate later events for the same identity do not create a second contributor. Privileged modification of the authoritative audit history and any connected-data policy remain subject to separate governance. Sensitive runtime categories and protected values remain withheld.
