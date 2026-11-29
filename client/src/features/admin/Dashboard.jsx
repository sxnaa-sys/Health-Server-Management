import {
  CalendarCheck,
  CalendarDays,
  CheckCheck,
  ChevronRight,
  ClipboardList,
  Clock3,
  MessageSquare,
  Stethoscope,
  UsersRound,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import {
  Alert,
  EmptyState,
  LoadingIndicator,
  Skeleton,
} from '../../components/feedback/Feedback.jsx';
import { Badge } from '../../components/data-display/Identity.jsx';
import { AppointmentOverviewChart, AppointmentStatusChart } from './Charts.jsx';
import { DashboardDateFilter } from './DateFilter.jsx';
import { AppointmentsTable } from './Appointments.jsx';
import { interfaceLocale } from '../../utils/date-time.js';

const stats = [
  ['patients', UsersRound, 'endSnapshot'],
  ['today', CalendarDays, 'todaySnapshot'],
  ['pending', Clock3, 'endSnapshot'],
  ['doctors', Stethoscope, 'activeSnapshot'],
  ['completed', CheckCheck, 'periodTotal'],
  ['sms', MessageSquare, 'smsTotal'],
];
const quick = [
  ['review', 'appointments?status=pending', ClipboardList],
  ['doctor', 'doctors?action=add', Stethoscope],
  ['schedule', 'doctors?action=schedule', CalendarCheck],
];

export function AdminPageHeader({ title, description, children }) {
  return (
    <div className="admin-page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {children}
    </div>
  );
}

export function PreviewStates({ mode, changeMode }) {
  const { t } = useTranslation();
  return (
    <label className="admin-scenario">
      <span>{t('admin.scenario')}</span>
      <select
        className="mh-control mh-select"
        value={mode}
        onChange={(event) => changeMode(event.target.value)}
      >
        {['populated', 'empty', 'loading', 'error'].map((key) => (
          <option value={key} key={key}>
            {t(`admin.modes.${key}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function StatGrid({ metrics, loading, error, live = false }) {
  const { t, i18n } = useTranslation();
  const prefix = live ? 'staffAuth.live' : 'admin';
  const number = new Intl.NumberFormat(interfaceLocale(i18n.resolvedLanguage));
  return (
    <section
      className="admin-stat-grid"
      aria-label={t(prefix + '.statistics')}
      aria-busy={loading || undefined}
    >
      {stats.map(([id, Icon, description], index) => (
        <article className="admin-stat admin-panel" key={id}>
          <div className="admin-stat-heading">
            <h2>{t(`${prefix}.metrics.${id}`)}</h2>
            <span className="admin-stat-icon">
              <Icon size={19} aria-hidden="true" />
            </span>
          </div>
          {loading ? (
            <Skeleton className="h-8 w-15" />
          ) : (
            <strong className="admin-stat-value">
              {error || metrics[index] == null
                ? '—'
                : number.format(metrics[index])}
            </strong>
          )}
          <p>
            {live
              ? t(
                  prefix +
                    (metrics[index] == null
                      ? '.unavailable'
                      : '.activeDoctorNote'),
                )
              : t(`admin.metricNotes.${description}`)}
          </p>
        </article>
      ))}
    </section>
  );
}

export function Dashboard({
  base,
  overview,
  period,
  setPeriod,
  today,
  mode,
  changeMode,
  onReview,
}) {
  const { t } = useTranslation();
  const loading = mode === 'loading';
  const error = mode === 'error';
  return (
    <div className="admin-stack">
      <AdminPageHeader
        title={t('admin.modules.dashboard')}
        description={t('admin.dashboardDescription')}
      >
        <Badge variant="information">{t('admin.preview')}</Badge>
      </AdminPageHeader>
      <div className="admin-dashboard-controls">
        <DashboardDateFilter {...{ period, today }} onChange={setPeriod} />
        <PreviewStates {...{ mode, changeMode }} />
      </div>
      {loading && <LoadingIndicator />}
      {error && (
        <Alert
          variant="error"
          announce
          title={t('admin.loadError')}
          description={t('admin.preview')}
          action={
            <Button onClick={() => changeMode('populated')}>
              {t('admin.retry')}
            </Button>
          }
        />
      )}
      <StatGrid metrics={overview.metrics} {...{ loading, error }} />
      {mode === 'empty' && (
        <EmptyState description={t('admin.noOperationalData')} />
      )}
      {!error && (
        <div className="admin-charts-grid">
          <AppointmentOverviewChart
            rows={overview.appointments}
            range={period.range}
            loading={loading}
          />
          <AppointmentStatusChart
            rows={overview.appointments}
            loading={loading}
          />
        </div>
      )}
      <section className="admin-quick">
        <h2>{t('admin.quickActions')}</h2>
        <div className="admin-quick-grid">
          {quick.map(([key, path, Icon]) => (
            <Link
              className="admin-panel admin-quick-link"
              to={`${base}/${path}`}
              key={key}
            >
              <span className="admin-stat-icon">
                <Icon size={20} aria-hidden="true" />
              </span>
              <span>
                <strong>{t(`admin.quick.${key}`)}</strong>
                <small>{t(`admin.quickHelp.${key}`)}</small>
              </span>
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
      <section className="admin-panel admin-recent">
        <div className="admin-section-heading">
          <div>
            <h2>{t('admin.recent')}</h2>
            <p>{t('admin.recentHelp')}</p>
          </div>
          <Link className="preview-link" to={`${base}/appointments`}>
            {t('admin.viewAll')}
          </Link>
        </div>
        <AppointmentsTable
          rows={overview.recent}
          {...{ today, onReview, loading, error }}
        />
      </section>
    </div>
  );
}
