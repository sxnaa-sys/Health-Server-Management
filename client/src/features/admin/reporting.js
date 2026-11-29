import { appointmentStatuses as statuses } from '@manito/shared';
import {
  operationalCalendarDate,
  shiftDate,
  manilaTimestamp,
  parseCalendarDate,
  toCalendarDate,
} from '../../utils/date-time.js';

export { appointmentStatuses as statuses } from '@manito/shared';
export const reminderStatuses = ['queued', 'sent', 'delivered', 'failed'];
const dayMs = 86400000;
export const presets = ['today', 'week', 'month', 'custom'];

export function reportingRange(preset, today = operationalCalendarDate()) {
  if (preset === 'today') return { start: today, end: today };
  const date = parseCalendarDate(today);
  if (preset === 'week') {
    const start = shiftDate(today, -((date.getUTCDay() + 6) % 7));
    return { start, end: shiftDate(start, 6) };
  }
  date.setUTCDate(1);
  const start = toCalendarDate(date);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return { start, end: shiftDate(toCalendarDate(date), -1) };
}
export function validRange({ start, end }) {
  return Boolean(
    parseCalendarDate(start) && parseCalendarDate(end) && start <= end,
  );
}
export function inRange(date, range) {
  return date >= range.start && date <= range.end;
}

export function statusAt(appointment, end) {
  return appointment.events.findLast((event) => event.at.slice(0, 10) <= end)
    ?.status;
}
export function scheduledAt(appointment, end) {
  return (
    appointment.events.findLast(
      (event) => event.date && event.at.slice(0, 10) <= end,
    ) ?? appointment
  );
}

export function getDashboardOverview(data, range, today) {
  const appointments = data.appointments.flatMap((entry) => {
    const status = statusAt(entry, range.end);
    const scheduled = scheduledAt(entry, range.end);
    return status && inRange(scheduled.date, range)
      ? [{ ...entry, ...scheduled, status }]
      : [];
  });
  const metrics = [
    data.patients.filter((entry) => entry.registered <= range.end).length,
    data.appointments.filter(
      (entry) =>
        scheduledAt(entry, today).date === today &&
        statusAt(entry, today) === 'approved',
    ).length,
    data.appointments.filter(
      (entry) => statusAt(entry, range.end) === 'pending',
    ).length,
    data.doctors.filter(
      (entry) =>
        entry.started <= range.end && (!entry.ended || entry.ended > range.end),
    ).length,
    data.appointments.filter((entry) =>
      entry.events.some(
        ({ at, status }) =>
          status === 'completed' && inRange(at.slice(0, 10), range),
      ),
    ).length,
    data.reminders.filter(
      (entry) =>
        ['sent', 'delivered'].includes(entry.status) &&
        inRange(entry.updated.slice(0, 10), range),
    ).length,
  ];
  return {
    metrics,
    appointments,
    recent: appointments
      .toSorted((a, b) => b.submitted.localeCompare(a.submitted))
      .slice(0, 6),
  };
}

export function appointmentDistribution(rows) {
  const counts = Object.fromEntries(statuses.map((status) => [status, 0]));
  for (const row of rows) counts[row.status]++;
  return statuses.map((status) => ({
    status,
    count: counts[status],
    percent: rows.length ? (counts[status] * 100) / rows.length : 0,
  }));
}

export function appointmentBuckets(rows, { start, end }) {
  const length =
    Math.round((parseCalendarDate(end) - parseCalendarDate(start)) / dayMs) + 1;
  const block = length > 70 ? Math.ceil(length / 12) : length > 14 ? 7 : 1;
  const buckets =
    length === 1
      ? ['00:00', '06:00', '12:00', '18:00'].map((time) => ({
          time,
          approved: 0,
          completed: 0,
        }))
      : Array.from({ length: Math.ceil(length / block) }, (_, index) => ({
          start: shiftDate(start, index * block),
          end: shiftDate(start, Math.min(length - 1, (index + 1) * block - 1)),
          approved: 0,
          completed: 0,
        }));
  for (const entry of rows) {
    if (
      !['approved', 'completed'].includes(entry.status) ||
      !inRange(entry.date, { start, end })
    )
      continue;
    const index =
      length === 1
        ? Math.floor(Number(entry.time.slice(0, 2)) / 6)
        : Math.floor(
            Math.round(
              (parseCalendarDate(entry.date) - parseCalendarDate(start)) /
                dayMs,
            ) / block,
          );
    buckets[index][entry.status]++;
  }
  return buckets;
}

export { shiftDate, manilaTimestamp };
