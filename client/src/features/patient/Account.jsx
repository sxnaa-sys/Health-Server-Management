import { useState } from 'react';
import { CalendarCheck, CalendarClock, Bell, Info } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { LanguageSelector } from '../../components/LanguageSelector.jsx';
import { EmptyState } from '../../components/feedback/Feedback.jsx';
import { TextInput } from '../../components/forms/Fields.jsx';
import {
  Dialog,
  ConfirmationDialog,
} from '../../components/overlays/Overlays.jsx';
import { account } from './workspace.js';
import {
  Facts,
  Heading,
  PatientLink,
  Restricted,
  usePatientCopy,
} from './ui.jsx';

export function PersonalInfo({ workspace, run }) {
  const { p, date } = usePatientCopy();
  const profile = workspace.profile();
  return (
    <SectionCard title={p('personal')}>
      <Facts
        rows={[
          [p('patient'), profile.name],
          [p('patientId'), profile.id],
          [p('birth'), date(profile.birth)],
          [p('relationship'), p(`relation.${profile.relation}`)],
        ]}
      />
      <div className="mt-4">
        {workspace.corrections() ? (
          <p role="status">{p('correctionPending')}</p>
        ) : (
          <ConfirmationDialog
            trigger={<Button>{p('correct')}</Button>}
            title={p('correct')}
            description={p('correctionHelp')}
            onConfirm={() => run('requestCorrection')}
          />
        )}
      </div>
    </SectionCard>
  );
}

