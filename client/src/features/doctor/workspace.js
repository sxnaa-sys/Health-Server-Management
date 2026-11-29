import { z } from 'zod';
import {
  manilaTimestamp,
  operationalCalendarDate,
  parseCalendarDate,
} from '../../utils/date-time.js';
import { doctor, makeDoctorData } from './fixtures.js';

export const noteFields = [
  'concern',
  'observations',
  'summary',
  'followUp',
  'additional',
];
const notesSchema = z.strictObject(
  Object.fromEntries(
    noteFields.map((field) => [field, z.string().trim().max(2000).optional()]),
  ),
);
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const changeTypes = [
  'unavailable',
  'additionalAvailability',
  'adjustment',
];
const requestSchema = z.strictObject({
  date: z.string().refine((value) => Boolean(parseCalendarDate(value))),
  start: time,
  end: time,
  type: z.enum(changeTypes),
  reason: z.string().trim().min(1).max(400),
});
const confirmed = ['approved', 'inProgress', 'completed', 'noShow'];
const byTime = (a, b) =>
  a.date.localeCompare(b.date) || a.start.localeCompare(b.start);
const plannedAt = ({ date, start }) => Date.parse(manilaTimestamp(date, start));
const validId = (prefix, id) =>
  typeof id === 'string' && new RegExp(`^${prefix}-DEMO-\\d{3}$`).test(id);

export function doctorMetrics(appointments, consultations, now) {
  const today = operationalCalendarDate(now);
  const timeline = appointments.filter(
    ({ date, status }) =>
      date === today && status !== 'pending' && status !== 'declined',
  );
  const remaining = appointments.filter(({ status }) => status === 'approved');
  const pending = consultations.filter(({ status }) => status !== 'finalized');
  const upcoming = timeline.filter(
    (entry) => entry.status === 'approved' && plannedAt(entry) > now.getTime(),
  );
  return {
    today,
    timeline,
    pending,
    counts: [
      timeline.filter(({ status }) => confirmed.includes(status)).length,
      upcoming.length,
      appointments.filter(({ events }) =>
        events.some(
          ({ at, status }) =>
            status === 'completed' &&
            operationalCalendarDate(new Date(at)) === today,
        ),
      ).length,
      pending.length,
    ],
    active: timeline.find(({ status }) => status === 'inProgress'),
    next: remaining.find((entry) => plannedAt(entry) > now.getTime()),
    overdue: remaining.find(
      (entry) => entry.date === today && plannedAt(entry) <= now.getTime(),
    ),
  };
}

export function appointmentLabel(entry, now) {
  if (entry.status !== 'approved') return entry.status;
  return plannedAt(entry) <= now.getTime() ? 'awaiting' : 'upcoming';
}

