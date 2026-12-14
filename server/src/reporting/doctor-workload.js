import { Appointment } from '../appointments/models.js';
import { actions, states } from '../appointments/rules.js';
import { AuditLog } from '../auth/models.js';
import { workloadLimits, validInstant } from './doctor-capacity.js';
import {
  percentWithEvidence,
  privateMeasure,
  totalMeasure,
  suppressRelated,
  hasSmallDoctorGroup,
} from './doctor-statistics.js';

const historical = {
  start: actions.begin,
  completed: actions.complete,
  noShow: actions.noShow,
};
const historyTypes = Object.values(historical).map(({ event }) => event);
const terminal = [actions.complete.to, actions.noShow.to];
const auditFields = {
  _id: 0,
  eventType: 1,
  occurredAt: 1,
  'appointmentChange.from': 1,
  'appointmentChange.to': 1,
  'appointmentChange.actorKind': 1,
  'appointmentChange.current.doctorId': 1,
  'appointmentChange.previous.doctorId': 1,
  'appointmentChange.current.start': 1,
  'appointmentChange.current.end': 1,
};
const committed = {
  resourceType: 'APPOINTMENT',
  outcome: 'SUCCESS',
  eventType: { $in: historyTypes },
};
const dateMatch = (field, period) => ({
  [field]: { $gte: period.first, $lt: period.after, $type: 'date' },
});
const oid = (value) => value?._bsontype === 'ObjectId';
const same = (left, right) =>
  oid(left) && oid(right) && String(left) === String(right);
const inScope = (value, period) =>
  validInstant(value) && value >= period.first && value < period.after;

export function assignedWorkloadPipeline(period) {
  return [
    {
      $match: {
        ...dateMatch('scheduled.start', period),
        status: {
          $in: states.filter(
            (state) =>
              !['PENDING_APPROVAL', 'REJECTED', 'CANCELLED'].includes(state),
          ),
        },
        doctorId: { $type: 'objectId' },
        $expr: {
          $and: [
            { $eq: [{ $type: '$doctorId' }, 'objectId'] },
            { $eq: [{ $type: '$scheduled.start' }, 'date'] },
            { $eq: [{ $type: '$status' }, 'string'] },
          ],
        },
      },
    },
    { $limit: workloadLimits.rows + 1 },
    { $project: { doctorId: 1, date: '$scheduled.start' } },
  ];
}

export function historicalOutcomesPipeline() {
  return [
    { $match: { status: { $in: terminal } } },
    { $limit: workloadLimits.rows + 1 },
    {
      $lookup: {
        from: AuditLog.collection.name,
        localField: '_id',
        foreignField: 'targetReference',
        as: 'history',
        pipeline: [
          { $match: committed },
          { $limit: 65 },
          { $project: auditFields },
        ],
      },
    },
    {
      $project: {
        status: 1,
        startedAt: 1,
        completedAt: 1,
        'scheduled.start': 1,
        'scheduled.end': 1,
        history: 1,
      },
    },
  ];
}

export function orphanOutcomePipeline(period, now) {
  return [
    {
      $match: {
        ...committed,
        eventType: {
          $in: [historical.completed.event, historical.noShow.event],
        },
        $or: [
          dateMatch('occurredAt', period),
          {
            $expr: {
              $or: [
                { $ne: [{ $type: '$occurredAt' }, 'date'] },
                { $gt: ['$occurredAt', now] },
              ],
            },
          },
        ],
      },
    },
    {
      $lookup: {
        from: Appointment.collection.name,
        localField: 'targetReference',
        foreignField: '_id',
        as: 'parent',
        pipeline: [{ $project: { status: 1 } }],
      },
    },
    {
      $match: {
        $expr: {
          $or: [
            { $ne: [{ $type: '$targetReference' }, 'objectId'] },
            { $ne: [{ $size: '$parent' }, 1] },
            { $not: [{ $in: [{ $first: '$parent.status' }, terminal] }] },
          ],
        },
      },
    },
    { $limit: 1 },
    { $project: { _id: 0, present: { $literal: true } } },
  ];
}

function proofEvents(rows, rule, now) {
  const events = rows.filter((row) => row.eventType === rule.event);
  if (!events.length) return null;
  const first = events[0];
  const placement = first.appointmentChange?.current;
  const idsMatch = (event) => {
    const change = event.appointmentChange;
    return (
      change?.from &&
      rule.from.includes(change.from) &&
      change.to === rule.to &&
      rule.roles.includes(change.actorKind) &&
      same(change.current?.doctorId, placement?.doctorId) &&
      (change.previous?.doctorId === undefined ||
        same(change.previous.doctorId, placement.doctorId)) &&
      +change.current?.start === +placement?.start &&
      +change.current?.end === +placement?.end
    );
  };
  if (
    !validInstant(placement?.start) ||
    !validInstant(placement?.end) ||
    placement.start >= placement.end ||
    events.some(
      (event) =>
        !validInstant(event.occurredAt) ||
        event.occurredAt > now ||
        +event.occurredAt !== +first.occurredAt ||
        !idsMatch(event),
    )
  )
    return null;
  const earliest = rule === historical.noShow ? placement.end : placement.start;
  if (
    first.occurredAt < earliest ||
    (rule === historical.start && first.occurredAt >= placement.end)
  )
    return null;
  return {
    occurred: first.occurredAt,
    doctorId: String(placement.doctorId),
    scheduled: { start: placement.start, end: placement.end },
  };
}

