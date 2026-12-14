# Phase 5 manual acceptance

Use a prepared isolated synthetic database with required indexes and disposable Admin, Doctor, Patient and Guardian accounts. Use the same credentials and relationships throughout each scenario, with separate browser sessions for each role. Synthetic service text and working times remain fixture material.

| Item                                     | Requirement                      | Role and preconditions                                                     | Steps                                                                                                                           | Expected result                                                                                        | Human execution and evidence                                                                |
| ---------------------------------------- | -------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| A. Authentication and clinical workflows | P4.6-001–003                     | MFA staff, verified Patient, scoped care grant and shared summary          | Sign in with each role, exercise a scoped consultation, release a summary, and check unrelated records and recovery             | Existing role, grant, archive and disclosure rules apply                                               | Not executed. Automated auth, Guardian and patient-records suites passed.                   |
| B. Administrator Doctor management       | P5.1-001–004, P5.2-001–005       | Admin with MFA, synthetic invited or legacy Doctor                         | Complete the profile, search and filter, verify the test license, suspend and restore                                           | Only authorized fields change. Restore retains identity and returns inactive/private                   | Not executed. Doctor management integrations and browser cases passed.                      |
| C. Services and categories               | P5.1-003–006, P5.3-001           | Admin with MFA, synthetic classifications                                  | Create categories and services, validate duration, deactivate a dependent service, archive and restore                          | Dependencies are preserved and invalid changes return feedback. Restore is inactive/private            | Not executed. Service management fixtures passed.                                           |
| D. Assignment and eligibility            | P5.3-002–004                     | Active verified Doctor, active service and category                        | Assign, disable an eligibility dependency, inspect deliverability, revoke and explicitly reassign                               | Current eligibility follows dependencies and history is retained                                       | Not executed. Catalog, service and scheduling fixtures passed.                              |
| E. Publication and confidential data     | P5.2-002–004, P5.5-009–010       | Admin, Doctor and Patient with current synthetic records                   | Preview, publish, edit a biography or service, refresh directory, republish, and withdraw                                       | Unapproved content and private fields remain absent. Unstaffed published services show unavailable     | Not executed. Publication, projection and race assertions passed.                           |
| F. Schedules and Manila dates            | P5.4-001–008                     | Admin and independent synthetic schedule                                   | Create a week with breaks, enter all exception variants, use a future successor, clear eligible exceptions and restore a Doctor | Correct local dates, preserved past changes, deterministic precedence and mandatory review             | Not executed. Scheduling unit, integration and Chromium suites passed.                      |
| G. Doctor self-service                   | P5.5-001–004                     | Doctor with and without completed professional profile                     | View masked profile, update biography, navigate weeks and inspect assignment history                                            | Own data only, read-only approved hours and review guidance                                            | Not executed. Service access scenarios passed.                                              |
| H. Availability requests                 | P5.5-004–008                     | MFA Doctor and Admin, current schedule version                             | Submit, withdraw, reject and approve requests. Inspect current and proposed hours and try a stale approval                      | Pending, rejected and withdrawn proposals leave approved hours intact. Approval is exact and atomic    | Not executed. Service access and cross-module race tests passed.                            |
| I. Patient and Guardian directory        | P4.6-002, P5.5-009–011           | Patient and authorized synthetic dependent                                 | Browse both tabs, check filters, select dependent, revoke and refresh the active session                                        | Only approved entries appear. Revocation clears the dependent context and own access remains available | Not executed. Automated Patient and Guardian browser workflows covered the sequence.        |
| J. Security and protected information    | P4.6-001–003, P5.2-003, P5.4-007 | Separated active and unauthorized roles                                    | Attempt direct restricted routes, review masked and revealed license behavior, inspect notes and safe audit projections         | Ownership, MFA, session and scoped information checks apply                                            | Not executed. Existing role and protected-field regressions passed.                         |
| K. Concurrency and audit                 | P5.3-005, P5.4-008, P5.5-006–008 | Two isolated actors, immutable synthetic fixture                           | Submit overlapping requests, approve in two sessions, race approved edits against lifecycle, and check result and audit history | Single terminal result where required, correct revisions and audit attribution                         | Not executed. Concurrent and injected rollback tests passed.                                |
| L. Database readiness                    | P5.6-001, P5.6-004               | Approved read-only application access and independent loopback replica set | Run dry-run, compare definitions and confirm gates in isolated fixtures                                                         | Missing or incompatible constraints block affected writes. No application changes                      | Human scenario unexecuted. Automated read-only and isolated metadata checks passed.         |
| M. Localization and accessibility        | P5.5-012, P5.6-003               | Local browser in English and Filipino                                      | Check desktop and mobile navigation, tab order, dialogs, focus, readability, keyboard and assistive technology                  | Relevant controls and outcomes are discernible in both languages with no page overflow                 | Human scenario unexecuted. Chromium and visual spot checks below supplied partial evidence. |
| N. Phase boundary                        | P5.6-006–007                     | Admin, Doctor and Patient UI and route inventory                           | Inspect availability and directory actions, confirm only approved Phase 5 workflows, and review production readiness separately | Hours and service status remain informational. Appointment capacity and booking are deferred           | Human scenario unexecuted. Phase 5 API and source changes were reviewed.                    |

