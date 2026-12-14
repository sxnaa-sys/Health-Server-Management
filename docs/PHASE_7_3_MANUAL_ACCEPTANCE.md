# Phase 7.3 manual acceptance

Status is pending. Use only the isolated synthetic demonstration, its restricted internal preview and authorized synthetic accounts. Keep actual messaging disabled. Record the synthetic scenario and observed result. Do not copy credentials, full numbers or private appointment details into the acceptance record.

- [ ] Observe pending Patient submission and Patient or Guardian withdrawal without an event.
- [ ] Approve a pending request and verify one confirmation after an idempotent retry.
- [ ] Reject a request and cancel pending and confirmed appointments. Check the displayed status, history and allowed reason in the authenticated interface.
- [ ] Reschedule to a new interval and verify that the new message shows the committed Manila time. Reassign the Doctor with the same interval and verify that no replacement event is produced.
- [ ] Check independent Patient and original Guardian selection. Revoke the Guardian's access and verify suppression with no fallback recipient.
- [ ] Remove or withdraw explicit permission and verify suppression. Change the verified destination and verify that the bound notification is not rerouted.
- [ ] Review all four English and Filipino templates, visible simulation labels, masked destinations and minimal content.
- [ ] Observe a temporary failure, a due retry and committed receipt reconciliation. Verify that one attempt has one receipt.
- [ ] Cancel or repeatedly reschedule with an undelivered prior notification and verify suppression while preserving prior successful simulation.
- [ ] Check the existing appointment interface using keyboard navigation, browser Back, responsive layout, Patient tracking, Guardian profile switching and authorized Doctor workflows.
- [ ] Confirm that reports and logs exclude private medical data, credentials, full destination numbers and internal access identifiers.

Phase 5 and Phase 6 human acceptance remain open. [Phase 7 readiness and maintenance](PHASE_7_READINESS.md)
