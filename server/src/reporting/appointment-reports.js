import { Appointment } from '../appointments/models.js';
import { actions, states } from '../appointments/rules.js';
import { AuditLog } from '../auth/models.js';
import { manilaDate } from '../auth/policy.js';
import { timezone } from './calendar.js';
import { percentage, sensitivePartition } from './statistics.js';

const definition = (en, fil, dateAttribution, cohort, metric) => ({
  label: { en, fil },
  dateAttribution,
  cohort,
  ...(metric && { metric }),
});
const eventWindow = 'committed_events_in_period';
const requestWindow = 'original_requests_in_period';
const serviceWindow = 'historical_service_attribution';
export const activityReports = {
  appointment_request_activity: definition(
    'Appointment requests',
    'Mga kahilingan sa appointment',
    'original_creation',
    requestWindow,
    'appointment_requests_total',
  ),
  appointment_status_distribution: definition(
    'Current appointment status',
    'Kasalukuyang katayuan ng appointment',
    'current_state',
    'current_logical_appointments',
  ),
  appointment_scheduled_placement: definition(
    'Current scheduled placement',
    'Kasalukuyang iskedyul ng appointment',
    'current_scheduled_start',
    'eligible_scheduled_appointments',
    'appointments_scheduled_total',
  ),
  appointment_confirmation_activity: definition(
    'Committed confirmations',
    'Mga nakatalang kumpirmasyon',
    'event_occurrence',
    eventWindow,
  ),
  appointment_rejection_activity: definition(
    'Committed rejections',
    'Mga nakatalang pagtanggi',
    'event_occurrence',
    eventWindow,
  ),
  appointment_cancellation_activity: definition(
    'Cancellations and withdrawals',
    'Mga pagkansela at pagbawi',
    'event_occurrence',
    eventWindow,
  ),
  appointment_completion_activity: definition(
    'Committed completions',
    'Mga nakatalang pagkumpleto',
    'event_occurrence',
    eventWindow,
  ),
  appointment_no_show_activity: definition(
    'Explicit no-show outcomes',
    'Mga nakatalang hindi pagsipot',
    'event_occurrence',
    eventWindow,
  ),
  appointment_rescheduling_activity: definition(
    'Scheduled interval changes',
    'Mga pagbabago sa oras ng appointment',
    'event_occurrence',
    eventWindow,
  ),
  appointments_rescheduled_distinct: definition(
    'Distinct rescheduled appointments',
    'Mga natatanging appointment na iniskedyul muli',
    'event_occurrence',
    eventWindow,
  ),
  appointment_reporting_data_quality: definition(
    'Appointment evidence quality',
    'Kalidad ng ebidensiya ng appointment',
    'current_state',
    'current_logical_appointments',
  ),
};
export const outcomeReport = 'appointment_outcome_rates';
export const serviceReports = {
  healthcare_service_demand: definition(
    'Healthcare service demand',
    'Pangangailangan sa serbisyong pangkalusugan',
    'original_creation',
    serviceWindow,
  ),
  healthcare_service_utilization: definition(
    'Completed service utilization',
    'Paggamit ng serbisyong natapos',
    'event_occurrence',
    serviceWindow,
  ),
  healthcare_service_outcomes: definition(
    'Committed service outcomes',
    'Mga nakatalang resulta ng serbisyo',
    'event_occurrence',
    serviceWindow,
  ),
};
const definitions = {
  ...activityReports,
  [outcomeReport]: definition(
    'Appointment outcome rates',
    'Mga antas ng resulta ng appointment',
    'original_creation_and_current_scheduled_start',
    'separate_request_and_scheduled_cohorts',
  ),
  ...serviceReports,
};
export const getAppointmentReport = (report) => definitions[report];
const privacyPolicy = 'closed_manila_month_candidate_withheld';
export const appointmentMetricRelease = {
  appointment_requests_total: 'appointment_request_activity',
  appointments_scheduled_total: 'appointment_scheduled_placement',
  appointments_completed_total: 'appointment_completion_activity',
};
export const appointmentReleasePolicy = privacyPolicy;

