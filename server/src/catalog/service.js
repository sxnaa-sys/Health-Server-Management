import { activeCatalog as active, doctorEligible } from './eligibility.js';
import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuditLog, DoctorProfile, User } from '../auth/models.js';
import { permits } from '../auth/guardian/permissions.js';
import { objectId } from '../auth/validation.js';
import { reason } from '../patients/fields.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from './models.js';
import {
  biography,
  canVerify,
  classification,
  classificationUpdate,
  code,
  formatCatalogId,
  operationalStates,
  professional,
  serviceInput,
  verification,
} from './validation.js';

const config = new Map([
  ['SPECIALTY', Specialty],
  ['SERVICE_CATEGORY', ServiceCategory],
  ['HEALTHCARE_SERVICE', HealthcareService],
  ['DOCTOR_PROFILE', DoctorProfile],
  ['DOCTOR_SERVICE', DoctorService],
]);
const professionalTypes = new Set([
  'SPECIALTY',
  'SERVICE_CATEGORY',
  'HEALTHCARE_SERVICE',
]);
const profileActive = { archivedAt: { $exists: false } };
const confidential = '+licenseNumber +verificationNotes';

class CatalogError extends Error {
  constructor(code) {
    super('Catalog operation unavailable.');
    this.code = code;
  }
}
const fail = (code = 'CATALOG_UNAVAILABLE') => {
  throw new CatalogError(code);
};
const get = (row) => row || fail();
const id = (value) => objectId.parse(value);
const same = (a, b) => String(a) === String(b);
const modelFor = (type) => config.get(type) ?? fail('INVALID_INPUT');

async function safe(work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof CatalogError) throw error;
    if (error.code === 11000) fail('CONFLICT');
    if (
      ['ZodError', 'CastError', 'ValidationError', 'StrictModeError'].includes(
        error.name,
      )
    )
      fail('INVALID_INPUT');
    fail('CATALOG_UNAVAILABLE');
  }
}

export function catalogDenial(ctx, type) {
  return audit(ctx, undefined, 'ACCESS_DENIED', type);
}

function audit(ctx, session, event, type, target, actionReason) {
  return AuditLog.create(
    [
      {
        eventType: 'CATALOG_' + event,
        actorAccountId: ctx.principal.userId,
        metadata: { role: ctx.principal.role },
        requestId: ctx.requestId,
        resourceType: type,
        targetReference: target,
        actionReason,
        outcome: event === 'ACCESS_DENIED' ? 'DENIED' : 'SUCCESS',
        ...(event === 'ACCESS_DENIED' && { reasonCode: 'ROLE' }),
        occurredAt: new Date(),
      },
    ],
    { session },
  );
}

// Context is supplied by server authentication. Never pass a request body as context.
async function authorized(ctx, session, type, own = false) {
  const principal = ctx?.principal;
  if (
    !principal ||
    !objectId.safeParse(principal.userId).success ||
    !z.uuid().safeParse(ctx.requestId).success
  )
    fail('ACCESS_DENIED');
  const permitted =
    (permits(principal, 'catalog:manage') ||
      (own && permits(principal, 'doctor:own-profile'))) &&
    principal.mfaVerified === true;
  if (
    permitted &&
    (await User.exists({
      _id: principal.userId,
      role: principal.role,
      status: 'ACTIVE',
      mfaEnabled: true,
    }).session(session))
  )
    return;
  // Record authenticated denials outside the abandoned mutation transaction.
  if (['ADMIN', 'DOCTOR', 'PATIENT'].includes(principal.role))
    await audit(ctx, undefined, 'ACCESS_DENIED', type);
  fail('ACCESS_DENIED');
}

const transaction = (work) => safe(() => mongoose.connection.transaction(work));
const lock = (model, filter, session) =>
  model.findOneAndUpdate(
    filter,
    { $inc: { __v: 1 } },
    { session, returnDocument: 'after', timestamps: false },
  );

function checkVersion(ctx, row, locked = false) {
  if (ctx.expectedVersion === undefined) return;
  const version = row ? (row.__v ?? 0) - Number(locked) : null;
  if (ctx.expectedVersion !== version) fail('CONFLICT');
}

