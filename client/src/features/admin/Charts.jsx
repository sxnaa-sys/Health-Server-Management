import { useId } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTranslation } from 'react-i18next';
import { Skeleton, EmptyState } from '../../components/feedback/Feedback.jsx';
import {
  formatCalendarDate,
  formatClockTime,
  interfaceLocale,
} from '../../utils/date-time.js';
import { appointmentBuckets, appointmentDistribution } from './reporting.js';

const colors = {
  approved: 'var(--color-interactive)',
  completed: 'var(--color-success)',
  pending: 'var(--color-warning)',
  declined: 'var(--color-error)',
  cancelled: 'var(--color-secondary)',
  inProgress: 'var(--color-dark-teal)',
  noShow: 'var(--color-information)',
};

function LegendDot({ paint }) {
  return (
    <span
      className="admin-legend-dot"
      style={{ background: paint }}
      aria-hidden="true"
    />
  );
}
function ChartHeading({ title, description }) {
  return (
    <div>
      <h2>{title}</h2>
      <p className="text-small text-muted">{description}</p>
    </div>
  );
}

export function AppointmentOverviewChart({ rows, range, loading }) {
  const { t, i18n } = useTranslation();
  const pattern = useId().replaceAll(':', '');
  const language = i18n.resolvedLanguage;
  const date = (value) => formatCalendarDate(value, language, 'short');
  const buckets = appointmentBuckets(rows, range).map((item) => ({
    ...item,
    label: item.time ? formatClockTime(item.time, language) : date(item.start),
    detail: item.time
      ? formatClockTime(item.time, language)
      : item.start === item.end
        ? date(item.start)
        : `${date(item.start)} – ${date(item.end)}`,
  }));
  const series = ['approved', 'completed'];
  const counts = buckets.map((row) => row.approved + row.completed);
  return (
    <section className="admin-panel admin-chart">
      <ChartHeading
        title={t('admin.overview')}
        description={t('admin.overviewHelp')}
      />
      {loading ? (
        <Skeleton className="h-56" />
      ) : !counts.some(Boolean) ? (
        <EmptyState />
      ) : (
        <>
          <div className="admin-plot">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={buckets}
                margin={{ top: 12, right: 6, left: -18, bottom: 0 }}
              >
                <defs>
                  <pattern
                    id={pattern}
                    width="6"
                    height="6"
                    patternUnits="userSpaceOnUse"
                  >
                    <rect width="6" height="6" fill={colors.completed} />
                    <path
                      d="M0 6L6 0"
                      stroke="var(--color-success-surface)"
                      strokeWidth="1.5"
                    />
                  </pattern>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--color-border)"
                  strokeDasharray="4 3"
                />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: 'var(--color-muted)' }}
                  minTickGap={13}
                />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: 'var(--color-muted)' }}
                />
                <Tooltip
                  labelFormatter={(_, entries) => entries?.[0]?.payload.detail}
                  cursor={{ fill: 'var(--color-background)' }}
                />
                <Bar
                  dataKey="approved"
                  name={t('ui.status.approved')}
                  fill={colors.approved}
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="completed"
                  name={t('ui.status.completed')}
                  fill={`url(#${pattern})`}
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ul className="mh-inline text-small" aria-label={t('admin.legend')}>
            {series.map((status) => (
              <li key={status} className="mh-inline">
                <LegendDot paint={colors[status]} />
                {t(`ui.status.${status}`)}
              </li>
            ))}
          </ul>
          <details className="admin-chart-summary">
            <summary>{t('admin.chartData')}</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('ui.date')}</th>
                  {series.map((status) => (
                    <th scope="col" key={status}>
                      {t(`ui.status.${status}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {buckets.map((row) => (
                  <tr key={row.detail}>
                    <th scope="row">{row.detail}</th>
                    <td>{row.approved}</td>
                    <td>{row.completed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

export function AppointmentStatusChart({ rows, loading }) {
  const { t, i18n } = useTranslation();
  const values = appointmentDistribution(rows).map((status) => ({
    ...status,
    label: t(`ui.status.${status.status}`),
  }));
  const percent = new Intl.NumberFormat(
    interfaceLocale(i18n.resolvedLanguage),
    { style: 'percent', maximumFractionDigits: 1 },
  );
  return (
    <section className="admin-panel admin-chart">
      <ChartHeading
        title={t('admin.distribution')}
        description={t('admin.distributionHelp')}
      />
      {loading ? (
        <Skeleton className="h-56" />
      ) : !rows.length ? (
        <EmptyState />
      ) : (
        <>
          <div className="admin-donut">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart accessibilityLayer>
                <Pie
                  data={values.filter(({ count }) => count)}
                  dataKey="count"
                  nameKey="label"
                  innerRadius="62%"
                  outerRadius="88%"
                  paddingAngle={2}
                  isAnimationActive={false}
                >
                  {values
                    .filter(({ count }) => count)
                    .map(({ status }) => (
                      <Cell
                        fill={colors[status]}
                        key={status}
                        stroke="var(--color-surface)"
                      />
                    ))}
                </Pie>
                <Tooltip
                  formatter={(count, name, item) => [
                    `${count} · ${percent.format(item.payload.percent / 100)}`,
                    name,
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="admin-donut-total">
              <strong>{rows.length}</strong>
              <span>{t('admin.total')}</span>
            </div>
          </div>
          <ul className="admin-donut-legend" aria-label={t('admin.legend')}>
            {values.map(({ status, label, count, percent: value }) => (
              <li key={status}>
                <span className="mh-inline">
                  <LegendDot paint={colors[status]} />
                  {label}
                </span>
                <span className="tabular-nums">
                  {count}{' '}
                  <span className="text-muted">
                    ({percent.format(value / 100)})
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
