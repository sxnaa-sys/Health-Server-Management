import mongoose from 'mongoose';
import { z } from 'zod';
import { DoctorProfile, PatientProfile, User } from '../auth/models.js';
import { birthDate, loginPassword, objectId } from '../auth/validation.js';
import { permits } from '../auth/guardian/permissions.js';
import { isolatedAdminEnvironment } from '../auth/staff/local-admin.js';
import { sendError } from '../middleware/errors.js';
import { validateRequest } from '../validators/request.js';
import { grantCare, revokeCare } from './administration.js';
import { authorizeDoctor, clinicalData } from './clinical.js';
import { patientSearch } from './directory.js';
import {
  activeProfile,
  patientIdPattern,
  reason,
  validBirth,
} from './fields.js';
import { patientAudit } from './identity.js';
import {
  CareGrant,
  ClinicalAmendment,
  ClinicalRecord,
  clinicalSource,
} from './models.js';

const kinds = {
  allergies: 'ALLERGY',
  conditions: 'CONDITION',
  medications: 'MEDICATION',
  vitals: 'VITALS',
  history: 'ENCOUNTER',
};
const editable = z.enum(['allergies', 'conditions', 'medications', 'vitals']);
const section = z.enum(Object.keys(kinds));
const id = z.union([objectId, z.string().regex(patientIdPattern)]);
const patientParam = z.strictObject({ patient: id });
const recordParam = z.strictObject({
  ...patientParam.shape,
  section,
  record: objectId,
});
const noQuery = z.strictObject({});
const paging = {
  page: z.coerce.number().int().min(1).max(1000).default(1),
  size: z.enum(['10', '25', '50']).default('10').transform(Number),
};
const scopes = ['READ_CLINICAL', 'WRITE_CLINICAL', 'RELEASE_SUMMARY'];
const grantSources = ['EXPLICIT', 'WALK_IN', 'APPOINTMENT'];
const scope = z.enum(scopes);
const grantBody = z.strictObject({
  accountId: objectId,
  scopes: z
    .array(scope)
    .min(1)
    .max(3)
    .refine(
      (items) =>
        items.includes('READ_CLINICAL') &&
        (!items.includes('RELEASE_SUMMARY') ||
          items.includes('WRITE_CLINICAL')) &&
        new Set(items).size === items.length,
    ),
  expiresAt: z.iso.datetime().optional(),
  reason,
  currentPassword: loginPassword.optional(),
});
const revokeBody = z.strictObject({
  reason,
  currentPassword: loginPassword.optional(),
});
const description = (max) => z.string().trim().min(1).max(max);
const notes = description(3000).optional();
const optionalDate = birthDate.optional();
const clinicalPayload = {
  ALLERGY: z.strictObject({
    assessment: z.enum(['DOCUMENTED', 'NO_KNOWN_ALLERGIES', 'UNKNOWN']),
    lifecycle: z
      .enum(['ACTIVE', 'INACTIVE', 'ENTERED_IN_ERROR'])
      .default('ACTIVE'),
    substance: description(160).optional(),
    reaction: description(500).optional(),
    severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN']).optional(),
    clinicalDate: optionalDate,
    notes,
  }),
  CONDITION: z.strictObject({
    name: description(160),
    status: z.enum(['CURRENT', 'HISTORICAL', 'UNCERTAIN']),
    clinicalDate: optionalDate,
    notes,
  }),
  MEDICATION: z
    .strictObject({
      name: description(160),
      status: z.enum(['CURRENT', 'HISTORICAL', 'UNKNOWN']),
      dosage: description(100).optional(),
      frequency: description(100).optional(),
      route: description(100).optional(),
      startDate: optionalDate,
      endDate: optionalDate,
      notes,
    })
    .refine(
      (data) =>
        !data.startDate || !data.endDate || data.startDate <= data.endDate,
    ),
  VITALS: z.strictObject({
    measuredAt: z.iso
      .datetime()
      .refine((value) => Date.parse(value) <= Date.now()),
    encounterId: objectId.optional(),
    bloodPressure: z
      .strictObject({
        systolic: z.number().nonnegative(),
        diastolic: z.number().nonnegative(),
      })
      .optional(),
    temperature: z.number().optional(),
    pulse: z.number().nonnegative().optional(),
    respiration: z.number().nonnegative().optional(),
    oxygenSaturation: z.number().min(0).max(100).optional(),
    height: z.number().nonnegative().optional(),
    weight: z.number().nonnegative().optional(),
    notes,
  }),
};
const input = z.strictObject({
  source: z.enum(clinicalSource),
  data: z.unknown(),
  paper: z
    .strictObject({
      originalDate: birthDate.refine((value) => validBirth(value)).optional(),
      originalAuthor: description(160).optional(),
      paperReference: description(100).optional(),
      transcriptionStatus: z.enum(['TRANSCRIBED', 'SOURCE_REVIEWED']),
      notes: description(1500).optional(),
    })
    .optional(),
});
const createBody = input.extend({ entryKey: z.uuid() });
const amendmentBody = input.extend({
  version: z.int().nonnegative(),
  reason: description(500),
});
const maxTimeMS = 3500;
const current = (now) => ({
  revokedAt: { $exists: false },
  effectiveAt: { $lte: now },
  $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
});
const profileKey = (value) =>
  patientIdPattern.test(value) ? { patientId: value } : { _id: value };
