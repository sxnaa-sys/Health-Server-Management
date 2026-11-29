import {
  manilaTimestamp,
  operationalCalendarDate,
  shiftDate,
} from '../../utils/date-time.js';

export const doctor = Object.freeze({
  id: 'DOC-DEMO-001',
  name: 'Demo Doctor 001',
});
const otherDoctor = 'DOC-DEMO-002';
const id = (type, index) => `${type}-DEMO-${String(index).padStart(3, '0')}`;

export function makeDoctorData(now) {
  const today = operationalCalendarDate(now);
  const previous = shiftDate(today, -1);
  const patients = Array.from({ length: 6 }, (_, index) => ({
    id: id('PAT', index + 1),
    name: id('Demo Patient', index + 1).replace('-DEMO-', ' '),
    ...(index === 1 && { guardian: 'demoGuardian' }),
  }));
  const appointments = [
    [today, '08:00', '08:30', 'noShow', 0],
    [today, '09:00', '09:30', 'completed', 1],
    [today, '10:30', '11:00', 'inProgress', 0],
    [today, '11:00', '11:30', 'approved', 2],
    [today, '14:00', '14:30', 'approved', 3],
    [today, '15:30', '16:00', 'approved', 1],
    [today, '14:15', '14:45', 'cancelled', 3],
    [previous, '13:00', '13:30', 'completed', 2],
    [shiftDate(today, 1), '09:30', '10:00', 'approved', 0],
    [today, '11:30', '12:00', 'inProgress', 5, otherDoctor],
    [today, '16:00', '16:30', 'declined', 0],
    [today, '17:00', '17:30', 'pending', 0],
    [previous, '10:00', '10:30', 'completed', 4, otherDoctor],
  ].map(([date, start, end, status, patient, doctorId = doctor.id], index) => {
    // Seed past state changes only when their demo timestamps have elapsed.
    const startedAt = new Date(manilaTimestamp(date, start)).toISOString();
    const scheduledCompletion = new Date(
      manilaTimestamp(date, end),
    ).toISOString();
    const events = [
      {
        status: 'approved',
        at: new Date(
          manilaTimestamp(shiftDate(date, -1), '12:00'),
        ).toISOString(),
      },
    ];
    if (
      ['inProgress', 'completed'].includes(status) &&
      Date.parse(startedAt) <= now.getTime()
    ) {
      events.push({ status: 'inProgress', at: startedAt });
    }
    if (
      (status === 'completed' &&
        Date.parse(scheduledCompletion) <= now.getTime()) ||
      (status === 'noShow' && Date.parse(scheduledCompletion) <= now.getTime())
    ) {
      events.push({ status, at: scheduledCompletion });
    }
    if (['cancelled', 'declined', 'pending'].includes(status))
      events[0].status = status;
    return {
      id: id('APT', index + 1),
      patientId: patients[patient].id,
      doctorId,
      date,
      start,
      end,
      type: index % 2 ? 'followUp' : 'sampleVisit',
      status: events.at(-1).status,
      events,
    };
  });
  const consultations = appointments.flatMap((appointment, index) => {
    const started = appointment.events.find(
      ({ status }) => status === 'inProgress',
    );
    if (!started) return [];
    return [
      {
        id: id('CON', index + 1),
        appointmentId: appointment.id,
        patientId: appointment.patientId,
        doctorId: appointment.doctorId,
        startedAt: started.at,
        authorized: index !== 7,
        status: appointment.status === 'completed' ? 'finalized' : 'notStarted',
        notes:
          appointment.status === 'completed'
            ? { summary: 'Synthetic encounter documentation example.' }
            : {},
      },
    ];
  });
  // An outstanding, authorized prior-day encounter exercises documentation carryover.
  const prior = appointments[7];
  const startedAt = new Date(manilaTimestamp(previous, '15:00')).toISOString();
  const earlier = {
    ...prior,
    id: id('APT', 14),
    status: 'inProgress',
    start: '15:00',
    end: '15:30',
    events: [prior.events[0], { status: 'inProgress', at: startedAt }],
  };
  appointments.push(earlier, {
    id: id('APT', 15),
    doctorId: doctor.id,
    patientId: patients[0].id,
    date: previous,
    start: '16:00',
    end: '16:30',
    type: 'followUp',
    status: 'approved',
    events: [{ ...prior.events[0] }],
  });
  consultations.push({
    id: id('CON', 14),
    appointmentId: earlier.id,
    patientId: earlier.patientId,
    doctorId: doctor.id,
    startedAt: earlier.events[1].at,
    authorized: true,
    status: 'draft',
    notes: { summary: 'Synthetic draft for workflow review.' },
    savedAt: earlier.events[1].at,
  });
  return {
    patients,
    appointments,
    consultations,
    relationships: patients.map(({ id }, index) => ({
      patientId: id,
      doctorId: index < 4 ? doctor.id : otherDoctor,
      clinical: id !== 'PAT-DEMO-004',
    })),
    blocks: Array.from({ length: 15 }, (_, offset) =>
      shiftDate(today, offset - 7),
    ).flatMap((date) => [
      { date, start: '08:00', end: '12:00', type: 'available' },
      { date, start: '12:00', end: '13:00', type: 'unavailable' },
      { date, start: '13:00', end: '17:00', type: 'available' },
    ]),
    requests: [],
    read: [],
    notices: [
      {
        id: 'assignment',
        category: 'assignment',
        path: 'appointments/APT-DEMO-004',
        at: appointments[3].events[0].at,
      },
      {
        id: 'schedule',
        category: 'scheduleChange',
        path: 'schedule',
        at: appointments[3].events[0].at,
      },
    ],
  };
}
