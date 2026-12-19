# Phase 5.3 Healthcare Service Management

## Scope and model reuse

The MFA-protected Administrator portal now has Healthcare Services and Service Categories navigation. The service directory is at /admin/services, its account-independent detail route is /admin/services/:id, and categories are at /admin/service-categories. Current and archived views, filters, and pagination use server queries. No real RHU offerings or staffing rules were seeded.

New category creation offers bilingual suggested categories or a custom entry and fills an editable name/code. New categories default to `INACTIVE`; activation remains an explicit Administrator action. A category suggestion does not create or publish a healthcare service. See [reference source review](REFERENCE_DATA_AUTOMATION.md).

The implementation reuses the Phase 5.1 service, category and Doctor-service collections, generated service IDs, status rules and transactions. Phase 5.2 session, staff MFA, index inspection and optimistic version patterns remain in use. Clinician access to patient records continues to require the existing patient-specific care grant.

| Feature           | Behavior                                                                                                                                                                                                                                                                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service directory | Search service name or generated ID, filter by category, operational status, or current delivery eligibility, and separate archived results. Pages contain up to 20 rows, with a stable ID tie-breaker. Eligibility filtering precedes pagination.                                                                                                              |
| Global statistics | Current Services counts non-archived services. Active Services counts current services marked ACTIVE. Active Categories excludes inactive and archived categories. Active Services Without Eligible Doctors counts current active services with no eligible assignment. The table separately reports filtered results, active assignments and eligible Doctors. |
| Service details   | Name, description, active category, estimated minutes and optional preparation instructions. The server accepts 1–1,440 whole minutes. Creation is always inactive. Editing omits status, which has its own confirmed operation. Entered content is rendered as plain text.                                                                                     |
| Categories        | Codes are normalized using the original unique code index. Active dependencies block deactivation or archival. The list links to affected services so administrators can explicitly move or deactivate them. Restoration returns inactive and preserves references.                                                                                             |
| Assignments       | The selector searches Doctor names and IDs and gives sanitized eligibility reasons. Unfinished profiles cannot be selected. An Administrator explicitly assigns or reassigns an eligible Doctor. Revocation records the reason and keeps the original relationship as inactive history.                                                                         |
| Activity          | Bounded, read-only service and assignment events, with an audit permission check. Responses expose the event, actor display fields, timestamp, outcome and allowlisted reason.                                                                                                                                                                                  |

The shared Doctor eligibility stages require an active Doctor account with MFA enrolled, an unarchived complete active professional profile, verified license and an active primary specialty. Additional specialties do not confer eligibility. Delivery requires an active unarchived service and category and a current active assignment. Assignment creation checks the same requirements except the prior existence of an active assignment. An active service may have zero eligible Doctors and remains marked not currently deliverable.

Temporary changes in Doctor, specialty or service status affect the next authoritative calculation and leave active relationships on record. Archiving a Doctor or service deactivates related assignments by the original Phase 5.1 rule. Restoration preserves identifiers and history and does not revive assignments, publish services, approve licenses or grant clinical access. An explicit reassignment creates a new row. The previous row and its revocation reason are kept.

## API and authorization

The routes are under /api/auth/admin and mount only for the existing isolated staff MFA pilot. Every route requires an authenticated active Administrator with MFA and the applicable catalog permission. Audit activity uses the catalog audit permission. Existing request throttling, CSRF, CORS, and no-store behavior apply.

- GET /services, /services/statistics, /services/readiness and /services/:id read scoped catalog data.
- GET /services/:id/candidates, /assignments and /activity use bounded pagination. Candidate search and state are calculated on the server.
- POST /services creates inactive services. POST /services/:id edits allowlisted content. Its /status, /archive and /restore actions require a confirmed reason and current version.
- POST /services/:id/assign, /revoke and /reassign require confirmation and a reason. Assignment creation uses the service version. Revocation scopes the assignment to its service and checks the assignment version. Reassignment also locks and verifies the previous inactive relationship before creating a new one.
- GET /service-categories lists or searches categories. GET /service-categories/:id returns a safe identifier and name for filter selection. POST supports creation, editing and explicit archive or restore actions.

Version checks run inside existing MongoDB transactions. Service activation, category transitions, assignment creation and reassignment lock the resource dependencies they rely on. Account suspension also writes the Doctor profile, which serializes against assignment creation. Audit persistence shares each write transaction. Audit events contain actor and role, server time, correlation ID, resource type and target, outcome and an allowlisted reason where required. They omit appointment, patient, license, contact and secret data. Privileged database access remains an operational boundary.

## Database readiness and connection diagnosis

No index definitions or collections were added. The plan verifies the existing unique Doctor account and ID indexes, specialty and category code indexes, service ID and category/status indexes, partial unique active Doctor/service pair and relationship lookup indexes. Atomic counters use the default unique MongoDB _id. The existing catalog checker verifies keys and options and can scan for duplicate indicators. No Phase 5.3 startup code installs catalog indexes.

Writes fail closed with a localized 503 if the required index metadata cannot be verified. Reads may continue independently. In the dedicated replica set, tests verified the missing-index gate and the ready state after installing the additive Phase 5.1 plan. Application database readiness is separate. The bounded read-only inspection reached the database connection stage for development target manito_health_registration_dev. It did not establish a usable connection. No application database data, configuration, credentials, indexes or network settings were changed.