const patientFields =
  'patientId firstName middleName lastName suffix dateOfBirth sex status';
const ok = (res, data) => res.json({ ok: true, data });
const fail = (res, status, code) =>
  sendError(res, status, code, 'Doctor patient records could not continue.');
class RecordError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
const unavailable = () => new RecordError('CLINICAL_ACCESS_UNAVAILABLE', 404);
const conflict = () => new RecordError('CLINICAL_CONFLICT', 409);
const invalid = () => new RecordError('CLINICAL_INPUT_INVALID', 400);
const requireValue = (value) => {
  if (!value) throw unavailable();
  return value;
};
const visible = (doctorId) => ({
  $or: [{ status: 'FINALIZED' }, { status: 'DRAFT', doctorId }],
});
const doctorFor = (req) =>
  DoctorProfile.findOne({ accountId: req.principal.userId })
    .select('_id')
    .lean();
const summarizePatient = (row) => ({
  id: row._id,
  patientId: row.patientId,
  name: [row.firstName, row.middleName, row.lastName, row.suffix]
    .filter(Boolean)
    .join(' '),
  dateOfBirth: row.dateOfBirth,
  sex: row.sex,
  status: row.status ?? 'ACTIVE',
});
async function resolve(value, session) {
  return requireValue(
    await PatientProfile.findOne({ ...profileKey(value), ...activeProfile })
      .select(patientFields)
      .session(session ?? null)
      .lean(),
  );
}
async function access(req, session, write = false) {
  const patient = await resolve(req.params.patient, session);
  const doctorId = await authorizeDoctor(
    req.principal,
    patient._id,
    write ? 'WRITE_CLINICAL' : 'READ_CLINICAL',
    session ?? null,
  );
  if (write)
    await authorizeDoctor(req.principal, patient._id, 'READ_CLINICAL', session);
  return { patient, doctorId };
}
const audit = (req, event, id, options = {}) =>
  patientAudit(event, 'CLINICAL_RECORD', id, {
    actorAccountId: req.principal.userId,
    requestId: req.requestId,
    ...options,
  });
