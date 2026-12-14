import { z } from 'zod';
import { appointmentStatuses } from '@manito/shared';
import {
  manilaTimestamp,
  operationalCalendarDate,
  parseCalendarDate,
  shiftDate,
} from '../../utils/date-time.js';
import { ageOn } from '../auth/validation.js';
import { normalizePhilippineMobile } from '../../utils/phone.js';

export const account = Object.freeze({
  id: 'ACC-DEMO-001',
  name: 'Demo Patient 001',
  mobile: '+63 ••• ••• ••••',
});
export const types = ['sampleVisit', 'followUp'];
export const doctors = ['Demo Doctor 001', 'Demo Doctor 002'];
const times = ['09:00', '10:30', '14:00'];
const primary = 'PAT-DEMO-001';
const dependent = 'PAT-DEMO-002';
const unrelated = 'PAT-DEMO-004';
const dateTime = (date, time) => ({ date, time });
const instant = ({ date, time }) => Date.parse(manilaTimestamp(date, time));
const fields = z.strictObject({
  patientId: z.string(),
  type: z.enum(types),
  doctor: z.string(),
  date: z.string(),
  time: z.string(),
});
const dependentSchema = z.strictObject({
  first: z.string().trim().min(1).max(60),
  last: z.string().trim().min(1).max(60),
  birth: z.string(),
  relation: z.enum(['parent', 'guardian']),
  acknowledge: z.literal(true),
});

export function preferredDoctors(type) {
  return type === 'sampleVisit'
    ? doctors
    : type === 'followUp'
      ? [doctors[1]]
      : [];
}

