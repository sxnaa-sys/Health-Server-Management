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
import { Link } from 'react-router';
import { Card, SectionCard } from '../../components/Card.jsx';

const shortcuts = [
  ['appointments', CalendarDays],
  ['records', FolderHeart],
  ['child-appointments', UsersRound],
  ['notifications', Bell],
];

export function PatientDashboard({ name, base, p }) {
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
      </section>

      <SectionCard title={p('upcoming')} description={p('upcomingStatus')}>
        <Link
          className="action"
          data-variant="outline"
          to={base + '/appointments'}
        >
          <CalendarDays size={18} aria-hidden="true" />
          {p('viewAppointments')}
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
