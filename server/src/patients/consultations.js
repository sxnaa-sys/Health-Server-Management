import mongoose from 'mongoose';
import { z } from 'zod';
import { doctorAssigned } from '../auth/guardian/permissions.js';
import { Appointment } from '../appointments/models.js';
import { DoctorProfile, PatientProfile } from '../auth/models.js';
import { manilaDate } from '../auth/policy.js';
import { birthDate, objectId } from '../auth/validation.js';
import { staffWorkflowEnvironment } from '../auth/staff/local-admin.js';
import { sendError } from '../middleware/errors.js';
import { validateRequest } from '../validators/request.js';
import { authorizeDoctor } from './clinical.js';
import { patientSearch } from './directory.js';
import {
  activeProfile,
  patientIdPattern,
  reason,
  validBirth,
} from './fields.js';
import { patientAudit, requireRecordPermission } from './identity.js';
import {
  CareGrant,
  ClinicalAmendment,
  ClinicalRecord,
  PatientSummary,
} from './models.js';

const maxTimeMS = 3500;
const base = '/doctor/consultations';
const empty = z.strictObject({});
const idParam = z.strictObject({ id: objectId });
const recordVersion = z.int().nonnegative();
const text = (n) => z.string().trim().min(1).max(n);
const pastInstant = z.iso
  .datetime()
  .refine((value) => Date.parse(value) <= Date.now());
const source = z.enum(['WALK_IN', 'HISTORICAL_PAPER']);
const refs = z
  .array(z.strictObject({ recordId: objectId, version: recordVersion }))
  .max(8)
  .refine(
    (rows) => new Set(rows.map((row) => row.recordId)).size === rows.length,
  );