## Visual spot checks

The agent reviewed two screenshots captured from isolated synthetic Chromium sessions. At 390 CSS pixels the Filipino Patient directory showed the context-revocation notice, search and service status. The first capture exposed a mobile appointment navigation label breaking inside a word. The spacing correction is verified by a one-line browser assertion and a follow-up screenshot. The 1280 CSS-pixel English Administrator view showed the submitted proposal, affected local date, approved hours, revision and decision actions separately.

The screenshots are local synthetic evidence under `/tmp/manito56-visual`. These checks were targeted visual inspection. Human acceptance and assistive-technology review remain outstanding. No human scenario was marked passed, failed or blocked. All 14 grouped human scenarios remain unexecuted.

## Guided scenarios

Follow the [acceptance setup guide](PHASE_5_ACCEPTANCE_SETUP.md). Start each scenario at the listed screen in the correct browser profile. Use only the local fixture names and the future Manila dates printed in your private account file. The original A–N table above remains the scenario reference.

For every scenario, record **Pass** when each expected result is observed, **Fail** when an outcome differs, or **Blocked** with the missing prerequisite. A screenshot is optional. Capture synthetic statuses, counts, screens or messages only. Exclude passwords, authenticator codes, full licenses and restricted notes. Preserve your notes before preparing a fresh run.

### A. Authentication and clinical workflows

**P4.6-001–003.** Start at **Sign in**. Ellis already has a released summary and Avery has a scoped clinical grant.

1. Sign in separately as Admin, Avery, Rowan, Ellis and Morgan. Staff complete **Verify** with a fresh local authenticator code.
2. As Avery, open **Consultations** → **New consultation**. Select **Synthetic Ellis** and **Create draft**. Enter a fictional concern such as **Synthetic acceptance concern**, save the draft, review it and use **Finalize consultation**.
3. Prepare a private summary titled **Acceptance summary draft**. As Ellis, open **Health records** → **Consultations**, and open the existing **Consultation summary**. Check that the new draft is absent. As Avery, use **Review and release summary** → **Release summary**. Reopen Ellis’s list.
4. In Rowan’s session, open **Patients** or Avery’s consultation URL and check denial. Review **Forgot password** from Ellis’s login. If you complete simulated recovery, keep the changed local password private.

**Expected.** Each role reaches the appropriate portal. Ellis sees only released content. Rowan cannot view the unrelated consultation. Recovery uses verified local contact. Keep the seeded summary intact. If the new draft is abandoned, leave it private.

### B. Administrator Doctor management

