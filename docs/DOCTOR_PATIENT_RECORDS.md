# Phase 4.3 Doctor Patient Records and Medical History

The authenticated Doctor workspace opens **My Patients** at `/doctor/patients`. The directory starts from current readable care grants, joins active patient profiles, and applies normalized name or exact permanent-ID search before counting and paging. Counts deduplicate patients by profile and include an explicit-grant subtotal. Directory cards show demographics, grant source and the most recent finalized encounter date where available. The Doctor dashboard uses the same scoped count.

## Care access

This implementation operates in the existing isolated staff MFA pilot with synthetic records. The Administrator opens an existing patient's details, selects an active Doctor who has completed MFA, and specifies read or read and write access, a reason and optional Manila expiration. The Administration response contains grant metadata and no clinical content. Earlier invited Doctors may lack a DoctorProfile. Granting care establishes that reference from the active verified staff account and leaves the login identity unchanged.

Doctor authentication, staff MFA, CSRF and existing API rate limits apply. Every sensitive operation checks the specific patient, active profile, current grant and relevant scope. Writes also lock the profile and grant transactionally against archive and revocation. Expired or revoked grants stop authorizing the next request. The browser rechecks on focus, refresh and visible polling and clears inaccessible content. Archiving blocks clinical reads and writes in the pilot and preserves history. Restoration does not confer Doctor access. Appointments are reserved for Phase 6.

Amendment authority is restricted to the original Doctor while the RHU reviews clinical correction policy. A different Doctor with a write grant can document their own entries and cannot amend another Doctor's record. Draft encounters are visible only to the drafting Doctor within a current grant. Other authorized Doctors see a limited finalized consultation projection. The consultation editor and release of Patient summaries belong to later phases.

## Medical history

- Allergies distinguish not assessed, unknown, documented allergy and clinician-documented no known allergies. New finalized writes and amendments reject contradictions involving active records. Inactive and entered-in-error states preserve the original history. Patient- and guardian-reported information retains its provenance.
- Conditions and medication history record clinician-entered status, dates, sources and optional notes or documented dosing. Clinical history does not generate a diagnosis, prescription, or treatment recommendation.
- Vital signs use fixed units and require at least one measurement. A blood pressure observation needs both components. Missing measurements remain absent and legitimate numeric zeros and unusual values are preserved. Measurement time is distinct from entry time. Date filtering and sorting use the effective amended measurement timestamp in Manila. Encounter selection is optional and verified against the same patient's visible encounter stream.
- Paper transcription for existing patient profiles captures a source date and author when known, the encoding clinician and time, transcription status, optional paper reference and source notes. No files are uploaded.
- Committed entries are finalized. A retried creation key cannot create a duplicate. Corrections require a version and clinical reason and append a new protected record. The record detail shows the effective version and preserves the original and prior corrections. General audit logs record events and references and contain no clinical values or correction notes.

## Storage and rollout

The module reuses `patient_care_grants`, `patient_clinical_records`, `patient_clinical_amendments`, `patients`, `doctors` and `audit_logs`. In the simulation staff pilot, the additive index plan includes the existing care, clinical and amendment indexes and a partial unique clinical creation key for new entries. Historical records are preserved. No data migration or new application database write was required for rollout verification.

Real use requires RHU-approved rules for grant eligibility, expiration and revocation authority, correction and authorship responsibility, historical access to archived records, clinical observation plausibility and retention. No pilot data should be used as actual RHU records. Appointment assignment integration, attachment storage and consultation editing are deferred.

## Manual verification

1. From the project root, start the loopback staff API and frontend using the [authentication testing guide](AUTHENTICATION_TEST_GUIDE.md). Ensure `STAFF_MFA_ENABLED=true` and use only a disposable loopback replica set and synthetic accounts.
2. Register a fictional adult through `/register`, complete the simulated mobile OTP, and note the patient ID in **Administrator → Patient Records**. Use a separate browser profile to sign in as the invited Doctor and verify their actual TOTP. The direct patient route should be unavailable at this point.
3. In the Administrator browser, open the patient's details and **Grant care access**. Choose the Doctor, select write access for clinical documentation testing, give a reason, and supply the configured management proof. In the Doctor session, refresh **My Patients** and open the record.
4. Record a synthetic allergy, condition, medication history item and partial observation set. Choose **Transcribed from paper** for a historical record and supply only fictional source attribution. Reload, record a correction with a reason, and open **Version history** to verify the original is intact.
5. In the Administrator browser, revoke the grant. A refresh or subsequent save in the Doctor session must deny access while the stored history remains. Repeat basic navigation with Filipino and a narrow viewport.
6. Run `npm run test`, `npm run lint`, `npm run format:check`, `npm run build`, and `node scripts/check-frontend-build.mjs`. Run `MANITO_TEST_MONGO_PORT=27489 npm run test:integration` against an isolated loopback replica set named `manitoTest`.

Phase 4.4 requires separate approval and institutional verification before handling real clinical records.

## Verification evidence

Firefox verified Doctor TOTP with a separate standards-based code generator, initial denial, Administrator grant, clinical entry creation, paper transcription, partial vital signs, persistence after refresh, amendment history, and access denial after revocation. The clinical record rendered at 320, 375, 390, 768, 1024, 1280, 1440 and 1920 CSS pixels without horizontal page overflow. Keyboard Escape dismissed the version dialog. Formal accessibility certification and physical authenticator-device verification were outside this run.

[Desktop clinical record](screenshots/phase-4-3-doctor-record-desktop.png) · [Mobile clinical record](screenshots/phase-4-3-doctor-record-mobile.png)