export async function allocateCatalogId(prefix, session) {
  const counter = await mongoose.connection.db
    .collection('catalog_counters')
    .findOneAndUpdate(
      { _id: prefix },
      { $inc: { sequence: 1 } },
      { upsert: true, returnDocument: 'after', session },
    );
  return formatCatalogId(prefix, counter.sequence);
}

const profileFields = [
  'doctorId',
  'displayName',
  'professionalTitle',
  'primarySpecialtyId',
  'additionalSpecialtyIds',
  'biography',
  'operationalStatus',
  'verificationStatus',
  'published',
  'archivedAt',
];
const restrictedFields = [
  'accountId',
  'licenseNumber',
  'verificationNotes',
  'verifiedBy',
  'verifiedAt',
  'createdAt',
  'updatedAt',
  'archivedBy',
  'archiveReason',
];
const catalogFields = {
  SPECIALTY: ['code', 'name', 'description', 'status'],
  SERVICE_CATEGORY: ['code', 'name', 'description', 'status'],
  HEALTHCARE_SERVICE: [
    'serviceId',
    'categoryId',
    'name',
    'description',
    'preparation',
    'durationMinutes',
    'status',
    'published',
  ],
  DOCTOR_SERVICE: [
    'doctorId',
    'serviceId',
    'status',
    'assignedBy',
    'deactivatedAt',
    'deactivatedBy',
  ],
};
function project(row, fields) {
  return Object.fromEntries(
    fields
      .filter((field) => row[field] !== undefined)
      .map((field) => [field, row[field]]),
  );
}
export function internalProfile(row, admin) {
  return {
    id: row._id,
    ...project(
      row,
      admin ? [...profileFields, ...restrictedFields] : profileFields,
    ),
  };
}
function internalRow(type, row) {
  return {
    id: row._id,
    ...project(row, [
      ...catalogFields[type],
      'archivedAt',
      'archivedBy',
      'archiveReason',
      'createdAt',
      'updatedAt',
    ]),
  };
}

async function checkSpecialties(input, session, previous = []) {
  const all = [input.primarySpecialtyId, ...input.additionalSpecialtyIds];
  for (const specialty of all
    .map((value) => String(value).toLowerCase())
    .sort()) {
    if (!previous.some((value) => same(value, specialty)))
      get(await lock(Specialty, { _id: specialty, ...active }, session));
  }
}
const completeProfile = (profile) =>
  Boolean(
    profile?.doctorId &&
    profile.displayName &&
    profile.professionalTitle &&
    profile.primarySpecialtyId &&
    profile.licenseNumber,
  );

export const createProfessionalProfile = (ctx, accountId, input) =>
  saveProfessionalProfile(ctx, accountId, input, false);

export const updateProfessionalProfile = (ctx, accountId, input) =>
  saveProfessionalProfile(ctx, accountId, input, true);

