import {
  defenseDatabaseAllowed,
  defenseEnabled,
  verifyDefenseDatabase,
} from '../config/defense.js';
import { AppointmentInbox } from './management/inbox-model.js';
import { AppointmentReminder } from './reminder-model.js';
import { inspectIndexPlan, installIndexPlan } from '../auth/indexes.js';
import { matchesCatalogIndex } from '../catalog/indexes.js';
import {
  AppointmentNotificationEvent,
  deliveryQueueIndex,
  Notification,
  NotificationAttempt,
  NotificationPermission,
} from './models.js';

export const notificationIndexPlan = [
  Notification,
  NotificationAttempt,
  NotificationPermission,
].map((model) => [
  model.collection.name,
  model.schema.indexes().map(([key, settings]) => ({ key, ...settings })),
]);

export const deliveryIndexPlan = [
  [Notification.collection.name, [deliveryQueueIndex]],
];

export const appointmentNotificationEventIndexPlan = [
  [
    AppointmentNotificationEvent.collection.name,
    AppointmentNotificationEvent.schema
      .indexes()
      .map(([key, settings]) => ({ key, ...settings })),
  ],
  [
    'audit_logs',
    [
      {
        key: { targetReference: 1, 'appointmentChange.version': 1 },
        name: 'appointment_notification_schedule_history',
        partialFilterExpression: {
          resourceType: 'APPOINTMENT',
          eventType: 'APPOINTMENT_RESCHEDULED',
          outcome: 'SUCCESS',
        },
      },
    ],
  ],
];

export const reminderIndexPlan = [
  [
    AppointmentReminder.collection.name,
    AppointmentReminder.schema
      .indexes()
      .map(([key, settings]) => ({ key, ...settings })),
  ],
  [
    Notification.collection.name,
    [
      {
        name: 'notification_scheduler_ready',
        key: { schedulerAt: 1, reference: 1 },
        partialFilterExpression: { schedulerAt: { $type: 'date' } },
      },
      {
        name: 'notification_scheduler_events',
        key: { status: 1, nextAttemptAt: 1, reference: 1 },
        partialFilterExpression: {
          eventContentVersion: 1,
          sourceKind: 'APPOINTMENT_EVENT',
        },
      },
      {
        name: 'notification_scheduler_leases',
        key: { 'processing.leaseUntil': 1, reference: 1 },
        partialFilterExpression: {
          eventContentVersion: 1,
          status: 'PROCESSING',
        },
      },
    ],
  ],
];
export const reminderIndexesReady = (db, { planning = false } = {}) =>
  indexesReady(
    db,
    planning
      ? [
          [
            AppointmentReminder.collection.name,
            reminderIndexPlan[0][1].filter(
              ({ name }) => name === 'reminder_schedule_identity',
            ),
          ],
        ]
      : reminderIndexPlan,
  );

export const inboxIndexPlan = [
  [
    AppointmentInbox.collection.name,
    AppointmentInbox.schema
      .indexes()
      .map(([key, settings]) => ({ key, ...settings })),
  ],
];
export const adminIndexPlan = [
  [
    Notification.collection.name,
    [
      {
        name: 'notification_directory_created',
        key: { createdAt: -1, reference: -1 },
      },
      {
        name: 'notification_directory_appointment',
        key: { appointmentReference: 1, createdAt: -1, reference: -1 },
      },
    ],
  ],
  [
    AppointmentReminder.collection.name,
    [{ name: 'reminder_directory_due', key: { dueAt: -1, _id: -1 } }],
  ],
];
export const inboxIndexesReady = (db) => indexesReady(db, inboxIndexPlan);
export const adminNotificationIndexesReady = (db) =>
  indexesReady(db, adminIndexPlan);

export function syntheticNotificationDatabase(db) {
  const port = Number(process.env.MANITO_TEST_MONGO_PORT);
  const connection = db?.client.options;
  return (
    process.env.NODE_ENV === 'test' &&
    Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
    ![27017, 27655].includes(port) &&
    /^manito_appointment_test_[a-f0-9]{32}$/.test(db?.databaseName ?? '') &&
    connection?.replicaSet === 'manitoTest' &&
    connection?.directConnection === true &&
    connection?.hosts.length === 1 &&
    connection.hosts[0].host === '127.0.0.1' &&
    connection.hosts[0].port === port
  );
}

export async function verifySyntheticNotificationDatabase(db) {
  if (!syntheticNotificationDatabase(db)) return false;
  const host = '127.0.0.1:' + Number(process.env.MANITO_TEST_MONGO_PORT);
  const hello = await db.admin().command({ hello: 1 }, { timeoutMS: 2000 });
  return (
    hello.setName === 'manitoTest' &&
    hello.isWritablePrimary === true &&
    hello.hosts?.length === 1 &&
    hello.hosts[0] === host &&
    !hello.passives?.length &&
    !hello.arbiters?.length
  );
}

export async function installSyntheticNotificationIndexes(
  db,
  {
    delivery = false,
    events = false,
    reminders = false,
    management = false,
  } = {},
) {
  if (!(await verifySyntheticNotificationDatabase(db)))
    throw new Error('Dedicated loopback notification tests required.');
  return installIndexPlan(db, [
    ...notificationIndexPlan,
    ...(delivery ? deliveryIndexPlan : []),
    ...(events ? appointmentNotificationEventIndexPlan : []),
    ...(reminders ? reminderIndexPlan : []),
    ...(management ? [...inboxIndexPlan, ...adminIndexPlan] : []),
  ]);
}

export function notificationIndexesReady(db, { delivery = false } = {}) {
  return indexesReady(
    db,
    delivery
      ? [...notificationIndexPlan, ...deliveryIndexPlan]
      : notificationIndexPlan,
  );
}

export const appointmentNotificationEventIndexesReady = (db) =>
  indexesReady(db, appointmentNotificationEventIndexPlan);

async function indexesReady(db, plan) {
  const inventory = await inspectIndexPlan(db, plan, { maxTimeMS: 2000 });
  return inventory.every(({ existing, planned }) =>
    planned.every((index) =>
      existing.some((entry) => matchesCatalogIndex(entry, index)),
    ),
  );
}

export const notificationRuntimeDatabaseAllowed = (env, db) =>
  defenseEnabled(env)
    ? defenseDatabaseAllowed(env, db)
    : syntheticNotificationDatabase(db);

export const verifyNotificationRuntimeDatabase = (env, db) =>
  defenseEnabled(env)
    ? verifyDefenseDatabase(env, db, { application: false })
    : verifySyntheticNotificationDatabase(db);