export function publicAppointmentReports() {
  return Object.entries(definitions).map(([reportId, item]) => ({
    reportId,
    definitionVersion: 1,
    label: item.label,
    description: item.label,
    cohort: item.cohort,
    dateAttribution: item.dateAttribution,
    releasePolicy: privacyPolicy,
  }));
}

const outcomeDefinitions = {
  request_decision_rate: {
    dates: 'original_creation',
    numerator: 'distinct_confirmed_or_rejected',
    denominator: 'all_requests',
  },
  confirmation_rate: {
    dates: 'original_creation',
    numerator: 'distinct_confirmations',
    denominator: 'distinct_confirmed_or_rejected',
  },
  completion_outcome_rate: {
    dates: 'current_scheduled_start',
    numerator: 'distinct_completed',
    denominator: 'distinct_completed_or_no_show',
  },
  no_show_outcome_rate: {
    dates: 'current_scheduled_start',
    numerator: 'distinct_no_shows',
    denominator: 'distinct_completed_or_no_show',
  },
  cancellation_rate: {
    dates: 'original_creation',
    numerator: 'distinct_cancellations',
    denominator: 'all_requests',
  },
};
// The release rule is independent of every aggregate value and quality flag.
export function appointmentDisclosure(
  report,
  now,
  period,
  granularity,
  buckets = [],
) {
  const item = getAppointmentReport(report);
  const closed =
    granularity === 'month' &&
    buckets.length === 1 &&
    !buckets[0].partial &&
    period.endDate < manilaDate(now).slice(0, 7) + '-01';
  const reason =
    !period || closed
      ? 'TEMPORAL_RELEASE_WITHHELD'
      : 'CANONICAL_CLOSED_MONTH_REQUIRED';
  return {
    reportId: report,
    definitionVersion: 1,
    cohort: item.cohort,
    dateAttribution: item.dateAttribution,
    availability: 'unavailable',
    reason,
    value: null,
    availabilityLabel:
      reason === 'TEMPORAL_RELEASE_WITHHELD'
        ? {
            en: 'Withheld to protect changes over time',
            fil: 'Itinago upang maprotektahan ang mga pagbabago sa paglipas ng panahon',
          }
        : {
            en: 'Requires one complete closed Manila month',
            fil: 'Kailangan ang isang buo at tapos na buwan sa Maynila',
          },
    dataQuality: {
      availability: 'unavailable',
      warnings: ['AUTHORITATIVE_EVIDENCE_REQUIRED'],
    },
    ...(period && {
      period,
      granularity,
      buckets: buckets.map((bucket) => ({
        ...bucket,
        availability: 'unavailable',
        value: null,
      })),
    }),
    ...(report === outcomeReport && {
      observationCutoff: now,
      rates: Object.entries(outcomeDefinitions).map(([key, rules]) => ({
        key,
        ...rules,
        availability: 'unavailable',
        value: null,
        counts: null,
      })),
    }),
  };
}

