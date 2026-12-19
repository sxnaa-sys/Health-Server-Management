# Phase 4.6 patient records security and integration

## Scope and inspected implementation

Phase 4.6 covers the synthetic Patient Records Management pass. The private npm workspaces application uses React/Vite, Express and Mongoose. Its clinical and guardian workflows remain subject to their existing loopback pilot configuration.

| Phase | Implementation inspected                                                                                                                                          |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.1   | Verified enrollment, patient identifiers and provenance, patient counters, care grants, and separate profile, clinical, amendment, summary and audit collections. |
| 4.2   | Authenticated Administrator demographics, bounded search, duplicate and guardian review, versioned demographic corrections, archive and restore.                  |
| 4.3   | Doctor directory, read and write scopes tied to the current patient care grant, medical history and versioned observations.                                       |
| 4.4   | Consultation draft, finalize and abandon states, pinned vital versions, historical transcription and audited amendments preserving the original.                  |
| 4.5   | Current released-summary projections, explicit release and withdrawal, dependent selection, notifications and separate correction workflows.                      |

Review covered protected routes and layouts, session and MFA middleware, Zod and Mongoose schemas, indexes, loopback switches and simulations, frontend data handling, audit and lifecycle operations, and test scripts. Phase 5 requires separate approval.

## Permissions and data integrity

| Actor         | Authorization                                                                                                                                                                                                                                                                                                                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Administrator | Administrative permission covers demographics, account verification flags, relationship status, lifecycle and administrative corrections. Clinical history, consultation content, private summaries and clinical corrections require a clinical principal and care scope.                                                                                                             |
| Doctor        | A current Doctor session and MFA, effective care grant, active patient profile and operation-specific scope are required in the staff pilot. Consultation editing, finalization, amendment and summary release/withdrawal enforce original authorship where applicable. Authorized clinicians with read and write scopes may review clinical correction requests in their care scope. |
| Patient       | The server resolves authenticated ownership against the active profile. Record endpoints return approved fields from the current released summary. Clinical correction submission requires a visible release in the relevant category.                                                                                                                                                |
| Guardian      | Every protected dependent request rechecks the current simulated approval, profile, expiry, revocation, adulthood and operation scope. A release must explicitly include guardians. Browser profile selection conveys no authority.                                                                                                                                                   |

The server reads authentication from the session and current account status, security version and MFA policy. Production cookies are Secure and HttpOnly. The previously approved password-only Administrator path remains an opt-in exception for the isolated synthetic pilot. The Chromium tests use TOTP for both staff roles.

Role mismatches return 403 and inaccessible records return generic 404 responses. Identifiers and request shapes are validated before resource queries. Writes use allowed fields, audited transactions, versions and conditional state predicates. Archive blocks ordinary Patient, guardian and Doctor record access. Authorized Administrator archive management remains available. Restoration preserves ownership and history and leaves revoked grants revoked. Clinical originals remain intact, and amendments preserve their author, timestamp and reason.

Correction requests record an issue and its review state. Authorized staff apply approved corrections using the existing amendment or demographic workflow. Authorized clinical staff can investigate a submitted correction after the release is withdrawn. Guardian requests linked to a release stop appearing when the guardian loses access to that release.

## Findings and remediation

| Finding                                                                                                               | Change and regression                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An internal summary reader omitted the guardian audience.                                                             | Internal and HTTP readers share the release filter. MongoDB tests check both patient-only and guardian-inclusive audiences.                                                                                                                          |
| The Patient API special-cased archived owners and returned their profiles and releases.                               | Profile selection and resource access require an active profile. Integration tests cover archive, denial, restoration and continued care-grant revocation.                                                                                           |
| Internal clinical services had looser authorship rules for private drafts, amendments and summary release.            | Internal lookup restricts drafts to their author, and internal encounter amendments and summary transitions enforce authorship. The amendment compare-and-set explicitly requires a finalized record.                                                |
| The Doctor withdrawal form sent free text to an endpoint that validates enumerated reasons.                           | The form uses reason codes with English and Filipino labels. Chromium tests revision, withdrawal and prior-version denial.                                                                                                                           |
| Patient correction fields could remain on screen after authorization failed.                                          | The Patient UI clears request state on scope changes, refreshes invalid sessions and removes correction fields on denial. Chromium verifies personal-to-dependent switching, switching back and revocation.                                          |
| Administrative reads and role denials had incomplete audit coverage, and HTTPS relied on ingress configuration alone. | Administrative reads and record role denials use shared structured audit helpers. Production authentication endpoints require secure transport before session processing. Tests verify the trusted-proxy boundary and loopback development behavior. |
| The environment example contained a credential-like MongoDB URI.                                                      | The sample URI is blank. Review repository history and coordinate rotation with the credential owner if the value was live. The real environment and database were outside this test run.                                                            |

## Audit and deployment boundaries

Audit entries carry a server-generated ID, UTC timestamp, request correlation ID, event, outcome, resource reference where authorized and allowlisted actor and reason metadata. Audit metadata omits clinical notes, correction descriptions, passwords, codes, session material and raw input. Sensitive writes and their required audit writes share a transaction. The directory exposes an authorized administrative activity projection. The application provides no ordinary audit mutation endpoint.

Append-only describes application behavior. Privileged database users and operators can modify MongoDB records. Restricted collection privileges, audit retention, operations access, monitoring and independent backup or tamper-evident storage require deployment decisions. Requests rejected before identity is established have no actor-attributed record audit event.