**P5.1-001–004, P5.2-001–005.** Start as Admin at **Doctors**. Rowan starts incomplete. Do G first if you want to see the original incomplete-profile guidance.

1. Use **Search by name or code** and **Apply filters** with **Synthetic Rowan**. Open Rowan and choose **Professional Details** → **Complete profile**.
2. Enter title **Synthetic acceptance clinician**, select **Synthetic specialty**, and use a fictional license such as **ACCEPTANCE-ROWAN-8242**. Choose **Save**.
3. Use **Verification** → **Submit for review** with reason **Synthetic review**, then **Approve verification**. Under **Overview**, use **Change operational status** and choose **Active**.
4. Suspend and reactivate Rowan’s account using the account lifecycle controls. Then use **Archive profile or entry**, find Rowan under **Archived Doctor profiles**, and choose **Restore profile or entry**.

**Expected.** Rowan’s identity is preserved. Review, operational status and account status change independently. Suspension denies an active session. The restored professional profile is inactive and private. Keep Avery unchanged and use Rowan in F.

### C. Healthcare services and categories

**P5.1-003–006, P5.3-001.** Start as Admin at **Service Categories**.

1. Select **Add category**. Use code **ACCEPT_TRIAL** and name **Synthetic trial category**.
2. Under **Healthcare Services**, choose **Add service**. Use **Synthetic trial service**, the trial category and fictional description and preparation. Try duration **0**, then **25** minutes and save. Use **Activate service**.
3. Try **Archive category** while the trial service is active. After the dependency rejection, deactivate and archive the trial service. Then archive and restore the category and service as permitted.

**Expected.** Invalid duration and unsafe dependency transitions are rejected. Restored records are inactive and the service remains private. Do not change the seeded services in this scenario.

### D. Doctor-service assignments and eligibility

**P5.3-002–004.** Start as Admin at **Healthcare Services** → **Synthetic staffed service** → **Assigned Doctors**. Avery starts assigned and eligible.

1. Review Avery’s assignment. Under Avery’s Doctor **Overview**, use **Change operational status** to set **Unavailable**. Reload the service and compare eligibility.
2. Set Avery back to **Active**. In **Assigned Doctors**, use **Revoke assignment**, select **Other** or **Care assignment**, and confirm. Check **Assignment history**.
3. Use **Reassign Doctor** to restore Avery’s assignment. Search for Rowan as a candidate while Rowan is inactive or incomplete.

**Expected.** Deliverability follows eligibility, history survives revocation, and reassignment respects current eligibility. Leave Avery active and assigned for E and I.

### E. Publication and confidential information

**P5.2-002–004, P5.5-009–010.** Begin with Ellis on **Healthcare Services**. Keep Avery and Admin signed in separately.

1. Check **Services** and **Doctors**. The private service is absent. Open **Synthetic unstaffed service** and check **Currently unavailable**.
2. As Avery, use **My Profile** → **Edit biography** → **Save** with **Synthetic updated biography for acceptance**. Refresh Ellis’s **Doctors** view before approving the edit.
3. As Admin, use **Doctors** → Avery → **Publication** → **Approve publication** after reviewing the preview. Recheck Ellis’s view.
4. Open **Synthetic staffed service** as Admin. Choose **Withdraw service publication**, check Ellis’s visibility, then use **Approve service publication** to restore it.

**Expected.** The unpublished revisions and private data stay hidden. Approved unstaffed services remain visible with an unavailable label. Restore both Avery and the staffed service to publication for I.

### F. Schedule management and Manila dates

**P5.4-001–008.** Start as Admin at **Doctor Schedules**. Choose **Synthetic Rowan** so Avery’s seeded requests stay current.

