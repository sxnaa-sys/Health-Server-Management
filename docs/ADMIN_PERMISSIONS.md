# Administrator permission boundaries

This development-only portal displays synthetic administrative data. The patient preview contains an ID, name, registration date, status and example guardian linkage. Clinical information is excluded from the fixture and UI. Administrator access cannot imply clinical authority. Phase 3 must enforce authorization on the server and limit fields returned.

| Area                   | Future permission boundary                                                                                                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Patient administration | View, search and filter registered profiles. Correct authorized administrative fields, review duplicates and guardian relationships, and archive or restore profiles. Patient account creation and OTP bypass are outside Administrator permissions. |
| Clinical records       | Clinical reads and writes require an authorized Doctor and a scoped care relationship. Administrative projections exclude clinical content.                                                                                                          |
| Doctors and accounts   | Restrict staff provisioning, account changes and role assignment to authorized actions.                                                                                                                                                              |
| Appointments           | Validate operation, reviewer permission, date, concurrency and availability on the server.                                                                                                                                                           |
| Reports and audit      | Limit export and event visibility. Use access-controlled and tamper-resistant server logs.                                                                                                                                                           |
| Settings               | Restrict administrative configuration and audit changes.                                                                                                                                                                                             |

Review processing and institutional safeguards under the Philippine Data Privacy Act of 2012 before real-data use. The portal establishes no compliance or security certification. No production authorization is implemented here.

Phase 4.2 enforces these boundaries in the authenticated Administrator directory. Only the existing mobile-verified Patient and guardian workflows can create profiles. See [Administrator patient directory](ADMIN_PATIENT_DIRECTORY.md) for write proof, protected fields and activity projections.
