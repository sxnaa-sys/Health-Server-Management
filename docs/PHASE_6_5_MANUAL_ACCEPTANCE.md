# Phase 6.5 manual acceptance

Human acceptance is **pending** for all rows below. Use a dedicated synthetic loopback pilot with the approved indexes, an MFA-enrolled Administrator and two Doctors, Patient and Guardian accounts, an authorized dependent, explicit care grants, and representative appointments. Keep Phase 5 Stage A and the application-connected database separate. Record browser, viewport, role, synthetic reference, outcome and evidence per scenario.

| Scenario                                                      | Expected behavior                                                                                                                     | Human result |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Open Doctor Appointments and a direct link                    | The same protected workspace opens only for the currently assigned Doctor.                                                            | Pending      |
| Check counts, dates, directory and search                     | Counts agree with fixture states, Monday is the start of the week, date/time uses Manila, and preferred-only requests stay out.       | Pending      |
| Work at narrow, tablet and desktop widths in both languages   | Navigation, agenda, filters, statuses, notices and details remain clear and usable.                                                   | Pending      |
| Complete a keyboard-only walk through                         | Focus is visible, dialog entry and exit return focus, and acknowledgements are reachable.                                             | Pending      |
| Try early, review-required and clinically unauthorized starts | Safe restrictions appear and no transition or clinical record is created.                                                             | Pending      |
| Start, reopen and save a linked encounter                     | One authorized draft opens in the existing editor, can be resumed, and keeps the scheduled and actual times distinct.                 | Pending      |
| Finalize and complete                                         | Completion is gated by actual finalization, history shows the two operational events, and later amendments use the existing workflow. | Pending      |
| Reopen an older unfinished consultation                       | The unfinished queue still shows it with its original confirmed placement.                                                            | Pending      |
| Lose a response or act on an old version                      | Retrying the same decision or refreshing recovers safely without a duplicate transition.                                              | Pending      |
| Record an elapsed confirmed no-show                           | Explicit confirmation and reason are required, and no clinical document appears.                                                      | Pending      |
| Reassign an appointment or revoke a care grant                | New reads enforce assignment and independent access. Delayed responses cannot repopulate a departed workspace.                        | Pending      |
| Verify Patient and Guardian tracking                          | Authorized users see committed lifecycle status. Revocation denies dependent access and clinical drafts stay private.                 | Pending      |
| Check Administrator and walk-in regressions                   | Existing schedule decisions, review, non-appointment consultations and summary release retain their separate controls.                | Pending      |

Phase 5 and Phases 6.3 and 6.4 human acceptance are tracked in their separate checklists.