function saveProfessionalProfile(ctx, accountId, input, update) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_PROFILE');
    get(
      await User.exists({ _id: id(accountId), role: 'DOCTOR' }).session(
        session,
      ),
    );
    const existing = await DoctorProfile.findOne({ accountId })
      .select(confidential)
      .session(session);
    checkVersion(ctx, existing);
    const data = professional.parse(
      ctx.expectedVersion !== undefined && input.licenseNumber === undefined
        ? { ...input, licenseNumber: existing?.licenseNumber }
        : input,
    );
    if (existing?.archivedAt || Boolean(existing?.doctorId) !== update)
      fail('CONFLICT');
    const primaryUnchanged = same(
      existing?.primarySpecialtyId,
      data.primarySpecialtyId,
    );
    const previous = [
      ...(existing?.additionalSpecialtyIds ?? []).filter(
        (value) => !same(value, data.primarySpecialtyId),
      ),
      ...(primaryUnchanged ? [existing.primarySpecialtyId] : []),
    ];
    await checkSpecialties(data, session, previous);
    const reset = existing?.licenseNumber !== data.licenseNumber;
    if (
      ctx.confirmLicenseChange === false &&
      reset &&
      existing?.verificationStatus === 'VERIFIED'
    )
      fail('INVALID_INPUT');
    const changedSpecialties =
      !existing ||
      !same(existing.primarySpecialtyId, data.primarySpecialtyId) ||
      String(existing.additionalSpecialtyIds ?? []) !==
        String(data.additionalSpecialtyIds);
    const fields = {
      ...data,
      published: false,
      ...(reset && {
        verificationStatus: 'UNVERIFIED',
        verificationNotes: null,
        verifiedBy: null,
        verifiedAt: null,
      }),
    };
    let row;
    if (existing) {
      const patch = existing.doctorId
        ? fields
        : {
            ...fields,
            doctorId: await allocateCatalogId('MH-D', session),
            operationalStatus: 'INACTIVE',
          };
      row = get(
        await DoctorProfile.findOneAndUpdate(
          {
            _id: existing._id,
            ...profileActive,
            __v: existing.__v ?? { $exists: false },
          },
          { $set: patch, $inc: { __v: 1 } },
          {
            session,
            returnDocument: 'after',
            runValidators: true,
            overwriteImmutable: !existing.doctorId,
          },
        ).select(confidential),
      );
    } else {
      [row] = await DoctorProfile.create(
        [
          {
            ...fields,
            accountId,
            doctorId: await allocateCatalogId('MH-D', session),
            operationalStatus: 'INACTIVE',
          },
        ],
        { session },
      );
    }
    await audit(
      ctx,
      session,
      existing ? 'UPDATED' : 'CREATED',
      'DOCTOR_PROFILE',
      row._id,
    );
    if (changedSpecialties)
      await audit(
        ctx,
        session,
        'SPECIALTIES_CHANGED',
        'DOCTOR_PROFILE',
        row._id,
      );
    if (reset && existing)
      await audit(ctx, session, 'LICENSE_RESET', 'DOCTOR_PROFILE', row._id);
    return internalProfile(row, true);
  });
}

export function getProfessionalProfile(ctx, profileId) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_PROFILE', true);
    const admin = ctx.principal.role === 'ADMIN';
    return internalProfile(
      get(
        await DoctorProfile.findOne({
          _id: id(profileId),
          ...(!admin && { accountId: ctx.principal.userId, ...profileActive }),
        })
          .select(admin ? confidential : '')
          .session(session),
      ),
      admin,
    );
  });
}

export function updateBiography(ctx, profileId, input) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_PROFILE', true);
    const admin = ctx.principal.role === 'ADMIN';
    const row = get(
      await lock(
        DoctorProfile,
        {
          _id: id(profileId),
          ...profileActive,
          ...(!admin && { accountId: ctx.principal.userId }),
        },
        session,
      ).select('+licenseNumber'),
    );
    checkVersion(ctx, row, true);
    if (!admin && !completeProfile(row)) fail('PROFILE_INCOMPLETE');
    row.set({ ...biography.parse(input), published: false });
    await row.save({ session });
    await audit(ctx, session, 'UPDATED', 'DOCTOR_PROFILE', row._id);
    return internalProfile(row, admin);
  });
}

export function reviewLicense(ctx, profileId, input) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_PROFILE');
    const data = verification.parse(input);
    const row = get(
      await lock(DoctorProfile, { _id: id(profileId) }, session).select(
        confidential,
      ),
    );
    checkVersion(ctx, row, true);
    if (row.archivedAt) fail('CONFLICT');
    if (
      !completeProfile(row) ||
      !canVerify(row.verificationStatus, data.status)
    )
      fail('CONFLICT');
    row.set({
      verificationStatus: data.status,
      verificationNotes: data.notes,
      published: false,
      verifiedBy: ctx.principal.userId,
      verifiedAt: new Date(),
    });
    await row.save({ session });
    await audit(
      ctx,
      session,
      'LICENSE_' + data.status,
      'DOCTOR_PROFILE',
      row._id,
      ctx.actionReason,
    );
    return internalProfile(row, true);
  });
}

export function setOperationalStatus(ctx, profileId, status) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_PROFILE');
    const row = get(await lock(DoctorProfile, { _id: id(profileId) }, session));
    checkVersion(ctx, row, true);
    if (row.archivedAt) fail('CONFLICT');
    row.operationalStatus = z.enum(operationalStates).parse(status);
    if (row.operationalStatus !== 'ACTIVE') row.published = false;
    await row.save({ session });
    await audit(
      ctx,
      session,
      'OPERATIONAL_STATUS_CHANGED',
      'DOCTOR_PROFILE',
      row._id,
    );
    return internalProfile(row, true);
  });
}

