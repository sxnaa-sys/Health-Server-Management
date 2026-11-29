import { useTranslation } from 'react-i18next';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../Card.jsx';
import {
  Badge,
  IdentitySummary,
  StatusBadge,
} from '../data-display/Identity.jsx';
import { LoadingIndicator, Skeleton } from '../feedback/Feedback.jsx';
import {
  formatCalendarDate,
  formatClockTime,
  formatOperationalDate,
  interfaceLocale,
} from '../../utils/date-time.js';

function DetailList({ entries }) {
  return (
    <dl className="mh-details">
      {entries
        .filter(([, value]) => value != null && value !== '')
        .map(([label, value]) => (
          <div key={label}>
            <dt className="text-small text-muted">{label}</dt>
            <dd className="break-words font-semibold">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function AppointmentCard({
  reference,
  service,
  doctor,
  date,
  time,
  status,
  actions,
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;
  return (
    <Card>
      <CardHeader actions={<StatusBadge status={status} />}>
        <CardTitle>{service}</CardTitle>
        <CardDescription>{reference}</CardDescription>
      </CardHeader>
      <CardContent>
        <DetailList
          entries={[
            [t('ui.doctor'), doctor],
            [t('ui.date'), formatCalendarDate(date, language)],
            [t('ui.time'), formatClockTime(time, language)],
          ]}
        />
      </CardContent>
      {actions && <CardFooter>{actions}</CardFooter>}
    </Card>
  );
}
export function DoctorCard({ name, image, designation, availability, action }) {
  return (
    <Card>
      <IdentitySummary name={name} src={image} description={designation} />
      {availability && <CardContent>{availability}</CardContent>}
      {action && <CardFooter>{action}</CardFooter>}
    </Card>
  );
}
export function ServiceCard({ name, description, icon, availability, action }) {
  return (
    <Card>
      <CardHeader actions={availability}>
        <CardTitle>
          <span className="mh-inline">
            {icon}
            {name}
          </span>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      {action && <CardFooter>{action}</CardFooter>}
    </Card>
  );
}
export function PatientSummaryCard({
  name,
  reference,
  age,
  appointmentSummary,
}) {
  const { t, i18n } = useTranslation();
  return (
    <Card>
      <IdentitySummary name={name} description={reference} />
      <CardContent>
        <DetailList
          entries={[
            [
              t('ui.age'),
              typeof age === 'number'
                ? new Intl.NumberFormat(
                    interfaceLocale(i18n.resolvedLanguage),
                  ).format(age)
                : undefined,
            ],
            [t('ui.appointmentSummary'), appointmentSummary],
          ]}
        />
      </CardContent>
    </Card>
  );
}
export function ScheduleCard({
  date,
  start,
  end,
  availability,
  capacity,
  status,
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;
  return (
    <Card>
      <CardHeader actions={status && <StatusBadge status={status} />}>
        <CardTitle>{formatCalendarDate(date, language)}</CardTitle>
        <CardDescription>
          {formatClockTime(start, language)} – {formatClockTime(end, language)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <DetailList
          entries={[
            [t('ui.availability'), availability],
            [t('ui.capacity'), capacity],
          ]}
        />
      </CardContent>
    </Card>
  );
}
export function NotificationItem({
  title,
  description,
  timestamp,
  read,
  action,
}) {
  const { t, i18n } = useTranslation();
  return (
    <article className="mh-notification" data-unread={!read || undefined}>
      <CardHeader
        actions={
          <Badge variant={read ? 'neutral' : 'information'}>
            {t(read ? 'ui.read' : 'ui.unread')}
          </Badge>
        }
      >
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <p className="mt-2 text-small text-muted">
        <time dateTime={new Date(timestamp).toISOString()}>
          {formatOperationalDate(new Date(timestamp), i18n.resolvedLanguage)}
        </time>
      </p>
      {action && <div className="mt-2">{action}</div>}
    </article>
  );
}
export function StatCard({ label, value, icon, description, trend, loading }) {
  const { i18n } = useTranslation();
  return (
    <Card aria-busy={loading || undefined}>
      <CardHeader actions={icon}>
        <CardTitle>{label}</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <>
            <LoadingIndicator />
            <Skeleton className="w-1/2" />
          </>
        ) : (
          <>
            <p className="text-page font-bold tabular-nums">
              {typeof value === 'number'
                ? new Intl.NumberFormat(
                    interfaceLocale(i18n.resolvedLanguage),
                  ).format(value)
                : value}
            </p>
            {description && <CardDescription>{description}</CardDescription>}
            {trend && <CardDescription>{trend}</CardDescription>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