export const placementStatuses = [
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'NO_SHOW',
];
const kinds = {
  confirmed: actions.approve,
  rejected: actions.reject,
  cancelled: actions.cancel,
  completed: actions.complete,
  no_show: actions.noShow,
  rescheduled: actions.reschedule,
};
const reportKind = {
  appointment_confirmation_activity: 'confirmed',
  appointment_rejection_activity: 'rejected',
  appointment_cancellation_activity: 'cancelled',
  appointment_completion_activity: 'completed',
  appointment_no_show_activity: 'no_show',
  appointment_rescheduling_activity: 'rescheduled',
  appointments_rescheduled_distinct: 'rescheduled',
};
const eventTypes = (selected) => selected.map((kind) => kinds[kind].event);
const allKinds = Object.keys(kinds);
const eq = (a, b) => ({ $eq: [a, b] });
const ne = (a, b) => ({ $ne: [a, b] });
const and = (...values) => ({ $and: values });
const or = (...values) => ({ $or: values });
const not = (value) => ({ $not: [value] });
const type = (path, expected) => eq({ $type: path }, expected);
const inList = (path, values) => ({ $in: [path, values] });
const iff = (condition, yes, no) => ({ $cond: [condition, yes, no] });
const sumIf = (condition) => ({ $sum: iff(condition, 1, 0) });
const choose = (entries, otherwise) => ({
  $switch: {
    branches: entries.map(([test, then]) => ({ case: test, then })),
    default: otherwise,
  },
});
const appointmentCollection = () => Appointment.collection.name;
const auditCollection = () => AuditLog.collection.name;
const missing = (path) => inList({ $type: path }, ['missing', 'null']);
const validScalarDate = (path) => type(path, 'date');
const knownTime = (path, now) =>
  and(validScalarDate(path), { $lte: [path, now] });
const inWindow = (field, period) => ({
  [field]: { $type: 'date', $gte: period.first, $lt: period.after },
});
const chronological = (start, end) =>
  and(validScalarDate(start), validScalarDate(end), { $lt: [start, end] });
const eventWindowKey = (field, granularity) => ({
  $dateToString: {
    format: '%Y-%m-%d',
    timezone,
    date: {
      $dateTrunc: {
        date: field,
        unit: granularity,
        timezone,
        ...(granularity === 'week' && { startOfWeek: 'monday' }),
      },
    },
  },
});
const historicalService = iff(
  and(
    type('$serviceId', 'objectId'),
    type('$serviceSnapshot.code', 'string'),
    ne('$serviceSnapshot.code', ''),
  ),
  '$serviceId',
  null,
);

function dateQuality(field, now) {
  return choose(
    [
      [missing(field), 'missing'],
      [not(validScalarDate(field)), 'malformed'],
      [{ $gt: [field, now] }, 'future'],
    ],
    'valid',
  );
}

export function appointmentSourceQuality(now) {
  return [
    {
      $group: {
        _id: {
          creation: dateQuality('$createdAt', now),
          scheduled: choose(
            [
              [missing('$scheduled.start'), 'missing'],
              [
                not(chronological('$scheduled.start', '$scheduled.end')),
                'unreliable',
              ],
            ],
            'valid',
          ),
          status: iff(inList('$status', states), 'known', 'unknown'),
          service: iff(eq(historicalService, null), 'unknown', 'known'),
        },
        value: { $sum: 1 },
      },
    },
  ];
}

export const currentStatusPipeline = () => [
  {
    $group: {
      _id: iff(inList('$status', states), '$status', 'unknown'),
      value: { $sum: 1 },
    },
  },
];

function supportsStatus(kind) {
  const change = '$appointmentChange.';
  return and(
    eq('$eventType', kinds[kind].event),
    inList(change + 'from', kinds[kind].from),
    eq(change + 'to', kinds[kind].to),
    ...(kind === 'cancelled'
      ? []
      : [
          or(
            missing(change + 'actorKind'),
            inList(change + 'actorKind', kinds[kind].roles),
          ),
        ]),
  );
}

const change = '$appointmentChange.';
const startBefore = change + 'previous.start';
const endBefore = change + 'previous.end';
const startAfter = change + 'current.start';
const endAfter = change + 'current.end';
const changed = or(ne(startBefore, startAfter), ne(endBefore, endAfter));
const validRevision = and(
  inList({ $type: change + 'version' }, ['int', 'long', 'double', 'decimal']),
  { $gte: [change + 'version', 0] },
  eq(change + 'version', {
    $floor: {
      $convert: {
        input: change + 'version',
        to: 'double',
        onError: -1,
        onNull: -1,
      },
    },
  }),
);

