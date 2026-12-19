# Manito Health local user guide

Use synthetic examples only. Follow the [local setup](../README.md) and the [demonstration steps](#capstone-demonstration) below. The active Atlas application is outside the write scope of this exercise. Even sign-in, reads with audit events and background jobs can write data.

Select English or Filipino from the header. Dates and schedules use Manila time. Use the navigation menu on smaller screens, Tab and Shift+Tab to move, Enter to follow a link, and Escape to dismiss an open dialog. Sign out from the account menu when finished. Keep setup links, passwords, OTPs and recovery codes private.

## Administrator

1. Sign in with your staff account and complete the security challenge. Check the dashboard for pending requests and review items. Use the directory to check details before acting.
2. In Doctors, use Add Doctor to invite a synthetic staff member. A recent MFA check is required. Copy the setup link once into a separate private browser profile. For a lost link, regenerate it and discard the old one. After three replacements revoke a still-active invitation before issuing another. For accepted invitations resume the existing account. See [invitation recovery](DOCTOR_INVITATIONS.md).
3. Review professional details, verification and publication separately. Check that the specialty and service category are active. Confirm the service duration, eligible Doctor assignment, weekly schedule and date exceptions. Review availability proposals against the existing schedule. Saving a directory entry alone does not make slots bookable.
4. In Appointments, open the pending request. Confirm the recipient, service, time and Doctor. Approve an available slot, offer an allowed alternative or record the applicable decision with its reason. Reopen the calendar and review conflicts. Refresh stale records before making another decision.
5. Use Patient Records to locate existing profiles and review duplicates. Review Guardian requests only within the enabled scope. For administrative corrections, record the review reason, begin review and then resolve or reject. Clinical corrections go to an authorized Doctor.
6. In Notifications, inspect simulated delivery and reminder status. In Reports & Analytics, choose the subject, period and report. Read the visibility labels before exporting. A withheld value cannot be counted as zero. Protect all exports. Use User Accounts and Audit Logs to review account activity without opening clinical notes.

## Doctor

1. Open the most recent invitation in a separate signed-out profile. Set a password, enroll the authenticator and store recovery codes privately. Return to sign in with a fresh code.
2. Review My Profile, My Services and My Schedule. Submit a schedule request if needed. A pending proposal does not change the approved calendar.
3. Open the assigned directory, daily schedule, weekly calendar or unfinished work. Use Reset to clear filters. If service choices fail, retry. If an appointment disappears after reassignment, return to the directory.
4. Verify the patient and assignment before starting a consultation. For an independently authorized encounter use the patient record. Capture the encounter time and findings, save the draft, review and finalize. Reopen the appointment to check the outcome. Use explicit no-show only when appropriate.
5. Correct finalized information through an amendment. Check the history. Compose and review a separate patient-facing summary, confirm its audience, then release it. Use withdrawal or a new version if needed. Review clinical correction requests separately. Never paste internal notes into a public-facing field.

## Patient

1. Choose Register for your own adult account. Complete the identity, address and account steps. Select the correct address hierarchy and use a synthetic mobile code in the test environment. Sign in once verified. If recovery is enabled, use the previously verified contact and complete the proof in the same browser. After reset, sign in again.
2. Check your profile. If loading failed, retry before booking. Open Healthcare Services, then My Appointments to request an available service and time. Review the recipient, date and Doctor before submitting once. Save the reference. Pending requests still require review.
3. Check the appointment detail after a connection problem before resubmitting. Choose a fresh time if the slot changed. Use withdrawal where available. Review Notifications and reminder preferences separately.
4. Open Health Records and confirm the selected profile. View the released summaries and follow-up information. Request a personal correction for identity details or select a released summary for a clinical correction. Track the request in Corrections. Review account security and sign out unused devices.

## Guardian

1. Sign in with your own verified Patient account. Open Child Appointments and submit the child's details, relationship and declaration for review. Do not create a separate adult identity for a child.
2. Wait for the relationship and required scope to be approved. Choose the child explicitly before requesting an appointment. Check the child's name again when reviewing, opening or withdrawing a request. Repeat the selection after a refresh if prompted.
3. In Health Records, select the child only where permitted. A booking permission alone cannot authorize viewing a clinical summary. Check the recipient on every notification.
4. If approval expires, is revoked or the child reaches adulthood, stop using the former access. Return to your own profile. A saved link cannot restore permission. Ask authorized staff to review any incorrect relationship.

## Capstone demonstration

Use the [isolated verification commands](FINAL_DEVELOPMENT.md#reproduce-the-local-checks). Show the public page and language selector, then present the saved synthetic views in this order. The browser runner creates its own test accounts and exercises each workflow. It leaves no reusable sign-in material for presenters.

1. Show the registration challenge, Patient dashboard, service directory and appointment request. Compare the child selection and booking screens.
2. Show the Administrator pending queue and calendar, then the assigned Doctor's day and consultation review. Use the cross-role test output to confirm both self and Guardian paths reach completion.
3. Compare the released summary with the Doctor workspace, demonstrate the unassigned appointment denial and explain the revocation test.
4. Finish with simulation history and the aggregate report. Explain suppression, export checks and the remaining [acceptance requirements](FINAL_DEVELOPMENT.md#acceptance-and-limits). Avoid projecting setup credentials or private files. Screens from different test groups use independent datasets.
