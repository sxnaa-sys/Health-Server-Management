# Phase 3.1 authentication test report

| Verification                                     | Baseline                                     | Final                                                              |
| ------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------ |
| `npm run lint` and `npm run format:check`        | Passed                                       | Passed                                                             |
| `npm run test`                                   | 130 passed                                   | 147 passed. 113 frontend and 34 backend.                           |
| `npm run build`                                  | Passed                                       | Passed with the two existing Rollup warnings about Zod annotations |
| `node scripts/check-frontend-build.mjs`          | Passed                                       | Passed                                                             |
| `node scripts/check-local.mjs`                   | Direct and proxied health/readiness HTTP 200 | Direct and proxied health/readiness HTTP 200                       |
| `npm audit --json --cache /tmp/manito-npm-cache` | Zero known advisories                        | Zero known advisories                                              |

`npm install -w server argon2 express-session connect-mongo --cache /tmp/manito-npm-cache` added Argon2 0.45.2, Express Session 1.19.0 and Connect Mongo 6.0.0. Mongoose and Connect Mongo resolved one MongoDB driver version, 7.9.1. A fresh backend on a temporary loopback port returned 200 for health and Atlas readiness and 404 for the proposed current-account route. It set no session cookie.

## Database and security evidence

- `node scripts/check-auth-indexes.mjs` inspected Atlas read-only. The planned authentication indexes did not exist there. No index or record writes were performed against Atlas.
- `NODE_ENV=test MANITO_TEST_MONGO_PORT=27481 node server/test/auth-mongo.integration.js` passed eight integration scenarios against an isolated loopback MongoDB 8.0.20 process. The harness constructs its own loopback URI and generates a dedicated test database name without reading the application environment.
- The real MongoDB suite verified unique normalized mobile and email, optional email, independent profile records, guardian uniqueness, TTL index definitions, secure cookie attributes, session persistence, version revocation, persistent audit events, atomic rate counters, concurrent OTP consumption, five attempts, expiry, resend, binding, and replay rejection. Mocked Twilio operations verified isolation between purposes using the same recipient.
- The HTTP suite exercised session regeneration, idle and absolute timeouts, logout destruction, staff MFA gating, role spoofing, origin/preflight rejection and absent, invalid, or cross-session CSRF tokens. Validation rejects extra roles, account status, password hash and operator-shaped identifiers. Unit tests cover Unicode password boundaries, salt uniqueness, upgrade checks, redacted model projection, OTP leading zeros, provider failure sanitization and safe audit metadata.

No real accounts were created, no existing records were deleted and no actual SMS or email was sent. Live provider delivery, future HTTP contracts, production authentication, deployment configuration, and penetration testing remain pending.

One parallel frontend run timed out while awaiting the lazy-loaded Administrator dashboard. All backend tests passed on that run. A separate rerun passed all 147 tests without changing the Administrator test or its timeout.

## Phase 3.2 enrollment

- Baseline lint and formatting passed. The known lazy Administrator test timed out on the baseline run. There were 146 passing tests and one failed frontend test on that run.
- Final `npm run test` passed 148 tests, including 114 frontend and 34 backend tests. The new frontend test covers server initialization, CSRF headers, Copy code, leading-zero input, resend replacement, language changes and completion. The public landing test now checks that only opening registration initializes the backend context.
- `NODE_ENV=test MANITO_TEST_MONGO_PORT=27485 node server/test/registration-mongo.integration.js` passed against an isolated MongoDB replica set. It covered strict validation, cross-session CSRF and OTP denial, identifier conflicts, idempotency, wrong-code rejection, concurrent activation, guardian state, restart, resend replacement, expiry and the five-attempt limit.
- Firefox completed adult and guardian enrollment at 390×844 and 1440×900. Both paths resumed after refresh, rejected a deliberately incorrect code, and accepted the current backend code. The completion views showed simulated activation with zero page overflow.
- Two fictional Atlas accounts were activated in `manito_health_registration_dev` only. The adult account's test contact ends in **0941** and the guardian account's ends in **0942**. Both have simulation provenance, and the guardian request remains PENDING_REVIEW. No existing records were deleted. The original `manito_health` namespace was used for read-only readiness only.
- Final lint, formatting, build and production artifact isolation checks passed. Direct and proxied API health and readiness returned HTTP 200. The two existing Rollup/Zod annotation warnings remain. The npm registry audit reported zero known advisories.