export function elapsedDuration(row, completion, now) {
  if (
    !completion ||
    !validInstant(row.startedAt) ||
    !validInstant(row.completedAt) ||
    row.startedAt > row.completedAt ||
    +row.completedAt !== +completion.occurred
  )
    return null;
  const start = proofEvents(row.history, historical.start, now);
  if (
    !start ||
    start.doctorId !== completion.doctorId ||
    +start.occurred !== +row.startedAt ||
    +start.scheduled.start !== +completion.scheduled.start ||
    +start.scheduled.end !== +completion.scheduled.end
  )
    return null;
  return +row.completedAt - +row.startedAt;
}

function validOutcome(row, now) {
  if (!terminal.includes(row.status) || row.history.length > 64) return null;
  const kind = row.status === historical.completed.to ? 'completed' : 'noShow';
  const opposing =
    kind === 'completed' ? historical.noShow.event : historical.completed.event;
  if (row.history.some((event) => event.eventType === opposing)) return null;
  const proof = proofEvents(row.history, historical[kind], now);
  return proof ? { kind, ...proof } : null;
}

function measureRows(rows, threshold) {
  return privateMeasure(
    rows.length,
    new Set(rows.map(({ doctorId }) => String(doctorId))).size,
    rows.length,
    threshold,
  );
}

export function assignedMeasures(rows, threshold) {
  return measureRows(rows, threshold);
}

export function calculateOutcomes(rows, period, now, threshold, orphan) {
  const events = { completed: [], noShow: [] };
  const unknown = { completed: orphan, noShow: orphan, scheduled: orphan };
  const scheduled = [];
  for (const row of rows) {
    const proof = validOutcome(row, now);
    if (!proof) {
      // An unproven terminal row supplies no event timestamp. Its unknown
      // attribution can affect any historical event window.
      unknown[row.status === historical.completed.to ? 'completed' : 'noShow'] =
        true;
      if (
        !validInstant(row.scheduled?.start) ||
        inScope(row.scheduled.start, period)
      )
        unknown.scheduled = true;
      continue;
    }
    if (inScope(proof.occurred, period)) {
      events[proof.kind].push({
        ...proof,
        ...(proof.kind === 'completed' && {
          elapsed: elapsedDuration(row, proof, now),
        }),
      });
    }
    if (
      inScope(proof.scheduled.start, period) ||
      inScope(row.scheduled?.start, period)
    ) {
      if (
        +row.scheduled?.start !== +proof.scheduled.start ||
        +row.scheduled?.end !== +proof.scheduled.end
      )
        unknown.scheduled = true;
      else scheduled.push(proof);
    }
  }
  const outcome = (kind) =>
    unknown[kind]
      ? { availability: 'unavailable', value: null }
      : measureRows(events[kind], threshold);
  const completed = events.completed;
  const valid = completed.filter(({ elapsed }) => elapsed !== null);
  const completionDoctors = new Set(completed.map(({ doctorId }) => doctorId))
    .size;
  const validDoctors = new Set(valid.map(({ doctorId }) => doctorId)).size;
  const scheduledDoctors = new Set(scheduled.map(({ doctorId }) => doctorId))
    .size;
  const total = totalMeasure(valid.map(({ elapsed }) => elapsed));
  const count = (kind) =>
    unknown.scheduled
      ? null
      : scheduled.filter((row) => row.kind === kind).length;
  const durationTotal = privateMeasure(
    unknown.completed || (completed.length && !valid.length) ? null : total,
    validDoctors,
    valid.length,
    threshold,
  );
  const durationMean =
    durationTotal.availability === 'available' && valid.length
      ? {
          availability: 'available',
          value: Number((total / valid.length).toFixed(2)),
        }
      : {
          availability:
            durationTotal.availability === 'available'
              ? 'not_applicable'
              : durationTotal.availability,
          value: null,
        };
  const result = {
    completed: outcome('completed'),
    noShow: outcome('noShow'),
    completionRate: percentWithEvidence(
      count('completed'),
      unknown.scheduled ? null : scheduled.length,
      scheduledDoctors,
      scheduled.length,
      threshold,
    ),
    noShowRate: percentWithEvidence(
      count('noShow'),
      unknown.scheduled ? null : scheduled.length,
      scheduledDoctors,
      scheduled.length,
      threshold,
    ),
    eligibleDuration: outcome('completed'),
    validDuration: unknown.completed
      ? { availability: 'unavailable', value: null }
      : measureRows(valid, threshold),
    durationTotal,
    durationMean,
    durationCoverage: percentWithEvidence(
      unknown.completed ? null : valid.length,
      unknown.completed ? null : completed.length,
      Math.min(
        completionDoctors,
        valid.length ? validDoctors : completionDoctors,
      ),
      valid.length > 0 ? valid.length : completed.length,
      threshold,
    ),
  };
  suppressRelated(
    result,
    ['completionRate', 'noShowRate'],
    ['completed', 'noShow'].some((kind) =>
      hasSmallDoctorGroup(
        scheduled.filter((row) => row.kind === kind),
        threshold,
      ),
    ),
  );
  suppressRelated(
    result,
    [
      'eligibleDuration',
      'validDuration',
      'durationTotal',
      'durationMean',
      'durationCoverage',
    ],
    hasSmallDoctorGroup(
      completed.filter((row) => row.elapsed === null),
      threshold,
    ),
  );
  return result;
}
