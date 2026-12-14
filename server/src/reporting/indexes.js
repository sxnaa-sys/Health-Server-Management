import { inspectIndexPlan, installIndexPlan } from '../auth/indexes.js';
import { matchesCatalogIndex } from '../catalog/indexes.js';
import { verifySyntheticNotificationDatabase } from '../notifications/indexes.js';

export const reportingIndexPlan = [
  ['patients', [{ name: 'reporting_patient_created', key: { createdAt: 1 } }]],
  [
    'appointments',
    [
      { name: 'reporting_appointment_created', key: { createdAt: 1 } },
      {
        name: 'reporting_appointment_scheduled',
        key: { 'scheduled.start': 1, status: 1 },
      },
    ],
  ],
  [
    'audit_logs',
    [
      {
        name: 'reporting_appointment_completed',
        key: { occurredAt: 1, targetReference: 1 },
        partialFilterExpression: {
          resourceType: 'APPOINTMENT',
          eventType: 'APPOINTMENT_COMPLETED',
          outcome: 'SUCCESS',
        },
      },
    ],
  ],
  [
    'notification_delivery_attempts',
    [
      {
        name: 'reporting_simulated_success',
        key: { 'simulationReceipt.executedAt': 1, notificationId: 1 },
        partialFilterExpression: {
          mode: 'simulation',
          'simulationReceipt.outcome': 'SIMULATED',
        },
      },
    ],
  ],
];
const existingNotificationPlan = [
  'notifications',
  [
    {
      name: 'notification_directory_created',
      key: { createdAt: -1, reference: -1 },
    },
  ],
];

export const existingAuditReportingIndexes = [
  'audit_logs',
  [
    { name: 'occurredAt_-1', key: { occurredAt: -1 } },
    {
      name: 'targetReference_1_occurredAt_-1',
      key: { targetReference: 1, occurredAt: -1 },
    },
  ],
];

const doctorScheduleKey = {
  name: 'doctorId_1_from_-1__id_1',
  key: { doctorId: 1, from: -1, _id: 1 },
};
export const doctorReportIndexDependencies = [
  ['doctor_weekly_schedules', [doctorScheduleKey]],
  ['doctor_schedule_exceptions', [doctorScheduleKey]],
  [
    'appointments',
    [
      {
        name: 'doctorId_1_scheduled.start_1_scheduled.end_1',
        key: { doctorId: 1, 'scheduled.start': 1, 'scheduled.end': 1 },
        partialFilterExpression: {
          status: { $in: ['CONFIRMED', 'IN_PROGRESS'] },
        },
      },
      {
        name: 'status_1_createdAt_1__id_1',
        key: { status: 1, createdAt: 1, _id: 1 },
      },
    ],
  ],
];
const doctorEligibilityIndexes = doctorReportIndexDependencies.slice(0, 2);
const requirements = {
  doctor_schedule: doctorEligibilityIndexes.flatMap(([, indexes]) =>
    indexes.map(({ name }) => name),
  ),
  doctor_reservations: [doctorReportIndexDependencies[2][1][0].name],
  doctor_outcomes: [
    doctorReportIndexDependencies[2][1][1].name,
    ...existingAuditReportingIndexes[1].map(({ name }) => name),
  ],

  appointment_lifecycle: existingAuditReportingIndexes[1].map(
    ({ name }) => name,
  ),
  patient_profiles_registered: existingAuditReportingIndexes[1].map(
    ({ name }) => name,
  ),
  appointment_requests_total: [reportingIndexPlan[1][1][0].name],
  appointments_scheduled_total: [reportingIndexPlan[1][1][1].name],
  appointments_completed_total: [reportingIndexPlan[2][1][0].name],
  notifications_simulated_delivered_total: [reportingIndexPlan[3][1][0].name],
  notifications_created_total: [existingNotificationPlan[1][0].name],
};

export async function installSyntheticReportingIndexes(db) {
  if (!(await verifySyntheticNotificationDatabase(db)))
    throw new Error('Isolated reporting database required.');
  return installIndexPlan(db, reportingIndexPlan);
}

export async function reportingIndexesReady(db, metrics, timeout) {
  const required = new Set(
    metrics.flatMap((metric) => requirements[metric] ?? []),
  );
  if (!required.size) return true;
  const plan = [
    ...reportingIndexPlan,
    existingNotificationPlan,
    existingAuditReportingIndexes,
    ...doctorReportIndexDependencies,
  ].flatMap(([collection, options]) => {
    const selected = options.filter(({ name }) => required.has(name));
    return selected.length ? [[collection, selected]] : [];
  });
  const inspected = await inspectIndexPlan(db, plan, { maxTimeMS: timeout });
  return inspected.every(({ existing, planned }) =>
    planned.every((index) =>
      existing.some((entry) => matchesCatalogIndex(entry, index)),
    ),
  );
}
