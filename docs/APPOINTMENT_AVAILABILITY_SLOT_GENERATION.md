# Phase 6.2 Appointment Availability and Slot Generation

Phase 6.2 implements dynamic, protected availability in the isolated synthetic pilot. Phase 6 has reached the availability and slot-generation milestone and is still the sixth phase in the ten-phase roadmap. Phase 6.3 Patient and Guardian booking awaits separate approval. Availability is read-only and informational. Phase 6.1 confirmation remains the operation that assigns a Doctor and reserves capacity.

## Repository integration

The implementation reuses the Phase 5 public directory filters, Doctor eligibility aggregation, active service assignments and effective schedule evaluator, and Phase 6.1 relationship checks, capacity states, half-open reservation predicate and date conversion. Existing staff-pilot, session and Guardian boundaries apply. The Phase 6.1 prerequisite suite passed before implementation and remained part of the full regression run. The shared schedule reader now accepts a bounded batch, and the Phase 6.1 overlap query shares its predicate with the new reader. The appointment model, lifecycle transitions, clinical authorization and frontend placeholders required no schema or behavioral change.

Availability resolves the authorized Patient, one published service and its current duration in one MongoDB snapshot. Preferred mode checks a single discoverable eligible Doctor with an active assignment to that service. Any-Doctor mode starts from active assignments and applies the same Doctor publication, profile, specialty, account, license verification and operational criteria as the directory. If a Doctor later becomes inaccessible, an explicit preference produces a generic unavailable result.

The schedule reader batches weekly versions and exceptions for those Doctors. Existing effective-date, multiple work-period, break, leave, replacement and review rules decide which intervals remain usable for each Doctor. The service reads only Doctor reservation references and occupied times, plus the selected Patient's occupied times across all Doctors and services. It uses the stored interval of each confirmed or in-progress appointment, including those requiring review. Pending and terminal states supply no occupied intervals.

Within each Manila day the engine subtracts the merged busy ranges from each individual Doctor's usable time. It aligns starts upward against midnight, derives the end from the current service duration, and discards elapsed starts and intervals that cross unavailable time or the Manila calendar day. A next-midnight exclusive end is represented as local `24:00` with its absolute UTC timestamp. Adjacent intervals are supported and overlapping alternatives can both be shown. Combined mode deduplicates by minute after a single Doctor can cover the whole interval. Date mode stops at the first opportunity for each date and skips resolved dates while checking further Doctors. Both modes and the internal validator use the same candidate rules.

The server settings in `server/.env.example` are `APPOINTMENT_SLOT_INTERVAL_MINUTES` with default 15 and range 5–120 whole minutes, and `APPOINTMENT_AVAILABILITY_MAX_DAYS` with default 31 and range 1–31 inclusive dates. The grid controls starts independently of duration. It applies to Phase 6.2 opportunities and the internal proposed-interval check. Phase 6.1 staff decisions still use their existing minute-based scheduling rules. Neither setting defines an RHU booking horizon or policy. A valid bounded range can be far in the future.

## Protected API

The base path is `/api/auth/patient/appointments/availability`. Both routes use authenticated session cookies and `Cache-Control: no-store`. Query parameters use a strict schema.

| Method and path | Required query parameters                              | Optional parameter   | Success fields in addition to common metadata                                                                                     |
| --------------- | ------------------------------------------------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `GET /dates`    | `patientProfileId`, `serviceRef`, `fromDate`, `toDate` | `preferredDoctorRef` | Requested `fromDate`, `toDate`, chronological `availableDates` with only dates having an opportunity                              |
| `GET /daily`    | `patientProfileId`, `serviceRef`, `date`               | `preferredDoctorRef` | Requested `date` and chronological `slots`, each with `date`, ISO UTC `start` and `end`, and `localStart` and `localEnd` in HH:mm |

`patientProfileId` is a MongoDB ObjectId checked against the authorized profile. `serviceRef` and `preferredDoctorRef` are the existing public-directory UUIDs. Dates are real `YYYY-MM-DD` Manila dates in the schedule evaluator's supported range from 1900-01-01 through 9998-12-31. Availability is returned as `{ ok: true, data }`. Common metadata contains `timezone`, `selectionMode` (`any_available_doctor` or `preferred_doctor`), `durationMinutes`, `slotIntervalMinutes`, ISO `evaluatedAt`, `outcome`, `requiresApproval: true`, and `reservesCapacity: false`. It contains neither internal candidates nor appointment records. A wholly past query returns an empty `ELAPSED_DATE` outcome. A partly elapsed range omits elapsed dates and times.

