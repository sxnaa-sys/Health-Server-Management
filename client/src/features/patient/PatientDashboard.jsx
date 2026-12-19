import {
  ArrowRight,
  Bell,
  CalendarDays,
  CalendarPlus,
  CircleHelp,
  FolderHeart,
  MessageSquare,
  UsersRound,
} from 'lucide-react';
import { useState } from 'react';
import {
  DataState,
  useBookingRead,
  useBookingCopy,
  root,
} from './appointments/Shared.jsx';
import { formatOperationalDate } from '../../utils/date-time.js';
import { Link } from 'react-router';
import { Card, SectionCard } from '../../components/Card.jsx';

const shortcuts = [
  ['appointments', CalendarDays],
  ['records', FolderHeart],
  ['child-appointments', UsersRound],
  ['notifications', Bell],
];

function ActiveVisits({ profile }) {
  const [revision, retry] = useState(0);
  const { copy, language } = useBookingCopy();
  const state = useBookingRead(
    root +
      '?' +
      new URLSearchParams({ patientId: profile.id, group: 'active', page: 1 }),
    revision,
  );
  return (
    <DataState state={state} reload={() => retry((value) => value + 1)}>
      {({ rows }) =>
        rows.length ? (
          <ul className="mb-3 divide-y divide-border">
            {rows.slice(0, 3).map((row) => (
              <li key={row.appointmentId}>
                <Link
                  className="flex flex-wrap items-center justify-between gap-2 py-3 hover:underline"
                  to={root + '/' + row.appointmentId}
                >
                  <span className="min-w-0 break-words">
                    <strong>{row.service.name}</strong>
                    <time
                      className="block text-small text-muted"
                      dateTime={(row.scheduled ?? row.requested).start}
                    >
                      {formatOperationalDate(
                        new Date((row.scheduled ?? row.requested).start),
                        language,
                      )}
                    </time>
                  </span>
                  <span className="font-semibold text-small text-interactive">
                    {copy('status.' + row.status)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-3">{copy('emptyActiveTitle')}</p>
        )
      }
    </DataState>
  );
}
export function PatientDashboard({ name, base, p, profile, profileStatus }) {
  return (
    <>
      <section
        className="patient-welcome"
        aria-labelledby="patient-welcome-title"
      >
        <div className="min-w-0">
          <h1 id="patient-welcome-title" className="text-page font-bold">
            {p('welcome', { name })}
          </h1>
          <p className="mt-2 text-dark-teal">{p('welcomeHelp')}</p>
        </div>
        {profile && (
          <div className="patient-welcome-action">
            <Link
              className="action"
              data-variant="primary"
              to={base + '/appointments/new'}
            >
              <CalendarPlus size={20} aria-hidden="true" />
              {p('book')}
            </Link>
            <p className="text-small text-dark-teal">{p('bookingStatus')}</p>
          </div>
        )}
      </section>

      <SectionCard
        title={p('upcoming')}
        description={profile && p('upcomingStatus')}
      >
        {profileStatus ?? <ActiveVisits profile={profile} />}
        <Link
          className="action"
          data-variant="outline"
          to={base + (profile ? '/appointments' : '/child-appointments')}
        >
          <CalendarDays size={18} aria-hidden="true" />
          {p(profile ? 'viewAppointments' : 'nav.child-appointments')}
        </Link>
      </SectionCard>

      <section
        className="patient-dashboard-section"
        aria-labelledby="patient-quick-access"
      >
        <h2 id="patient-quick-access" className="text-card font-bold">
          {p('quickAccess')}
        </h2>
        <ul className="patient-dashboard-shortcuts">
          {shortcuts.map(([route, Icon]) => (
            <li key={route}>
              <Card as="div" className="patient-shortcut-card">
                <Link className="patient-shortcut-link" to={base + '/' + route}>
                  <span className="patient-shortcut-heading">
                    <Icon size={20} aria-hidden="true" />
                    <span>{p('nav.' + route)}</span>
                    <ArrowRight size={18} aria-hidden="true" />
                  </span>
                  <span className="text-small text-muted">
                    {p('quick.' + route)}
                  </span>
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <div className="patient-card-grid">
        <SectionCard
          title={p('nav.settings/reminders')}
          description={p('remindersStatus')}
        >
          <Link
            className="action"
            data-variant="outline"
            to={base + '/settings/reminders'}
          >
            <MessageSquare size={18} aria-hidden="true" />
            {p('nav.settings/reminders')}
          </Link>
        </SectionCard>
        <SectionCard title={p('nav.help')} description={p('helpStatus')}>
          <Link className="action" data-variant="outline" to={base + '/help'}>
            <CircleHelp size={18} aria-hidden="true" />
            {p('nav.help')}
          </Link>
        </SectionCard>
      </div>
    </>
  );
}
