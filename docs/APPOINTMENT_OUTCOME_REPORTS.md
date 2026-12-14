# Appointment outcome rates

The report captures one server-controlled UTC observation cutoff inside the same MongoDB snapshot as all source reads. Requests cannot choose this cutoff. Original-request measures use `appointments.createdAt`. Scheduled-outcome measures use authoritative current scheduled placement with scalar, chronological start and end timestamps. Each valid lifecycle event uses its own audit timestamp at or before the cutoff.

| Rate               | Numerator                                                   | Denominator                                                                     |
| ------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Request decision   | Distinct confirmed or rejected requests                     | All distinct appointments in the original-request cohort                        |
| Confirmation       | Distinct confirmed requests                                 | Distinct confirmed or rejected appointments in the same original-request cohort |
| Cancellation       | Distinct cancelled appointments, including valid withdrawal | All distinct appointments in the same original-request cohort                   |
| Completion outcome | Distinct completed appointments                             | Completed plus no-show appointments in the same eligible scheduled cohort       |
| No-show outcome    | Distinct no-show appointments                               | The same completed-plus-no-show scheduled denominator                           |

Pending withdrawals do not qualify as confirmation or rejection decisions. Later cancellation preserves a committed confirmation. Unresolved, cancelled, rejected, and in-progress appointments are outside the completed-plus-no-show denominator. Conflicting proof and required missing evidence make the affected internal calculation unavailable. A zero denominator returns `not_applicable` with null percentage. Percentages use the shared non-negative integer and two-decimal calculation.

Independent synthetic fixture results were **7/10 (70%)** decided, **6/7 (85.71%)** confirmed, **3/10 (30%)** cancelled, **2/3 (66.67%)** completed, and **1/3 (33.33%)** no-show. The controlled appointment mutation between two DB reads left the first request on its original snapshot, and the next read counted the additional completion. The API withholds all numerators, denominators, rates and data-dependent status indicators. [Verification](PHASE_8_3_VERIFICATION.md)
