# Doctor permissions

The preview adapter uses an active synthetic doctor, assignment and patient relationship, plus explicit encounter and clinical grants. Appointment assignment permits administrative context. Clinical history and note editing require separate authorization. The administrator preview holds its own administrative projection. Other-doctor appointments and records and restricted historical encounters are rejected before they reach detail routes or search.

Assigned patient `PAT-DEMO-004` demonstrates administrative access without clinical access. `PAT-DEMO-006` and `CON-DEMO-013` belong to another doctor. `CON-DEMO-008` demonstrates the denial of individual historical encounters for an otherwise assigned patient. The guardian example shows only a sample relationship, with no authority verification or dependent details.

The synthetic client adapter demonstrates intended behavior. Production must control every list, detail, search, start, save, complete, no-show, availability and notification read or update on the server using verified sessions and resource-level authorization. Scope active assignments, clinical grants and approved access purpose. Audit clinical access and amendments, minimize projections, and securely store records. RHU privacy review must cover minor confidentiality, guardian consent and verification, security controls and applicable Philippine Data Privacy Act obligations.

## Phase 4.3 authenticated workspace

A current patient-specific read grant is required on every clinical read. Clinical documentation requires an additional write grant and amendments require original authorship. The isolated workflow preserves mandatory Doctor MFA and denies access after grant expiry, revocation, or patient archiving. Administrators manage only grant metadata. See [Doctor Patient Records](DOCTOR_PATIENT_RECORDS.md).

Phase 4.4 grants access to consultations through the current patient-specific care relationship. The original Doctor owns drafts, amendments and private summary preparation. Grant expiry, revocation and archiving deny subsequent consultation operations. See [Consultation documentation](CONSULTATION_DOCUMENTATION.md).
