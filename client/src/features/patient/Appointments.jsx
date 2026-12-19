import { useState } from 'react';
import {
  CalendarDays,
  FolderHeart,
  UsersRound,
  ArrowRight,
} from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { EmptyState } from '../../components/feedback/Feedback.jsx';
import {
  ConfirmationDialog,
  Dialog,
} from '../../components/overlays/Overlays.jsx';
import { manilaTimestamp } from '../../utils/date-time.js';
import { ScheduleFields } from './Booking.jsx';
import {
  Facts,
  Heading,
  PatientLink,
  Restricted,
  ScheduleText,
  Status,
  usePatientCopy,
} from './ui.jsx';

const upcoming = (row, now) =>
  row.status === 'inProgress' ||
  (row.status === 'approved' &&
    new Date(manilaTimestamp(row.confirmed.date, row.confirmed.time)) > now);

export function AppointmentCard({
  row,
  profile,
  now,
  appointmentSection = 'appointments',
}) {
  const { p } = usePatientCopy();
  return (
    <SectionCard
      title={p(`type.${row.type}`)}
      actions={<Status status={row.status} />}
    >
      <p className="font-semibold">{profile.name}</p>
      <p className="text-muted">
        {row.id} · <ScheduleText value={row.confirmed ?? row.requested} />
      </p>
      {row.assigned && <p>{row.assigned}</p>}
      {row.confirmed && <p className="text-small text-muted">{p('rhu')}</p>}
      {row.status === 'approved' && !upcoming(row, now) && (
        <p>{p('overdue')}</p>
      )}
      {row.changes && (
        <p>
          {p(`event.${row.changes.kind}`)} · {p('status.pending')}
        </p>
      )}
      <PatientLink
        className="mt-3"
        to={`${appointmentSection}/${row.id}`}
        aria-label={`${p('viewAppointment')} ${row.id}`}
      >
        {p('viewAppointment')}
      </PatientLink>
    </SectionCard>
  );
}

export function Dashboard({ workspace, now }) {
  const { p } = usePatientCopy();
  const profile = workspace.profile();
  const overview = workspace.dashboard();
  const cards = [
    ['appointments', CalendarDays],
    ['records', FolderHeart],
    ['child-appointments', UsersRound],
  ];
  return (
    <>
      <Heading description={p('welcomeHelp')}>
        {p('welcome', { name: profile.name })}
      </Heading>
      <div className="patient-home-grid">
        <SectionCard
          className="patient-book-card"
          title={p('book')}
          description={p('bookingCard')}
        >
          <PatientLink primary to="appointments/new">
            <CalendarDays size={20} aria-hidden="true" />
            {p('book')}
          </PatientLink>
        </SectionCard>
        <div className="patient-home-visits mh-stack">
          {(overview.upcoming || !overview.pending.length) && (
            <h2 className="text-card font-bold">{p('upcomingAppointment')}</h2>
          )}
          {overview.upcoming ? (
            <AppointmentCard row={overview.upcoming} {...{ profile, now }} />
          ) : (
            !overview.pending.length && (
              <SectionCard
                title={p('emptyUpcoming')}
                description={p('emptyUpcomingHelp')}
              >
                <div className="mh-inline">
                  <PatientLink primary to="appointments/new">
                    {p('book')}
                  </PatientLink>
                  <PatientLink to="appointments">
                    {p('viewHistory')}
                  </PatientLink>
                </div>
              </SectionCard>
            )
          )}
          {overview.pending.length > 0 && (
            <SectionCard
              title={p('pendingCount', { count: overview.pending.length })}
              description={p('approvalHelp')}
            >
              <PatientLink to="appointments">
                {p('nav.appointments')}
              </PatientLink>
            </SectionCard>
          )}
          {overview.attention && (
            <SectionCard
              title={p('scheduleProposal')}
              description={p('proposalHelp')}
            >
              <PatientLink to={`appointments/${overview.attention.id}`}>
                {p('reviewProposal')}
              </PatientLink>
            </SectionCard>
          )}
        </div>
        <SectionCard className="patient-home-quick" title={p('quickAccess')}>
          <div className="patient-shortcuts">
            {cards.map(([id, Icon]) => (
              <PatientLink key={id} to={id}>
                <Icon aria-hidden="true" size={20} />
                <span>{p(`nav.${id}`)}</span>
                <ArrowRight aria-hidden="true" size={18} />
              </PatientLink>
            ))}
          </div>
        </SectionCard>
      </div>
      <SectionCard
        title={p('nav.settings/reminders')}
        description={p('reminderHelp')}
      >
        <div className="mh-inline">
          <PatientLink to="settings/reminders">
            {p('nav.settings/reminders')}
          </PatientLink>
          <PatientLink to="help">{p('nav.help')}</PatientLink>
        </div>
      </SectionCard>
    </>
  );
}