async function readAudit(req, target) {
  await patientAudit('CLINICAL_ACCESSED', 'PATIENT_PROFILE', target, {
    actorAccountId: req.principal.userId,
    requestId: req.requestId,
  });
}
async function latestVersions(rows, session) {
  const references = rows
    .filter((row) => row.currentRevision)
    .map((row) => ({ recordId: row._id, version: row.currentRevision }));
  if (!references.length) return new Map();
  const versions = await ClinicalAmendment.find({ $or: references })
    .maxTimeMS(maxTimeMS)
    .session(session ?? null)
    .lean();
  return new Map(versions.map((row) => [String(row.recordId), row]));
}
async function recordViews(rows, versions, doctorId) {
  const ids = [
    ...new Set(
      [...rows, ...versions.values()].map((row) => String(row.doctorId)),
    ),
  ];
  const doctors = await DoctorProfile.find({ _id: { $in: ids } })
    .select('displayName')
    .maxTimeMS(maxTimeMS)
    .lean();
  const display = new Map(
    doctors.map((row) => [String(row._id), row.displayName]),
  );
  return rows.map((row) => {
    const currentVersion = row.currentRevision
      ? requireValue(versions.get(String(row._id)))
      : row;
    const data = currentVersion.payload[row.kind.toLowerCase()];
    const details =
      row.kind === 'ENCOUNTER'
        ? {
            encounteredAt: data.encounteredAt,
            encounterSource: data.encounterSource,
            assessment: data.assessment,
          }
        : Object.fromEntries(
            Object.entries(data).filter(([key]) => key !== 'encounterId'),
          );
    const paper = currentVersion.paper && {
      originalDate: currentVersion.paper.originalDate,
      originalAuthor: currentVersion.paper.originalAuthor,
      paperReference: currentVersion.paper.paperReference,
      transcriptionStatus: currentVersion.paper.transcriptionStatus,
      notes: currentVersion.paper.notes,
      encodedAt: currentVersion.paper.encodedAt,
    };
    return {
      id: row._id,
      kind: row.kind,
      status: row.status,
      version: row.currentRevision ?? 0,
      source: currentVersion.source,
      author: display.get(String(currentVersion.doctorId)),
      recordedAt: row.createdAt,
      correctedAt:
        currentVersion === row ? undefined : currentVersion.createdAt,
      ...(row.kind !== 'ENCOUNTER' && { paper }),
      data: details,
      canAmend:
        row.kind !== 'ENCOUNTER' &&
        row.status === 'FINALIZED' &&
        String(row.doctorId) === String(doctorId),
    };
  });
}
function validateInput(kind, body) {
  const data = clinicalPayload[kind]?.parse(body.data);
  if (!data || (body.source === 'PAPER_TRANSCRIPTION') !== Boolean(body.paper))
    throw invalid();
  if (
    kind === 'ALLERGY' &&
    ((data.assessment === 'DOCUMENTED') !== Boolean(data.substance) ||
      (data.assessment !== 'DOCUMENTED' && (data.reaction || data.severity)) ||
      (data.assessment === 'NO_KNOWN_ALLERGIES' && body.source !== 'CLINICIAN'))
  )
    throw invalid();
  if (
    kind === 'VITALS' &&
    ![
      'bloodPressure',
      'temperature',
      'pulse',
      'respiration',
      'oxygenSaturation',
      'height',
      'weight',
    ].some((key) => data[key] !== undefined)
  )
    throw invalid();
  return {
    source: body.source,
    payload: { [kind.toLowerCase()]: data },
    paper: body.paper,
  };
}
const effectivePayload = (kind) => [
  {
    $lookup: {
      from: ClinicalAmendment.collection.name,
      localField: '_id',
      foreignField: 'recordId',
      let: { version: '$currentRevision' },
      pipeline: [
        { $match: { $expr: { $eq: ['$version', '$$version'] } } },
        { $project: { payload: 1 } },
      ],
      as: 'latest',
    },
  },
  {
    $set: {
      effective: {
        $ifNull: [{ $first: '$latest.payload.' + kind }, '$payload.' + kind],
      },
    },
  },
  { $unset: 'latest' },
];