| Outcome or error                                                                  | HTTP | Meaning                                                                                              |
| --------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------- |
| `AVAILABLE`                                                                       | 200  | At least one date or opportunity                                                                     |
| `NO_ELIGIBLE_DOCTOR`, `NO_USABLE_AVAILABILITY`, `ELAPSED_DATE`                    | 200  | Successful empty evaluation                                                                          |
| `INVALID_REQUEST`, `INVALID_AVAILABILITY_RANGE`                                   | 400  | Invalid reference format, date, duplicate or unsupported field, or reversed range                    |
| `AUTHENTICATION_REQUIRED`, `SESSION_EXPIRED`                                      | 401  | Missing, invalid or no longer valid session                                                          |
| `APPOINTMENT_DENIED`                                                              | 403  | Role cannot use these routes                                                                         |
| `APPOINTMENT_NOT_FOUND`                                                           | 404  | Patient context is unavailable or unauthorized                                                       |
| `AVAILABILITY_SERVICE_UNAVAILABLE`, `AVAILABILITY_DOCTOR_UNAVAILABLE`             | 404  | A selected reference does not resolve to a currently eligible visible resource                       |
| `AVAILABILITY_QUERY_LIMIT`                                                        | 422  | Query exceeds the configured date range or resource limits. No partial result                        |
| `RATE_LIMIT_EXCEEDED`, `RATE_LIMITED`                                             | 429  | Existing persistent appointment-scope or general API throttling                                      |
| `AVAILABILITY_INDEXES_REQUIRED`, `AVAILABILITY_UNAVAILABLE`, `AVAILABILITY_RETRY` | 503  | Required indexes or isolated database unavailable, or the evaluation could not complete consistently |

These routes have no mutation or interval-validation endpoint. The internal interface is `appointmentAvailability(env, { clock }).dates(ctx, query)`, `.daily(ctx, query)`, and `.validateProposal(ctx, { ...dailyQuery, startMinute })`. The latter returns `available` with the same evaluation metadata and rejects off-grid, elapsed or mathematically invalid proposals. It is advisory even when a proposed interval passes.

## Authorization, privacy and freshness

| Context                  | Availability access                                                                                                                                                  |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owning Patient           | Allowed for the currently active owned profile                                                                                                                       |
| Guardian                 | Allowed for the selected active dependent with current `REQUEST_APPOINTMENT` scope, a valid approved simulation relationship, and no revocation, expiry or adulthood |
| Administrator and Doctor | The Patient routes deny both roles. Existing staff scheduling, assigned appointment and clinical permissions continue to apply in their own services                 |
| Unauthenticated          | Denied before availability calculation                                                                                                                               |

The server takes identity from the existing session and verifies the current account status and security version. It checks profile or dependent authority inside the snapshot and rechecks it against current records before releasing the result. The original Guardian relationship is used for that second check. An authorization change after the server sends a response can still make that response stale. Phase 6.3 must discard delayed responses when the selected profile, account, service, date or preference changes or authorization is revoked.

Discovery and access are checked before data is returned. Unknown, unpublished and ineligible requested resources share sanitized messages within their resource type. Patients see appointment opportunities, without Doctor identity lists, reasons for unavailable intervals, medical information, appointment identifiers, restricted staff data or private notes. Read-only calls create neither care grants nor appointment, assignment, schedule or relationship updates. The existing auth and rate infrastructure continues its limited operational writes. Protected denials reuse the existing security audit without adding an audit per candidate. Rate limiting preserves the general 120/minute IP limit and uses the configured authentication IP and account thresholds with an independent appointment scope. No activity advances an authenticated account's session authority.

## Bounds and reused indexes

One combined request checks up to 256 active assignments and processes up to 64 eligible Doctors. A request reads up to 4,096 weekly records, 4,096 exceptions, 4,096 relevant Patient reservations and 4,096 relevant Doctor reservations in the combined batch. A single day has at most 288 candidates on the densest supported grid. The date list has at most 31 entries. Bound violations fail explicitly. The reader applies database operation limits of two seconds where supported, checks an eight-second evaluation budget between stages and inside Doctor processing, and uses the existing bounded connection and socket settings. A failed snapshot or deadline returns a retryable 503. The engine performs no per-slot database query and uses no persistent result cache.

