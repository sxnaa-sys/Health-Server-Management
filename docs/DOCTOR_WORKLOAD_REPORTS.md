# Doctor workload reports

The protected `GET /api/auth/admin/reporting/doctors/workload` route reuses existing Administrator MFA, audit and snapshot controls. One actual assigned Doctor profile ObjectId identifies a Doctor. Login accounts and service assignments do not enter the workload count. A Doctor with a current eligible profile enters the current capacity cohort through the existing account, verification, specialty and operational checks. Historical Doctor outcomes use recorded event assignment and remain attributable after present account, profile or service changes.

| Measure                      | Cohort and date attribution                                                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Assigned appointments        | Distinct logical appointments with an actual current Doctor assignment. Uses current scheduled start and includes confirmed, in-progress, completed and no-show states.          |
| Completed workload           | Distinct successful committed `APPOINTMENT_COMPLETED` transitions from in progress to completed. Uses audit occurrence time and the recorded Doctor placement.                   |
| Explicit no-show workload    | Distinct successful committed `APPOINTMENT_NO_SHOW` transitions from confirmed to no-show with affected Doctor placement. Uses audit occurrence time.                            |
| Completion and no-show rates | Completed and no-show evidence in the same resolved scheduled cohort. Uses the scheduled placement recorded with the outcome, corroborated by the terminal appointment interval. |

Doctor-only preferences on pending requests are excluded. Reassignment and rescheduling preserve logical identity. Ended appointments remain historical workload and are outside confirmed/in-progress reservation capacity. Generic audits, missed reminders, clinical finalization, and elapsed scheduled time cannot establish completed or no-show outcomes.

Outcome proof requires a recognized transition, scalar occurrence before the observation cutoff, a valid recorded Doctor and interval, and compatible historical and terminal evidence. Explicit no-show requires a committed event at or after the scheduled end. Exact duplicate evidence deduplicates. Contradictory or missing evidence may make an internal cohort unavailable. Unknown historical assignment never falls back to the Doctor currently stored on an appointment. Public report metadata carries no Doctor, service, Patient, Guardian, appointment identifier, or protected quality counts.

The independent fixture observed **25 completed and 5 no-show** events when grouped by trusted event history. Its resolved scheduled rates were 83.33% completion and 16.67% no-show. These are operational measures. [Duration and formulas](DOCTOR_CONSULTATION_DURATION_REPORTS.md) · [Privacy](REPORTING_PRIVACY_CONTROLS.md)