const content = z.strictObject({
  encounteredAt: pastInstant.optional(),
  concern: text(3000).optional(),
  history: text(3000).optional(),
  observations: text(3000).optional(),
  assessment: text(3000).optional(),
  followUp: text(3000).optional(),
  followUpDate: birthDate.optional(),
  referrals: text(3000).optional(),
  notes: text(5000).optional(),
  vitalRefs: refs.optional(),
  paper: z
    .strictObject({
      originalDate: birthDate.refine((value) => validBirth(value)).optional(),
      originalAuthor: text(160).optional(),
      paperReference: text(100).optional(),
      transcriptionStatus: z.enum(['TRANSCRIBED', 'SOURCE_REVIEWED']),
      notes: text(1500).optional(),
    })
    .optional(),
});
const versions = z.strictObject({ version: recordVersion });
const confirmed = z.strictObject({
  version: recordVersion,
  confirmed: z.literal(true),
});
const paging = {
  page: z.coerce.number().int().min(1).max(1000).default(1),
  size: z.enum(['10', '25', '50']).default('10').transform(Number),
};
const filters = z
  .strictObject({
    ...paging,
    search: z.string().trim().max(100).optional(),
    patient: z.union([objectId, z.string().regex(patientIdPattern)]).optional(),
    view: z
      .enum(['ALL', 'DRAFT', 'FINALIZED', 'HISTORICAL', 'ABANDONED'])
      .default('ALL'),
    from: birthDate.optional(),
    to: birthDate.optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to);
const uid = (value) => new mongoose.Types.ObjectId(value);
const equal = (a, b) => String(a) === String(b);
const startOf = (day) => new Date(day + 'T00:00:00+08:00');
const current = (now) => ({
  revokedAt: { $exists: false },
  effectiveAt: { $lte: now },
  $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
});
const key = (value) =>
  patientIdPattern.test(value) ? { patientId: value } : { _id: value };
const doctorName = (row) => row?.displayName;
class ConsultationError extends Error {
  constructor(code, status) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
const missing = () => new ConsultationError('CLINICAL_ACCESS_UNAVAILABLE', 404);
const invalid = () => new ConsultationError('CONSULTATION_INVALID', 400);
const conflict = () => new ConsultationError('CLINICAL_CONFLICT', 409);
const get = (value) => {
  if (!value) throw missing();
  return value;
};
const ok = (res, data) => res.json({ ok: true, data });
const audit = (req, event, id, session, options = {}) =>
  patientAudit(event, 'CLINICAL_RECORD', id, {
    actorAccountId: req.principal.userId,
    actorRole: req.principal.role,
    requestId: req.requestId,
    session,
    ...options,
  });

export async function createEncounterDraft(
  req,
  {
    patientProfileId,
    doctorId,
    entryKey,
    encounterSource,
    appointmentId,
    encounteredAt,
  },
  session,
) {
  const historical = encounterSource === 'HISTORICAL_PAPER';
  const [record] = await ClinicalRecord.create(
    [
      {
        patientProfileId,
        doctorId,
        entryKey,
        kind: 'ENCOUNTER',
        status: 'DRAFT',
        source: historical ? 'PAPER_TRANSCRIPTION' : 'CLINICIAN',
        payload: {
          encounter: { encounterSource, appointmentId, encounteredAt },
        },
        ...(historical && {
          paper: {
            encodedAt: new Date(),
            encodedBy: doctorId,
            transcriptionStatus: 'TRANSCRIBED',
          },
        }),
      },
    ],
    { session },
  );
  await audit(req, 'CLINICAL_CREATED', record._id, session);
  return record;
}

async function access(req, { session, write = false } = {}) {
  const record = get(
    await ClinicalRecord.findOne({ _id: req.params.id, kind: 'ENCOUNTER' })
      .session(session ?? null)
      .lean(),
  );
  const doctorId = await authorizeDoctor(
    req.principal,
    record.patientProfileId,
    write ? 'WRITE_CLINICAL' : 'READ_CLINICAL',
    session ?? null,
  );
  if (write)
    await authorizeDoctor(
      req.principal,
      record.patientProfileId,
      'READ_CLINICAL',
      session,
    );
  const owner = equal(doctorId, record.doctorId);
  if ((record.status !== 'FINALIZED' || write) && !owner) throw missing();
  return { record, doctorId, owner };
}
async function referencedVitals(patient, references = [], session) {
  const output = [];
  for (const ref of references) {
    const original = get(
      await ClinicalRecord.findOne({
        _id: ref.recordId,
        patientProfileId: patient,
        kind: 'VITALS',
        status: 'FINALIZED',
      })
        .session(session ?? null)
        .lean(),
    );
    const version = ref.version
      ? get(
          await ClinicalAmendment.findOne({
            recordId: original._id,
            patientProfileId: patient,
            kind: 'VITALS',
            version: ref.version,
          })
            .session(session ?? null)
            .lean(),
        )
      : original;
    const { encounterId, ...data } = version.payload.vitals;
    void encounterId;
    output.push({
      id: original._id,
      version: ref.version,
      data,
      source: version.source,
    });
  }
  return output;
}
function toStored(value, original) {
  const { paper, ...fields } = value;
  const encounter = original.payload.encounter;
  const historical = encounter.encounterSource === 'HISTORICAL_PAPER';
  if (historical !== Boolean(paper)) throw invalid();
  if (encounter.appointmentId) {
    if (
      fields.encounteredAt &&
      +new Date(fields.encounteredAt) !== +encounter.encounteredAt
    )
      throw invalid();
    fields.encounteredAt = encounter.encounteredAt;
    fields.appointmentId = encounter.appointmentId;
  }
  return {
    payload: {
      encounter: {
        ...fields,
        encounterSource: original.payload.encounter.encounterSource,
      },
    },
    paper: paper && {
      ...paper,
      encodedAt: original.paper.encodedAt,
      encodedBy: original.paper.encodedBy,
    },
  };
}
function verifyFinal(value, now = Date.now()) {
  const encounter = value.payload.encounter;
  if (
    encounter.encounterSource !== 'HISTORICAL_PAPER' &&
    !encounter.encounteredAt
  )
    throw invalid();
  if (encounter.encounteredAt && +new Date(encounter.encounteredAt) > now)
    throw invalid();
  if (
    ![
      'concern',
      'history',
      'observations',
      'assessment',
      'followUp',
      'referrals',
      'notes',
    ].some((field) => encounter[field]?.trim())
  )
    throw invalid();
}
async function effective(record, session) {
  return record.currentRevision
    ? get(
        await ClinicalAmendment.findOne({
          recordId: record._id,
          version: record.currentRevision,
          patientProfileId: record.patientProfileId,
        })
          .session(session ?? null)
          .lean(),
      )
    : record;
}
function clinicalProjection(record) {
  const {
    encounterSource,
    encounteredAt,
    concern,
    history,
    observations,
    assessment,
    followUp,
    followUpDate,
    referrals,
    notes,
  } = record.payload.encounter;
  const paper =
    record.paper &&
    Object.fromEntries(
      [
        'originalDate',
        'originalAuthor',
        'paperReference',
        'transcriptionStatus',
        'notes',
        'encodedAt',
      ].map((field) => [field, record.paper[field]]),
    );
  return {
    encounterSource,
    encounteredAt,
    concern,
    history,
    observations,
    assessment,
    followUp,
    followUpDate,
    referrals,
    notes,
    paper,
  };
}
function publicPatient(patient) {
  return {
    id: patient._id,
    patientId: patient.patientId,
    name: [
      patient.firstName,
      patient.middleName,
      patient.lastName,
      patient.suffix,
    ]
      .filter(Boolean)
      .join(' '),
    dateOfBirth: patient.dateOfBirth,
    sex: patient.sex,
    status: patient.status ?? 'ACTIVE',
  };
}
async function details(req) {
  const { record, doctorId, owner } = await access(req);
  const revision = await effective(record);
  const [patient, doctor, vitals, grant] = await Promise.all([
    PatientProfile.findById(record.patientProfileId)
      .select(
        'patientId firstName middleName lastName suffix dateOfBirth sex status',
      )
      .lean(),
    DoctorProfile.findById(record.doctorId)
      .select('accountId archivedAt displayName')
      .lean(),
    referencedVitals(
      record.patientProfileId,
      revision.payload.encounter.vitalRefs,
    ),
    owner &&
      CareGrant.exists({
        doctorId,
        patientProfileId: record.patientProfileId,
        scopes: 'WRITE_CLINICAL',
        ...current(new Date()),
      }),
  ]);
  const link = record.payload.encounter.appointmentId;
  const appointment =
    link && owner && !doctor?.archivedAt
      ? await Appointment.findOne({
          _id: link,
          patientId: record.patientProfileId,
        })
          .select('appointmentId doctorId')
          .maxTimeMS(maxTimeMS)
          .lean()
      : undefined;
  await audit(req, 'CLINICAL_ACCESSED', record._id);
  return {
    id: record._id,
    patient: publicPatient(get(patient)),
    doctor: doctorName(doctor),
    status: record.status,
    version: record.__v,
    revision: record.currentRevision,
    createdAt: record.createdAt,
    finalizedAt: record.finalizedAt,
    abandonedAt: record.abandonedAt,
    abandonedReason: owner ? record.abandonedReason : undefined,
    canWrite: Boolean(grant),
    appointment: doctorAssigned(req.principal, doctor, appointment)
      ? appointment.appointmentId
      : undefined,
    clinical: clinicalProjection(revision),
    vitals,
  };
}

async function scopedDirectory(req, filters, stats = false) {
  const doctor = await DoctorProfile.findOne({
    accountId: req.principal.userId,
  })
    .select('_id')
    .lean();
  const {
    page = 1,
    size = 10,
    search,
    patient,
    view = 'ALL',
    from,
    to,
  } = filters;
  if (!doctor)
    return stats
      ? { drafts: 0, today: 0, month: 0, historical: 0 }
      : { rows: [], total: 0, page, size };
  const doctorId = doctor._id;
  const scoped = [
    { $match: { doctorId, scopes: 'READ_CLINICAL', ...current(new Date()) } },
    { $group: { _id: '$patientProfileId' } },
    {
      $lookup: {
        from: PatientProfile.collection.name,
        localField: '_id',
        foreignField: '_id',
        pipeline: [
          {
            $match: {
              ...activeProfile,
              ...patientSearch(search),
              ...(patient &&
                (patientIdPattern.test(patient)
                  ? { patientId: patient }
                  : { _id: uid(patient) })),
            },
          },
          {
            $project: {
              patientId: 1,
              firstName: 1,
              middleName: 1,
              lastName: 1,
              suffix: 1,
            },
          },
        ],
        as: 'patient',
      },
    },
    { $unwind: '$patient' },
    {
      $lookup: {
        from: ClinicalRecord.collection.name,
        localField: '_id',
        foreignField: 'patientProfileId',
        pipeline: [
          {
            $match: {
              kind: 'ENCOUNTER',
              $or: [
                { status: 'FINALIZED' },
                { doctorId, status: { $in: ['DRAFT', 'ABANDONED'] } },
              ],
            },
          },
          {
            $project: {
              doctorId: 1,
              status: 1,
              finalizedAt: 1,
              updatedAt: 1,
              currentRevision: 1,
              encounteredAt: '$payload.encounter.encounteredAt',
              source: '$payload.encounter.encounterSource',
              encodedBy: '$paper.encodedBy',
            },
          },
        ],
        as: 'record',
      },
    },
    { $unwind: '$record' },
  ];
  if (stats) {
    const day = manilaDate(new Date());
    const month = startOf(day.slice(0, 7) + '-01');
    const today = startOf(day);
    const [result] = await CareGrant.aggregate([
      ...scoped,
      {
        $group: {
          _id: null,
          drafts: {
            $sum: { $cond: [{ $eq: ['$record.status', 'DRAFT'] }, 1, 0] },
          },
          today: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gte: ['$record.finalizedAt', today] },
                    {
                      $lt: ['$record.finalizedAt', new Date(+today + 86400000)],
                    },
                    { $eq: ['$record.doctorId', doctorId] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          month: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gte: ['$record.finalizedAt', month] },
                    { $lte: ['$record.finalizedAt', new Date()] },
                    { $eq: ['$record.doctorId', doctorId] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          historical: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$record.encodedBy', doctorId] },
                    { $eq: ['$record.status', 'FINALIZED'] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]).option({ maxTimeMS });
    return result
      ? {
          drafts: result.drafts,
          today: result.today,
          month: result.month,
          historical: result.historical,
        }
      : { drafts: 0, today: 0, month: 0, historical: 0 };
  }
  // An amendment can correct the effective encounter date without replacing the original.
  scoped.push(
    {
      $lookup: {
        from: ClinicalAmendment.collection.name,
        localField: 'record._id',
        foreignField: 'recordId',
        let: { version: '$record.currentRevision' },
        pipeline: [
          { $match: { $expr: { $eq: ['$version', '$$version'] } } },
          { $project: { encounteredAt: '$payload.encounter.encounteredAt' } },
        ],
        as: 'effective',
      },
    },
    {
      $set: {
        'record.encounteredAt': {
          $ifNull: [
            { $first: '$effective.encounteredAt' },
            '$record.encounteredAt',
          ],
        },
      },
    },
    { $unset: 'effective' },
  );
  const match = {
    ...(view === 'HISTORICAL'
      ? { 'record.source': 'HISTORICAL_PAPER' }
      : view !== 'ALL' && { 'record.status': view }),
    ...((from || to) && {
      'record.encounteredAt': {
        ...(from && { $gte: startOf(from) }),
        ...(to && { $lt: new Date(+startOf(to) + 86400000) }),
      },
    }),
  };
  const [result] = await CareGrant.aggregate([
    ...scoped,
    { $match: match },
    {
      $facet: {
        count: [{ $count: 'value' }],
        rows: [
          {
            $sort: {
              'record.encounteredAt': -1,
              'record.updatedAt': -1,
              'record._id': 1,
            },
          },
          { $skip: (page - 1) * size },
          { $limit: size },
        ],
      },
    },
  ]).option({ maxTimeMS });
  const doctors = await DoctorProfile.find({
    _id: { $in: result.rows.map((row) => row.record.doctorId) },
  })
    .select('displayName')
    .lean();
  const names = new Map(
    doctors.map((row) => [String(row._id), row.displayName]),
  );
  return {
    rows: result.rows.map(({ patient, record }) => ({
      id: record._id,
      patient: publicPatient(patient),
      doctor: names.get(String(record.doctorId)),
      status: record.status,
      source: record.source,
      encounteredAt: record.encounteredAt,
      revision: record.currentRevision,
      owner: equal(record.doctorId, doctorId),
    })),
    total: result.count[0]?.value ?? 0,
    page,
    size,
  };
}

const summaryDraft = z.strictObject({
  sourceVersion: recordVersion,
  version: recordVersion.optional(),
  title: text(160).optional(),
  summary: text(5000),
  followUp: text(2000).optional(),
  followUpDate: birthDate.optional(),
  history: z
    .strictObject({
      allergies: text(1500).optional(),
      conditions: text(1500).optional(),
      medications: text(1500).optional(),
    })
    .optional(),
  vitalRefs: refs.optional(),
  audience: z.enum(['PATIENT', 'PATIENT_AND_GUARDIAN']).default('PATIENT'),
});
const transition = confirmed.extend({ summaryId: objectId });
const safeVitals = ({ id, version, data }) => ({
  recordId: id,
  version,
  measuredAt: data.measuredAt,
  ...Object.fromEntries(
    [
      'bloodPressure',
      'temperature',
      'pulse',
      'respiration',
      'oxygenSaturation',
      'height',
      'weight',
    ]
      .filter((key) => data[key] !== undefined)
      .map((key) => [key, data[key]]),
  ),
});
function verifySelectedVitals(selected, encounter) {
  const allowed = new Set(
    (encounter.vitalRefs ?? []).map(
      ({ recordId, version }) => String(recordId) + ':' + version,
    ),
  );
  if (
    selected.some(
      ({ recordId, version }) => !allowed.has(String(recordId) + ':' + version),
    )
  )
    throw invalid();
}

export function mountConsultations(
  router,
  { authenticated, env, clock = Date.now },
) {
  const pilot =
    env.STAFF_MFA_ENABLED === 'true' && staffWorkflowEnvironment(env);
  const guard = [
    ...authenticated,
    requireRecordPermission('patient:clinical'),
    (_req, res, next) =>
      pilot
        ? next()
        : sendError(
            res,
            403,
            pilot ? 'ACCESS_DENIED' : 'CARE_PILOT_UNAVAILABLE',
            'Consultation access unavailable.',
          ),
  ];
  const handle = (work) => async (req, res) => {
    try {
      await work(req, res);
    } catch (failure) {
      const error =
        failure.message === 'Patient record access denied'
          ? missing()
          : failure;
      if (error instanceof ConsultationError) {
        if (error.status === 404)
          await patientAudit('ACCESS_DENIED', 'CLINICAL_RECORD', undefined, {
            actorAccountId: req.principal.userId,
            actorRole: req.principal.role,
            requestId: req.requestId,
            outcome: 'DENIED',
            reasonCode: 'RESOURCE_SCOPE',
          });
        return sendError(
          res,
          error.status,
          error.code,
          'Consultation operation unavailable.',
        );
      }
      if (error.name === 'VersionError' || error.code === 11000)
        return sendError(
          res,
          409,
          'CLINICAL_CONFLICT',
          'The consultation changed.',
        );
      if (
        [
          'ValidationError',
          'StrictModeError',
          'CastError',
          'ZodError',
        ].includes(error.name)
      )
        return sendError(
          res,
          400,
          'CONSULTATION_INVALID',
          'Check consultation details.',
        );
      throw error;
    }
  };
  const body = (schema) => validateRequest('body', schema);
  const route = (method, path, schema, work) => {
    router[method](
      base + path,
      ...guard,
      validateRequest('params', idParam),
      validateRequest('query', empty),
      body(schema),
      handle(work),
    );
  };
  router.get(
    base,
    ...guard,
    validateRequest('query', z.strictObject(paging)),
    handle(async (req, res) =>
      ok(res, await scopedDirectory(req, res.locals.validated.query)),
    ),
  );
  router.get(
    base + '/statistics',
    ...guard,
    validateRequest('query', empty),
    handle(async (req, res) => ok(res, await scopedDirectory(req, {}, true))),
  );
  router.post(
    base + '/search',
    ...guard,
    validateRequest('query', empty),
    body(filters),
    handle(async (req, res) =>
      ok(res, await scopedDirectory(req, res.locals.validated.body)),
    ),
  );
  router.get(
    base + '/:id',
    ...guard,
    validateRequest('params', idParam),
    validateRequest('query', empty),
    handle(async (req, res) => ok(res, await details(req))),
  );
  router.post(
    base,
    ...guard,
    validateRequest('query', empty),
    body(
      z.strictObject({
        patient: z.union([objectId, z.string().regex(patientIdPattern)]),
        source,
        entryKey: z.uuid(),
      }),
    ),
    handle(async (req, res) => {
      const input = res.locals.validated.body;
      const result = await mongoose.connection.transaction(async (session) => {
        const patient = get(
          await PatientProfile.findOne({
            ...key(input.patient),
            ...activeProfile,
          })
            .select('_id')
            .session(session)
            .lean(),
        );
        const doctorId = await authorizeDoctor(
          req.principal,
          patient._id,
          'WRITE_CLINICAL',
          session,
        );
        await authorizeDoctor(
          req.principal,
          patient._id,
          'READ_CLINICAL',
          session,
        );
        const filter = {
          patientProfileId: patient._id,
          doctorId,
          entryKey: input.entryKey,
        };
        const existing = await ClinicalRecord.findOne(filter)
          .select('kind payload.encounter.encounterSource')
          .session(session);
        if (existing) {
          if (
            existing.kind !== 'ENCOUNTER' ||
            existing.payload.encounter.encounterSource !== input.source
          )
            throw conflict();
          return { id: existing.id };
        }
        const record = await createEncounterDraft(
          req,
          {
            ...filter,
            encounterSource: input.source,
          },
          session,
        );
        return { id: record.id };
      });
      return ok(res, result);
    }),
  );
  route(
    'patch',
    '/:id/draft',
    versions.extend({ clinical: content }),
    async (req, res) => {
      const { version, clinical } = res.locals.validated.body;
      const result = await mongoose.connection.transaction(async (session) => {
        const { record } = await access(req, {
          session,
          write: true,
        });
        if (record.status !== 'DRAFT' || record.__v !== version)
          throw conflict();
        const stored = toStored(clinical, record);
        await referencedVitals(
          record.patientProfileId,
          clinical.vitalRefs,
          session,
        );
        const update = await ClinicalRecord.updateOne(
          { _id: record._id, status: 'DRAFT', __v: version },
          { $set: stored, $inc: { __v: 1 } },
          { session, runValidators: true },
        );
        if (!update.modifiedCount) throw conflict();
        await audit(req, 'CLINICAL_UPDATED', record._id, session);
        return { version: version + 1 };
      });
      return ok(res, result);
    },
  );
  for (const action of ['finalize', 'abandon']) {
    route(
      'post',
      '/:id/' + action,
      action === 'finalize'
        ? confirmed
        : confirmed.extend({ reason: text(500) }),
      async (req, res) => {
        const input = res.locals.validated.body;
        const result = await mongoose.connection.transaction(
          async (session) => {
            const { record } = await access(req, {
              session,
              write: true,
            });
            if (record.status !== 'DRAFT' || record.__v !== input.version)
              throw conflict();
            const finalize = action === 'finalize';
            if (!finalize && record.payload.encounter.appointmentId)
              throw conflict();
            if (finalize) {
              verifyFinal(record, clock());
              await referencedVitals(
                record.patientProfileId,
                record.payload.encounter.vitalRefs,
                session,
              );
            }
            const update = await ClinicalRecord.updateOne(
              { _id: record._id, status: 'DRAFT', __v: input.version },
              {
                $set: finalize
                  ? {
                      status: 'FINALIZED',
                      finalizedAt: new Date(),
                      finalizedBy: record.doctorId,
                    }
                  : {
                      status: 'ABANDONED',
                      abandonedAt: new Date(),
                      abandonedReason: input.reason,
                    },
                $inc: { __v: 1 },
              },
              { session, runValidators: true },
            );
            if (!update.modifiedCount) throw conflict();
            await audit(
              req,
              finalize ? 'CLINICAL_FINALIZED' : 'CONSULTATION_ABANDONED',
              record._id,
              session,
            );
            if (finalize && record.paper)
              await audit(req, 'HISTORY_ENCODED', record._id, session);
            return {
              id: record._id,
              status: finalize ? 'FINALIZED' : 'ABANDONED',
            };
          },
        );
        return ok(res, result);
      },
    );
  }
  router.get(
    base + '/:id/amendments',
    ...guard,
    validateRequest('params', idParam),
    validateRequest('query', z.strictObject(paging)),
    handle(async (req, res) => {
      const { record } = await access(req);
      if (record.status !== 'FINALIZED') throw missing();
      const { page, size } = res.locals.validated.query;
      const amendments = await ClinicalAmendment.find({
        recordId: record._id,
        patientProfileId: record.patientProfileId,
      })
        .sort({ version: -1 })
        .skip((page - 1) * size)
        .limit(size + 1)
        .maxTimeMS(maxTimeMS)
        .lean();
      const project = async (row) => ({
        version: row.version ?? 0,
        at: row.createdAt,
        reason: row.reason,
        doctor: doctorName(
          await DoctorProfile.findById(row.doctorId)
            .select('displayName')
            .lean(),
        ),
        clinical: clinicalProjection(row),
        vitals: await referencedVitals(
          record.patientProfileId,
          row.payload.encounter.vitalRefs,
        ),
      });
      await audit(req, 'CLINICAL_ACCESSED', record._id);
      return ok(res, {
        original: await project(record),
        versions: await Promise.all(amendments.slice(0, size).map(project)),
        hasNext: amendments.length > size,
        effective: record.currentRevision,
      });
    }),
  );
  route(
    'post',
    '/:id/amendments',
    confirmed.extend({ reason: text(500), clinical: content }),
    async (req, res) => {
      const input = res.locals.validated.body;
      const result = await mongoose.connection.transaction(async (session) => {
        const { record, doctorId } = await access(req, {
          session,
          write: true,
        });
        if (
          record.status !== 'FINALIZED' ||
          record.currentRevision !== input.version
        )
          throw conflict();
        const stored = toStored(input.clinical, record);
        verifyFinal(stored, clock());
        await referencedVitals(
          record.patientProfileId,
          input.clinical.vitalRefs,
          session,
        );
        const version = input.version + 1;
        await ClinicalAmendment.create(
          [
            {
              ...stored,
              recordId: record._id,
              patientProfileId: record.patientProfileId,
              kind: 'ENCOUNTER',
              source: record.source,
              doctorId,
              version,
              reason: input.reason,
            },
          ],
          { session },
        );
        const update = await ClinicalRecord.updateOne(
          {
            _id: record._id,
            status: 'FINALIZED',
            currentRevision: input.version,
          },
          { $inc: { currentRevision: 1 } },
          { session },
        );
        if (!update.modifiedCount) throw conflict();
        await audit(req, 'CLINICAL_AMENDED', record._id, session);
        return { version };
      });
      return ok(res, result);
    },
  );
  router.get(
    base + '/:id/summaries',
    ...guard,
    validateRequest('params', idParam),
    validateRequest('query', z.strictObject(paging)),
    handle(async (req, res) => {
      const { record, doctorId, owner } = await access(req);
      if (!owner || record.status !== 'FINALIZED') throw missing();
      const { page, size } = res.locals.validated.query;
      const drafts = await PatientSummary.find({
        encounterId: record._id,
        doctorId,
        status: 'DRAFT',
      })
        .select(
          'title summary followUp followUpDate history vitalRefs audience sourceVersion updatedAt __v',
        )
        .sort({ sourceVersion: -1, _id: 1 })
        .skip((page - 1) * size)
        .limit(size + 1)
        .maxTimeMS(maxTimeMS)
        .lean();
      const releaseHistory = await PatientSummary.find({
        encounterId: record._id,
        patientProfileId: record.patientProfileId,
        doctorId,
        status: { $in: ['RELEASED', 'WITHDRAWN'] },
      })
        .select(
          'title summary status followUp followUpDate history releasedVitals audience sourceVersion releaseVersion releasedAt withdrawnAt withdrawReason __v',
        )
        .sort({ releasedAt: -1, _id: -1 })
        .skip((page - 1) * size)
        .limit(size + 1)
        .maxTimeMS(maxTimeMS)
        .lean();
      const canRelease = Boolean(
        await CareGrant.exists({
          doctorId,
          patientProfileId: record.patientProfileId,
          scopes: 'RELEASE_SUMMARY',
          ...current(new Date()),
        }),
      );
      await audit(req, 'CLINICAL_ACCESSED', record._id);
      return ok(res, {
        drafts: drafts.slice(0, size).map(({ _id, __v, ...row }) => ({
          ...row,
          id: _id,
          version: __v,
          stale: row.sourceVersion !== record.currentRevision,
        })),
        releases: releaseHistory.slice(0, size).map(({ _id, __v, ...row }) => ({
          ...row,
          id: _id,
          version: __v,
          stale: row.sourceVersion !== record.currentRevision,
        })),
        hasNext: drafts.length > size || releaseHistory.length > size,
        canRelease,
      });
    }),
  );
  route('post', '/:id/summaries', summaryDraft, async (req, res) => {
    const input = res.locals.validated.body;
    const result = await mongoose.connection.transaction(async (session) => {
      const { record, doctorId } = await access(req, {
        session,
        write: true,
      });
      if (
        record.status !== 'FINALIZED' ||
        record.currentRevision !== input.sourceVersion
      )
        throw conflict();
      const filter = {
        encounterId: record._id,
        doctorId,
        sourceVersion: input.sourceVersion,
        status: 'DRAFT',
      };
      const existing = await PatientSummary.findOne(filter).session(session);
      if (
        existing ? existing.__v !== input.version : input.version !== undefined
      )
        throw conflict();
      const draft =
        existing ??
        new PatientSummary({
          ...filter,
          patientProfileId: record.patientProfileId,
        });
      const revision = await effective(record, session);
      verifySelectedVitals(input.vitalRefs ?? [], revision.payload.encounter);
      for (const field of [
        'title',
        'summary',
        'followUp',
        'followUpDate',
        'history',
        'vitalRefs',
        'audience',
      ])
        draft.set(field, input[field]);
      if (existing) draft.increment();
      await draft.save({ session });
      await patientAudit('SUMMARY_DRAFT_SAVED', 'SUMMARY', draft._id, {
        actorAccountId: req.principal.userId,
        actorRole: req.principal.role,
        requestId: req.requestId,
        session,
      });
      return { version: draft.__v };
    });
    return ok(res, result);
  });
  for (const action of ['release', 'withdraw']) {
    route(
      'post',
      '/:id/summaries/' + action,
      action === 'withdraw' ? transition.extend({ reason }) : transition,
      async (req, res) => {
        const input = res.locals.validated.body;
        const result = await mongoose.connection.transaction(
          async (session) => {
            const { record, doctorId } = await access(req, {
              session,
              write: true,
            });
            if (record.status !== 'FINALIZED') throw conflict();
            await authorizeDoctor(
              req.principal,
              record.patientProfileId,
              'RELEASE_SUMMARY',
              session,
            );
            const row = get(
              await PatientSummary.findOne({
                _id: input.summaryId,
                encounterId: record._id,
                patientProfileId: record.patientProfileId,
                doctorId,
              }).session(session),
            );
            const isRelease = action === 'release';
            if (
              row.__v !== input.version ||
              row.status !== (isRelease ? 'DRAFT' : 'RELEASED')
            )
              throw conflict();
            const now = new Date();
            let prior;
            if (isRelease) {
              if (row.sourceVersion !== record.currentRevision)
                throw conflict();
              const revision = await effective(record, session);
              verifySelectedVitals(
                row.vitalRefs ?? [],
                revision.payload.encounter,
              );
              const snapshots = await referencedVitals(
                record.patientProfileId,
                row.vitalRefs,
                session,
              );
              prior = await PatientSummary.findOne({
                encounterId: record._id,
                patientProfileId: record.patientProfileId,
                status: { $in: ['RELEASED', 'WITHDRAWN'] },
              })
                .sort({ releaseVersion: -1, releasedAt: -1, _id: -1 })
                .session(session);
              const live = await PatientSummary.findOne({
                encounterId: record._id,
                patientProfileId: record.patientProfileId,
                status: 'RELEASED',
              }).session(session);
              if (live) {
                live.status = 'WITHDRAWN';
                live.withdrawnAt = now;
                live.withdrawnBy = doctorId;
                live.withdrawReason = 'CLINICAL_CORRECTION';
                await live.save({ session });
                await patientAudit('SUMMARY_WITHDRAWN', 'SUMMARY', live._id, {
                  actorAccountId: req.principal.userId,
                  actorRole: req.principal.role,
                  requestId: req.requestId,
                  session,
                  actionReason: 'CLINICAL_CORRECTION',
                });
              }
              const clinician = await DoctorProfile.findById(doctorId)
                .select('displayName')
                .session(session)
                .lean();
              row.status = 'RELEASED';
              row.releasedAt = now;
              row.releasedBy = doctorId;
              row.doctorName = clinician?.displayName;
              row.releaseVersion = prior ? (prior.releaseVersion ?? 1) + 1 : 1;
              row.previousSummaryId = prior?._id;
              row.encounterDate = revision.payload.encounter.encounteredAt;
              row.releasedVitals = snapshots.map(safeVitals);
            } else {
              row.status = 'WITHDRAWN';
              row.withdrawnAt = now;
              row.withdrawnBy = doctorId;
              row.withdrawReason = input.reason;
            }
            await row.save({ session });
            await patientAudit(
              isRelease
                ? prior
                  ? 'SUMMARY_REVISED'
                  : 'SUMMARY_RELEASED'
                : 'SUMMARY_WITHDRAWN',
              'SUMMARY',
              row._id,
              {
                actorAccountId: req.principal.userId,
                actorRole: req.principal.role,
                requestId: req.requestId,
                session,
                actionReason: input.reason,
              },
            );
            return { id: row._id, status: row.status, version: row.__v };
          },
        );
        return ok(res, result);
      },
    );
  }
}
