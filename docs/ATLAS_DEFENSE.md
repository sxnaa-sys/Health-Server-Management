# Manito Health Atlas defense runbook

## Connection and environment

The completed cutover uses Atlas project `Project 0`, cluster `ManitoHealth`, and database `manito_health`. The repository pins the Atlas SRV host `manitohealth.roslmia.mongodb.net` and replica set `atlas-1219xm-shard-0`. The application user has exactly the `readWrite` role on `manito_health`. No permanent operator credential is configured.

> **Historical runbook:** This file preserves prior defense rehearsal steps and verification evidence, including the former `manito_health_defense` database. That database and the legacy database users have since been retired. Current operations use only `manito_health` and `manito_health_app`; do not follow historical commands or create a duplicate Administrator. `server/.env` is the active environment configuration.

The local application binds the frontend and API to loopback. Startup requires development mode, the scoped Atlas application credential, validated TLS, and simulation-only provider configuration. It verifies the exact target and all required indexes before listening. A connectivity, topology, role, or index failure stops startup. The readiness route repeats these checks while the server is running. The bilingual banner identifies the frontend as a synthetic demonstration. Application-wide MFA, authorization, appointment policy, clinical controls, and local test guards still apply.

## Atlas organizer steps

1. Select the existing project and the cluster matching `manitohealth.roslmia.mongodb.net` in Atlas. Confirm the target database is `manito_health`.
2. The application user is `manito_health_app`, with `readWrite` scoped to `manito_health`. Do not grant cluster-wide administrative privileges to the application user. [MongoDB Atlas database users](https://www.mongodb.com/docs/atlas/security/add-mongodb-users/)
3. Under **IP Access List**, keep only authorized defense-machine or network egress entries relevant to the cluster. [MongoDB Atlas IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/)
4. Use **Connect → Drivers** to obtain the new application user's SRV URI. Put it in the ignored `server/.env` file as `MONGODB_URI`. Keep TLS enabled. The file should be readable only by its owner. Use the application keys already generated locally or generate new independent 32-byte base64url keys for each blank secret in the example.
5. Do not keep an operator credential in application configuration. For an explicitly approved maintenance action, create a temporary least-privilege user with only the required role on `manito_health`, then pass its URI through `MANITO_INDEX_OPERATOR_URI` to the maintenance process using a protected, ephemeral secret source. The index tool requires this variable explicitly and does not read it from `server/.env`. Retire the temporary user after the maintenance and access review.

## Approved index procedure and startup

The required inventory has 95 definitions. It includes the 93 from the initial assessment and two publication-reference definitions declared outside the models for `doctors.directoryRef` and `healthcare_services.directoryRef`. Both are unique partial indexes for string values. The installer checks the exact Atlas target, existing definitions, and an empty database before creating any missing definitions. Verification checks names, ordered keys, uniqueness, partial filters, TTL, collation, and other relevant options.

Configure the single `server/.env` file and run `npm run dev` from the repository root. Startup verifies the installed indexes using the application credential. The frontend listens at `http://127.0.0.1:5174/` and the API at `http://127.0.0.1:5001/`. Check `http://127.0.0.1:5174/api/ready` through the proxy.

The `manito_health` database is initialized. For future explicitly approved index maintenance, supply a temporary least-privilege credential through `MANITO_INDEX_OPERATOR_URI`; do not store it in the application environment. Inspect before any authorized maintenance:

```bash
npm run defense:indexes -- inspect
npm run dev
```

Use `npm run defense:admin` once for the fictional first Administrator. Enter a password of at least eight characters with at least one letter and one number, then enter it again to confirm. Lowercase letters are sufficient. The terminal hides what you type. The account starts in pending MFA setup and requires TOTP enrollment in the portal. Keep credentials and authenticator details private.

Keep test terminals independent of the application configuration. The guarded integration runner removes database URI and database-name variables from its test subprocesses and verifies the dedicated loopback `manitoTest` replica set. Set `MANITO_TEST_MONGO_PORT` for the integration and Chromium suites.

## Synthetic fixture preparation and rehearsal

Use fictional people and approved test-only contact values. Enter demo-only label text in services and schedules. These examples do not represent RHU operations. Prepare one Administrator with MFA, one invited and activated Doctor with MFA, one service and approved Doctor schedule, one verified adult account, one separately authorized minor, and one appointment for each recipient. Create one authorized consultation and an explicitly released summary. Use additional fictional records only when necessary to exercise reporting disclosure thresholds. Keep the existing thresholds.

| Case                         | Rehearsal and acceptance condition                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Administrator MFA         | Bootstrap the first Administrator, complete enrollment, sign out, then pass a new MFA login.                                                      |
| 2. Doctor activation         | Create an invitation within the Administrator session and redeem it once. Finish Doctor MFA setup.                                                |
| 3. Healthcare service        | Create and publish a labeled fictional service through the Administrator catalog.                                                                 |
| 4. Doctor schedule           | Assign the service, set approved working hours, and verify available opportunities.                                                               |
| 5. Adult registration        | Register the adult, obtain the simulated verification code locally, and sign in.                                                                  |
| 6. Child registration        | Submit fictional child demographics in Child Appointments. Check the independent Patient ID and pending review.                                   |
| 7. Guardian approval         | Complete the existing synthetic review with appointment scopes and verify unrelated accounts are denied.                                          |
| 8. Personal appointment      | Submit a personal request and confirm the adult's appointment history.                                                                            |
| 9. Child appointment         | Submit a request within Child Appointments and confirm the actual patient recipient and separate history.                                         |
| 10. Staff processing         | Approve or reschedule an eligible request with the existing Doctor-selection rules. Verify version and audit changes.                             |
| 11. Doctor clinical workflow | As the assigned Doctor, start and finalize a consultation under the applicable care grant.                                                        |
| 12. Patient records          | View an explicitly released summary under the appropriate recipient and audience. Verify the appointment grant alone provides no clinical access. |
| 13. Simulated messaging      | Verify an eligible confirmation and reminder, the verified Guardian binding, and simulated receipts.                                              |
| 14. Analytics                | Open protected reports as Administrator and confirm results or withholding. Check that Patient and Doctor roles cannot open them.                 |
| 15. Restart                  | Restart the defense API, repeat the readiness probe and login, and reopen the same fictional appointment and audit history.                       |

Repeat the adult and child booking views and the dashboard on desktop and mobile in English and Filipino. Show the synthetic banner during the demonstration. Record each result as passed, failed, blocked, or unverified.

## Backup, rollback, and old local database

Before connected changes, identify an available Atlas recovery point or encrypted logical backup and the operator responsible for restoration. If cutover fails, stop defense writes, preserve the new data for inspection, and use the previous runtime explicitly if needed. Verify restored data in a separate approved target before any restore to an active database. The legacy demonstration databases have been retired after encrypted backup and isolated restore verification. [MongoDB Atlas backup and restore](https://www.mongodb.com/docs/atlas/backup-restore-cluster/)

Only after the connected rehearsal and restart pass, recheck the old local application database at its exact loopback address and replica set. Confirm its contents have not materially changed, that it is a separate application namespace from the test replica set, and that it contains no important records. Stop the old application connection and save and verify a recoverable backup. Then remove only that specifically approved obsolete namespace. Retain MongoDB, the disposable test infrastructure, and the backup. Recheck that every defense request reaches Atlas.

## Recorded preparation status

Before installation, the read-only defense preflight confirmed the pinned replica set as writable primary, an empty target database, 95 required definitions missing, and zero index conflicts. It confirmed that the existing `atlasAdmin` credential is accepted for operator inspection and is refused by the application credential check. Atlas rejects the `$in` collection-list filter used by the earlier readiness implementation, so readiness now compares required names against the unfiltered database catalog. The old Atlas database remains outside the operator write path.

Fixture inputs are ready for a clean run. Use display names **Synthetic Adult** and **Synthetic Child**, with dates of birth `1990-04-21` and `2018-05-01`, and the registration simulation's fixture addresses. Use **Defense Demonstration Visit** as the service name, a future Manila date, and separate available slots for the two visits. Use **Synthetic Doctor** and an explicitly fictional encounter description. Use only the isolated fixture contacts and the simulator for verification and delivery. Leave reporting suppression thresholds in place if the small fixture population is withheld.

At the preparation checkpoint, the connected Atlas checklist, fixtures, and local retirement were pending. The execution results below supersede that checkpoint. The revised environment boundaries have been verified against disposable loopback tests. The test evidence supports implementation coverage across Phases 1–8 and Child Appointments within synthetic scope. An equal-phase estimate remains 75% if live SMS is a partially fulfilled Phase 7 requirement, or 8 of 10 phase areas implemented if the defense rubric accepts simulation. Neither measure certifies live use, RHU approvals, or production readiness.

The final regression runs passed 362 workspace tests across 48 files, 23 isolated MongoDB integration groups and 10 Chromium groups. The production build and preview isolation, ESLint, Prettier, and Git whitespace checks also passed. The initial Chromium run asserted dialog focus restoration before the browser completed it. The final test waits for focus to reach the same control and passed. A defense startup with a missing URI failed before listening. The verified simulation regression recorded zero real outbound SMS.

## Connected cutover results

The December 14, 2026 rehearsal used the local defense frontend and API with Project 0, ManitoHealth, and `manito_health_defense`. All 95 indexes were installed and verified on that database. The operator ran the guarded index tool. The application authenticated separately with only the defense database's `readWrite` role. The legacy Atlas database was preserved.

| Cases | Connected result                                                                                                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–2   | Administrator enrollment and subsequent MFA login passed. The fictional Doctor redeemed an invitation and completed MFA enrollment.                                                                           |
| 3–4   | The fictional service was created and published. The eligible Doctor was assigned and the future schedule was saved.                                                                                          |
| 5–7   | Adult registration and simulated OTP passed. Child intake issued an independent Patient ID. The Guardian grant was approved and anonymous access was denied.                                                  |
| 8–10  | Personal and child requests appeared in separate recipient histories. The Administrator confirmed both appointments through the existing assignment policy.                                                   |
| 11–12 | The authorized Doctor finalized a standalone fictional consultation. Its explicitly released summary was visible to the Patient.                                                                              |
| 13    | Simulated appointment confirmations produced two durable receipts. The Guardian binding and a reminder schedule were verified. Delivery of a future scheduled reminder had not occurred during the rehearsal. |
| 14    | Administrator analytics and a connected aggregate query passed. Patient and Doctor roles were denied access to the reporting endpoint.                                                                        |
| 15    | After a full service restart, the scoped application login could reopen both confirmed appointments and the released summary. Their appointment audit events remained present in Atlas.                       |

Chromium verified the signed-in Child Appointments route, English and Filipino, and horizontal reflow at 390 px and 1280 px. The connected rehearsal uncovered residual synthetic-only route checks that blocked notification management and reports. Those routes now accept the pinned defense database through the same target checks used by the underlying services. The final automated regression passed 363 workspace tests, all 23 guarded MongoDB groups, lint, formatting, and Git whitespace checks.

The rehearsal created three fictional login accounts, an independent child profile, one published service and Doctor schedule, two confirmed appointments, and one released clinical summary. Keep the fictional sign-in handoff in an owner-readable private directory outside version control.

The old local application services were stopped. A cold archive of the retired loopback instance was saved in private local storage. A separately launched loopback restore matched all 11 collection definitions and document digests in the manifest. The backup SHA-256 was checked before removal. The old `manito_health_registration_dev` namespace on loopback replica set `manitoOpen` was then removed and its absence verified. The disposable `manitoTest` replica set remains separate.

For rollback after local retirement, verify the checksum, extract the archive into a new private directory, and verify the restored data on a separate loopback port before changing any application configuration. The Atlas defense app remains reachable at `http://127.0.0.1:5174/`, with `/api/ready` reporting readiness. For a fresh VS Code session, use `npm run dev`. When the desktop-session service is already active, open the existing URL. No public deployment or real SMS delivery took place.
