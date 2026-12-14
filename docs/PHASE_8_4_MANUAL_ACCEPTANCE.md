# Phase 8.4 manual acceptance

**Pending separate authorization.** Run only against a dedicated synthetic fixture.

| Scenario      | Acceptance check                                                                                                                                                                                                              |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access        | Verify the three Doctor reports with real Administrator MFA. Compare direct requests under anonymous, Doctor, Patient and Guardian sessions. Check revoked, suspended, expired and incomplete MFA.                            |
| Capacity      | Compare gross, intersected breaks, net and exception-adjusted capacity against independent calculations. Include effective-date transitions, explicit non-working days, multi-day leave and cancelled future exception dates. |
| Reservations  | Check confirmed and in-progress state, interval intersection, outside-capacity reservations, reference clipping and historical occupancy unavailability.                                                                      |
| Workload      | Verify actual assignment, reassignment, committed completion and explicit no-show. Compare with elapsed confirmed and clinical-finalization-only cases.                                                                       |
| Duration      | Confirm reliable actual start and completion, unsupported legacy evidence, coverage denominator and zero handling.                                                                                                            |
| Privacy       | Compare successive current and historical requests and related endpoints. Verify unavailable public values and an absence of Doctor, service, Patient, clinical and source identifiers.                                       |
| Failure paths | Verify when audit, readiness or aggregation fails. Check snapshot behavior during a synthetic schedule or exception change.                                                                                                   |

[Automated verification](PHASE_8_4_VERIFICATION.md) · [Readiness](PHASE_8_READINESS.md)