export function Records({ id, workspace, run }) {
  const { p, date } = usePatientCopy();
  if (id) {
    const row = workspace.getRecord(id);
    if (!row) return <Restricted />;
    return (
      <>
        <Heading description={row.id}>{p('releasedSummary')}</Heading>
        <SectionCard title={row.encounter}>
          <Facts
            rows={[
              [p('encounterDate'), date(row.date)],
              [p('facility'), p('rhu')],
              [p('assignedDoctor'), row.doctor],
              [p('releasedDate'), date(row.releasedAt)],
            ]}
          />
        </SectionCard>
        <SectionCard title={p('summary')} description={p(row.content)} />
        <div>
          <PatientLink to="records">{p('nav.records')}</PatientLink>
        </div>
      </>
    );
  }
  const records = workspace.summaries();
  return (
    <>
      <Heading description={p('recordsHelp')}>{p('nav.records')}</Heading>
      <PersonalInfo {...{ workspace, run }} />
      <SectionCard
        title={p('appointmentHistory')}
        description={p('historyCount', {
          count: workspace.appointments().length,
        })}
      >
        <PatientLink to="appointments">{p('viewHistory')}</PatientLink>
      </SectionCard>
      <SectionCard
        title={p('releasedSummaries')}
        description={p('releaseHelp')}
      >
        {records.length ? (
          <ul className="patient-list">
            {records.map((row) => (
              <li key={row.id}>
                <span>
                  {row.encounter} · {date(row.date)}
                </span>
                <PatientLink to={`records/${row.id}`}>
                  {p('viewSummary')}
                </PatientLink>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title={p('emptyRecords')}
            description={p('releaseHelp')}
          />
        )}
      </SectionCard>
    </>
  );
}

function DependentForm({ run, close }) {
  const { p } = usePatientCopy();
  const [error, setError] = useState('');
  return (
    <form
      className="mh-stack mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const result = run('requestDependent', {
          first: form.get('first'),
          last: form.get('last'),
          birth: form.get('birth'),
          relation: form.get('relation'),
          acknowledge: form.has('acknowledge'),
        });
        if (result.error) setError(result.error);
        else close();
      }}
    >
      <TextInput label={p('first')} name="first" required maxLength={60} />
      <TextInput label={p('last')} name="last" required maxLength={60} />
      <TextInput label={p('birth')} type="date" name="birth" required />
      <label className="mh-stack gap-1">
        {p('relationship')}
        <select className="mh-control" name="relation" required defaultValue="">
          <option value="" disabled>
            {p('chooseRelationship')}
          </option>
          {['parent', 'guardian'].map((key) => (
            <option key={key} value={key}>
              {p(`relation.${key}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="patient-checkbox">
        <input type="checkbox" name="acknowledge" required />
        {p('guardianConfirm')}
      </label>
      {error && (
        <p role="alert" className="patient-warning">
          {p(error)}
        </p>
      )}
      <Button type="submit" variant="primary">
        {p('sendDependent')}
      </Button>
    </form>
  );
}

export function Family({ workspace, run, switchProfile }) {
  const { p } = usePatientCopy();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Heading description={p('guardianHelp')}>{p('nav.family')}</Heading>
      <div className="patient-card-grid">
        {workspace.families().map((person) => (
          <SectionCard
            key={person.id}
            title={person.name}
            description={`${p(`relation.${person.relation}`)} · ${p(person.status)}`}
          >
            {person.status === 'authorized' && (
              <div className="mh-inline">
                {person.id === workspace.profile().id ? (
                  <strong>{p('activeProfile')}</strong>
                ) : (
                  <Button onClick={() => switchProfile(person.id)}>
                    {p('switchProfile')}
                  </Button>
                )}
                <Button
                  onClick={() => switchProfile(person.id, false, 'profile')}
                >
                  {p('nav.profile')}
                </Button>
              </div>
            )}
          </SectionCard>
        ))}
      </div>
      <div>
        <Dialog
          title={p('addDependent')}
          description={p('guardianHelp')}
          open={open}
          onOpenChange={setOpen}
          trigger={<Button variant="primary">{p('addDependent')}</Button>}
        >
          {open && <DependentForm {...{ run }} close={() => setOpen(false)} />}
        </Dialog>
      </div>
    </>
  );
}

function ContactForm({ kind, run, close }) {
  const { p } = usePatientCopy();
  const [error, setError] = useState('');
  return (
    <form
      className="mh-stack mt-3"
      onSubmit={(e) => {
        e.preventDefault();
        const result = run(
          'requestContact',
          kind,
          new FormData(e.currentTarget).get('contact'),
        );
        if (result.error) setError(result.error);
        else close();
      }}
    >
      <TextInput
        label={p(kind)}
        name="contact"
        type={kind === 'mobile' ? 'tel' : 'email'}
        required
        maxLength={150}
        error={error ? p(error) : undefined}
        autoComplete="off"
      />
      <Button type="submit" variant="primary">
        {p('requestChange')}
      </Button>
    </form>
  );
}

function ContactAction({ kind, run }) {
  const { p } = usePatientCopy();
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={p(`changeContact.${kind}`)}
      description={p('verifyContactHelp')}
      open={open}
      onOpenChange={setOpen}
      trigger={<Button>{p(`changeContact.${kind}`)}</Button>}
    >
      {open && <ContactForm {...{ kind, run }} close={() => setOpen(false)} />}
    </Dialog>
  );
}

const secondary = [
  'family',
  'settings',
  'settings/reminders',
  'notifications',
  'help',
];
export function Profile({ workspace, run, exit }) {
  const { p } = usePatientCopy();
  return (
    <>
      <Heading description={p('profileHelp')}>{p('nav.profile')}</Heading>
      <SectionCard title={account.name}>
        <Facts
          rows={[
            [p('accountId'), account.id],
            [p('role'), p('patient')],
            [p('mobile'), account.mobile],
            [p('verificationStatus'), p('verifiedDemo')],
            [p('email'), p('noEmail')],
          ]}
        />
        <div className="mh-inline mt-4">
          <ContactAction kind="mobile" run={run} />
          <ContactAction kind="email" run={run} />
        </div>
        {Object.keys(workspace.contact()).length > 0 && (
          <p role="status" className="mt-3">
            {p('verifyContactHelp')}
          </p>
        )}
      </SectionCard>
      <PersonalInfo {...{ workspace, run }} />
      <SectionCard title={p('quickAccess')}>
        <div className="mh-inline">
          {secondary.map((key) => (
            <PatientLink key={key} to={key}>
              {p(`nav.${key}`)}
            </PatientLink>
          ))}
          <Button variant="ghost" onClick={exit}>
            {p('exit')}
          </Button>
        </div>
      </SectionCard>
    </>
  );
}

export function Settings({ workspace, run, reminders }) {
  const { p } = usePatientCopy();
  const preference = workspace.reminders();
  if (reminders)
    return (
      <>
        <Heading description={p('reminderHelp')}>
          {p('nav.settings/reminders')}
        </Heading>
        <SectionCard title={p('mobile')} description={p('verifiedDemo')}>
          <p className="font-bold">{preference.mobile}</p>
          <div className="mh-inline mt-3">
            <ContactAction kind="mobile" run={run} />
          </div>
          {workspace.contact().mobile && (
            <p role="status" className="mt-3">
              {p('verifyContactHelp')}
            </p>
          )}
        </SectionCard>
        <SectionCard
          title={p('optionalReminders')}
          description={p('essentialUpdates')}
        >
          <label className="patient-checkbox">
            <input
              type="checkbox"
              checked={preference.enabled}
              onChange={(e) => run('setReminders', e.target.checked)}
            />
            {p('optionalReminders')}
          </label>
          <p role="status" className="mt-3">
            {p(preference.enabled ? 'enabled' : 'disabled')}
          </p>
          {workspace.dashboard().upcoming && (
            <p>
              {p('reminderStatus')} ·{' '}
              {p(`reminder.${workspace.dashboard().upcoming.reminder}`)}
            </p>
          )}
        </SectionCard>
      </>
    );
  return (
    <>
      <Heading>{p('nav.settings')}</Heading>
      <SectionCard title={p('language')}>
        <LanguageSelector />
        <p className="mt-3">{p('manilaLight')}</p>
      </SectionCard>
      <SectionCard title={p('communications')}>
        <div className="mh-inline">
          <PatientLink to="settings/reminders">
            {p('nav.settings/reminders')}
          </PatientLink>
          <PatientLink to="notifications">{p('nav.notifications')}</PatientLink>
        </div>
      </SectionCard>
      <SectionCard title={p('security')} description={p('securityHelp')}>
        <div className="mh-inline">
          <Link className="action" data-variant="outline" to="/privacy">
            {p('privacy')}
          </Link>
          <Link className="action" data-variant="outline" to="/terms">
            {p('terms')}
          </Link>
        </div>
      </SectionCard>
    </>
  );
}

const icons = {
  confirmation: CalendarCheck,
  scheduleChange: CalendarClock,
  reminder: Bell,
  update: Info,
};
export function Notifications({ workspace, run }) {
  const { p, stamp } = usePatientCopy();
  const all = workspace.notifications();
  return (
    <>
      <Heading
        description={p('notificationHelp', { name: workspace.profile().name })}
      >
        {p('nav.notifications')}
      </Heading>
      <div>
        <Button
          disabled={!all.some(({ read }) => !read)}
          onClick={() => run('markAll')}
        >
          {p('markAll')}
        </Button>
      </div>
      {all.length ? (
        <SectionCard title={p('updates')}>
          <ul className="patient-list">
            {all.toReversed().map(({ kind, appointmentId, read, at, id }) => {
              const Icon = icons[kind];
              return (
                <li key={id}>
                  <div className="mh-inline">
                    <Icon size={22} aria-hidden="true" />
                    <div>
                      <p className="font-bold">{p(`notice.${kind}.title`)}</p>
                      <p>{p(`notice.${kind}.body`)}</p>
                      <p className="text-small text-muted">
                        {stamp(at)} · {p(read ? 'read' : 'unread')}
                      </p>
                    </div>
                  </div>
                  <div className="mh-inline">
                    <PatientLink
                      to={`appointments/${appointmentId}`}
                      onClick={() => run('markRead', id)}
                    >
                      {p('viewAppointment')}
                    </PatientLink>
                    {!read && (
                      <Button onClick={() => run('markRead', id)}>
                        {p('markRead')}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      ) : (
        <EmptyState
          title={p('emptyNotifications')}
          description={p('updatesHelp')}
        />
      )}
    </>
  );
}

export function Help() {
  const { p } = usePatientCopy();
  return (
    <>
      <Heading description={p('contactUnverified')}>{p('nav.help')}</Heading>
      <p className="patient-note">{p('emergencyNotice')}</p>
      <SectionCard title={p('helpTopics')}>
        <div className="mh-stack">
          {[
            'booking',
            'changes',
            'records',
            'family',
            'contact',
            'reminders',
          ].map((key) => (
            <details className="patient-help-topic" key={key}>
              <summary>{p(`help.${key}.title`)}</summary>
              <p className="text-muted mt-2">{p(`help.${key}.body`)}</p>
            </details>
          ))}
        </div>
      </SectionCard>
    </>
  );
}
