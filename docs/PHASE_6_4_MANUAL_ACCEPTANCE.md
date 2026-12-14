# Phase 6.4 manual acceptance

All scenarios below are **pending human verification**. Use a dedicated synthetic loopback staff pilot with verified Phase 5 and Phase 6.1–6.4 indexes. Prepare an MFA-enrolled Administrator, synthetic Doctors, Patients, Guardian and dependent, active service, valid weekly schedules and exceptions. Prepare pending requests with and without preferences, a confirmed reservation, a conflict, an elapsed confirmed reservation and a flagged appointment. Keep the existing Phase 5 acceptance environment and Atlas outside this exercise.

| Scenario                                              | Expected result                                                                                                         | Result, evidence and notes |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Open Administrator Appointments and test a direct URL | The Administrator enters the same workspace. Other roles receive no appointment data.                                   | Pending                    |
| Verify counters, search, filters and page navigation  | Counts use the declared scope. Reference, Patient name and ID match the expected queue rows.                            | Pending                    |
| Switch daily and weekly calendar, go to today         | Asia/Manila dates, Monday–Sunday order and pending/reserved distinction are clear.                                      | Pending                    |
| Review Patient and Guardian pending requests          | Original requester, recipient, service, preference and elapsed status remain distinct.                                  | Pending                    |
| Approve with the preferred Doctor                     | The original interval is confirmed only after explicit acknowledgement.                                                 | Pending                    |
| Approve with another Doctor                           | The original preference remains, and acknowledgement and a reason are required.                                         | Pending                    |
| Reject a pending request                              | Structured Patient-facing reason and audit appear, while restricted notes remain private.                               | Pending                    |
| Cancel pending and confirmed requests                 | Terminal history remains. Only cancellation of a previously confirmed reservation releases capacity.                    | Pending                    |
| Reschedule and reassign at the same time              | The same reference and duration remain, and activity shows old and new placement.                                       | Pending                    |
| Attempt a conflicting replacement                     | The original confirmed placement and Doctor remain unchanged.                                                           | Pending                    |
| Review and resolve a flagged appointment              | Successful revalidation clears current review. Invalid availability preserves the flag and reservation.                 | Pending                    |
| Record no-show                                        | Only an elapsed confirmed appointment can be recorded, and it requires a deliberate reason and confirmation.            | Pending                    |
| Verify Patient and Guardian tracking and revocation   | Authorized tracking shows the final committed status and assignment. Revoked access cannot reveal the dependent record. | Pending                    |
| Switch English and Filipino                           | Titles, statuses, filters, reasons, dialogs and errors appear in the selected language.                                 | Pending                    |
| Test keyboard, focus and narrow/medium/wide screens   | Fields, dialogs, agenda and navigation remain usable. Focus is visible and returns appropriately.                       | Pending                    |
| Force stale version and uncertain response            | The interface prompts safe refresh or an equivalent retry. It does not report an uncommitted success.                   | Pending                    |

Record the browser, viewport, role, synthetic reference, observed result and evidence per scenario. Keep the separate Phase 5 and Phase 6.3 human acceptance records pending until each is performed.