const cancellationActor = choose(
  [
    [eq(change + 'actorKind', 'ADMIN'), 'administrator'],
    [
      and(
        eq(change + 'actorKind', 'PATIENT'),
        eq(change + 'from', 'PENDING_APPROVAL'),
      ),
      'patient_withdrawal',
    ],
    [
      and(
        eq(change + 'actorKind', 'GUARDIAN'),
        eq(change + 'from', 'PENDING_APPROVAL'),
      ),
      'guardian_withdrawal',
    ],
  ],
  'unknown',
);

function classifyEvents(now, selected) {
  const recognized = choose(
    selected.map((kind) => [supportsStatus(kind), kind]),
    'unsupported',
  );
  return [
    {
      $project: {
        _id: 0,
        event: recognized,
        eventType: 1,
        entity: '$targetReference',
        occurred: '$occurredAt',
        timestamp: dateQuality('$occurredAt', now),
        stage: iff(
          eq(change + 'from', 'CONFIRMED'),
          'after_confirmation',
          'before_confirmation',
        ),
        actor: cancellationActor,
        revision: iff(validRevision, change + 'version', null),
        intervalEvidence: {
          previousStart: startBefore,
          previousEnd: endBefore,
          replacementStart: startAfter,
          replacementEnd: endAfter,
        },
        interval: choose(
          [
            [ne('$eventType', kinds.rescheduled.event), 'not_applicable'],
            [
              not(
                and(
                  chronological(startBefore, endBefore),
                  chronological(startAfter, endAfter),
                  validRevision,
                ),
              ),
              'unreliable',
            ],
            [
              and(
                type(change + 'intervalChanged', 'bool'),
                ne(change + 'intervalChanged', changed),
              ),
              'contradictory',
            ],
          ],
          iff(changed, 'changed', 'unchanged'),
        ),
      },
    },
  ];
}

const eventFilter = (selected) => ({
  resourceType: 'APPOINTMENT',
  outcome: 'SUCCESS',
  eventType: { $in: eventTypes(selected) },
});

// Check alternate evidence for the same logical event even when it falls
// outside the selected date window. The target-reference index bounds the join.
function competingEvidenceLookup() {
  const repeatable = eq('$$kind', kinds.rescheduled.event);
  const competitors = choose(
    [
      [eq('$$kind', kinds.confirmed.event), [kinds.rejected.event]],
      [
        eq('$$kind', kinds.rejected.event),
        [kinds.confirmed.event, kinds.cancelled.event],
      ],
      [eq('$$kind', kinds.cancelled.event), [kinds.rejected.event]],
      [eq('$$kind', kinds.completed.event), [kinds.no_show.event]],
      [eq('$$kind', kinds.no_show.event), [kinds.completed.event]],
    ],
    [],
  );
  return {
    $lookup: {
      from: auditCollection(),
      localField: 'entity',
      foreignField: 'targetReference',
      as: 'competing',
      let: {
        kind: '$eventType',
        revision: '$revision',
        occurrence: '$occurred',
        intervals: '$intervalEvidence',
      },
      pipeline: [
        { $match: { resourceType: 'APPOINTMENT', outcome: 'SUCCESS' } },
        {
          $match: {
            $expr: or(
              inList('$eventType', competitors),
              and(
                eq('$eventType', '$$kind'),
                iff(
                  repeatable,
                  and(
                    eq(change + 'version', '$$revision'),
                    or(
                      ne('$occurredAt', '$$occurrence'),
                      ne(
                        {
                          previousStart: startBefore,
                          previousEnd: endBefore,
                          replacementStart: startAfter,
                          replacementEnd: endAfter,
                        },
                        '$$intervals',
                      ),
                    ),
                  ),
                  ne('$occurredAt', '$$occurrence'),
                ),
              ),
            ),
          },
        },
        { $limit: 1 },
        { $project: { _id: 0, conflict: { $literal: true } } },
      ],
    },
  };
}

