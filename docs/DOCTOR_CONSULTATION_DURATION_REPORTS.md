# Doctor consultation duration reports

`GET /api/auth/admin/reporting/doctors/consultation-duration` uses eligible committed completed appointments attributed to the historical Doctor and the completion occurrence period. It reads appointment `startedAt` and `completedAt`, then reconciles those values with the committed `APPOINTMENT_STARTED` and `APPOINTMENT_COMPLETED` audit evidence. Start and completion must refer to the same recorded Doctor and scheduled interval. No clinical record is queried for this calculation.

An actual start must occur inside the authoritative scheduled interval. Completion must agree with the committed occurrence time, be no earlier than start, and be at or before the server cutoff. Identical corroborated timestamps can establish zero milliseconds. No arbitrary duration maximum applies. Missing, malformed, reversed, incompatible or unsupported evidence produces no valid individual duration. Scheduled duration, generic update time and clinical record creation or finalization are excluded as substitutes.

- Eligible completed appointments include valid committed completion events, including those with incomplete duration evidence.
- Valid-duration completions form the mean denominator.
- Total elapsed duration is the sum of valid elapsed milliseconds.
- Mean elapsed duration is the total divided by valid-duration completions, rounded after aggregation.
- Evidence coverage is valid-duration completions divided by eligible completed appointments, multiplied by 100 and rounded consistently.
- A reliably empty denominator gives not applicable. An unproven outcome cohort is unavailable.

The synthetic fixture had 25 eligible completions and 20 with valid duration evidence. Their total was 650 elapsed minutes, mean 32.5 minutes and coverage 80%. This measures elapsed time between recorded actions. It does not establish continuous contact, attendance, clinical effectiveness or Doctor performance. All values, counts, and percentages remain private to the isolated calculation. [Verification](PHASE_8_4_VERIFICATION.md)