async function clinicalRows(filter, { limit, skip = 0, from, to }) {
  if (filter.kind === 'VITALS')
    return ClinicalRecord.aggregate([
      { $match: filter },
      ...effectivePayload('vitals'),
      ...(from || to
        ? [
            {
              $match: {
                'effective.measuredAt': {
                  ...(from && { $gte: new Date(from + 'T00:00:00+08:00') }),
                  ...(to && {
                    $lt: new Date(+new Date(to + 'T00:00:00+08:00') + 86400000),
                  }),
                },
              },
            },
          ]
        : []),
      { $sort: { 'effective.measuredAt': -1, _id: -1 } },
      { $skip: skip },
      { $limit: limit },
      { $unset: 'effective' },
    ]).option({ maxTimeMS });
  const sort =
    filter.kind === 'ENCOUNTER'
      ? { 'payload.encounter.encounteredAt': -1 }
      : { createdAt: -1 };
  return ClinicalRecord.find(filter)
    .sort({ ...sort, _id: -1 })
    .skip(skip)
    .limit(limit)
    .maxTimeMS(maxTimeMS)
    .lean();
}

async function compatibleAllergy(patient, candidate, session, except) {
  const active = candidate.lifecycle === 'ACTIVE';
  if (!active || candidate.assessment === 'UNKNOWN') return;
  const opposite =
    candidate.assessment === 'DOCUMENTED' ? 'NO_KNOWN_ALLERGIES' : 'DOCUMENTED';
  const [collision] = await ClinicalRecord.aggregate([
    {
      $match: {
        patientProfileId: patient,
        kind: 'ALLERGY',
        status: 'FINALIZED',
        ...(except && { _id: { $ne: except } }),
      },
    },
    ...effectivePayload('allergy'),
    {
      $match: {
        'effective.assessment': opposite,
        'effective.lifecycle': { $nin: ['INACTIVE', 'ENTERED_IN_ERROR'] },
      },
    },
    { $limit: 1 },
    { $project: { _id: 1 } },
  ])
    .session(session)
    .option({ maxTimeMS });
  if (collision) throw new RecordError('ALLERGY_CONFLICT', 409);
}

async function writeRecord(req, body, amendment = false) {
  const kind = kinds[req.params.section];
  return mongoose.connection.transaction(async (session) => {
    const { patient, doctorId } = await access(req, session, true);
    const filter = { patientProfileId: patient._id, doctorId, kind };
    const original =
      amendment &&
      requireValue(
        await ClinicalRecord.findOne({
          ...filter,
          _id: req.params.record,
          status: 'FINALIZED',
        }).session(session),
      );
    if (amendment && original.currentRevision !== body.version)
      throw conflict();
    if (!amendment) {
      const previous = await ClinicalRecord.findOne({
        patientProfileId: patient._id,
        doctorId,
        entryKey: body.entryKey,
      })
        .select('kind currentRevision')
        .session(session);
      if (previous) {
        if (previous.kind !== kind) throw conflict();
        return {
          id: previous.id,
          version: previous.currentRevision,
          repeated: true,
        };
      }
    }
    const parsed = validateInput(kind, body);
    if (original && kind === 'VITALS' && !parsed.payload.vitals.encounterId) {
      const previous = original.currentRevision
        ? await ClinicalAmendment.findOne({
            recordId: original._id,
            version: original.currentRevision,
          })
            .select('payload.vitals.encounterId')
            .session(session)
        : original;
      const encounterId = previous?.payload?.vitals?.encounterId;
      if (encounterId) parsed.payload.vitals.encounterId = String(encounterId);
    }
    const data = await clinicalData(
      kind,
      parsed,
      patient._id,
      doctorId,
      session,
    );
    if (original?.paper && !data.paper) throw invalid();
    if (original?.paper && data.paper) {
      data.paper.encodedAt = original.paper.encodedAt;
      data.paper.encodedBy = original.paper.encodedBy;
    }
    if (kind === 'ALLERGY')
      await compatibleAllergy(
        patient._id,
        data.payload.allergy,
        session,
        original?._id,
      );
    if (!amendment) {
      const [record] = await ClinicalRecord.create(
        [
          {
            ...filter,
            ...data,
            entryKey: body.entryKey,
            status: 'FINALIZED',
            finalizedAt: new Date(),
            finalizedBy: doctorId,
          },
        ],
        { session },
      );
      await audit(req, kind + '_CREATED', record._id, { session });
      if (data.paper)
        await audit(req, 'HISTORY_ENCODED', record._id, { session });
      return { id: record.id, version: 0 };
    }
    const version = body.version + 1;
    await ClinicalAmendment.create(
      [
        {
          ...filter,
          ...data,
          recordId: original._id,
          version,
          reason: body.reason,
        },
      ],
      { session },
    );
    const result = await ClinicalRecord.updateOne(
      { _id: original._id, currentRevision: body.version },
      { $inc: { currentRevision: 1 } },
      { session },
    );
    if (!result.modifiedCount) throw conflict();
    await audit(req, kind + '_AMENDED', original._id, { session });
    return { id: original.id, version };
  });
}

