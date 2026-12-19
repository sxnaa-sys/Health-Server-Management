# Phase 5 database readiness

The read-only Phase 5.6 check connected to the configured development target `manito_health_registration_dev`. The target reported outside the isolated staff pilot. Sixteen explicit indexes were missing, matching Phase 5.5. One existing index was compatible. The catalog counter collection was absent, and MongoDB creates its intrinsic unique `_id` index on the first approved identifier allocation. No conflicts, incompatible definitions or duplicate groups were reported. No application data, collections or indexes were modified.

The final maintenance Stage A read-only recheck reproduced all 18 observations, including the same 16 missing definitions, and reported no conflicts or duplicate groups. The configured Atlas connection remains outside the loopback pilot. The exact unexecuted installation commands and prerequisites are recorded in the [Stage B plan](PHASE_5_INDEX_INSTALLATION_PLAN.md).

## Consolidated index inventory

Ordered keys reflect the source definitions. All listed definitions use simple collation, with no sparse, hidden or TTL option. If an index is compatible, the observed definition matches the keys and options below. A missing index had no observed matching key or name.

| Plan      | Collection and name                                               | Ordered keys                        | Uniqueness and partial filter                  | Application observation                           | Isolated verification                         |
| --------- | ----------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------- | ------------------------------------------------- | --------------------------------------------- |
| catalog   | `doctors` · `accountId_1`                                         | `accountId +1`                      | Unique                                         | Present and compatible                            | Synthetic index inventory and domain fixtures |
| catalog   | `doctors` · `doctorId_1`                                          | `doctorId +1`                       | Unique · `{"doctorId":{"$type":"string"}}`     | Missing                                           | Synthetic index inventory and domain fixtures |
| catalog   | `doctor_specialties` · `code_1`                                   | `code +1`                           | Unique                                         | Missing                                           | Synthetic index inventory and domain fixtures |
| catalog   | `service_categories` · `code_1`                                   | `code +1`                           | Unique                                         | Missing                                           | Synthetic index inventory and domain fixtures |
| catalog   | `healthcare_services` · `serviceId_1`                             | `serviceId +1`                      | Unique                                         | Missing                                           | Synthetic index inventory and domain fixtures |
| catalog   | `healthcare_services` · `categoryId_1_status_1`                   | `categoryId +1, status +1`          | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| catalog   | `doctor_services` · `unique_active_doctor_service`                | `doctorId +1, serviceId +1`         | Unique · `{"status":"ACTIVE"}`                 | Missing                                           | Synthetic index inventory and domain fixtures |
| catalog   | `doctor_services` · `serviceId_1_status_1`                        | `serviceId +1, status +1`           | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| catalog   | `doctor_services` · `doctorId_1_status_1`                         | `doctorId +1, status +1`            | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| schedules | `doctor_weekly_schedules` · `doctorId_1_from_-1__id_1`            | `doctorId +1, from −1, _id +1`      | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| schedules | `doctor_schedule_exceptions` · `doctorId_1_from_-1__id_1`         | `doctorId +1, from −1, _id +1`      | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| schedules | `doctor_schedule_exceptions` · `doctorId_1_until_1`               | `doctorId +1, until +1`             | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| requests  | `doctor_availability_requests` · `doctorId_1_createdAt_-1__id_-1` | `doctorId +1, createdAt −1, _id −1` | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| requests  | `doctor_availability_requests` · `status_1_createdAt_-1__id_-1`   | `status +1, createdAt −1, _id −1`   | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| requests  | `doctor_availability_requests` · `doctorId_1_status_1_from_1`     | `doctorId +1, status +1, from +1`   | Non-unique                                     | Missing                                           | Synthetic index inventory and domain fixtures |
| directory | `doctors` · `directoryRef_1`                                      | `directoryRef +1`                   | Unique · `{"directoryRef":{"$type":"string"}}` | Missing                                           | Synthetic index inventory and domain fixtures |
| directory | `healthcare_services` · `directoryRef_1`                          | `directoryRef +1`                   | Unique · `{"directoryRef":{"$type":"string"}}` | Missing                                           | Synthetic index inventory and domain fixtures |
| catalog   | `catalog_counters` · `_id_`                                       | `_id +1`                            | Unique                                         | Collection absent, intrinsic index on first write | Synthetic index inventory and domain fixtures |

## Operation dependencies

- Doctor profile and specialty writes check their catalog definitions. Service, category and assignment writes check the catalog plan, including partial uniqueness for active assignments.
- Weekly schedules, exceptions and schedule review check the scheduling plan. The Doctor schedule revision provides transactional coordination for overlapping dates.
- Availability request submission and approval check request and scheduling indexes. Rejection and withdrawal require request indexes.
- Both directory reference indexes are checked for Doctor and service publication approval and Patient or Guardian directory reads. Publication withdrawal uses the appropriate catalog gate.
- Authentication, Clinical Records and Guardian authorization retain their own readiness and access checks.

The script connects with bounded socket and selection timeouts and disables automatic collection and index creation. It compares keys in order and recognized options, and bounds unique duplicate-group queries. Dry-run performs metadata and aggregate reads.

```bash
node scripts/check-catalog-indexes.mjs --dry-run
```

## Separately approved installation procedure

1. Obtain explicit approval for the named synthetic development target and these index creations. Confirm the pilot isolation gate, loopback connection, target database and environment using non-secret diagnostics.
2. Confirm a recoverable backup or snapshot and a tested restore plan. Use a database principal with metadata visibility, bounded duplicate-check read access and separately approved index creation permissions. Plan a maintenance window if unique builds could affect latency or writes.
3. Run dry-run against the approved target. Review duplicate groups and incompatible or conflicting definitions. Resolve any such finding through a separate remediation approval before attempting creation.
4. Use the approved additive installer with the exact target database. It installs catalog, scheduling, request and directory plans in order. MongoDB may create any missing collection as part of explicitly approved index creation.
5. Recheck readiness and keep the affected mutation gates active until definitions match. If any step stops partway, inventory the resulting definitions before retrying. Get separate approval before replacing indexes, repairing duplicate data or changing database configuration.

```bash
# Historical isolated-pilot command retired. Use MANITO_TEST_MONGO_PORT=27563 npm run test:integration for current test coverage.
# Historical database/index installation command retired; do not run against current Atlas configuration.
```

The apply command was unexecuted in Phase 5.6. Production restore, deployment privileges and field-level retention remain outside this verification.