async function categoryEligible(categoryId, session, write = false) {
  const filter = { _id: categoryId, ...active };
  return write
    ? lock(ServiceCategory, filter, session)
    : ServiceCategory.exists(filter).session(session);
}

export function saveCatalogEntry(ctx, type, input, entryId) {
  return transaction(async (session) => {
    if (!professionalTypes.has(type)) fail('INVALID_INPUT');
    await authorized(ctx, session, type);
    const model = modelFor(type);
    const service = type === 'HEALTHCARE_SERVICE';
    const schema = service
      ? serviceInput
      : entryId
        ? classificationUpdate
        : classification.extend({ code });
    const data = schema.parse(input);
    if (service) {
      if (!(await categoryEligible(data.categoryId, session, true)))
        fail(
          ctx.serviceContentOnly
            ? 'CATEGORY_UNAVAILABLE'
            : 'CATALOG_UNAVAILABLE',
        );
      data.published = false;
    }
    let row;
    if (entryId) {
      row = get(await lock(model, { _id: id(entryId) }, session));
      checkVersion(ctx, row, true);
      if (row.archivedAt) fail('CONFLICT');
      if (type === 'SERVICE_CATEGORY' && data.status !== 'ACTIVE')
        await requireNoActiveServices(
          row._id,
          session,
          ctx.expectedVersion !== undefined,
        );
      if (service && ctx.serviceContentOnly) delete data.status;
      row.set(data);
      if (type === 'SPECIALTY' || type === 'SERVICE_CATEGORY')
        row.contentVersion = (row.contentVersion ?? 0) + 1;
      await row.save({ session });
    } else {
      [row] = await model.create(
        [
          {
            ...data,
            ...(service && {
              serviceId: await allocateCatalogId('MH-S', session),
            }),
          },
        ],
        { session },
      );
    }
    await audit(ctx, session, entryId ? 'UPDATED' : 'CREATED', type, row._id);
    return internalRow(type, row);
  });
}

export function getCatalogEntry(ctx, type, entryId) {
  return transaction(async (session) => {
    if (type === 'DOCTOR_PROFILE') fail('INVALID_INPUT');
    const model = modelFor(type);
    await authorized(ctx, session, type);
    return internalRow(
      type,
      get(await model.findById(id(entryId)).session(session)),
    );
  });
}

async function eligibleDoctor(profile, session, write = false) {
  if (!(await doctorEligible(profile, session))) return false;
  return (
    !write ||
    Boolean(
      await lock(
        Specialty,
        {
          _id: profile.primarySpecialtyId,
          ...active,
        },
        session,
      ),
    )
  );
}

export function changeServiceStatus(ctx, serviceId, status, actionReason) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'HEALTHCARE_SERVICE');
    z.enum(['ACTIVE', 'INACTIVE']).parse(status);
    reason.parse(actionReason);
    const service = get(
      await lock(HealthcareService, { _id: id(serviceId) }, session),
    );
    checkVersion(ctx, service, true);
    if (service.archivedAt || service.status === status) fail('CONFLICT');
    if (
      status === 'ACTIVE' &&
      !(await categoryEligible(service.categoryId, session, true))
    )
      fail('CATEGORY_UNAVAILABLE');
    service.set({ status, published: false });
    await service.save({ session });
    await audit(
      ctx,
      session,
      status === 'ACTIVE' ? 'ACTIVATED' : 'DEACTIVATED',
      'HEALTHCARE_SERVICE',
      service._id,
      actionReason,
    );
    return internalRow('HEALTHCARE_SERVICE', service);
  });
}