export function lifecyclePipeline(
  report,
  period,
  granularity,
  now,
  limit = 100,
) {
  const service =
    report === 'healthcare_service_utilization' ||
    report === 'healthcare_service_outcomes';
  const selected =
    report === 'healthcare_service_outcomes'
      ? allKinds.filter((kind) => kind !== 'rescheduled')
      : [
          report === 'healthcare_service_utilization'
            ? 'completed'
            : reportKind[report],
        ];
  const cohort = [
    // Indexed dated branch. Separate quality probes below detect unassignable evidence.
    { $match: { ...eventFilter(selected), ...inWindow('occurredAt', period) } },
    ...classifyEvents(now, selected),
    {
      $lookup: {
        from: appointmentCollection(),
        localField: 'entity',
        foreignField: '_id',
        as: 'parent',
        pipeline: [{ $project: { _id: 0, service: historicalService } }],
      },
    },
    competingEvidenceLookup(),
    {
      $set: {
        issue: choose(
          [
            [ne('$timestamp', 'valid'), '$timestamp'],
            [
              or(not(type('$entity', 'objectId')), ne({ $size: '$parent' }, 1)),
              'relationship',
            ],
            [eq('$event', 'unsupported'), 'unsupported'],
            [ne({ $size: '$competing' }, 0), 'contradictory'],
            [inList('$interval', ['unreliable', 'contradictory']), '$interval'],
          ],
          'valid',
        ),
        service: { $ifNull: [{ $first: '$parent.service' }, null] },
      },
    },
  ];
  const buckets = [
    {
      $match: {
        $or: [{ interval: { $ne: 'unchanged' } }, { issue: { $ne: 'valid' } }],
      },
    },
    {
      $group: {
        _id: {
          entity: '$entity',
          event: '$event',
          issue: '$issue',
          revision: iff(eq('$event', 'rescheduled'), '$revision', null),
        },
        first: { $min: '$occurred' },
        last: { $max: '$occurred' },
        actors: { $addToSet: '$actor' },
        stages: { $addToSet: '$stage' },
        service: { $first: '$service' },
      },
    },
    {
      $set: {
        issue: choose(
          [
            [ne('$_id.issue', 'valid'), '$_id.issue'],
            [
              or(
                ne('$first', '$last'),
                ne({ $size: '$actors' }, 1),
                ne({ $size: '$stages' }, 1),
              ),
              'contradictory',
            ],
          ],
          'valid',
        ),
      },
    },
    ...(report === 'appointments_rescheduled_distinct'
      ? [
          {
            $group: {
              _id: {
                entity: '$_id.entity',
                event: '$_id.event',
                issue: '$issue',
              },
              first: { $min: '$first' },
            },
          },
          { $set: { issue: '$_id.issue' } },
        ]
      : []),
    {
      $group: {
        _id: {
          bucket: iff(
            eq('$issue', 'valid'),
            eventWindowKey('$first', granularity),
            null,
          ),
          issue: '$issue',
          event: '$_id.event',
          ...(service && { service: '$service' }),
          ...(selected.includes('cancelled') && {
            actor: { $first: '$actors' },
            stage: { $first: '$stages' },
          }),
        },
        value: { $sum: 1 },
      },
    },
  ];
  if (!service) return [...cohort, ...buckets];
  return [
    ...cohort,
    {
      $facet: {
        groups: [...buckets, { $limit: limit + 1 }],
        invalid: [
          { $match: { issue: { $ne: 'valid' } } },
          { $limit: 1 },
          { $project: { _id: 0, present: { $literal: true } } },
        ],
      },
    },
  ];
}

export function undatedEventPipeline(report, now) {
  const selected = reportKind[report]
    ? [reportKind[report]]
    : report === 'healthcare_service_utilization'
      ? ['completed']
      : allKinds;
  return [
    { $match: eventFilter(selected) },
    { $project: { quality: dateQuality('$occurredAt', now) } },
    { $match: { quality: { $ne: 'valid' } } },
    { $group: { _id: '$quality', value: { $sum: 1 } } },
  ];
}