Production authenticated API traffic must arrive over HTTPS through the verified ingress. Set the existing TRUSTED_PROXY_ADDRESS to the exact address of the proxy that terminates TLS. The proxy must sanitize forwarding headers, set X-Forwarded-Proto from the actual client connection and keep the backend listener private. Confirm this on the target infrastructure. API responses use Cache-Control no-store. Browser record data and drafts live in memory. Open pages revalidate while visible or on focus, so content already displayed may remain until revalidation.

No collections, indexes, migrations, Atlas permissions or cryptographic algorithms were added. The existing audit model adds allowlisted event and reason values. Walk-in patient enrollment is excluded. Historical provenance and consultations without appointments for already registered patients remain supported.

## Isolated verification

From the repository root, install dependencies and build. Supertest requires permission to open loopback sockets.

```sh
npm ci
npm run lint
npm run format:check
npm test
npm run build
node scripts/check-frontend-build.mjs
npm exec -- playwright install chromium
```

Start a disposable MongoDB replica set per test session. Use a fresh directory and keep this instance loopback-only.

```sh
test_dir=$(mktemp -d /tmp/manito-records-test.XXXXXX)
mongod --dbpath "$test_dir" --bind_ip 127.0.0.1 --port 27346 --replSet manitoTest
```

In a separate terminal run the initialization and tests. Use an unused port if 27346 is occupied and update both terminals. The browser runner requires loopback port 27347 for the fixture API and built client.

```sh
mongosh --norc --host 127.0.0.1 --port 27346 --eval 'rs.initiate({_id:"manitoTest",members:[{_id:0,host:"127.0.0.1:27346"}]})'
mongosh --norc --host 127.0.0.1 --port 27346 --eval 'db.hello().isWritablePrimary'
MANITO_TEST_MONGO_PORT=27346 npm run test:integration
MANITO_TEST_MONGO_PORT=27346 npm run test:records:browser
```

The test processes construct their own loopback connection and random database names. They use synthetic OTP, passwords, TOTP and data, and clean up only their scoped databases. The runner refuses to run without an explicit test port and rejects the normal MongoDB port. Browser tests use the built client against real fixture APIs and isolated databases. Assertions are in the guardian, patient records and Doctor records integration files and the record security unit suite.

## Manual checks and remaining approvals

Use the disposable pilot setup in the [authentication test guide](AUTHENTICATION_TEST_GUIDE.md) before starting the application. Set the development API port and origin as shown in that guide, with separate pilot configuration and synthetic data.

```sh
# Historical staff-local startup command retired. Current local app startup is npm run dev.
PORT=5000 npm run dev -w client -- --port 5174 --strictPort
```

Sign in to separate browser profiles as the test Administrator, Doctor, Patient and guardian. Open the Patient directory as Administrator and assign a scoped care grant. As Doctor, save and finalize a consultation, prepare and release a summary, amend the consultation and revise the release. As Patient, verify safe summary content, submit a correction request and check that both superseded and withdrawn versions are denied. Revoke the guardian relationship while the guardian is signed in and verify that dependent access ends on the next request. Archive then restore the profile and confirm that owner visibility returns and revoked Doctor scopes stay revoked. Check keyboard navigation, both locales and narrow reflow.

Institutional guardian verification, adulthood transitions, authorship and reassignment rules, archived-record access, correction decision and escalation authority, release audiences, preservation and disposal, incident response and audit retention require RHU confirmation. Target infrastructure, live delivery, assistive-technology testing, protected data key management and backup operations remain outside this synthetic acceptance run.

## Completion record

The synthetic Phase 4.6 implementation and verification passed. The final run passed 170 workspace tests across 18 test files, all eight isolated MongoDB integration suites and both Chromium suites covering the four user workflows. No tests failed or were skipped in those runs. Lint, formatting, Git whitespace verification, production build and frontend preview isolation passed. The build reported Zod annotation and bundle-size warnings. The JavaScript workspaces have no separate type-check script.

The command-line tests verified registration and simulated OTP, Patient login and session expiry, staff provisioning and TOTP, recovery and logout, scoped administrative and clinical records, concurrent finalization and amendments, corrections, guardian revocation and archive/restore. Chromium exercised staff and Patient sign-in, directory and consultation workflows, current release visibility and prior-version denial, guardian profile switching, English and Filipino labels, keyboard focus and reflow at 390 and 1280 CSS pixels.

### File inventory

| Area                    | Files                                                                                                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Created                 | docs/PATIENT_RECORDS_SECURITY.md, server/src/patients/record-security.test.js, server/test/records.browser.js                                                                |
| Client                  | client/src/features/doctor/Consultations.jsx, client/src/features/patient/HealthRecords.jsx, client/src/locales/en.json, client/src/locales/fil.json                         |
| HTTP and authentication | server/src/app.js, server/src/app.test.js, server/src/auth/guardian/routes.js, server/src/auth/models.js, server/src/auth/policy.js                                          |
| Patient records         | server/src/patients/administration.js, clinical.js, consultations.js, directory.js, doctor-records.js, identity.js, released-records.js                                      |
| Integration and tooling | server/test/doctor-records.integration.js, guardian-mongo.integration.js, patient-records.integration.js, scripts/test-auth-integration.mjs, package.json, package-lock.json |
| Environment example     | server/.env.example                                                                                                                                                          |
| Updated documentation   | docs/API_SPEC.md, CHANGELOG.md, DEVELOPMENT_PLAN.md, PATIENT_RECORD_VISIBILITY.md, SECURITY.md                                                                               |
| Removed files           | None                                                                                                                                                                         |

Phase 5 is awaiting explicit approval. The synthetic acceptance run does not establish production security or approval to process real health records.