Live SMS, production deployment, physical-device accessibility, and login were outside the verification scope. No actual SMS or email was sent.

[Adult completion](screenshots/phase-3-2-adult-complete.png) · [Guardian completion](screenshots/phase-3-2-guardian-complete.png)

## Phase 3.3 sign-in and protected routes

- The baseline passed lint and formatting. One known lazy Administrator import timed out. During validation an unrestricted worker run also timed out waiting for a Patient preview import. The client test config now caps worker concurrency at two, preserving test assertions and timeouts.
- `npm run test` covers auth primitives, development preview behavior, current-account restoration, language switching, protected redirects, expiry, explicit continuation and logout failure recovery.
- With a disposable local replica set on port 27485, `NODE_ENV=test MANITO_TEST_MONGO_PORT=27485 node server/test/login-mongo.integration.js` verified enrollment-to-login, verified email, generic errors, rotation, restore, CSRF, continuation, idle expiry, logout, revocation, staff denial and normalized rate limits. The separate registration integration suite also passed.
- Firefox verified registration-to-login, anonymous redirect, reload, sign-out across two same-origin contexts and Back navigation. Sign-in and the Patient dashboard had no horizontal overflow at 320, 375, 390, 768, 1024, 1440 and 1920 CSS pixels. Axe found no automatic violations on the mobile login and desktop dashboard and marked one dashboard color-contrast check for manual review.
- The configured application returned HTTP 200 for direct and proxied health and readiness. Phase 3.3 session writes were tested only on the temporary local replica set. No SMS or email was sent.
- The production build and development-artifact isolation check passed. Rollup emitted Zod annotation and bundle-size warnings. The npm audit reported zero known advisories.

[Mobile sign-in](screenshots/phase-3-3-mobile-login.png) · [Desktop Patient dashboard](screenshots/phase-3-3-desktop-patient.png)

## Phase 3.4 pilot

The staff integration harness uses a disposable loopback replica set and a generated test namespace. Run `NODE_ENV=test MANITO_TEST_MONGO_PORT=27485 node server/test/staff-bootstrap.integration.js` against a local replica set named `manitoTest`. The harness does not load the application environment.

The Phase 3.4 MongoDB run passed Administrator bootstrap and duplicate rollback, staff enrollment and login, TOTP replay rejection, recovery use and replacement, Doctor invitation acceptance and revocation, and Doctor suspension/reactivation with old-session denial. Firefox verified the Administrator login and TOTP setup, recovery-code acknowledgment, protected workspace, Filipino persistence, and reflow at 320, 390, 768 and 1440 CSS pixels. Screenshots show the workspace after enrollment and contain synthetic account names only.

[Administrator workspace](screenshots/phase-3-4-administrator.png) · [Mobile Filipino workspace](screenshots/phase-3-4-administrator-mobile-fil.png)

## Phase 3.5

Run `NODE_ENV=test MANITO_TEST_MONGO_PORT=27485 node server/test/account-security.integration.js` on an isolated replica set named `manitoTest`. The harness verifies generic requests, restricted context, mobile and email proofs, replay, session revocation, credential updates, and contact provenance. The staff integration covers TOTP replacement.

The Phase 3.5 disposable integration run passed account security, staff bootstrap and authenticator replacement, existing login, and registration. Firefox verified real mobile OTP recovery, password reset, and fresh login with the replacement password after synthetic registration. The completion page reflowed at 320, 390, 768 and 1440 CSS pixels. The browser evidence excludes passwords, OTPs, and recovery tokens.

[Mobile reset completion](screenshots/phase-3-5-reset-completion.png)

## Administrator workspace and Doctor invitations

The isolated MongoDB run verified local Administrator proof, minimal Patient listing, case-insensitive Doctor invitation reservation, one-time invitation acceptance, Doctor activation and MFA, role denial, and lifecycle transitions. Patient registration, login and account-security integration suites passed.