1. In **Weekly schedules**, select **Add weekly schedule**. Use a future Manila date from the fixture. Add weekday work intervals **08:00–12:00** and **13:00–16:00**, with a break **10:00–10:15**. Confirm the dates and save.
2. Open **Weekly calendar**. Use previous and next controls to cross the effective date. Use **Create successor version** for a later start and compare an earlier week.
3. Under **Exceptions**, choose **Add schedule exception**. Try full-day unavailability, partial unavailability of **09:00–10:00**, and replacement hours on distinct future days. Cancel an eligible future exception and compare the calendar.
4. Try overlapping work or a break outside a work interval. If Rowan was restored in B, review current and future schedules and select **Confirm schedule review**.

**Expected.** Invalid hours are rejected. Calendar dates, precedence and prior versions stay correct. Review clears the review flag without activating Rowan. Do not edit Avery’s schedule before H.

### G. Doctor self-service

**P5.5-001–004.** Start at the Doctor dashboard. Use Rowan before B for incomplete guidance and Avery for a complete profile.

1. Open Rowan’s **My Profile** and check the incomplete-profile guidance. As Avery, check masked license, specialties and biography.
2. Open **Edit biography**. Enter fictional text if testing the editor. Use **Cancel** to keep the fixture unchanged or **Save** and use E for reapproval.
3. Open **My Schedule**. Navigate using **Previous**, **Next** and **Today** around the seeded Manila start date. Check work, breaks and usable hours. Open **My Services** and check current assignments and any D history.

**Expected.** Own data is shown, approved schedules and assignments are read-only, and incomplete profile guidance does not prevent login.

### H. Availability requests

**P5.5-004–008.** Start as Avery at **Availability Requests**. Admin will use the same section from a separate session. Avery starts with two pending requests.

1. Choose **New availability request**. Choose **Partial-day unavailability** for a distinct future Manila date, enter **10:00–10:30**, and reason **Synthetic owner proposal**. Choose **Review proposal**, confirm and **Submit request**. Compare **My Schedule** before approval. Withdraw this extra request with **Withdraw request** while pending.
2. As Admin, open the seeded pending proposal intended for approve or reject. Compare **Proposed change**, **Approved schedule** and the displayed revisions. Choose **Approve request** and confirm.
3. Open the other seeded proposal. It should show a stale base revision after the first approval. Choose **Reject request** with **Other**. Recheck Avery’s history and affected date.

**Expected.** Only approval changes the schedule and it applies the exact proposal. Pending, withdrawn and rejected requests leave the approved schedule intact. A stale proposal cannot be approved. Retain the decision history.

### I. Patient and Guardian directory

**P4.6-002, P5.5-009–011.** Start as Ellis and Morgan at **Healthcare Services** after E leaves the publications visible.

1. As Ellis, search for **Synthetic**, filter by **Synthetic acceptance category**, and open a service. Check **Doctors** and Avery’s current profile.
2. As Morgan, choose **Synthetic Harbor** in **Active patient profile**. Verify **Synthetic Meadow** is absent from the selector.
3. As Admin, open **Guardian Requests**, select Harbor’s approved relationship, and choose **Revoke access** with **Authority changed**. Return to Morgan and refresh or reapply the filter.

**Expected.** Approved results are shown for an authorized context. Revocation clears Harbor’s active context, and Morgan’s own directory access remains available. Leave Harbor revoked as evidence. A fresh run restores the initial Guardian fixture.

### J. Security and protected information

**P4.6-001–003, P5.2-003, P5.4-007.** Start with fresh Admin MFA and separate Doctor and Patient sessions.

1. Open an Admin-only Doctor or exception URL in the Doctor and Patient sessions. Verify no protected content appears.
2. As Admin, open Avery’s **Professional Details**. Note the mask, use **Reveal license number** after fresh MFA, and close with **Escape**. Verify focus returns. Reopen and wait for automatic close without photographing the number.
3. Open Avery’s schedule exception as Admin. Compare the restricted note view with Avery’s **My Schedule**, and check **Schedule activity** for safe attribution.

**Expected.** Only the authorized, recently verified Admin sees the full license and authorized notes. Closing the dialog removes the full license from view. Doctor and Patient projections contain no restricted note.

