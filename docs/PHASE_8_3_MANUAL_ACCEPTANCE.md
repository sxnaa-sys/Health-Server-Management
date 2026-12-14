# Phase 8.3 manual acceptance

**Pending separate authorization.** Use a guarded synthetic fixture and avoid application-connected systems.

| Scenario                 | Acceptance check                                                                                                                                                       |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Administrator access     | Verify an eligible Administrator with MFA can open report contracts. Check anonymous, other roles, incomplete MFA and revoked or expired sessions.                     |
| Request and placement    | Verify one logical request survives rescheduling and reassignment. Compare request date and current scheduled date.                                                    |
| Committed outcomes       | Compare historical confirmation, rejection, Administrator cancellation, Guardian and Patient withdrawal, completion and explicit no-show.                              |
| Rescheduling             | Compare multiple interval changes for one appointment with unchanged-interval reassignment.                                                                            |
| Service contracts        | Verify separately attributed historical demand, completion utilization and service outcome events. Check rename, archive, restoration and unknown historical identity. |
| Rates and privacy        | Compare approved denominators with the isolated expected examples. Check weekly, monthly, clipped and related report requests for uniform numeric withholding.         |
| Failure behavior         | Verify sanitized audit, timeout and readiness errors and a consistent result across controlled source writes.                                                          |
| Operational preservation | Verify reporting and background messaging are disabled by default and the isolated fixture recorded zero actual SMS sends.                                             |

[Guarded verification](PHASE_8_3_VERIFICATION.md) · [Readiness](PHASE_8_READINESS.md)
