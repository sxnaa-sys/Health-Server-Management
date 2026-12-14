# Phase 8.2 manual acceptance

**Pending.** Formal human acceptance requires separate authorization and an isolated synthetic environment. The scripted demonstration is automated verification.

| Scenario                | Human acceptance check                                                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Administrator and MFA   | Use an eligible Administrator with MFA. Verify denial for anonymous, Doctor, Patient, Guardian, incomplete-MFA, expired and revoked sessions.                                                                 |
| Population and history  | Check distinct profiles with multiple Guardians, no login account, archive and restoration. A historical profile creation remains in its original month.                                                      |
| Registration releases   | Compare a visible closed month, an empty month and a suppressed month. Submit clipped, overlapping and alternate-granularity requests through both routes and verify null numeric results.                    |
| Demographic definitions | Review recorded sex terminology, fixed age groups and February 29 processing, unknown values, authoritative geography IDs and immutable dependency provenance.                                                |
| Privacy                 | Verify unavailable live demographic values, percentages, denominator and quality counts. Compare responses before and after synthetic cohort changes. Inspect no-store behavior and sanitized audit metadata. |
| Readiness and isolation | Observe sanitized failures for a missing required index, injected audit failure and timeouts. Verify operational source integrity and zero actual outbound SMS calls.                                         |

Use the [verification commands](PHASE_8_2_VERIFICATION.md). Application-connected databases, credentials, Stage B and real data are outside this checklist.