Use the following read-only check. A later apply requires specific approval for the identified loopback development database. Review conflicts and backups first. The existing tool permits an additive installation only in that approved pilot configuration.

```sh
node scripts/check-catalog-indexes.mjs --dry-run
# Historical isolated-pilot command retired. Use MANITO_TEST_MONGO_PORT=27563 npm run test:integration for current test coverage.
# Historical database/index installation command retired; do not run against current Atlas configuration.
```

## Run and test

For manual verification use the existing synthetic staff environment from the [authentication test guide](AUTHENTICATION_TEST_GUIDE.md). Keep the API on port 5000 and the matching client origin on port 5174.

```sh
# Historical staff-local startup command retired. Current local app startup is npm run dev.
PORT=5000 npm run dev -w client -- --port 5174 --strictPort
```

Use a fresh directory and an unused loopback port for automated testing. These commands use 27551. The browser fixtures also require port 27347.

```sh
test_dir=$(mktemp -d /tmp/manito-services-test.XXXXXX)
mongod --dbpath "$test_dir" --bind_ip 127.0.0.1 --port 27551 --replSet manitoTest
```

In another terminal initialize the replica set and run the checks once it is writable.

```sh
mongosh --norc --host 127.0.0.1 --port 27551 --eval 'rs.initiate({_id:"manitoTest",members:[{_id:0,host:"127.0.0.1:27551"}]})'
mongosh --norc --host 127.0.0.1 --port 27551 --eval 'db.hello().isWritablePrimary'
npm run lint
npm run format:check
git diff --check
npm test
npm run build
node scripts/check-frontend-build.mjs
npm exec -- playwright install chromium
NODE_ENV=test MANITO_TEST_MONGO_PORT=27551 node server/test/service-management.integration.js
MANITO_TEST_MONGO_PORT=27551 npm run test:integration
MANITO_TEST_MONGO_PORT=27551 npm run test:records:browser
```

As an MFA Administrator, create a synthetic category and service, verify the inactive default, and activate the service with no assignment. Confirm the delivery warning. Select a Doctor and check eligibility before assigning. Make the Doctor unavailable and confirm the active assignment stays on record while delivery becomes unavailable. Revoke it, then explicitly reassign after resolving eligibility. Try archiving the category while the service is active and follow the dependency link. Archive and restore the service and category. Review the audit history and verify the restored records are inactive. Repeat with Filipino labels, keyboard controls, and a narrow viewport.

## Phase and policy boundaries

The repository retains the Phase 4.6 and 5.2 privacy, authentication and clinical integrity requirements. Actual RHU offerings, categories, preparation guidance, estimated durations, staffing requirements, roles and retention require approval. Estimated service minutes have no scheduling effect. Walk-in registration, pricing, billing, payments, public catalogs, Doctor scheduling, and appointments remain outside this implementation. Phase 5.4 requires explicit approval.

## Phase 5.3 file inventory

| Change                                          | Files                                                                                                                                                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New Administrator interface                     | client/src/features/admin/ServiceManagement.jsx and useManagementRead.js                                                                                                                        |
| Integration and bilingual copy                  | client/src/features/auth/StaffSetup.jsx, client/src/features/admin/DoctorManagement.jsx, client/src/locales/en.json and fil.json                                                                |
| New catalog controllers and eligibility queries | server/src/catalog/eligibility.js, service-directory.js and service-management.js                                                                                                               |
| Catalog and audit extensions                    | server/src/catalog/service.js, validation.js and models.js, server/src/auth/login.js and policy.js                                                                                              |
| Tests and verification tooling                  | server/src/catalog/service-management.test.js, server/test/service-management.integration.js and service-management.browser.js, scripts/check-catalog-indexes.mjs and test-auth-integration.mjs |
| Documentation                                   | docs/HEALTHCARE_SERVICE_MANAGEMENT.md, DEVELOPMENT_PLAN.md, CHANGELOG.md, API_SPEC.md, DATABASE_DESIGN.md and SECURITY.md                                                                       |
| Files removed                                   | None                                                                                                                                                                                            |
| Dependencies or environment settings changed    | None                                                                                                                                                                                            |

The bounded default application diagnosis exited during connection with NO_SPECIFIC_CAUSE_CONFIRMED. It established neither index readiness nor a DNS, TLS, authentication or authorization cause. An approved application index installation remains a separate action. Field-level database encryption and confirmation of operational policy remain outside this pilot.

## Verification results and phase status

Phase 5.3 is complete for the isolated synthetic pilot. The final runs passed 180 workspace tests across 21 files, 11 MongoDB integration suites, the four Phase 4.6 role workflows, both Phase 5.2 Chromium workflows and both Phase 5.3 Chromium workflows. No failures or skips were reported in those runs. The new Chromium coverage includes category setup and dependency handling, service creation and lifecycle, assignment and reassignment, current eligibility drift, role restrictions, stale edits, index gating, keyboard focus, and 390 and 1280 CSS pixel reflow. All 127 Service Management translation keys match across English and Filipino.

Lint, formatting, Git whitespace, the production build and the preview isolation checker passed. The build retained the existing Zod annotation and bundle-size warning types. The repository has no separate type-check command. Real database index readiness and RHU service policies remain unverified. Phase 5.4 is awaiting approval.
