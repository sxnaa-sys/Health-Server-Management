# Phase 7 notification security and integration testing

Phase 7.6 verifies the existing simulated system. Appointment changes retain transactional source events, immutable event identity, and same-transaction inbox capture. Current reminders retain their original schedule source, due time and expiry. The scheduler and explicit Administrator operations use the same delivery claims, attempt numbers, retry budgets and immutable receipts. Notification processing remains independent of OTP and Twilio Verify.

## Authorization and privacy

The recipient is the original authorized Patient or Guardian. Inbox queries bind the current account, selected Patient profile and original current relationship. The consent projection binds the verified destination revision to an explicit decision and disclosure. Existing appointment, account and permission write fences coordinate eligible execution with operational changes. Prior committed simulated outcomes remain historical and the receiving interface identifies them as simulated. Clinical authorization stays separate.

Directory and ordinary detail projections omit message text, full destinations and claim data. An Administrator can open the approved preview with recent MFA and an audit record. A recovery request acts on one eligible existing notification. The existing receipt transaction defines the authoritative simulation boundary.

## New controlled verification

| Boundary                                                    | Persisted evidence                                                                                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Permission audit failure                                    | A failed grant leaves no effective consent. A failed withdrawal leaves the earlier grant intact. The missing permission index rejects a mutation.                              |
| Grant competing with withdrawal                             | The audited grant owns the first account-fence write. The withdrawal waits and is the final decision. One current permission projection and two append-only decisions persist. |
| Inbox capture failure                                       | The original pending appointment and its source audit remain unchanged. No inbox entry commits.                                                                                |
| Language audit failure                                      | The prior notification language remains the effective setting                                                                                                                  |
| Mark All failure                                            | The unread count is unchanged                                                                                                                                                  |
| Mark All with an outstanding backlog and concurrent arrival | At most 100 selected rows change. The newly inserted fixture notice stays unread.                                                                                              |
| Foreground polling and scoped responses                     | Controlled requests verify one in-flight read, hidden-tab pause, cancellation and data invalidation. Chromium buffers a Guardian list response while the profile changes.      |
| Rate buckets                                                | Independent quota buckets are verified through the inherited limiter. The fixture reconstructs the old shared scope at the limiter boundary.                                   |
| Isolated index inventory                                    | The combined fixture inspects the actual 49 named definitions, including their options and ordered keys.                                                                       |

Prior suites provide appointment-event rollback, reminder planning and expiry, competing materialization, cancellation before execution, supersession, receipt persistence and reconciliation, stale-owner protection and opt-in configuration. The consolidated demonstration runs those verified groups with their existing outbound guards. Further ordering and fault combinations are recorded in the traceability register.

No application-connected readiness or carrier delivery inference follows from these results. [Executed verification](PHASE_7_6_VERIFICATION.md) · [Current traceability](PHASE_7_REQUIREMENTS_TRACEABILITY.md)