Both endpoints and the internal validator check these existing indexes before using the domain. Keys below are in ascending order except where specified. All use simple collation. Options are ordinary non-sparse, non-TTL unless shown.

| Collection                          | Index name and ordered keys                                                                         | Essential options and use                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `healthcare_services` and `doctors` | `directoryRef_1` on `directoryRef` for each                                                         | Unique, partial when `directoryRef` is a string. Visible reference resolution    |
| `doctor_services`                   | `serviceId_1_status_1` on `serviceId, status`                                                       | Service-to-Doctor lookup                                                         |
| `doctor_services`                   | `unique_active_doctor_service` on `doctorId, serviceId`                                             | Unique, partial when `status = ACTIVE`. Single active assignment                 |
| `doctor_weekly_schedules`           | `doctorId_1_from_-1__id_1` on `doctorId, from DESC, _id`                                            | Effective weekly schedules                                                       |
| `doctor_schedule_exceptions`        | `doctorId_1_from_-1__id_1` on `doctorId, from DESC, _id`                                            | Effective exceptions by start                                                    |
| `doctor_schedule_exceptions`        | `doctorId_1_until_1` on `doctorId, until`                                                           | Effective exceptions by end                                                      |
| `appointments`                      | `doctorId_1_scheduled.start_1_scheduled.end_1` on `doctorId, scheduled.start, scheduled.end`        | Partial for `CONFIRMED` and `IN_PROGRESS`. Doctor reservations                   |
| `appointments`                      | `patientId_1_scheduled.start_1_scheduled.end_1` on `patientId, scheduled.start, scheduled.end`      | Same partial states. Patient reservations                                        |
| `guardian_relationships`            | `guardianAccountId_1_dependentPatientProfileId_1` on `guardianAccountId, dependentPatientProfileId` | Unique, partial for `PENDING_REVIEW` and `APPROVED`. Current dependent authority |
| `auth_rate_counters`                | `resetAt_1` on `resetAt`                                                                            | TTL of zero seconds after reset time. Existing rate-counter cleanup              |

