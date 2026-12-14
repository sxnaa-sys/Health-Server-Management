# Phase 7.2 human acceptance

Human acceptance remains pending. Use the [restricted demonstration fixture](NOTIFICATION_SIMULATION_DEMO.md) against a verified isolated primary. Keep the Phase 5 acceptance database separate. Record the command, scenario, synthetic reference, displayed outcome and any discrepancies. Existing automated assertions provide a reproducible starting point.

| Scenario                                   | Expected result                                                                | Human status |
| ------------------------------------------ | ------------------------------------------------------------------------------ | ------------ |
| Success and replay                         | Simulated marker, one attempt and one receipt, same reference when reconciled. | Pending      |
| Temporary failure and due retry            | Early invocation is refused, due retry succeeds with both histories preserved. | Pending      |
| Permanent, exhausted and unknown outcomes  | Terminal state with bounded reason and no future eligible retry.               | Pending      |
| Guardian revocation and consent withdrawal | Notification is suppressed before new execution or retry.                      | Pending      |
| Contact replacement                        | Existing record is suppressed without redirecting to a new destination.        | Pending      |
| Expired claim before execution             | Current owner changes, attempt count stays the same, stale owner is refused.   | Pending      |
| Interrupted settlement after receipt       | Historical result remains unchanged and recovery uses the existing receipt.    | Pending      |
| English and Filipino preview               | Safe Unicode output with a distinct simulation label and masked destination.   | Pending      |
| Invalid target or live mode                | Isolated guard declines capability before protected writes.                    | Pending      |

Phase 5 and Phase 6 acceptance obligations remain tracked separately. Actual SMS, production readiness and RHU policies are outside these scenarios.
