import { operationalCalendarDate } from '../../utils/date-time.js';
import { manilaTimestamp, shiftDate, statusAt } from './reporting.js';

export const demoAdmin = 'Demo Administrator';
export const reviewTimes = ['08:30', '09:30', '10:30', '13:30', '14:30'];
const pad = (value) => String(value).padStart(3, '0');

export function makePreviewData(today = operationalCalendarDate()) {
  const patients = Array.from({ length: 126 }, (_, index) => ({
    id: `P-${pad(index + 1)}`,
    name: `Demo Patient ${pad(index + 1)}`,
    registered: shiftDate(today, -((index * 11) % 93)),
    status: index % 17 ? 'active' : 'inactive',
    guardian: index % 11 === 0,
  }));
  const doctors = Array.from({ length: 8 }, (_, index) => ({
    id: `D-${pad(index + 1)}`,
    name: `Demo Doctor ${pad(index + 1)}`,
    started: shiftDate(today, -85 + index * 9),
    ended: index === 7 ? shiftDate(today, -4) : null,
    status: index === 7 ? 'inactive' : 'active',
  }));
  const dates = Array.from({ length: 90 }, (_, index) =>
    shiftDate(today, index - 78),
  );
  const appointments = dates.flatMap((date, day) => {
    const offset = day - 78;
    const count = offset === 0 ? 9 : 2 + ((day * day + 4) % 8);
    return Array.from({ length: count }, (_, index) => {
      const seed = day * 11 + index;
      const time = reviewTimes[index % reviewTimes.length];
      const status =
        offset < 0
          ? [
              'completed',
              'approved',
              'completed',
              'completed',
              'declined',
              'cancelled',
              'noShow',
              'pending',
            ][seed % 8]
          : index % 3 === 0
            ? 'pending'
            : 'approved';
      const submitted = manilaTimestamp(
        shiftDate(date, -Math.max(offset, 0) - (index % 3)),
        '07:00',
      );
      const events = [{ at: submitted, status: 'pending' }];
      if (status !== 'pending')
        events.push({
          at:
            status === 'approved' ? submitted : manilaTimestamp(date, '17:00'),
          status,
        });
      return {
        id: `APT-${pad(seed + 1)}`,
        patient: patients[seed % patients.length],
        doctor: index % 3 ? doctors[seed % 7] : null,
        date,
        time,
        submitted,
        type: index % 2 ? 'followUp' : 'sampleVisit',
        events,
      };
    });
  });
  const reminders = appointments
    .filter((entry, index) => entry.date <= today && index % 3 === 0)
    .map((entry, index) => ({
      id: `SMS-${pad(index + 1)}`,
      appointment: entry.id,
      recipient: '+63 ••• ••• 0000',
      scheduled: manilaTimestamp(entry.date, '08:00'),
      updated: manilaTimestamp(entry.date, '08:15'),
      status: ['sent', 'delivered', 'delivered', 'queued', 'failed'][index % 5],
    }));
  const users = [
    { id: 'U-001', name: demoAdmin, role: 'ADMIN', status: 'active' },
    ...doctors
      .slice(0, 6)
      .map(({ id, name, status }) => ({ id, name, role: 'DOCTOR', status })),
    ...patients
      .slice(0, 8)
      .map(({ id, name, status }) => ({ id, name, role: 'PATIENT', status })),
  ];
  const audit = [
    'accounts',
    'appointments',
    'patients',
    'reminders',
    'configuration',
  ].map((category, index) => ({
    id: `AUD-${index + 1}`,
    at: manilaTimestamp(shiftDate(today, -index), '09:30'),
    actor: 'U-001',
    category,
    action: 'viewed',
    result: 'recorded',
  }));
  return { patients, doctors, appointments, reminders, users, audit };
}

export function getNotifications(data, today) {
  const pending = data.appointments
    .filter((entry) => statusAt(entry, today) === 'pending')
    .slice(-3)
    .toReversed();
  const failed = data.reminders
    .filter((entry) => entry.status === 'failed')
    .slice(-2)
    .toReversed();
  return [
    ...pending.map((entry) => ({
      id: entry.id,
      kind: 'pending',
      at: entry.submitted,
      path: 'appointments?status=pending',
    })),
    ...failed.map((entry) => ({
      id: entry.id,
      kind: 'failed',
      at: entry.updated,
      path: 'sms?status=failed',
    })),
    {
      id: 'preview-sys',
      kind: 'system',
      at: manilaTimestamp(today, '08:00'),
      path: 'settings',
    },
  ].toSorted((a, b) => b.at.localeCompare(a.at));
}

export function reviewAppointment(data, id, decision, at) {
  const entry = data.appointments.find((item) => item.id === id);
  if (!entry || statusAt(entry, at.slice(0, 10)) !== 'pending') return data;
  const { status, date, time, reason } = decision;
  const event = {
    at,
    status,
    ...(date && { date, time }),
    ...(reason && { reason }),
  };
  return {
    ...data,
    appointments: data.appointments.map((item) =>
      item.id === id ? { ...item, events: [...item.events, event] } : item,
    ),
    audit: [
      {
        id: `DEMO-REVIEW-${data.audit.length + 1}`,
        at,
        actor: 'U-001',
        category: 'appointments',
        action: status,
        result: 'recorded',
      },
      ...data.audit,
    ],
  };
}