export function demandPipeline(period, granularity, now, limit) {
  return [
    {
      $match: {
        ...inWindow('createdAt', period),
        $expr: knownTime('$createdAt', now),
      },
    },
    {
      $group: {
        _id: {
          service: historicalService,
          bucket: eventWindowKey('$createdAt', granularity),
        },
        value: { $sum: 1 },
      },
    },
    { $limit: limit + 1 },
  ];
}

function historyLookup(selected, now) {
  return {
    $lookup: {
      from: auditCollection(),
      localField: '_id',
      foreignField: 'targetReference',
      as: 'proof',
      pipeline: [
        { $match: eventFilter(selected) },
        ...classifyEvents(now, selected),
        {
          $group: {
            _id: '$event',
            valid: { $max: iff(eq('$timestamp', 'valid'), 1, 0) },
            invalid: { $max: iff(eq('$timestamp', 'valid'), 0, 1) },
            first: { $min: iff(eq('$timestamp', 'valid'), '$occurred', null) },
            last: { $max: iff(eq('$timestamp', 'valid'), '$occurred', null) },
          },
        },
      ],
    },
  };
}

// Current state can identify a missing proof, but never supplies the event or its date.
export function eventProofGapPipeline(report, now) {
  const expectedStates = {
    confirmed: ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW'],
    rejected: ['REJECTED'],
    cancelled: ['CANCELLED'],
    completed: ['COMPLETED'],
    no_show: ['NO_SHOW'],
  };
  const byReport = reportKind[report];
  const selected =
    report === 'healthcare_service_outcomes'
      ? Object.keys(expectedStates)
      : [
          report === 'healthcare_service_utilization' ? 'completed' : byReport,
        ].filter((kind) => Object.hasOwn(expectedStates, kind));
  if (!selected.length) return null;
  return [
    {
      $match: {
        status: {
          $in: [...new Set(selected.flatMap((kind) => expectedStates[kind]))],
        },
      },
    },
    historyLookup(selected, now),
    {
      $match: {
        $expr: or(
          ...selected.map((kind) =>
            and(
              inList('$status', expectedStates[kind]),
              not(inList(kind, '$proof._id')),
            ),
          ),
        ),
      },
    },
    { $limit: 1 },
    { $project: { _id: 0, missing: { $literal: true } } },
  ];
}

export function outcomePipeline(cohort, period, now) {
  const request = cohort === 'requests';
  const field = request ? 'createdAt' : 'scheduled.start';
  const selected = request
    ? ['confirmed', 'rejected', 'cancelled']
    : ['completed', 'no_show'];
  const exists = (kind) => inList(kind, '$validEvidence._id');
  return [
    {
      $match: {
        ...inWindow(field, period),
        ...(request ? {} : { status: { $in: placementStatuses } }),
        $expr: request
          ? knownTime('$createdAt', now)
          : and(
              inList('$status', placementStatuses),
              chronological('$scheduled.start', '$scheduled.end'),
            ),
      },
    },
    historyLookup(selected, now),
    {
      $set: {
        validEvidence: {
          $filter: { input: '$proof', cond: eq('$$this.valid', 1) },
        },
        invalid: {
          $anyElementTrue: [
            {
              $map: {
                input: '$proof',
                in: or(
                  eq('$$this.invalid', 1),
                  eq('$$this._id', 'unsupported'),
                  ne('$$this.first', '$$this.last'),
                ),
              },
            },
          ],
        },
      },
    },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        ...(request
          ? {
              confirmed: sumIf(exists('confirmed')),
              rejected: sumIf(exists('rejected')),
              cancelled: sumIf(exists('cancelled')),
            }
          : {
              completed: sumIf(exists('completed')),
              noShow: sumIf(exists('no_show')),
            }),
        invalid: sumIf(
          or(
            '$invalid',
            ...(request
              ? [
                  and(exists('confirmed'), exists('rejected')),
                  and(
                    inList('$status', [
                      'CONFIRMED',
                      'IN_PROGRESS',
                      'COMPLETED',
                      'NO_SHOW',
                    ]),
                    not(exists('confirmed')),
                  ),
                  and(eq('$status', 'REJECTED'), not(exists('rejected'))),
                  and(eq('$status', 'CANCELLED'), not(exists('cancelled'))),
                  and(exists('rejected'), ne('$status', 'REJECTED')),
                  and(exists('cancelled'), ne('$status', 'CANCELLED')),
                ]
              : [
                  and(exists('completed'), exists('no_show')),
                  and(eq('$status', 'COMPLETED'), not(exists('completed'))),
                  and(eq('$status', 'NO_SHOW'), not(exists('no_show'))),
                  and(exists('completed'), ne('$status', 'COMPLETED')),
                  and(exists('no_show'), ne('$status', 'NO_SHOW')),
                ]),
          ),
        ),
      },
    },
  ];
}