export function createPatientWorkspace(
  clock = () => new Date(),
  empty = false,
) {
  let optionalReminders = true;
  const today = operationalCalendarDate(clock());
  const profiles = [
    {
      id: primary,
      name: account.name,
      relation: 'myself',
      accountId: account.id,
      status: 'authorized',
      birth: '1987-04-15',
    },
    {
      id: dependent,
      name: 'Demo Dependent 001',
      relation: 'child',
      accountId: account.id,
      status: 'authorized',
      birth: '2016-04-15',
    },
    {
      id: 'PAT-DEMO-003',
      name: 'Demo Dependent 002',
      relation: 'child',
      accountId: account.id,
      status: 'verification',
    },
    {
      id: unrelated,
      name: 'Demo Patient 004',
      accountId: 'ACC-DEMO-002',
      status: 'authorized',
      birth: '1986-04-15',
    },
  ];
  const at = new Date(
    manilaTimestamp(shiftDate(today, -1), '10:00'),
  ).toISOString();
  const rows = empty
    ? []
    : [
        [primary, 'approved', 1],
        [primary, 'pending', 2],
        [primary, 'completed', -6],
        [primary, 'cancelled', -9],
        [primary, 'declined', -12],
        [dependent, 'approved', 3],
        [unrelated, 'approved', 1],
        [primary, 'noShow', -15],
        [primary, 'approved', -1],
      ].map(([patientId, status, offset], index) => {
        const scheduled = dateTime(shiftDate(today, offset), '09:00');
        return {
          id: `APT-DEMO-00${index + 1}`,
          patientId,
          status,
          type: index % 2 ? 'followUp' : 'sampleVisit',
          requested: scheduled,
          confirmed: ['approved', 'completed', 'cancelled', 'noShow'].includes(
            status,
          )
            ? { ...scheduled }
            : null,
          assigned: ['approved', 'completed', 'cancelled', 'noShow'].includes(
            status,
          )
            ? doctors[0]
            : '',
          preferred: '',
          changes: null,
          reminder: index === 0 ? 'scheduled' : 'unavailable',
          proposal:
            index === 0
              ? {
                  ...dateTime(shiftDate(today, 2), '14:00'),
                  response: 'awaiting',
                }
              : null,
          events: [
            {
              kind: 'submitted',
              at: new Date(
                manilaTimestamp(
                  shiftDate(today, Math.min(offset - 1, -2)),
                  '09:00',
                ),
              ).toISOString(),
            },
            ...(status === 'pending'
              ? []
              : [
                  {
                    kind: status,
                    at: new Date(
                      manilaTimestamp(
                        shiftDate(today, Math.min(offset, -1)),
                        '10:00',
                      ),
                    ).toISOString(),
                  },
                ]),
            ...(index === 0 ? [{ kind: 'proposal', at }] : []),
          ],
        };
      });
  const records = empty
    ? []
    : [
        {
          id: 'REC-DEMO-001',
          patientId: primary,
          released: true,
          grant: account.id,
          encounter: 'CON-DEMO-001',
          date: shiftDate(today, -6),
          releasedAt: shiftDate(today, -5),
          doctor: doctors[0],
          content: 'sampleSummary',
        },
        {
          id: 'REC-DEMO-002',
          patientId: primary,
          released: false,
          content: 'Private synthetic draft',
        },
        {
          id: 'REC-DEMO-003',
          patientId: dependent,
          released: true,
          grant: null,
          content: 'Restricted synthetic dependent content',
        },
        {
          id: 'REC-DEMO-004',
          patientId: unrelated,
          released: true,
          grant: 'ACC-DEMO-002',
          content: 'Unrelated synthetic content',
        },
      ];
  const notices = empty
    ? []
    : [
        ['confirmation', 'APT-DEMO-001'],
        ['scheduleChange', 'APT-DEMO-001'],
        ['reminder', 'APT-DEMO-001'],
        ['confirmation', 'APT-DEMO-006'],
        ['confirmation', 'APT-DEMO-007'],
      ].map(([kind, id], index) => ({
        id: `NOTICE-DEMO-${index + 1}`,
        kind,
        appointmentId: id,
        at,
        read: false,
      }));
  const submitted = new Map();
  const contact = {};
  const corrections = new Set();
  const childRequests = () =>
    profiles
      .filter(
        (profile) => profile.accountId === account.id && profile.id !== primary,
      )
      .map(({ id, name, relation, status }) => ({
        id,
        name,
        relation,
        status,
      }));
  function authorized(id) {
    return profiles.find(
      (entry) =>
        entry.id === id &&
        entry.accountId === account.id &&
        entry.status === 'authorized' &&
        (id === primary || isMinor(entry.birth)),
    );
  }
  const isMinor = (birth) => {
    const age = ageOn(birth, operationalCalendarDate(clock()));
    return age !== null && age < 18;
  };
  const eligibleChildren = () =>
    childRequests().filter(({ id }) => authorized(id));
  function view(active) {
    const getProfile = () => {
      const { id, name, relation, birth } = authorized(active);
      return { id, name, relation, birth };
    };
    const findAppointment = (id) =>
      rows.find(
        (item) =>
          item.id === id &&
          item.patientId === active &&
          authorized(item.patientId) &&
          appointmentStatuses.includes(item.status),
      );
    const findRecord = (id) =>
      records.find(
        (item) =>
          item.id === id &&
          item.patientId === active &&
          authorized(item.patientId) &&
          item.released === true &&
          item.grant === account.id,
      );
    const getAppointments = () =>
      rows
        .filter(({ id }) => findAppointment(id))
        .map((row) => structuredClone(row));
    const notifications = () =>
      notices
        .filter(({ appointmentId }) => findAppointment(appointmentId))
        .map((row) => ({ ...row }));
    function event(entry, kind) {
      entry.events.push({ kind, at: clock().toISOString() });
    }
    function notify(entry, kind) {
      notices.push({
        id: `NOTICE-DEMO-${notices.length + 1}`,
        kind,
        appointmentId: entry.id,
        at: clock().toISOString(),
        read: false,
      });
    }
    function slots(date) {
      const first = operationalCalendarDate(clock());
      if (
        empty ||
        !parseCalendarDate(date) ||
        date < first ||
        date > shiftDate(first, 10) ||
        parseCalendarDate(date).getUTCDay() === 0
      )
        return [];
      return times
        .filter((time) => instant({ date, time }) > clock().getTime())
        .map((time) => ({ id: time, time }));
    }
    function canChange(id) {
      const row = findAppointment(id);
      return Boolean(
        row?.status === 'approved' &&
        row.confirmed &&
        instant(row.confirmed) > clock().getTime() &&
        !row.changes,
      );
    }
    function change(id, kind, values = {}) {
      const row = findAppointment(id);
      if (
        !canChange(id) ||
        !['cancellation', 'reschedule'].includes(kind) ||
        values.confirm !== true
      )
        return { error: 'changeUnavailable' };
      if (
        kind === 'reschedule' &&
        (!slots(values.date).some(({ id }) => id === values.time) ||
          (row.confirmed.date === values.date &&
            row.confirmed.time === values.time))
      )
        return { error: 'slotUnavailable' };
      row.changes = {
        kind,
        status: 'pending',
        ...(kind === 'reschedule' && dateTime(values.date, values.time)),
      };
      if (row.proposal?.response === 'awaiting')
        row.proposal.response = 'alternative';
      event(row, kind);
      notify(row, 'update');
      return { id };
    }
    return {
      profile: getProfile,
      eligibleChildren,
      childRequests,
      slots,
      canChange,
      appointments: getAppointments,
      getAppointment: (id) => {
        const row = findAppointment(id);
        return row ? structuredClone(row) : undefined;
      },
      getRecord: (id) => {
        const row = findRecord(id);
        return row ? { ...row } : undefined;
      },
      summaries: () =>
        records
          .filter(({ id }) => findRecord(id))
          .map(({ id, date, encounter }) => ({ id, date, encounter })),
      notifications,
      forChild(id) {
        if (id !== primary && authorized(id)) return view(id);
      },
      dashboard() {
        const all = getAppointments();
        const upcoming = all
          .filter(
            (row) =>
              row.status === 'inProgress' ||
              (row.status === 'approved' &&
                instant(row.confirmed) > clock().getTime()),
          )
          .sort(
            (a, b) =>
              Number(b.status === 'inProgress') -
                Number(a.status === 'inProgress') ||
              instant(a.confirmed) - instant(b.confirmed),
          );
        return {
          upcoming: upcoming[0],
          pending: all.filter(({ status }) => status === 'pending'),
          attention: all.find((row) => row.proposal?.response === 'awaiting'),
        };
      },
      book(input, token) {
        if (typeof token !== 'object' || token === null)
          return { error: 'invalidBooking' };
        const parsed = fields.safeParse(input);
        if (
          !parsed.success ||
          input.patientId !== active ||
          !authorized(input.patientId)
        )
          return { error: 'invalidBooking' };
        if (submitted.has(token)) {
          const previous = submitted.get(token);
          return previous.patientId === input.patientId
            ? { id: previous.id, patientId: previous.patientId }
            : { error: 'invalidBooking' };
        }
        if (
          (input.doctor &&
            !preferredDoctors(input.type).includes(input.doctor)) ||
          !slots(input.date).some(({ id }) => id === input.time)
        )
          return { error: 'slotUnavailable' };
        const row = {
          id: `APT-DEMO-${String(rows.length + 1).padStart(3, '0')}`,
          patientId: input.patientId,
          type: input.type,
          status: 'pending',
          requested: dateTime(input.date, input.time),
          preferred: input.doctor,
          assigned: '',
          confirmed: null,
          reminder: 'unavailable',
          events: [],
        };
        event(row, 'submitted');
        rows.push(row);
        submitted.set(token, row);
        notify(row, 'update');
        return { id: row.id, patientId: row.patientId };
      },
      change,
      respond(id, response, acknowledged) {
        const row = findAppointment(id);
        if (
          !canChange(id) ||
          row.proposal?.response !== 'awaiting' ||
          instant(row.proposal) <= clock().getTime() ||
          acknowledged !== true ||
          !['accepted', 'declinedProposal'].includes(response)
        )
          return { error: 'changeUnavailable' };
        row.proposal.response = response;
        event(row, response);
        notify(row, 'update');
        return { id };
      },
      requestDependent(input) {
        const parsed = dependentSchema.safeParse(input);
        if (!parsed.success || !isMinor(input.birth))
          return { error: 'invalidDependent' };
        profiles.push({
          id: `PAT-DEMO-${String(profiles.length + 1).padStart(3, '0')}`,
          name: `${parsed.data.first} ${parsed.data.last}`,
          relation: parsed.data.relation,
          accountId: account.id,
          status: 'verification',
        });
        return { ok: true };
      },
      markRead(id) {
        if (notifications().some((item) => item.id === id))
          notices.find((item) => item.id === id).read = true;
      },
      markAll() {
        notifications().forEach(({ id }) => {
          notices.find((item) => item.id === id).read = true;
        });
      },
      reminders: () => ({ enabled: optionalReminders, mobile: account.mobile }),
      setReminders(value) {
        if (typeof value === 'boolean') optionalReminders = value;
      },
      corrections: () => corrections.has(active),
      requestCorrection() {
        corrections.add(active);
        return { ok: true };
      },
      contact: () => ({ ...contact }),
      requestContact(kind, value) {
        let pending;
        if (kind === 'mobile' && normalizePhilippineMobile(value))
          pending = 'verification';
        if (kind === 'email' && z.email().safeParse(value).success)
          pending = 'verification';
        if (!pending) return { error: 'invalidContact' };
        contact[kind] = pending;
        return { ok: true };
      },
    };
  }
  return view(primary);
}
