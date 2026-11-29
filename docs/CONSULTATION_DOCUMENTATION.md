# Phase 4.4 consultation documentation

The Doctor workspace opens **Consultations** at `/doctor/consultations`. Its server-side search starts with current patient-specific care grants. The directory supports authorized patient, status, and Manila encounter-date filters. Counters show the signed-in Doctor's private drafts, finalizations today and this month, and finalized historical transcriptions. Encounter rows use the existing MongoDB reference as the consultation reference.

## Draft, review, and finalization

A Doctor can start an encounter for an existing patient with current read and write access. Appointment-free consultations and historical paper transcriptions use separate encounter sources. The editor saves structured observations, reported concerns, history, assessment, follow-up, referral context, and notes. Only the drafting Doctor can edit, resume, abandon, or finalize a draft. Save Draft is explicit. Unsaved form values stay in memory with navigation warnings. Autosave is deferred. Successful draft saves advance the record version, and a stale version returns a conflict while the current draft stays intact.

Review displays the saved documentation and pinned observations. Finalization requires explicit confirmation, the current version, an actual encounter timestamp for digital encounters, and at least one documented clinical section. Future encounter times cannot be finalized. Historical encounters may have an unknown original date or clinician. Abandonment preserves the draft and requires a reason. Finalized encounters are read-only. Corrections are author-only, reasoned, version-checked amendments that preserve every version.

The vital picker links finalized observation versions from the same patient and can record a new partial set using the existing vital signs service. A consultation stores up to eight immutable record/version references. Later observation amendments do not alter any previously pinned version. The patient history link uses the existing Doctor workspace and does not copy patient chart content into the consultation.

## Private summaries and authorization

An authorized original Doctor can save a private summary draft for the current finalized consultation version. Editing checks the summary version. After an amendment, existing drafts remain visible to their author and are marked stale. Creating another draft requires the current consultation version. There is no release or publishing action in Phase 4.4.

The isolated staff pilot enforces Doctor MFA, current patient-specific read or write access, CSRF on writes, active patient status, and existing rate limits. Writes use transactions that serialize with care revocation and archive. Clinical access, draft saves, finalization, abandonment, amendments and summary drafts create safe audit events without clinical text or free-text reasons. Existing clinical records, amendment records, and private summary collections are reused. A partial unique index constrains each private summary draft to its encounter, author, and source version. No Atlas migration was applied.

## Local verification

1. Use the disposable loopback staff configuration from the [authentication guide](AUTHENTICATION_TEST_GUIDE.md), with `STAFF_MFA_ENABLED=true`, synthetic data, and simulated Patient OTP.
2. Register a synthetic patient online and verify the OTP. In the Administrator workspace grant the active, MFA-enrolled Doctor read and write care access for the patient. Sign in as Doctor in a separate browser profile.
3. Choose **New consultation** from the dashboard or the patient's record. Select the authorized patient, document an encounter, and add or select a vital sign observation. Save the draft, return to **Consultations**, then resume it and review before finalizing.
4. Save a private summary draft. Amend the finalized assessment with a reason and compare the original and effective versions in **Version history**. Confirm that the previous summary is stale. For paper encoding, leave any unknown original encounter time or author blank.
5. Revoke the care grant in the Administrator workspace. The next read or write to that consultation must be denied. No stored history is deleted. Repeat a basic navigation check in Filipino and on a narrow viewport.

Run `npm run test`, `npm run lint`, `npm run format:check`, and `npm run build`. Use `MANITO_TEST_MONGO_PORT=27489 npm run test:integration` with the disposable `manitoTest` replica set for actual database tests.

Real-record use requires approved RHU policies for required documentation, care grants, correction and authorship, historical access to archived records, retention, and summary release. Phase 4.5 remains gated on separate approval.

## Consultation lifecycle

```mermaid
stateDiagram-v2
    [*] --> Draft: Authorized Doctor creates an encounter
    Draft --> Draft: Save current document version
    Draft --> Abandoned: Confirm abandonment and record reason
    Draft --> Finalized: Review saved content and confirm version
    Finalized --> Finalized: Append a reasoned amendment
    Finalized --> PrivateSummary: Prepare draft for current revision
    PrivateSummary --> StaleSummary: A newer clinical revision exists
```

An appointment reference remains optional in the model. This pilot accepts appointment-free and paper sources. Phase 6 must verify an appointment reference against the same patient and authorized Doctor before enabling appointment-linked documentation.

[Desktop editor](screenshots/phase-4-4-consultation-editor-desktop.png) · [Mobile editor](screenshots/phase-4-4-consultation-editor-mobile.png)

## Verification results

All 166 workspace tests and eight isolated MongoDB integration suites passed. MongoDB verification included real TOTP and online Patient OTP, concurrent draft saves, finalization, original-version preservation, clinical and summary corrections, archive, and grant revocation. Firefox verified draft resumption, inline observations, review, finalization, private-summary staleness, amendment history, English and Filipino rendering, and removal of the open editor after revocation. The editor passed 320, 375, 390, 768, 1024, 1280, 1440, and 1920 CSS pixel reflow checks. The mobile vital-sign dialog received focus and closed with Escape. Full assistive-technology and physical authenticator checks remain unverified.
