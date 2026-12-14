# Phase 8.2 implementation and verification

## Baseline and scope

Before implementation, `npm test` passed 307 tests in 39 files and the guarded MongoDB runner passed all 23 existing groups. The established browser baseline covers ten groups, reproduced during the Phase 8.2 regression. The 54 scoped index inventory and historical Phase 7 evidence were reviewed against the actual source schema and test runner. Existing reporting was disabled by default and used an Administrator MFA session, a separate bounded quota and one audited snapshot. The prior independently reviewed fixture race involved notification processing and remained covered by guarded notification regressions.

Patient source inspection established `PatientProfile.createdAt`, current lifecycle criteria and three existing demographic sources. Recorded `sex` has an explicit unknown value. The date of birth is a canonical date-only string. Immutable profile registration provenance establishes Guardian-assisted or self-registration classification. Existing synthetic registration IDs can verify geographic parentage. Legacy free text lacks authoritative geographic normalization.

## Commands and actual results

| Command                                                                                                             | Result                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                                                          | 319 tests in 40 files. Client 137 in 15 files. Server 182 in 25 files, including 12 new reporting unit cases.                                                               |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:integration`                                                             | 23 guarded MongoDB groups passed, including expanded reporting.                                                                                                             |
| `MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --reporting-demonstration`                     | Passed. Independently tallied population, registration and six demographic or quality dimensions. Reconciled 54 physical scoped definitions and recorded zero outbound SMS. |
| `MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --reporting-demonstration --records-browser`   | Passed. Two Chromium contexts, Asia/Manila and America/Los_Angeles, returned identical registration and age API envelopes from the same controlled clock.                   |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:records:browser`                                                         | All ten existing Chromium groups passed.                                                                                                                                    |
| `NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js` | Standalone Guardian regression passed, including live scope and revocation within the synthetic fixture.                                                                    |
| `MANITO_TEST_MONGO_PORT=27559 node scripts/test-auth-integration.mjs --notification-demonstration`                  | Four guarded notification groups passed, recording zero outbound SMS API calls.                                                                                             |
| `npm run lint`, `npm run format:check`, `git diff --check`                                                          | Passed.                                                                                                                                                                     |
| `npm run build`, `node scripts/check-frontend-build.mjs`                                                            | Passed. Frontend isolation checked 21 CSS and JavaScript assets. Existing Zod annotation and bundle size warnings remain.                                                   |

## Initial failures and recovery

- A fixture's broad audit-field assertion matched the substring `count` inside the allowed `actorAccountId` field. The corrected assertion checks serialized keys and the exact audit projection.
- Initial direct Patient, Guardian and Doctor denial checks ran after the controlled clock made the original sessions expire. The role-denial checks now execute with valid sessions and a separate request verifies expiry.
- A one-element array in Supertest serialized as a single query value, so the server correctly accepted it. The corrected test sends repeated values and verifies rejection by the strict schema.
- A sequence of final guarded reruns covered the updated fixtures, including exact age boundaries, synchronized source mutation, disabled/default checks and version-based session revocation.

Existing integration suites intentionally log sanitized failures for rollback tests. The final reporting demonstration passed after these fixture changes.

## Independent synthetic results

The current distinct population was **9**. Archiving one profile changed it to **8**, and restoration returned it to **9**. Linking one profile to a suspended login account and revoking Guardian relationships preserved the underlying cohort and provenance classification. Multiple Guardians did not add Patient records.

The released canonical month contained **6** dated creation events. A separate month containing two archived creation events was suppressed. A canonical empty month returned **0**. A controlled insert after establishing the read snapshot left the in-flight result at **6**. The next report returned **7**, after which the isolated test removed the intervening fixture. Archived, restored and linked profiles preserved their original creation times. Seeded missing, malformed string, timestamp-array and future creation evidence were separately classified. Date-only birth tests cover each age-group boundary and the February 29 birthday transition.

Internal sex counts were 3 female, 1 male and 5 unknown. Municipality and barangay partitions reconciled 2, 1 and 2 across the three recognized fixture areas plus 4 unknown. Dependency resolved 3 Guardian-assisted, 4 self-registered and 2 unknown. These counts are fixture-only. Public live demographic responses returned unavailable values and null counts, percentages and denominators. The private denominator tests compare 60, 30 and 10 against the total of 100, and verify zero denominators and whole-partition suppression. Repeated queries, clipped ranges, alternate granularities and combined periods yielded no additional values that could reconstruct the small month.

## Authorization and readiness

Real Administrator MFA succeeded. Doctor, Patient, Guardian, anonymous, incomplete-MFA, revoked, suspended and expired cases were denied. Both new routes were absent when reporting was disabled. Required audit failure and missing index withheld report output. Before/after operational comparisons included Patient, Doctor, clinical, appointment, Guardian, notification and permission records. Live demographic reports use fixed metadata and exclude individual source values and affected-record warnings.

The runner verified direct loopback `manitoTest` at port `27559`, used randomized fixture namespaces and removed them using guarded cleanup. Atlas connections, Phase 5 acceptance database accesses, application-connected index changes and outbound SMS API calls were zero. Twilio Verify simulation and the existing simulated gateway passed. Reporting and the notification scheduler remain disabled by default.

The isolated synthetic scope is ready. Application-connected and production readiness remain unverified. Phase 8.1 historical appointment/receipt mutation and malformed-source permutations retain their documented limitations. Exhaustive malformed-request combinations and a wider security evaluation remain outside verified scope. Stage B and formal human acceptance await separate authorization. [Exact traceability](PHASE_8_REQUIREMENTS_TRACEABILITY.md) · [Indexes and execution evidence](REPORTING_DATABASE_READINESS.md) · [Readiness](PHASE_8_READINESS.md)