export function appointmentOutcomeRates(request = {}, schedule = {}) {
  const { total = 0, confirmed = 0, rejected = 0, cancelled = 0 } = request;
  const { completed = 0, noShow = 0 } = schedule;
  const decisions = confirmed + rejected;
  const outcomes = completed + noShow;
  const calculate = (source, n, d) =>
    source.invalid
      ? {
          availability: 'unavailable',
          value: null,
          numerator: null,
          denominator: null,
        }
      : percentage(n, d);
  return {
    request_decision_rate: calculate(request, decisions, total),
    confirmation_rate: calculate(request, confirmed, decisions),
    completion_outcome_rate: calculate(schedule, completed, outcomes),
    no_show_outcome_rate: calculate(schedule, noShow, outcomes),
    cancellation_rate: calculate(request, cancelled, total),
  };
}

export function evaluateAppointmentCells(rows, env) {
  const cells = rows.map(({ value }, i) => ({ key: i, value }));
  return sensitivePartition(cells, {
    fixedPartition: cells.length <= env.REPORTING_MAX_CATEGORY_BUCKETS,
    threshold: env.REPORTING_SMALL_CELL_THRESHOLD,
  });
}

export async function appointmentReportCalculation(report, scope, query, env) {
  const { period, granularity, now } = scope;
  if (report === 'appointment_status_distribution')
    return evaluateAppointmentCells(
      await query(Appointment, currentStatusPipeline()),
      env,
    );
  if (report === 'appointment_reporting_data_quality')
    return { quality: await query(Appointment, appointmentSourceQuality(now)) };
  if (report === outcomeReport) {
    const [requests] = await query(
      Appointment,
      outcomePipeline('requests', period, now),
    );
    const [placements] = await query(
      Appointment,
      outcomePipeline('placements', period, now),
    );
    return appointmentOutcomeRates(requests, placements);
  }
  const limit = env.REPORTING_MAX_CATEGORY_BUCKETS;
  if (report === 'healthcare_service_demand') {
    const rows = await query(
      Appointment,
      demandPipeline(period, granularity, now, limit),
    );
    return evaluateAppointmentCells(rows, env);
  }
  const proofGap = eventProofGapPipeline(report, now);
  const gaps = proofGap ? await query(Appointment, proofGap) : [];
  const undated = await query(AuditLog, undatedEventPipeline(report, now));
  const rows = await query(
    AuditLog,
    lifecyclePipeline(report, period, granularity, now, limit),
  );
  const groups = rows[0]?.groups ?? rows;
  if (
    gaps.length ||
    undated.length ||
    rows[0]?.invalid?.length ||
    groups.some(({ _id }) => _id.issue !== 'valid')
  )
    return { availability: 'unavailable', total: null, cells: [] };
  return evaluateAppointmentCells(groups, env);
}