export function Appointments({
  workspace,
  now,
  appointmentSection = 'appointments',
}) {
  const { p } = usePatientCopy();
  const [filter, setFilter] = useState('all');
  const rows = workspace
    .appointments()
    .reverse()
    .filter((row) => {
      if (filter === 'upcoming') return upcoming(row, now);
      if (filter === 'pending') return row.status === 'pending';
      if (filter === 'past')
        return row.status !== 'pending' && !upcoming(row, now);
      return true;
    });
  return (
    <>
      <Heading description={p('appointmentsHelp')}>
        {p('nav.appointments')}
      </Heading>
      <div className="mh-inline items-end max-lm:grid max-lm:grid-cols-1">
        <PatientLink primary to={appointmentSection + '/new'}>
          {p('book')}
        </PatientLink>
        <label className="patient-filter">
          {p('filter')}
          <select
            className="mh-control"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            {['all', 'upcoming', 'pending', 'past'].map((key) => (
              <option key={key} value={key}>
                {p(`filterValue.${key}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rows.length ? (
        <div className="patient-card-grid">
          {rows.map((row) => (
            <AppointmentCard
              key={row.id}
              {...{ row, now }}
              profile={workspace.profile()}
              appointmentSection={appointmentSection}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title={p('emptyAppointments')}
          description={p('emptyUpcomingHelp')}
        />
      )}
    </>
  );
}

function Reschedule({ workspace, now, row, run, close }) {
  const { p } = usePatientCopy();
  const [value, setValue] = useState({ date: '', time: '' });
  const [error, setError] = useState('');
  return (
    <form
      className="mh-stack mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        const result = run('change', row.id, 'reschedule', {
          ...value,
          confirm: true,
        });
        if (result.error) setError(result.error);
        else close();
      }}
    >
      <p>
        {p('confirmed')}
        {' · '}
        <ScheduleText value={row.confirmed} />
      </p>
      <ScheduleFields
        {...{ workspace, now, value, error }}
        onChange={(delta) => {
          setError('');
          setValue((current) => ({ ...current, ...delta }));
        }}
      />
      <Button variant="primary" type="submit">
        {p('sendReschedule')}
      </Button>
    </form>
  );
}

export function AppointmentDetails({
  workspace,
  id,
  now,
  run,
  appointmentSection = 'appointments',
}) {
  const { p, stamp } = usePatientCopy();
  const [open, setOpen] = useState(false);
  const row = workspace.getAppointment(id);
  if (!row) return <Restricted />;
  const canChange = workspace.canChange(id);
  const canRespond =
    canChange &&
    row.proposal?.response === 'awaiting' &&
    new Date(manilaTimestamp(row.proposal.date, row.proposal.time)) > now;
  return (
    <>
      <Heading description={id}>{p('appointmentDetails')}</Heading>
      <SectionCard
        title={p(`type.${row.type}`)}
        actions={<Status status={row.status} />}
      >
        <Facts
          rows={[
            [p('patient'), workspace.profile().name],
            [p('preferredDoctor'), row.preferred || p('anyDoctor')],
            [p('assignedDoctor'), row.assigned || p('unassigned')],
            [p('requested'), <ScheduleText value={row.requested} />],
            [p('confirmed'), <ScheduleText value={row.confirmed} />],
            [p('reminderStatus'), p(`reminder.${row.reminder}`)],
          ]}
        />
        {row.status === 'approved' && !upcoming(row, now) && (
          <p className="patient-note mt-3">{p('overdue')}</p>
        )}
        {row.changes && (
          <p className="patient-note mt-3">
            {p(`event.${row.changes.kind}`)} · {p('status.pending')}
            {row.changes.date && (
              <>
                {' '}
                · <ScheduleText value={row.changes} />
              </>
            )}
          </p>
        )}
      </SectionCard>
      {row.proposal && (
        <SectionCard
          title={p('scheduleProposal')}
          description={p('proposalHelp')}
        >
          <Facts
            rows={[
              [p('confirmed'), <ScheduleText value={row.confirmed} />],
              [p('proposed'), <ScheduleText value={row.proposal} />],
              [p('statusLabel'), p(`response.${row.proposal.response}`)],
            ]}
          />
          {canRespond && (
            <div className="mh-inline mt-4">
              {['accepted', 'declinedProposal'].map((response) => (
                <ConfirmationDialog
                  key={response}
                  trigger={<Button>{p(`respond.${response}`)}</Button>}
                  title={p(`respond.${response}`)}
                  description={p('proposalHelp')}
                  confirmLabel={p(`respond.${response}`)}
                  onConfirm={() => run('respond', id, response, true)}
                />
              ))}
              <Button onClick={() => setOpen(true)}>
                {p('anotherSchedule')}
              </Button>
            </div>
          )}
        </SectionCard>
      )}
      {canChange && (
        <SectionCard
          title={p('appointmentActions')}
          description={p('changesHelp')}
        >
          <div className="mh-inline">
            <ConfirmationDialog
              trigger={<Button>{p('cancelRequest')}</Button>}
              title={p('cancelRequest')}
              description={p('changesHelp')}
              confirmLabel={p('sendCancellation')}
              onConfirm={() =>
                run('change', id, 'cancellation', { confirm: true })
              }
            />
            <Dialog
              title={p('rescheduleRequest')}
              description={p('changesHelp')}
              open={open}
              onOpenChange={setOpen}
              trigger={<Button>{p('rescheduleRequest')}</Button>}
            >
              {open && (
                <Reschedule
                  {...{ workspace, now, row, run }}
                  close={() => setOpen(false)}
                />
              )}
            </Dialog>
          </div>
        </SectionCard>
      )}
      <SectionCard title={p('appointmentHistory')}>
        <ol className="patient-timeline">
          {row.events.map(({ kind, at }, index) => (
            <li key={index}>
              <p className="font-semibold">{p(`event.${kind}`)}</p>
              <time dateTime={at} className="text-muted">
                {stamp(at)}
              </time>
            </li>
          ))}
        </ol>
      </SectionCard>
      <div>
        <PatientLink to={appointmentSection}>
          {p('nav.appointments')}
        </PatientLink>
      </div>
    </>
  );
}
