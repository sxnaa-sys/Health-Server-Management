import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AccessDeniedState } from '../../components/feedback/Feedback.jsx';
import { StatusBadge } from '../../components/data-display/Identity.jsx';
import {
  formatCalendarDate,
  formatClockTime,
  formatOperationalDate,
} from '../../utils/date-time.js';

export const base = '/dev/patient';
export function usePatientCopy() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;
  return {
    p: (key, values) => t(`patientWorkspace.${key}`, values),
    date: (value) => formatCalendarDate(value, language, 'long'),
    stamp: (value) => formatOperationalDate(new Date(value), language),
    time: (value) => formatClockTime(value, language),
  };
}
export function PatientLink({
  to,
  primary,
  children,
  className = '',
  ...props
}) {
  return (
    <Link
      {...props}
      to={`${base}/${to}`}
      className={`action ${className}`}
      data-variant={primary ? 'primary' : 'outline'}
    >
      {children}
    </Link>
  );
}
export function Heading({ children, description }) {
  return (
    <header>
      <h1 className="text-page font-extrabold">{children}</h1>
      {description && <p className="text-muted mt-2">{description}</p>}
    </header>
  );
}
export function Restricted() {
  const { p } = usePatientCopy();
  return (
    <AccessDeniedState
      heading="h1"
      title={p('restricted')}
      description={p('restrictedHelp')}
      primaryAction={
        <PatientLink to="dashboard">{p('nav.dashboard')}</PatientLink>
      }
    />
  );
}
export function Status({ status }) {
  const { p } = usePatientCopy();
  return <StatusBadge status={status}>{p(`status.${status}`)}</StatusBadge>;
}
export function ScheduleText({ value }) {
  const { p, date, time } = usePatientCopy();
  return value ? (
    <span>
      {date(value.date)} · {time(value.time)}
    </span>
  ) : (
    <span>{p('notConfirmed')}</span>
  );
}
export function Facts({ rows }) {
  return (
    <dl className="patient-facts">
      {rows.map(([label, content]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{content}</dd>
        </div>
      ))}
    </dl>
  );
}