export function assignDoctorService(
  ctx,
  doctorId,
  serviceId,
  { priorId, priorVersion, actionReason } = {},
) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_SERVICE');
    const profile = get(
      await lock(
        DoctorProfile,
        { _id: id(doctorId), ...profileActive },
        session,
      ).select(confidential),
    );
    if (!(await eligibleDoctor(profile, session, true)))
      fail(
        ctx.expectedVersion === undefined
          ? 'CATALOG_UNAVAILABLE'
          : 'DOCTOR_INELIGIBLE',
      );
    const service = get(
      await lock(HealthcareService, { _id: id(serviceId), ...active }, session),
    );
    checkVersion(ctx, service, true);
    if (!(await categoryEligible(service.categoryId, session, true)))
      fail('CATEGORY_UNAVAILABLE');
    if (actionReason !== undefined) reason.parse(actionReason);
    if (priorId) {
      const prior = get(
        await lock(
          DoctorService,
          {
            _id: id(priorId),
            doctorId,
            serviceId,
            status: 'INACTIVE',
          },
          session,
        ),
      );
      if ((prior.__v ?? 1) - 1 !== priorVersion) fail('CONFLICT');
    }
    const [row] = await DoctorService.create(
      [
        {
          doctorId,
          serviceId,
          status: 'ACTIVE',
          assignedBy: ctx.principal.userId,
        },
      ],
      { session },
    );
    await audit(
      ctx,
      session,
      priorId ? 'REASSIGNED' : 'CREATED',
      'DOCTOR_SERVICE',
      row._id,
      actionReason,
    );
    return internalRow('DOCTOR_SERVICE', row);
  });
}

export async function serviceStaffingEligible(serviceId, session) {
  const service = await HealthcareService.findOne({
    _id: id(serviceId),
    ...active,
  })
    .select('categoryId')
    .session(session);
  return Boolean(
    service && (await categoryEligible(service.categoryId, session)),
  );
}

export async function eligibleServiceAssignments(
  doctorIds,
  serviceId,
  session,
) {
  if (!(await serviceStaffingEligible(serviceId, session))) return [];
  return DoctorService.distinct('doctorId', {
    doctorId: { $in: doctorIds },
    serviceId,
    ...active,
  }).session(session);
}

export function isServiceDeliveryEligible(doctorId, serviceId) {
  return transaction(async (session) => {
    const profile = await DoctorProfile.findById(id(doctorId))
      .select('_id')
      .session(session);
    if (!(await eligibleDoctor(profile, session))) return false;
    return Boolean(
      (await eligibleServiceAssignments([profile._id], serviceId, session))
        .length,
    );
  });
}

async function requireNoActiveServices(categoryId, session, managed) {
  if (
    await HealthcareService.exists({ categoryId, ...active }).session(session)
  )
    fail(managed ? 'CATEGORY_HAS_ACTIVE_SERVICES' : 'CONFLICT');
}

async function deactivateAssignments(ctx, filter, session) {
  const rows = await DoctorService.find({ ...filter, ...active })
    .select('_id')
    .session(session);
  if (!rows.length) return;
  await DoctorService.updateMany(
    { _id: { $in: rows.map(({ _id }) => _id) }, ...active },
    {
      $inc: { __v: 1 },
      $set: {
        status: 'INACTIVE',
        deactivatedAt: new Date(),
        deactivatedBy: ctx.principal.userId,
      },
    },
    { session, runValidators: true },
  );
  for (const row of rows)
    await audit(ctx, session, 'DEACTIVATED', 'DOCTOR_SERVICE', row._id);
}

export function deactivateAssignment(
  ctx,
  assignmentId,
  serviceId,
  actionReason,
) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_SERVICE');
    if (serviceId)
      get(
        await lock(
          HealthcareService,
          { _id: id(serviceId), ...profileActive },
          session,
        ),
      );

    const row = get(
      await lock(
        DoctorService,
        {
          _id: id(assignmentId),
          ...(serviceId && { serviceId: id(serviceId) }),
        },
        session,
      ),
    );
    checkVersion(ctx, row, true);
    if (row.status !== 'ACTIVE' || row.archivedAt) fail('CONFLICT');
    if (actionReason !== undefined) reason.parse(actionReason);
    row.set({
      status: 'INACTIVE',
      deactivatedAt: new Date(),
      deactivatedBy: ctx.principal.userId,
      ...(actionReason && { deactivationReason: actionReason }),
    });
    await row.save({ session });
    await audit(
      ctx,
      session,
      actionReason ? 'REVOKED' : 'DEACTIVATED',
      'DOCTOR_SERVICE',
      row._id,
      actionReason,
    );
    return internalRow('DOCTOR_SERVICE', row);
  });
}

