# Phase 5 proposed index installation

**Stage B requires separate approval and is blocked pending target confirmation and recovery prerequisites.** This plan records the proposed scope for review. None of the creation commands were executed during Stage A.

## Target and current evidence

The configured connection used Atlas SRV and reached the database named `manito_health_registration_dev` with development configuration. The existing application gate reported `isolatedStaffPilot: false`. The database name and development configuration are technical identifiers. The project owner must confirm the Atlas project, cluster and database as the intended target and confirm that this is an authorized non-production operation before approval.

The Stage A dry-run reconciled all 18 inventory rows. Eight catalog, three scheduling, three availability request and two publication reference indexes remain missing. The Doctor account reference index is compatible. The absent catalog counter collection gets its intrinsic unique `_id` index on first sanctioned counter use. No incompatible definitions, conflicts or duplicate key groups were reported in the bounded scans. This observation concerns the planned keys and partial filters at inspection time. See the [consolidated inventory and dependencies](PHASE_5_DATABASE_READINESS.md).

No recovery point, deployment size, production load, or owner-approved maintenance window has been verified. The operator should verify the current data volume, workload and Atlas tier using an authorized channel.

## Conditions for approval

1. Verify the exact Atlas project and cluster privately against the configured development target. Confirm the database name, approved non-production scope and current ownership. Supply the installation approval without credentials.
2. Identify a recoverable snapshot or existing backup, verify its freshness and record who can execute the recovery plan. Confirm the acceptable restore point, recovery impact and maintenance window. Do not create a backup containing real records under this approval.
3. Use an approved Atlas/MongoDB operator principal scoped to the target database. It needs collection and index metadata visibility, read access for bounded duplicate scans, and authorized `createIndex` access for the listed collections, including implicit creation where missing. Application credentials remain separate.
4. Immediately before creation, re-run the same read-only inspection using the approved target configuration. Verify the target identity outside the database name, make sure the absent definitions and duplicate findings still match this plan, and stop on any drift, incompatible definitions, duplicate groups or scope change.
5. Confirm the expected impact. MongoDB builds indexes on existing collections and may implicitly create a missing collection when its first index is created. Builds consume CPU, disk, I/O and replica resources. Assess operational load and use the agreed window. None of the commands update application documents, perform migration or drop existing definitions.

## Exact proposed operations

The existing `scripts/check-catalog-indexes.mjs --apply` deliberately requires an explicitly isolated loopback staff pilot. It cannot install these indexes against the currently configured Atlas connection. Preserve that gate. After separate authorization, an operator can use the following explicit MongoDB shell commands through an already authenticated, approved connection. Select the intended database in that connection before running this block. The database-name assertion is an additional guard. Apply one command at a time in this order, check each result and stop before the next command if anything fails.

```javascript
if (db.getName() !== 'manito_health_registration_dev') {
  throw new Error(
    'Connect to the separately approved development database first.',
  );
}

// catalog
db.getCollection('doctors').createIndex(
  { doctorId: 1 },
  {
    name: 'doctorId_1',
    collation: { locale: 'simple' },
    unique: true,
    partialFilterExpression: { doctorId: { $type: 'string' } },
  },
);
db.getCollection('doctor_specialties').createIndex(
  { code: 1 },
  { name: 'code_1', collation: { locale: 'simple' }, unique: true },
);
db.getCollection('service_categories').createIndex(
  { code: 1 },
  { name: 'code_1', collation: { locale: 'simple' }, unique: true },
);
db.getCollection('healthcare_services').createIndex(
  { serviceId: 1 },
  { name: 'serviceId_1', collation: { locale: 'simple' }, unique: true },
);
db.getCollection('healthcare_services').createIndex(
  { categoryId: 1, status: 1 },
  { name: 'categoryId_1_status_1', collation: { locale: 'simple' } },
);
db.getCollection('doctor_services').createIndex(
  { doctorId: 1, serviceId: 1 },
  {
    name: 'unique_active_doctor_service',
    collation: { locale: 'simple' },
    unique: true,
    partialFilterExpression: { status: 'ACTIVE' },
  },
);
db.getCollection('doctor_services').createIndex(
  { serviceId: 1, status: 1 },
  { name: 'serviceId_1_status_1', collation: { locale: 'simple' } },
);
db.getCollection('doctor_services').createIndex(
  { doctorId: 1, status: 1 },
  { name: 'doctorId_1_status_1', collation: { locale: 'simple' } },
);

// schedules
db.getCollection('doctor_weekly_schedules').createIndex(
  { doctorId: 1, from: -1, _id: 1 },
  { name: 'doctorId_1_from_-1__id_1', collation: { locale: 'simple' } },
);
db.getCollection('doctor_schedule_exceptions').createIndex(
  { doctorId: 1, from: -1, _id: 1 },
  { name: 'doctorId_1_from_-1__id_1', collation: { locale: 'simple' } },
);
db.getCollection('doctor_schedule_exceptions').createIndex(
  { doctorId: 1, until: 1 },
  { name: 'doctorId_1_until_1', collation: { locale: 'simple' } },
);

// requests
db.getCollection('doctor_availability_requests').createIndex(
  { doctorId: 1, createdAt: -1, _id: -1 },
  { name: 'doctorId_1_createdAt_-1__id_-1', collation: { locale: 'simple' } },
);
db.getCollection('doctor_availability_requests').createIndex(
  { status: 1, createdAt: -1, _id: -1 },
  { name: 'status_1_createdAt_-1__id_-1', collation: { locale: 'simple' } },
);
db.getCollection('doctor_availability_requests').createIndex(
  { doctorId: 1, status: 1, from: 1 },
  { name: 'doctorId_1_status_1_from_1', collation: { locale: 'simple' } },
);

// directory
db.getCollection('doctors').createIndex(
  { directoryRef: 1 },
  {
    name: 'directoryRef_1',
    collation: { locale: 'simple' },
    unique: true,
    partialFilterExpression: { directoryRef: { $type: 'string' } },
  },
);
db.getCollection('healthcare_services').createIndex(
  { directoryRef: 1 },
  {
    name: 'directoryRef_1',
    collation: { locale: 'simple' },
    unique: true,
    partialFilterExpression: { directoryRef: { $type: 'string' } },
  },
);
```

Leave the compatible `doctors.accountId_1` and intrinsic counter index outside this installation. Do not synchronize index plans, drop or replace definitions, change credentials or network settings, or repair duplicates under this approval.

## Post-installation and failure handling

Run `node scripts/check-catalog-indexes.mjs --dry-run` against the same approved target. Reconcile all 18 rows, confirm expected options, and record any remaining missing definitions. The catalog, scheduling, availability request and publication guards must continue to use their individual readiness checks. Application role and isolation prerequisites still apply even when all applicable indexes match. The configured Atlas target currently does not satisfy the isolated staff-pilot gate, so index creation alone does not make those routes operational. Use isolated synthetic fixtures to test writes.

If any operation fails, stop and record the succeeded and failed index names and sanitized error category. Index creation is incremental. Re-inventory the current state before proposing further action. Do not drop successful indexes or edit conflicting records as part of this plan. A revised target, definition, recovery prerequisite or data-remediation scope requires separate owner approval.

**Approval requested after prerequisites are confirmed:** the named development database in the privately confirmed Atlas deployment, the 16 listed definitions and this additive procedure only. Stage A authorization did not grant this approval.