The phase adds no collection or index. The two Phase 6.1 unique write indexes remain required for booking and lifecycle writes. Phase 6.2 reads use the two Phase 6.1 overlap indexes. Isolated checks verified the names and compatible definitions, then exercised missing and incompatible reservation index outcomes without creating appointment records. Application lookup status is unknown for these Phase 6 dependencies. The historical 16 missing Atlas Phase 5 indexes and 18 reconciled index inventory entries remain in the separate Phase 5 record. [Phase 6.1 index inventory](APPOINTMENT_FOUNDATION.md#index-inventory-and-readiness) · [Phase 5 database readiness](PHASE_5_DATABASE_READINESS.md)

## Phase 6.3 handoff and outstanding work

A future booking client can use the available-date and daily endpoints with the selected Patient, service, optional preferred Doctor and Manila date. It should pass only the selected start to the future authorized submission, check current service duration and policy on the server, and use Phase 6.1 scoped idempotency for retries. Handle stale responses, dependent switching, refreshed availability and loss of authorization. A submitted request starts pending and carries no confirmation or reservation guarantee. Phase 6.1 confirmation must still repeat current schedule, eligibility, duration, relationship and conflict checks.

The staff pilot remains enabled only within the existing isolated scope. Atlas and the separate Phase 5 acceptance database were outside this verification. Stage B index installation and fourteen formal human acceptance cases remain pending, including the dashboard subtitle, initial Doctor directory filter and successful license reveal and audit after recent MFA. RHU booking horizon, notice, same-day rules, capacity, priority, clinical overruns, emergencies, rescheduling and cancellation rules, real durations and staffing remain provisional or undecided. Application-connected readiness is blocked for the previously documented pilot and index reasons. Production operation remains outside scope and unverified. [Phase 6 readiness](PHASE_6_READINESS.md) · [Phase 5 final maintenance](PHASE_5_FINAL_MAINTENANCE.md)

## File inventory

- Added `server/src/appointments/availability/{rules,queries,service,indexes,routes}.js`, its unit test, and `server/test/appointment-availability.integration.js`.
- Updated `server/src/appointments/{access,reservations,rules}.js`, `server/src/scheduling/queries.js`, `server/src/service-access/indexes.js` and `server/src/auth/indexes.js` for shared bounded reads and readiness plans.
- Updated `server/src/auth/{login,policy}.js`, `server/src/config/env.js`, `server/.env.example` and `scripts/test-auth-integration.mjs` for authenticated HTTP mounting, rate scope, configuration and verification.
- Added this report and `docs/PHASE_6_REQUIREMENTS_TRACEABILITY.md`. Updated the API, database, security, changelog, development plan and readiness documents. No files were removed.

## Isolated verification and performance

The Phase 6.1 prerequisite rerun and all database verification used the verified `manitoTest` replica set on `127.0.0.1:27559`, with randomized synthetic database names. The focused availability test ran in `America/Los_Angeles` time to verify that Manila calculations remain independent of the process timezone.

The measured fixture included 12 discoverable Doctors, one unpublished Doctor, effective weekly versions with two working periods and breaks, three exceptions, and confirmed, completed and cancelled appointment records. The relevant range included both Doctor and Patient reservations. The measured queries covered a full 31-day range and a single date on two grids. Command counts include index readiness and authority reads as well as document queries. Response sizes below are the UTF-8 sizes of the result data before the ordinary HTTP envelope.

| Evaluation                         |           Result | Read commands | Elapsed | Response data |
| ---------------------------------- | ---------------: | ------------: | ------: | ------------: |
| Available dates over 31 days       |         31 dates |            19 |   15 ms |     691 bytes |
| Daily availability, 15-minute grid | 24 opportunities |            19 |   10 ms |   3,373 bytes |
| Daily availability, 5-minute grid  | 73 opportunities |            19 |   10 ms |   9,742 bytes |

The suite asserts at most 25 measured read commands, equality across tested daily grids, a four-second local regression threshold, and explicit errors for excessive date, Doctor and active-assignment workloads. It also checks that missing or incorrect reservation indexes and a failed schedule read never produce apparent results. These measurements are local regression evidence.

| Command                                                                                                                      | Passed                                                       | Failed                | Skipped |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | --------------------- | ------- |
| `TZ=America/Los_Angeles NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 node server/test/appointments.integration.js`             | Phase 6.1 prerequisite suite                                 | 0                     | 0       |
| `npm test`                                                                                                                   | 208 tests across 25 files, including nine availability tests | 0 on final run        | 0       |
| `npm run test -w server -- --run src/appointments/availability/availability.test.js`                                         | Nine focused tests                                           | 0 on final run        | 0       |
| `TZ=America/Los_Angeles NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 node server/test/appointment-availability.integration.js` | Focused HTTP, database, security and performance suite       | 0 on final run        | 0       |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:integration`                                                                      | 15 synthetic MongoDB suites                                  | 0 on final run        | 0       |
| `MANITO_TEST_MONGO_PORT=27559 npm run test:records:browser`                                                                  | 12 Chromium workflows across six suites                      | 0                     | 0       |
| `NODE_ENV=test MANITO_TEST_MONGO_PORT=27559 MANITO_RECORD_BROWSER=1 node server/test/guardian-mongo.integration.js`          | Targeted Guardian workflow and integration checks            | 0 on sequential rerun | 0       |
| `npm run lint`, `npm run format:check`, `git diff --check`                                                                   | All three checks                                             | 0 on final run        | 0       |
| `npm run build`, `node scripts/check-frontend-build.mjs`                                                                     | Production build and isolation across 14 assets              | 0                     | 0       |

Initial focused runs caught a unit fixture syntax error, CSRF fixture ordering, error comparisons that included unique request IDs, and a rescheduling fixture that crossed a break. The first full integration run reached the availability rate-limit fixture with the combined Doctor cap already exceeded. The fixture now uses the preferred endpoint to isolate the rate-limit check. The first targeted Chromium invocation overlapped the full Chromium run's fixed fixture port, so it ran sequentially afterward. Lint also caught an unused test binding that was removed. The production build still emits the existing Zod annotation and bundle-size warnings. Existing rollback tests log expected injected failures in the scheduling and service-access suites. [Phase 6 requirements traceability](PHASE_6_REQUIREMENTS_TRACEABILITY.md)
