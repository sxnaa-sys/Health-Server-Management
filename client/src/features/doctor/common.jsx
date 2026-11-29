import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '../../components/data-display/Identity.jsx';
import {
  AccessDeniedState,
  EmptyState,
} from '../../components/feedback/Feedback.jsx';
import {
  formatCalendarDate,
  formatClockTime,
  formatOperationalDate,
  formatOperationalTime,
} from '../../utils/date-time.js';
import { appointmentLabel } from './workspace.js';

export const base = '/dev/doctor';

export function useDoctorCopy() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;
  return {
    d: (key, options) => t(`doctor.${key}`, options),
    date: (value, style) => formatCalendarDate(value, language, style),
    stamp: (value) => formatOperationalDate(new Date(value), language),
    clock: (value) => formatClockTime(value, language),
    timeNow: (value) => formatOperationalTime(value, language),
  };
}

export function DoctorLink({ to, children, primary = false, ...props }) {
  return (
    <Link
      {...props}
      className="action"
      data-variant={primary ? 'primary' : 'outline'}
      to={`${base}/${to}`}
    >
      {children}
    </Link>
  );
}

export function PageHeading({ title, description }) {
  return (
    <header>
      <h1 className="text-section font-extrabold">{title}</h1>
      {description && (
        <p className="text-small text-muted mt-1">{description}</p>
      )}
    </header>
  );
}

export function Status({ entry, now }) {
  const { d } = useDoctorCopy();
  return (
    <StatusBadge status={entry.status}>
      {d(`status.${appointmentLabel(entry, now)}`)}
    </StatusBadge>
  );
}

export function Empty({ label = 'empty' }) {
  const { d } = useDoctorCopy();
  return (
    <EmptyState heading="h3" title={d(label)} description={d('emptyHelp')} />
  );
}

export function Restricted() {
  const { d } = useDoctorCopy();
  return (
    <AccessDeniedState
      heading="h1"
      title={d('restricted')}
      description={d('restrictedHelp')}
      primaryAction={
        <DoctorLink to="dashboard">{d('nav.dashboard')}</DoctorLink>
      }
    />
  );
}

export function Filter({ label, value, onChange, options, any }) {
  return (
    <label className="mh-stack gap-1">
      <span className="text-small font-semibold">{label}</span>
      <select
        className="mh-control"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {any && <option value="">{any}</option>}
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Facts({ rows }) {
  return (
    <dl className="doctor-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function match(query, ...values) {
  return values
    .join(' ')
    .toLocaleLowerCase()
    .includes(query.trim().toLocaleLowerCase());
}