export function setCatalogArchive(ctx, type, entryId, archive, actionReason) {
  return transaction(async (session) => {
    const model = modelFor(type);
    await authorized(ctx, session, type);
    z.boolean().parse(archive);
    reason.parse(actionReason);
    const row = get(await lock(model, { _id: id(entryId) }, session));
    checkVersion(ctx, row, true);
    if (Boolean(row.archivedAt) === archive) fail('CONFLICT');
    if (type === 'SERVICE_CATEGORY' && archive)
      await requireNoActiveServices(
        row._id,
        session,
        ctx.expectedVersion !== undefined,
      );
    if (type === 'HEALTHCARE_SERVICE' && !archive)
      get(await categoryEligible(row.categoryId, session, true));
    if (type === 'DOCTOR_PROFILE' && !archive)
      get(
        await User.exists({ _id: row.accountId, role: 'DOCTOR' }).session(
          session,
        ),
      );
    if (type === 'DOCTOR_SERVICE' && !archive) {
      get(
        await DoctorProfile.exists({
          _id: row.doctorId,
          ...profileActive,
        }).session(session),
      );
      get(
        await HealthcareService.exists({
          _id: row.serviceId,
          ...profileActive,
        }).session(session),
      );
    }
    if (archive && type === 'DOCTOR_PROFILE')
      await deactivateAssignments(ctx, { doctorId: row._id }, session);
    if (archive && type === 'HEALTHCARE_SERVICE')
      await deactivateAssignments(ctx, { serviceId: row._id }, session);
    if (archive && type === 'DOCTOR_SERVICE' && row.status === 'ACTIVE')
      row.set({
        deactivatedAt: new Date(),
        deactivatedBy: ctx.principal.userId,
      });
    row.set(
      archive
        ? {
            archivedAt: new Date(),
            archivedBy: ctx.principal.userId,
            archiveReason: actionReason,
          }
        : {
            archivedAt: undefined,
            archivedBy: undefined,
            archiveReason: undefined,
          },
    );
    if (type === 'DOCTOR_PROFILE')
      row.set({
        scheduleRevision: (row.scheduleRevision ?? 0) + 1,
        scheduleReviewRequired: true,
        operationalStatus: 'INACTIVE',
        published: false,
        verificationStatus: 'UNVERIFIED',
        verifiedBy: null,
        verifiedAt: null,
        verificationNotes: null,
      });
    else row.status = 'INACTIVE';
    if (type === 'HEALTHCARE_SERVICE') row.published = false;
    if (type === 'SPECIALTY' || type === 'SERVICE_CATEGORY')
      row.contentVersion = (row.contentVersion ?? 0) + 1;
    await row.save({ session });
    await audit(
      ctx,
      session,
      archive ? 'ARCHIVED' : 'RESTORED',
      type,
      row._id,
      actionReason,
    );
    return type === 'DOCTOR_PROFILE'
      ? internalProfile(row, true)
      : internalRow(type, row);
  });
}

export function setPublication(ctx, type, entryId, published) {
  return transaction(async (session) => {
    if (!['DOCTOR_PROFILE', 'HEALTHCARE_SERVICE'].includes(type))
      fail('INVALID_INPUT');
    await authorized(ctx, session, type);
    z.boolean().parse(published);
    const doctor = type === 'DOCTOR_PROFILE';
    const row = get(
      await lock(modelFor(type), { _id: id(entryId) }, session).select(
        doctor ? confidential : '',
      ),
    );
    checkVersion(ctx, row, true);
    if (row.archivedAt) fail('CONFLICT');
    if (published) {
      if (doctor) {
        if (!(await eligibleDoctor(row, session))) fail();
        await checkSpecialties(row, session);
        const specialties = await Specialty.find({
          _id: { $in: [row.primarySpecialtyId, ...row.additionalSpecialtyIds] },
          ...active,
        }).session(session);
        if (
          ctx.previewToken !== undefined &&
          ctx.previewToken !== previewToken(row.__v - 1, specialties)
        )
          fail('CONFLICT');
        row.publicationSpecialtyVersions = specialties.map((specialty) => ({
          specialtyId: specialty._id,
          version: specialty.contentVersion,
        }));
      } else {
        const category = await categoryEligible(row.categoryId, session, true);
        if (row.status !== 'ACTIVE' || !category) fail();
        if (
          ctx.categoryVersion !== undefined &&
          ctx.categoryVersion !== (category.contentVersion ?? 0)
        )
          fail('CONFLICT');
        row.publishedCategoryVersion = category.contentVersion ?? 0;
      }
      row.directoryRef ??= randomUUID();
    }
    row.published = published;
    await row.save({ session });
    await audit(ctx, session, 'PUBLICATION_CHANGED', type, row._id);
    return doctor ? internalProfile(row, true) : internalRow(type, row);
  });
}