export function createWorkspace(clock = () => new Date(), empty = false) {
  const seed = makeDoctorData(clock());
  const data = empty
    ? {
        ...seed,
        appointments: [],
        consultations: [],
        relationships: [],
        notices: [],
        blocks: [],
      }
    : seed;
  function relationship(patientId) {
    return data.relationships.find(
      (entry) => entry.doctorId === doctor.id && entry.patientId === patientId,
    );
  }
  function appointment(id) {
    return validId('APT', id)
      ? data.appointments.find(
          (entry) => entry.id === id && entry.doctorId === doctor.id,
        )
      : undefined;
  }
  function consultation(id) {
    if (!validId('CON', id)) return undefined;
    return data.consultations.find(
      (entry) =>
        entry.id === id &&
        entry.doctorId === doctor.id &&
        entry.authorized &&
        relationship(entry.patientId)?.clinical &&
        appointment(entry.appointmentId)?.patientId === entry.patientId,
    );
  }
  const nameOf = (patientId) =>
    data.patients.find((entry) => entry.id === patientId)?.name;
  const projectAppointment = (entry) =>
    entry && {
      ...entry,
      events: entry.events.map((event) => ({ ...event })),
      name: nameOf(entry.patientId),
      consultationId: data.consultations.find(
        (record) =>
          record.appointmentId === entry.id && consultation(record.id),
      )?.id,
    };
  const projectConsultation = (record) =>
    record && {
      ...record,
      notes: { ...record.notes },
      name: nameOf(record.patientId),
    };
  const appointments = () =>
    data.appointments
      .filter(({ id }) => appointment(id))
      .map(projectAppointment)
      .sort(byTime);
  const consultations = () =>
    data.consultations
      .filter(({ id }) => consultation(id))
      .map(({ notes: _notes, ...record }) => ({
        ...record,
        name: nameOf(record.patientId),
      }))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  function patient(id) {
    if (!validId('PAT', id) || !relationship(id)) return undefined;
    const assigned = appointments().filter(({ patientId }) => patientId === id);
    if (!assigned.length) return undefined;
    const clinical = relationship(id).clinical;
    const profile = data.patients.find((entry) => entry.id === id);
    return {
      id,
      name: profile.name,
      clinical,
      appointments: assigned,
      guardian: clinical ? profile.guardian : undefined,
      history: consultations().filter(({ patientId }) => patientId === id),
    };
  }
  function transition(entry, status) {
    entry.status = status;
    const at = clock().toISOString();
    entry.events.push({ status, at });
    return at;
  }
  function eligible(id, action) {
    const entry = appointment(id);
    if (!entry) return false;
    if (action === 'start')
      return (
        entry.status === 'approved' &&
        relationship(entry.patientId)?.clinical &&
        !data.consultations.some((record) => record.appointmentId === id)
      );
    if (action === 'noShow')
      return (
        entry.status === 'approved' && plannedAt(entry) < clock().getTime()
      );
    if (action === 'complete')
      return (
        entry.status === 'inProgress' &&
        data.consultations.some(
          (record) =>
            record.appointmentId === id &&
            consultation(record.id) &&
            record.status !== 'finalized',
        )
      );
    return false;
  }
  function updateNotes(id, input, complete, confirmedAction) {
    const record = consultation(id);
    if (!record || !eligible(record.appointmentId, 'complete'))
      return { error: 'restricted' };
    const parsed = notesSchema.safeParse(input);
    if (!parsed.success) return { error: 'invalidNotes' };
    if (complete && (!confirmedAction || !parsed.data.summary))
      return { error: 'requiredSummary' };
    record.notes = parsed.data;
    record.savedAt = clock().toISOString();
    record.status = complete ? 'finalized' : 'draft';
    if (complete) transition(appointment(record.appointmentId), 'completed');
    return { id };
  }
  function conflicts({ date, start, end }) {
    return appointments()
      .filter(
        (entry) =>
          entry.date === date &&
          ['approved', 'inProgress'].includes(entry.status) &&
          entry.start < end &&
          start < entry.end,
      )
      .map(({ id }) => id);
  }
  function notifications() {
    return [
      ...data.notices,
      ...consultations()
        .filter(({ status }) => status !== 'finalized')
        .map(({ id, startedAt }) => ({
          id,
          category: 'documentation',
          path: `consultations/${id}`,
          at: startedAt,
        })),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((notice) => ({ ...notice, read: data.read.includes(notice.id) }));
  }
  return {
    appointments,
    consultations,
    patient,
    eligible,
    conflicts,
    notifications,
    getAppointment: (id) => projectAppointment(appointment(id)),
    getConsultation: (id) => projectConsultation(consultation(id)),
    patients: () =>
      data.relationships
        .map(({ patientId }) => patient(patientId))
        .filter(Boolean),
    blocks: () => data.blocks.map((block) => ({ ...block })),
    requests: () =>
      data.requests.map((entry) => ({
        ...entry,
        conflicts: [...entry.conflicts],
      })),
    dashboard: () => doctorMetrics(appointments(), consultations(), clock()),
    start(id, present) {
      if (present !== true || !eligible(id, 'start'))
        return { error: 'invalidTransition' };
      const entry = appointment(id);
      const startedAt = transition(entry, 'inProgress');
      const consultationId = id.replace('APT', 'CON');
      data.consultations.push({
        id: consultationId,
        appointmentId: id,
        patientId: entry.patientId,
        doctorId: doctor.id,
        authorized: true,
        status: 'notStarted',
        startedAt,
        notes: {},
      });
      return { id: consultationId };
    },
    save: (id, notes) => updateNotes(id, notes, false),
    complete: (id, notes, acknowledged) =>
      updateNotes(id, notes, true, acknowledged === true),
    noShow(id, acknowledged) {
      if (acknowledged !== true || !eligible(id, 'noShow'))
        return { error: 'invalidTransition' };
      transition(appointment(id), 'noShow');
      return { id };
    },
    request(input) {
      const parsed = requestSchema.safeParse(input);
      if (!parsed.success)
        return {
          error: 'invalidRequest',
          fields: parsed.error.issues.map(({ path }) => path[0]),
        };
      const value = parsed.data;
      if (value.date < operationalCalendarDate(clock()))
        return { error: 'invalidRequest', fields: ['date'] };
      if (value.start >= value.end)
        return { error: 'invalidRange', fields: ['end'] };
      const id = `REQ-DEMO-${data.requests.length + 1}`;
      data.requests.push({
        ...value,
        id,
        status: 'pendingReview',
        conflicts: conflicts(value),
      });
      return { id };
    },
    markRead(id) {
      if (notifications().some((notice) => notice.id === id))
        data.read.push(id);
    },
    markAllRead() {
      data.read = notifications().map(({ id }) => id);
    },
  };
}
