# Phase 5 final maintenance checkpoint

**Stage A technical preparation is complete.** The isolated acceptance application is running at [http://127.0.0.1:5175](http://127.0.0.1:5175). Application index installation still requires separate approval. Human acceptance is prepared and remains pending. The overall checkpoint stays open until those stages are resolved.

Phase 5 remains six of six stages complete for the isolated synthetic pilot. The overall roadmap remains five of ten major phases complete. This is a maintenance checkpoint, and Phase 6 has not started.

## Repository inspection and findings

Reviewed the Phase 5.1 foundation, Phase 5.2 Doctor administration, Phase 5.3 service management, Phase 5.4 scheduling, Phase 5.5 Doctor and Patient access, and Phase 5.6 integration reports. Reviewed the Phase 5 traceability, database inventory, acceptance and Phase 6 readiness records and the Phase 4.6 patient-records security report. Inspected the workspace scripts, Git status, configuration shape, index plans, login and role gates, existing synthetic registration, and browser setup. Preserved the pre-existing working tree changes.

The earlier installation notes described the additive **loopback** installer. The currently configured database is an Atlas SRV target. The existing apply gate correctly refuses that configuration. The exact proposed Atlas commands are now separate from the isolated installer and remain behind an owner approval. Also, the staff pilot accepts a fixed database alias. The new acceptance site isolates by its own process, port, verified data directory and replica set, even though the alias matches the application database name.

## Acceptance tooling and corrective evidence

The new launcher uses the existing Express app, registration and recovery simulator, normal session and CSRF handling, real staff TOTP enrollment and existing domain routes. It creates fixtures through the supported workflows in a freshly allocated local replica set. It reads no application environment variables for database configuration and never drops a database. The stop-and-prepare procedure was exercised against the first verified acceptance process. A second preparation created the currently running run with separate credentials and identifiers.

During preparation, the account reference for the second Doctor was initially omitted because the fixture read the staff response’s generic ID rather than its actual MongoDB field. The fixture now requires the actual reference before completing. The browser smoke also initially looked for summary body text in the consultation list. Clicking the released-summary detail link verified that the data was present. After correction, all five roles signed in, both health probes passed, the Admin saw seeded pending proposals and current approved hours, the Doctor saw schedule and profile states, the Patient opened the released summary, and the Guardian could select Harbor but not revoked Meadow. Two synthetic visual spot checks covered English desktop request review and Filipino 390 CSS-pixel Guardian directory, with no observed overflow. No product-code defect requiring changes was confirmed.

See the [isolated startup and credentials guide](PHASE_5_ACCEPTANCE_SETUP.md) and the [14 guided scenarios](PHASE_5_MANUAL_ACCEPTANCE.md#guided-scenarios). Use separate browser contexts for Admin, Doctor, Patient and Guardian. The local account file is private to the operator. Existing verification and authorization requirements remain in force. **Zero of 14 human scenarios have been executed.**

## Application database readiness and exact approval boundary

The bounded read-only check connected using the configured Atlas SRV connection and identified the database as **manito_health_registration_dev** with development configuration. It did not satisfy the isolated staff pilot gate. The Atlas project and cluster still need owner confirmation as the intended non-production target.

| Inventory finding                                         | Phase 5.6 | Stage A |
| --------------------------------------------------------- | --------: | ------: |
| Classified inventory entries                              |        18 |      18 |
| Missing catalog indexes                                   |         8 |       8 |
| Missing scheduling indexes                                |         3 |       3 |
| Missing availability request indexes                      |         3 |       3 |
| Missing publication reference indexes                     |         2 |       2 |
| Compatible explicit index                                 |         1 |       1 |
| Intrinsic counter index on first collection creation      |         1 |       1 |
| Conflicting or incompatible definitions                   |         0 |       0 |
| Duplicate groups reported by the bounded uniqueness scans |         0 |       0 |

No application data, collection, index or configuration was changed. The plan records all ordered keys and options, the 16 explicit proposed create operations, the preserved compatible and intrinsic definitions, database privileges, immediate recheck, recovery conditions, installation order and failure handling. A recoverable snapshot or backup, restore plan, maintenance window and authorized operator remain unverified. Index creation alone would not enable Atlas-backed staff pilot routes. See the [exact Stage B installation plan](PHASE_5_INDEX_INSTALLATION_PLAN.md) and the [18-entry database inventory](PHASE_5_DATABASE_READINESS.md).

## Outstanding requirement groups

The traceability matrix remains at **46 groups** with 42 verified, one partially verified, two blocked, one unexecuted and zero failed.

| ID       | Previous → current                      | New evidence                                                                                                                             | Remaining dependency                                                                                                                                     |
| -------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P5.5-012 | Partially verified → partially verified | Fresh production asset build, browser reflow and focus coverage, and English desktop and Filipino mobile spot checks on the prepared run | Human assistive-technology, touch-target and broader usability review. Targeted checks were authorized by Stage A.                                       |
| P5.6-004 | Blocked → blocked                       | Read-only Atlas inventory again found 16 missing indexes and no reported duplicate groups or conflicts                                   | Owner confirmation of the target, privileges, recovery and maintenance window, followed by separate Stage B approval and post-installation verification. |
| P5.6-005 | Unexecuted → unexecuted                 | Owner-ready environment, five accounts, verified fixture access and 14 step-by-step procedures                                           | The project owner performs and records actual outcomes and retests. Automated and visual checks do not supply human acceptance.                          |
| P5.6-007 | Blocked → blocked                       | Isolated controls remained intact and readiness was classified separately by environment                                                 | RHU policy and real-record authorization, production data and system verification, trusted HTTPS ingress, manual acceptance and Phase 9/10 work.         |

## Historical credential review

The scoped local review found two available sample-file revisions with credential-shaped Atlas URI syntax, one in the current branch history and another outside it. In both, the username and password components are explicit placeholder patterns. Neither credential pair matches the current local configuration. The current tracked sample leaves the URI blank, and the live environment file is untracked. This confirms placeholders for the reviewed historical example rather than evidence of a genuine leaked credential. The provider-side history and other systems were outside this review. No suspected historical value was used to authenticate, printed, changed or rotated. Rotation is not recommended solely for these placeholder entries. If an owner identifies actual credentials in a different artifact, review that finding and handle any rotation under separate owner authorization.

## Verification

| Command                                                                                                             | Stage A result                                                                          |                                            Passed |                                   Failed | Skipped |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------: | ---------------------------------------: | ------: |
| `npm test`                                                                                                          | Passed                                                                                  |                             193 tests in 23 files |                                        0 |       0 |
| `MANITO_TEST_MONGO_PORT=27554 npm run test:integration`                                                             | Passed                                                                                  |                                         13 suites |                                        0 |       0 |
| `NODE_ENV=test MANITO_TEST_MONGO_PORT=27554 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js` | Passed                                                                                  |                                  1 targeted suite |                                        0 |       0 |
| `MANITO_TEST_MONGO_PORT=27554 npm run test:records:browser`                                                         | Passed                                                                                  |                          12 workflows in 6 suites |                                        0 |       0 |
| `npm run lint`, `npm run format:check`, `git diff --check`                                                          | Passed                                                                                  |                                                 — |                                        — |       — |
| `npm run build`, `node scripts/check-frontend-build.mjs`                                                            | Passed with existing Zod annotation and chunk-size warnings                             |                                 14 assets checked |                                        — |       — |
| `node scripts/check-catalog-indexes.mjs --dry-run`                                                                  | Connected and reconciled inventory                                                      |                                        18 entries |                                        — |       — |
| `node --check scripts/phase5-acceptance.mjs`, `node --check scripts/phase5-acceptance-fixtures.mjs`                 | Passed                                                                                  |                                         2 scripts |                                        0 |       0 |
| `node scripts/phase5-acceptance.mjs prepare`                                                                        | Passed twice using fresh private directories                                            |                                    2 fixture runs |                                        0 |       0 |
| `node scripts/phase5-acceptance.mjs stop /tmp/manito-phase5-acceptance-qZ2pfX`                                      | Passed, stopped the verified first replica set and retained its private files           |                                            1 stop |                                        0 |       0 |
| `node scripts/phase5-acceptance.mjs serve /tmp/manito-phase5-acceptance-GnxVmR`                                     | Running at 127.0.0.1:5175                                                               |                        2 successful health probes |                                        0 |       0 |
| Local Playwright smoke against the prepared app                                                                     | First check stopped at the summary-list assertion. Rerun clicked the detail and passed. | 5 account logins and representative fixture views | 1 initial selector assertion, 0 on rerun |       0 |

The integration and Chromium regressions include real threshold enforcement, progressive backoff, safe rollback, and delayed Guardian response rejection. They preserve the earlier distinction between the reproduced rate-counter defect and the unclassified Phase 5.5 HTTP 429. The build emitted the same documented warning types. The project has no separate type-check script. Application installation, post-installation verification, human acceptance, real messages, and production testing were unexecuted.

## Readiness and owner decisions

- **Isolated synthetic development:** Foundations are verified and the owner can begin guided tests using the running local application. Phase 6 implementation still requires its own approval.
- **Application-connected development:** Affected operations remain blocked by missing indexes and the existing scope gate. Confirm the intended Atlas project and cluster, private target, recovery point and window before authorizing the exact 16 definitions. Human acceptance can use the isolated environment independently of this decision.
- **Production operation:** Unverified. RHU confirmation, real-record authorization, human acceptance, trusted HTTPS ingress, production database and credential controls, and Phase 9 and 10 verification remain separate. See the [Phase 6 readiness assessment](PHASE_6_READINESS.md).

## File inventory

Created **scripts/phase5-acceptance.mjs** and **scripts/phase5-acceptance-fixtures.mjs** for disposable setup and supporting fixtures. Created this report, the acceptance setup instructions and the exact Stage B plan. Updated the Phase 5 manual checklist, readiness and traceability records, Phase 6 readiness and the development plan. No application source, schema, dependency, existing test or production configuration was changed. No files were removed.