export function publicDoctorProjection(profileId) {
  return transaction(async (session) => {
    const profile = await DoctorProfile.findOne({
      _id: id(profileId),
      published: true,
    })
      .select(confidential)
      .session(session);
    if (!(await eligibleDoctor(profile, session))) return null;
    const ids = [profile.primarySpecialtyId, ...profile.additionalSpecialtyIds];
    const specialties = await Specialty.find({ _id: { $in: ids }, ...active })
      .select('code name contentVersion')
      .session(session);
    if (
      specialties.length !== ids.length ||
      specialties.some(
        (specialty) =>
          !profile.publicationSpecialtyVersions?.some(
            ({ specialtyId, version }) =>
              same(specialtyId, specialty._id) &&
              version === specialty.contentVersion,
          ),
      )
    )
      return null;
    return doctorPublicView(profile, ids, specialties);
  });
}

function doctorPublicView(profile, ids, specialties) {
  return {
    ...project(profile, ['displayName', 'professionalTitle', 'biography']),
    specialties: ids.flatMap((value) => {
      const specialty = specialties.find((row) => same(row._id, value));
      return specialty ? [project(specialty, ['code', 'name'])] : [];
    }),
  };
}

const previewToken = (version, specialties) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        version,
        specialties.map((row) => [String(row._id), row.contentVersion]).sort(),
      ]),
    )
    .digest('hex');

export function previewDoctorPublication(ctx, profileId) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_PROFILE');
    const profile = get(
      await DoctorProfile.findById(id(profileId))
        .select(confidential)
        .session(session),
    );
    const ids = [
      profile.primarySpecialtyId,
      ...(profile.additionalSpecialtyIds ?? []),
    ].filter(Boolean);
    const specialties = await Specialty.find({
      _id: { $in: ids },
      ...active,
    }).session(session);
    const eligible =
      specialties.length === ids.length &&
      (await eligibleDoctor(profile, session));
    return {
      version: profile.__v ?? 0,
      token: previewToken(profile.__v ?? 0, specialties),
      eligible,
      approved: profile.published === true,
      published:
        eligible &&
        profile.published === true &&
        specialties.every((specialty) =>
          profile.publicationSpecialtyVersions?.some(
            ({ specialtyId, version }) =>
              same(specialtyId, specialty._id) &&
              version === specialty.contentVersion,
          ),
        ),
      fields: doctorPublicView(profile, ids, specialties),
    };
  });
}

export function revealDoctorLicense(ctx, profileId) {
  return transaction(async (session) => {
    await authorized(ctx, session, 'DOCTOR_PROFILE');
    const profile = get(
      await DoctorProfile.findOne({ _id: id(profileId), ...profileActive })
        .select('+licenseNumber')
        .session(session),
    );
    if (!profile.licenseNumber) fail();
    await audit(
      ctx,
      session,
      'LICENSE_REVEALED',
      'DOCTOR_PROFILE',
      profile._id,
    );
    return { licenseNumber: profile.licenseNumber };
  });
}

export function publicServiceProjection(serviceId) {
  return transaction(async (session) => {
    const service = await HealthcareService.findOne({
      _id: id(serviceId),
      published: true,
      ...active,
    }).session(session);
    if (!service || !(await categoryEligible(service.categoryId, session)))
      return null;
    return project(service, [
      'name',
      'description',
      'preparation',
      'durationMinutes',
    ]);
  });
}
