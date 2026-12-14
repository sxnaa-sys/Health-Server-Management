# Patient record visibility

Phase 4.5 exposes only Doctor-released, patient-facing summaries. Internal consultation notes, assessments, draft summaries, amendments, care grants and audit details are never projected into the Patient or guardian APIs.

The Doctor saves a private summary draft against the current finalized consultation revision, selects a patient-only or patient-and-approved-guardian audience, reviews it, then makes an explicit release. A later release automatically withdraws the prior live release for that consultation. A Doctor with the current `RELEASE_SUMMARY` care scope can withdraw a release immediately. Release and withdrawal are version-checked, audited and transactional.

Patients can read their own released summaries, the selected released history, vital-sign snapshot and follow-up information. Guardians can only select an approved dependent profile when their active relationship has the applicable administrative or released-summary scope. Guardian access never exposes a `PATIENT` audience summary. Archive, expiry, revocation and scope changes take effect at the next request.

Correction requests are separate from records. Administrative categories are visible only to the Administrator review queue. Clinical categories reference an already visible released summary and are visible only to an authorized Doctor's clinical queue. Reviewing a request does not silently amend the record. The responsible worker must use the existing versioned administrative or clinical workflow for a lawful correction.

The in-application health update feed intentionally contains event labels and timestamps only. It does not include diagnoses, summary text or clinical findings. The data model reserves later outbound notification delivery for a separately approved SMS phase.

Phase 4.6 excludes archived profiles from the ordinary Patient selector and record endpoints. Authorized restoration makes existing releases eligible for owner access again. Dependent visibility requires both the current relationship and the release audience. See [Patient records security and integration](PATIENT_RECORDS_SECURITY.md).
