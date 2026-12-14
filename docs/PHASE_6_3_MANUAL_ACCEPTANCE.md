# Phase 6.3 human acceptance checklist

All scenarios below are **pending human verification**. The automated Chromium and MongoDB results are recorded separately. Use a dedicated synthetic loopback staff pilot with Phase 6.1, 6.2 and 6.3 indexes. Use only synthetic Patient, Guardian, dependent, service and Doctor profiles. Use a Guardian relationship approved for administrative profile access, appointment requests and appointment views. Keep Atlas and the separate Phase 5 acceptance environment outside this session.

| Scenario                                     | Expected result                                                                                                                        |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Patient opens My Appointments                | The own Patient profile is shown and active/history can be selected. An unrelated reference remains inaccessible.                      |
| Patient starts booking from a service detail | The published service appears in the wizard. Description, current duration and preparation are shown where supplied.                   |
| Guardian selects a dependent                 | The dependent is clearly identified as the Patient, and the signed-in Guardian remains the requester.                                  |
| Guardian switches profile                    | The previous service, preference, calendar, time, reason, acknowledgement and detail/list data clear.                                  |
| Choose Any available Doctor                  | The calendar pools existing eligible options. The pending receipt shows no assigned Doctor.                                            |
| Choose a preferred Doctor                    | Only that Doctor's eligible times are offered. Changing the preference clears dates and times.                                         |
| Select a date and time                       | Past or unavailable dates are disabled, UTC conversion displays Manila time, and only returned slots can be selected.                  |
| Review the request                           | Patient, service, time, duration and preference are visible before acknowledgement, including on a narrow phone.                       |
| Attempt submission without acknowledgement   | The submit button is disabled. A checked acknowledgement enables submission.                                                           |
| Submit a request and verify its reference    | The response and confirmation show the same immutable reference and actual Pending approval status.                                    |
| Check list and detail                        | The reference, status, times, preference and preparation agree. After filtering, active and history remain distinct.                   |
| Withdraw pending request                     | The accessible dialog asks for a reason and a decision. The record is Cancelled, retains its reference and appears in history.         |
| Lose availability before submitting          | The user sees a safe availability error and returns to scheduling with the invalid slot cleared.                                       |
| Change service duration before submitting    | The wizard returns to service selection. The user must choose and review the revised duration.                                         |
| Revoke Guardian access during a read         | Dependent data clears, a delayed response cannot restore it, and subsequent requests fail closed.                                      |
| Switch English and Filipino                  | Booking steps, statuses, errors, calendar labels and action text are localized. User-entered text is preserved.                        |
| Review mobile and desktop                    | The interface remains within the viewport, the mobile navigation remains usable, and review and dialog controls remain readable.       |
| Navigate with the keyboard                   | Profile and appointment controls are reachable. Step heading focus moves after navigation. Dialog focus remains contained until close. |

Record the isolated target, browser and viewport, profile role, result and any observed issue. Do not use real Patient information or mark the separate Phase 5 acceptance cases complete based on this checklist.