Firefox verified the Administrator dashboard and no-overflow layout at 320, 390, 768, 1024, 1440 and 1920 CSS pixels, Filipino Administrator rendering, and the contact-free Doctor invitation workflow in a separate browser profile. The Doctor completed TOTP enrollment, signed in again using the normalized username, restored the session after reload, signed out, and was denied the Administrator route.

[Administrator dashboard](screenshots/staff-workspace-admin-desktop.png) · [Doctor directory and invitations](screenshots/staff-workspace-doctors-mobile.png) · [Doctor dashboard](screenshots/staff-workspace-doctor-desktop.png)

## Doctor invitation acceptance correction

Firefox reproduced the original 409 INVITATION_UNAVAILABLE response from the signed-in Administrator browser and verified that the replacement response identifies the active session. The same link succeeded in a separate browser profile. The separate profile tested password mismatch, MFA enrollment, activation, fresh username login, session restoration, logout and replay rejection. MongoDB integration also covered expired, malformed and revoked links, policy validation and pending-to-active account status.

[Activation screen](screenshots/doctor-activation-success-mobile.png) · [Doctor dashboard](screenshots/doctor-activation-doctor-desktop.png)

## Phase 3.6 authorization and guardian access

The disposable MongoDB integration exercised guardian registration, OTP, pending denial, scoped approval, direct access, concurrent decisions, age restrictions, revocation, duplicate submission, rejection, unrelated profiles, suspension and safe audit projections. Firefox used separate guardian and Administrator profiles to verify the real flow from registration through approval and revocation without logout.

[Administrator review](screenshots/guardian-phase36-admin-review-desktop.png) · [Pending mobile request](screenshots/guardian-phase36-pending-mobile.png) · [Approved mobile profile](screenshots/guardian-phase36-approved-mobile.png) · [Revoked mobile access](screenshots/guardian-phase36-revoked-mobile.png)

## Phase 3.7 defects and verification

- Repeating MFA setup within one challenge could replace the key already scanned by staff. Enrollment now uses a compare-and-set keyed by the active challenge and returns that challenge's existing encrypted setup on retries. The staff MongoDB regression suite verified repeated setup and subsequent enrollment.
- Production could accept the bootstrap flag in its configuration even though provisioning was separately guarded. Startup validation now rejects the bootstrap and MFA pilot flags outside isolated development. Environment regression tests cover both settings.
- The production verification SPA route missed the sensitive-route cache override. The route now uses the same no-store middleware as the login and recovery screens.
- The independent authenticator check decoded a generated PNG using ZBar and validated its issuer, label, six digits, SHA-1 algorithm, 30-second period, and key. A separate test derives the TOTP with Node's HMAC implementation and checks replay denial. Physical authenticator applications remain unverified.
- Six isolated MongoDB integration suites passed. They cover storage and indexes, registration, Patient login, staff provisioning and invitation, recovery and account security, and guardian authorization. Fixture data was synthetic. Live SMS and email were outside the run.

The [manual testing guide](AUTHENTICATION_TEST_GUIDE.md) records the remaining physical-device and browser validation steps.

The final test run passed 165 tests (120 frontend and 45 backend) and the six isolated MongoDB suites passed separately. The sandbox-only run blocked 16 HTTP tests at socket binding. They passed with loopback access. Lint, formatting, the production build, and build isolation passed. The build still emits Zod annotation and large-chunk warnings. The dependency audit returned zero known advisories. The four production HTML routes checked for login, account verification, staff setup, and password reset returned HTTP 200 with no-store and no-referrer.

Firefox rendered the built sign-in page at 320, 390, 768, 1024, 1440, and 1920 CSS pixels without horizontal overflow. The fresh staff browser run reached Doctor MFA setup. It did not complete the remainder of the authenticated dashboard, Patient, and guardian browser checklist. Full accessibility and physical authenticator checks remain open.

[Desktop sign-in](screenshots/phase-3-7-login-desktop.png) · [Mobile sign-in](screenshots/phase-3-7-login-mobile.png)
