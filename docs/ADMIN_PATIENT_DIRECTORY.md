# Phase 4.2 Administrator Patient Directory and Management

The authenticated Administrator workspace opens Patient Records at `/admin/patients`. It supports a patient directory, administrative details, corrections, duplicate review, guardian review links, and archive and restore. Administrators manage existing profiles. New patient profiles originate only from verified adult online registration or guardian-assisted dependent enrollment.

## Data and authorization

All directory routes use the existing authenticated staff API at `/api/auth/admin`. The backend checks active session and Administrator role. Mutations use CSRF and existing management proof. The isolated password-only Administrator supplies their password for each mutation. Other Administrator sessions require MFA performed within the last five minutes. Shared API limits and bounded queries apply. No frontend fixture backs these routes.

The directory returns administrative demographics, profile contact, address and relationship status. It excludes clinical content and authentication secrets. Search sends name and address filters in the body of a protected request. Name matching uses indexed normalized prefixes over first, middle, last, full and first/last names. Patient IDs use exact matching. Status, source, Manila registration dates, municipality, barangay and representation can be combined. Name results require normalized search keys. Pages contain 10, 25 or 50 records with a stable tie-breaker and a 1,000-page cap. The directory provides no bulk export. Statistics count patient profiles, including dependents, with Manila calendar-month registration boundaries and separate active and archived totals.

Corrections validate the demographic allowlist, birthdate, contact and address combinations against the existing registration catalog when the locality changes. Retain the reason, version and prior values in the restricted `patient_demographic_corrections` collection. The administrative activity endpoint returns event metadata only. Contact corrections never modify account credentials or verification state. When a DOB correction changes adulthood eligibility, approved guardian access is revoked and requires a new authorized review. Existing guardian actions and development-only verification procedures remain in Guardian Requests.

Duplicate review compares records side by side and stores reviewer, reason and decision. Both records remain intact. Archiving keeps the patient ID, user account and clinical history, and revokes care grants. Restoration preserves the original ID and history and does not restore revoked access. Mutation versions reject stale edits and transitions, with an explicit way to compare the latest record before replacing an edit draft.

## Legacy records and index rollout

Existing sources are preserved. The two configured database namespaces reported zero walk-in profiles. The configured application Atlas namespace had five legacy profiles without permanent IDs or full-name search keys. The local staff namespace had zero such gaps. The read-only inspection made no changes. Legacy rows remain visible in the unfiltered directory by administrative record reference. Full name search and permanent IDs require the approved additive backfill where keys or IDs are missing. Use the Phase 4.1 [migration procedure](PATIENT_RECORDS_FOUNDATION.md) with backup, conflict review and explicit apply approval.

## Synthetic verification steps

1. Start the staff API and client using the [Administrator provisioning guide](ADMINISTRATOR_PROVISIONING.md) and [authentication test guide](AUTHENTICATION_TEST_GUIDE.md). Use the disposable loopback replica set, a synthetic account, and the client origin configured for the staff API. Enable the existing guardian review pilot for the optional guardian steps.
2. In a separate browser profile open `/register`, create a synthetic adult account, and complete the simulated OTP from the same browser context. Verify sign-in and the Patient dashboard.
3. Sign in as Administrator. Open **Patient Records**, verify the statistics, then find the new patient by name and by permanent ID. Open the details page and save an administrative correction with a reason and current management proof.
4. Verify the correction appears in **Administrative activity**. Archive with a reason, find the patient in the archived view, and restore with a reason. Confirm the ID is unchanged.
5. Register a synthetic guardian and dependent in another browser profile. Verify the dependent appears in the directory, open its Guardian Requests link, and use the existing review flow. Compare synthetic duplicate candidates in **Potential duplicates** when a candidate has been detected. Verify no creation action is available in the Administrator directory.
6. Check the mobile filter drawer and keyboard focus, switch to Filipino, and sign out. Reopening a protected directory URL requires sign-in.

Run automated checks with `npm run lint`, `npm run format:check`, `npm run test`, `npm run build` and `node scripts/check-frontend-build.mjs`. Run `MANITO_TEST_MONGO_PORT=27489 npm run test:integration` against the disposable loopback fixture. The integration suite exercises real registration, OTP, role boundaries, CSRF, safe projections, concurrency, duplicate review and history. Live delivery and production access policies require separate verification.

Phase 4.3 requires explicit approval. Existing institutional policies for real guardian identity verification, duplicate reconciliation, clinical authorization and deployment safeguards remain prerequisites for real records.

## Browser evidence

Firefox exercised the synthetic public adult and guardian enrollment forms through OTP activation and signed into the Patient workspace. In the Administrator workspace, Firefox verified live search by name and ID, a persisted demographic correction, activity history, archive and restore, and guardian approval through the detail page deep link. English and Filipino directory rendering and Administrator sign-out were verified. Directory layout checks ran at 320, 375, 390, 768, 1024, 1280, 1440 and 1920 CSS pixels. The mobile filter drawer moved focus inside and closed on Escape.

[Desktop directory](screenshots/phase-4-2-patient-directory-desktop.png) · [Mobile directory](screenshots/phase-4-2-patient-directory-mobile.png)