### K. Concurrency and audit

**P5.3-005, P5.4-008, P5.5-006–008.** Create a new pending Avery request or use a fresh run. Open two independently authenticated Admin sessions. A second staff login may need the next MFA code interval.

1. Open the same pending item in both sessions. Use **Approve request** and confirm from both. Refresh and compare the terminal result.
2. As Avery, try overlapping requests on the same future date from two tabs. Check the resulting request history and Admin **Schedule activity**.
3. Review the isolated test evidence for injected failures and retries. Do not modify the acceptance database to simulate a failure.

**Expected.** One decision wins and the other returns stale or already reviewed feedback. Overlap is refused and history describes the committed action. Use a separate date to repeat.

### L. Database readiness

**P5.6-001, P5.6-004.** Start at the repository root and keep the acceptance and Atlas targets separate.

1. Use the acceptance guide’s **health** and **ready** probes. Review the [read-only application inventory](PHASE_5_DATABASE_READINESS.md).
2. Review the isolated missing/incompatible index tests and their unchanged revisions. Do not remove any index from the prepared acceptance or configured application database.
3. Review the [proposed index installation](PHASE_5_INDEX_INSTALLATION_PLAN.md) and record outstanding prerequisites.

**Expected.** The synthetic acceptance server is healthy, affected application dependencies remain accurately classified, and no data or indexes are changed. Record only sanitized readiness status.

### M. Localization and accessibility

**P5.5-012, P5.6-003.** Use Ellis at **Healthcare Services** and Admin at **Availability Requests**, in desktop and mobile widths.

1. Switch **English** to **Filipino**. Check **Mga Serbisyong Pangkalusugan**, **Mga Serbisyo** and **Mga Doktor**. Try a search, a detail and an empty-result query.
2. Use **Tab** and **Shift+Tab** for navigation. Check labels and focus. Open an Admin confirmation, press **Escape**, and check focus return. Inspect the same screens at 390 CSS pixels and a desktop viewport.
3. If you have assistive technology available, test announcements for status, active context and confirmations. Record the tools used and leave unexecuted portions pending.

**Expected.** Relevant labels, actions and messages are understandable in both languages. Keyboard and dialog focus are visible. Layouts have no unintended horizontal scrolling.

### N. Phase boundary

**P5.6-006–007.** Use the three role portals after viewing Phase 5 workflows.

1. Compare **Doctor Schedules**, **My Schedule** and **Healthcare Services**. Scheduling and deliverability information should be informational. Treat existing appointment or reporting navigation placeholders as out of scope.
2. Review [Phase 6 readiness](PHASE_6_READINESS.md). Confirm that isolated development, application-connected development and production are separate classifications.

**Expected.** No tested action creates an appointment, booking slot, payment or new operational workflow. Record unexpected controls without using real records.

## Owner result log

| Scenario | Date, role and language  | Actual outcome | Status  | Evidence or retest |
| -------- | ------------------------ | -------------- | ------- | ------------------ |
| A        | Awaiting owner execution | —              | Pending | —                  |
| B        | Awaiting owner execution | —              | Pending | —                  |
| C        | Awaiting owner execution | —              | Pending | —                  |
| D        | Awaiting owner execution | —              | Pending | —                  |
| E        | Awaiting owner execution | —              | Pending | —                  |
| F        | Awaiting owner execution | —              | Pending | —                  |
| G        | Awaiting owner execution | —              | Pending | —                  |
| H        | Awaiting owner execution | —              | Pending | —                  |
| I        | Awaiting owner execution | —              | Pending | —                  |
| J        | Awaiting owner execution | —              | Pending | —                  |
| K        | Awaiting owner execution | —              | Pending | —                  |
| L        | Awaiting owner execution | —              | Pending | —                  |
| M        | Awaiting owner execution | —              | Pending | —                  |
| N        | Awaiting owner execution | —              | Pending | —                  |