export function mountDoctorRecords(
  router,
  { authenticated, managementProof, env },
) {
  const available =
    env.STAFF_MFA_ENABLED === 'true' && isolatedAdminEnvironment(env);
  const guard = (permission) => [
    ...authenticated,
    (req, res, next) => {
      if (!permits(req.principal, permission))
        return fail(res, 403, 'ACCESS_DENIED');
      return available ? next() : fail(res, 403, 'CARE_PILOT_UNAVAILABLE');
    },
  ];
  const doctor = guard('patient:clinical');
  const admin = guard('patient:admin');
  const dbHandler = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (failure) {
      const error =
        failure.message === 'Patient record access denied'
          ? unavailable()
          : failure;
      if (error instanceof RecordError) {
        if (error.status === 404 && req.principal.role === 'DOCTOR')
          await patientAudit('ACCESS_DENIED', 'PATIENT_PROFILE', undefined, {
            actorAccountId: req.principal.userId,
            requestId: req.requestId,
            outcome: 'DENIED',
          });
        return fail(res, error.status, error.code);
      }
      if (
        [
          'ZodError',
          'ValidationError',
          'StrictModeError',
          'CastError',
        ].includes(error.name)
      )
        return fail(res, 400, 'CLINICAL_INPUT_INVALID');
      if (error.code === 11000) return fail(res, 409, 'CLINICAL_CONFLICT');
      throw error;
    }
  };
  const base = '/doctor/patients';
  const directory = async (
    req,
    res,
    query = { page: 1, size: 10 },
    stats = false,
  ) => {
    const profile = await doctorFor(req);
    if (!profile)
      return ok(
        res,
        stats
          ? { total: 0, explicit: 0 }
          : { rows: [], total: 0, page: 1, size: query.size },
      );
    const { page, size, search, source } = query;
    const pipeline = [
      {
        $match: {
          doctorId: profile._id,
          scopes: 'READ_CLINICAL',
          ...current(new Date()),
          ...(source && { source }),
        },
      },
      {
        $group: { _id: '$patientProfileId', sources: { $addToSet: '$source' } },
      },
      {
        $lookup: {
          from: PatientProfile.collection.name,
          localField: '_id',
          foreignField: '_id',
          pipeline: [
            { $match: { ...activeProfile, ...patientSearch(search) } },
            {
              $project: {
                patientId: 1,
                firstName: 1,
                middleName: 1,
                lastName: 1,
                suffix: 1,
                dateOfBirth: 1,
                sex: 1,
                status: 1,
                matchLast: 1,
                matchFirst: 1,
              },
            },
          ],
          as: 'patient',
        },
      },
      { $unwind: '$patient' },
    ];
    if (stats) {
      const [result] = await CareGrant.aggregate([
        ...pipeline,
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            explicit: {
              $sum: { $cond: [{ $in: ['EXPLICIT', '$sources'] }, 1, 0] },
            },
          },
        },
      ]).option({ maxTimeMS });
      return ok(res, {
        total: result?.total ?? 0,
        explicit: result?.explicit ?? 0,
      });
    }
    const [result] = await CareGrant.aggregate([
      ...pipeline,
      {
        $facet: {
          count: [{ $count: 'value' }],
          rows: [
            {
              $sort: {
                'patient.matchLast': 1,
                'patient.matchFirst': 1,
                _id: 1,
              },
            },
            { $skip: (page - 1) * size },
            { $limit: size },
            {
              $lookup: {
                from: ClinicalRecord.collection.name,
                localField: '_id',
                foreignField: 'patientProfileId',
                pipeline: [
                  { $match: { kind: 'ENCOUNTER', status: 'FINALIZED' } },
                  { $sort: { 'payload.encounter.encounteredAt': -1 } },
                  { $limit: 1 },
                  { $project: { date: '$payload.encounter.encounteredAt' } },
                ],
                as: 'last',
              },
            },
          ],
        },
      },
    ]).option({ maxTimeMS });
    return ok(res, {
      total: result.count[0]?.value ?? 0,
      page,
      size,
      rows: result.rows.map((row) => ({
        ...summarizePatient(row.patient),
        sources: row.sources,
        lastEncounter: row.last[0]?.date,
      })),
    });
  };
  router.get(
    base,
    ...doctor,
    validateRequest('query', z.strictObject(paging)),
    dbHandler((req, res) => directory(req, res, res.locals.validated.query)),
  );
  router.get(
    base + '/statistics',
    ...doctor,
    validateRequest('query', noQuery),
    dbHandler((req, res) => directory(req, res, undefined, true)),
  );
  router.post(
    base + '/search',
    ...doctor,
    validateRequest('query', noQuery),
    validateRequest(
      'body',
      z.strictObject({
        ...paging,
        search: z.string().trim().max(100).optional(),
        source: z.enum(grantSources).optional(),
      }),
    ),
    dbHandler((req, res) => directory(req, res, res.locals.validated.body)),
  );
  router.get(
    base + '/:patient',
    ...doctor,
    validateRequest('params', patientParam),
    validateRequest('query', noQuery),
    dbHandler(async (req, res) => {
      const { patient, doctorId } = await access(req);
      const filter = { patientProfileId: patient._id, ...visible(doctorId) };
      const overview = await Promise.all(
        Object.values(kinds).map((kind) =>
          clinicalRows(
            { ...filter, kind },
            { limit: kind === 'ALLERGY' ? 6 : 3 },
          ),
        ),
      );
      const rows = overview.flat();
      const records = await recordViews(
        rows,
        await latestVersions(rows),
        doctorId,
      );
      const allergyRows = await ClinicalRecord.aggregate([
        {
          $match: {
            patientProfileId: patient._id,
            kind: 'ALLERGY',
            status: 'FINALIZED',
          },
        },
        ...effectivePayload('allergy'),
        {
          $match: {
            'effective.lifecycle': { $nin: ['INACTIVE', 'ENTERED_IN_ERROR'] },
          },
        },
        { $group: { _id: '$effective.assessment' } },
      ]).option({ maxTimeMS });
      const assessed = new Set(allergyRows.map(({ _id }) => _id));
      const allergyStatus =
        ['DOCUMENTED', 'NO_KNOWN_ALLERGIES', 'UNKNOWN'].find((value) =>
          assessed.has(value),
        ) ?? 'NOT_ASSESSED';
      const canWrite = Boolean(
        await CareGrant.exists({
          patientProfileId: patient._id,
          doctorId,
          scopes: 'WRITE_CLINICAL',
          ...current(new Date()),
        }),
      );
      await readAudit(req, patient._id);
      return ok(res, {
        patient: summarizePatient(patient),
        allergyStatus,
        records,
        canWrite,
      });
    }),
  );
  router.get(
    base + '/:patient/:section',
    ...doctor,
    validateRequest(
      'params',
      z.strictObject({ ...patientParam.shape, section }),
    ),
    validateRequest(
      'query',
      z
        .strictObject({
          ...paging,
          from: birthDate.optional(),
          to: birthDate.optional(),
        })
        .refine(({ from, to }) => !from || !to || from <= to),
    ),
    dbHandler(async (req, res) => {
      const { patient, doctorId } = await access(req);
      const { page, size, from, to } = res.locals.validated.query;
      const kind = kinds[req.params.section];
      const filter = {
        patientProfileId: patient._id,
        kind,
        ...visible(doctorId),
      };
      const rows = await clinicalRows(filter, {
        limit: size + 1,
        skip: (page - 1) * size,
        from,
        to,
      });
      const entries = rows.slice(0, size);
      const records = await recordViews(
        entries,
        await latestVersions(entries),
        doctorId,
      );
      await readAudit(req, patient._id);
      return ok(res, { records, page, hasNext: rows.length > size });
    }),
  );
  router.get(
    base + '/:patient/:section/:record/versions',
    ...doctor,
    validateRequest('params', recordParam),
    validateRequest('query', z.strictObject(paging)),
    dbHandler(async (req, res) => {
      const { patient, doctorId } = await access(req);
      const { page, size } = res.locals.validated.query;
      const original = requireValue(
        await ClinicalRecord.findOne({
          _id: req.params.record,
          patientProfileId: patient._id,
          kind: kinds[req.params.section],
          ...visible(doctorId),
        }).lean(),
      );
      const versions = await ClinicalAmendment.find({
        recordId: original._id,
        patientProfileId: patient._id,
      })
        .sort({ version: -1 })
        .skip((page - 1) * size)
        .limit(size + 1)
        .maxTimeMS(maxTimeMS)
        .lean();
      const doctors = await DoctorProfile.find({
        _id: {
          $in: [original.doctorId, ...versions.map((row) => row.doctorId)],
        },
      })
        .select('displayName')
        .lean();
      const names = new Map(
        doctors.map((row) => [String(row._id), row.displayName]),
      );
      const project = (row) => ({
        version: row.version ?? 0,
        at: row.createdAt,
        author: names.get(String(row.doctorId)),
        source: row.source,
        ...(original.kind !== 'ENCOUNTER' && { reason: row.reason }),
        data:
          original.kind === 'ENCOUNTER'
            ? {
                assessment: row.payload.encounter.assessment,
                encounteredAt: row.payload.encounter.encounteredAt,
              }
            : Object.fromEntries(
                Object.entries(row.payload[original.kind.toLowerCase()]).filter(
                  ([key]) => key !== 'encounterId',
                ),
              ),
      });
      await readAudit(req, patient._id);
      return ok(res, {
        original: project(original),
        versions: versions.slice(0, size).map(project),
        effectiveVersion: original.currentRevision,
        hasNext: versions.length > size,
      });
    }),
  );
  router.post(
    base + '/:patient/:section',
    ...doctor,
    validateRequest(
      'params',
      z.strictObject({ ...patientParam.shape, section: editable }),
    ),
    validateRequest('query', noQuery),
    validateRequest('body', createBody),
    dbHandler(async (req, res) =>
      ok(res, await writeRecord(req, res.locals.validated.body)),
    ),
  );
  router.post(
    base + '/:patient/:section/:record/amend',
    ...doctor,
    validateRequest('params', recordParam.extend({ section: editable })),
    validateRequest('query', noQuery),
    validateRequest('body', amendmentBody),
    dbHandler(async (req, res) =>
      ok(res, await writeRecord(req, res.locals.validated.body, true)),
    ),
  );
  const adminBase = '/admin/patients/:patient/care';
  router.get(
    '/admin/care-doctors',
    ...admin,
    validateRequest('query', z.strictObject(paging)),
    dbHandler(async (_req, res) => {
      const { page, size } = res.locals.validated.query;
      const rows = await User.find({
        role: 'DOCTOR',
        status: 'ACTIVE',
        mfaEnabled: true,
        staffSetupProvenance: 'simulation',
      })
        .select('firstName lastName username')
        .sort({ lastName: 1, _id: 1 })
        .skip((page - 1) * size)
        .limit(size + 1)
        .maxTimeMS(maxTimeMS)
        .lean();
      return ok(res, {
        rows: rows.slice(0, size).map((row) => ({
          id: row._id,
          name:
            [row.firstName, row.lastName].filter(Boolean).join(' ') ||
            row.username,
        })),
        hasNext: rows.length > size,
      });
    }),
  );
  router.get(
    adminBase,
    ...admin,
    validateRequest('params', patientParam),
    validateRequest('query', z.strictObject(paging)),
    dbHandler(async (req, res) => {
      const patient = requireValue(
        await PatientProfile.findOne(profileKey(req.params.patient))
          .select('_id')
          .lean(),
      );
      const { page, size } = res.locals.validated.query;
      const rows = await CareGrant.find({ patientProfileId: patient._id })
        .select(
          'doctorId scopes source effectiveAt expiresAt revokedAt grantReason revokedReason',
        )
        .sort({ effectiveAt: -1, _id: -1 })
        .skip((page - 1) * size)
        .limit(size + 1)
        .maxTimeMS(maxTimeMS)
        .lean();
      const doctors = await DoctorProfile.find({
        _id: { $in: rows.map((row) => row.doctorId) },
      })
        .select('displayName')
        .lean();
      const names = new Map(
        doctors.map((row) => [String(row._id), row.displayName]),
      );
      return ok(res, {
        rows: rows.slice(0, size).map(({ doctorId, ...row }) => ({
          ...row,
          doctor: names.get(String(doctorId)),
        })),
        hasNext: rows.length > size,
      });
    }),
  );
  router.post(
    adminBase,
    ...admin,
    validateRequest('params', patientParam),
    validateRequest('query', noQuery),
    validateRequest('body', grantBody),
    managementProof,
    dbHandler(async (req, res) => {
      const patient = await resolve(req.params.patient);
      const body = res.locals.validated.body;
      const expiresAt = body.expiresAt ? new Date(body.expiresAt) : undefined;
      if (expiresAt && expiresAt <= new Date()) throw invalid();
      const account = requireValue(
        await User.findOne({
          _id: body.accountId,
          role: 'DOCTOR',
          status: 'ACTIVE',
          mfaEnabled: true,
          staffSetupProvenance: 'simulation',
        })
          .select('firstName lastName username')
          .lean(),
      );
      // Earlier invitation flows did not create DoctorProfile. Lazily establish the
      // directory reference from the verified staff account without changing login.
      const profile = await DoctorProfile.findOneAndUpdate(
        { accountId: account._id },
        {
          $setOnInsert: {
            displayName:
              [account.firstName, account.lastName].filter(Boolean).join(' ') ||
              account.username,
          },
        },
        { upsert: true, returnDocument: 'after', runValidators: true },
      );
      return ok(
        res,
        await grantCare(
          req.principal,
          {
            profileId: patient._id,
            doctorId: profile._id,
            source: 'EXPLICIT',
            scopes: body.scopes,
            expiresAt,
            grantReason: body.reason,
          },
          req.requestId,
        ),
      );
    }),
  );
  router.post(
    adminBase + '/:grant/revoke',
    ...admin,
    validateRequest('params', patientParam.extend({ grant: objectId })),
    validateRequest('query', noQuery),
    validateRequest('body', revokeBody),
    managementProof,
    dbHandler(async (req, res) => {
      const patient = requireValue(
        await PatientProfile.findOne(profileKey(req.params.patient))
          .select('_id')
          .lean(),
      );
      requireValue(
        await CareGrant.exists({
          _id: req.params.grant,
          patientProfileId: patient._id,
          revokedAt: { $exists: false },
        }),
      );
      await revokeCare(
        req.principal,
        req.params.grant,
        res.locals.validated.body.reason,
        req.requestId,
      );
      return ok(res, { revoked: true });
    }),
  );
}
