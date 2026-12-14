import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '../../../components/Card.jsx';

const operationalZone = 'Asia/Manila';

export const displayReportDate = (value, locale) =>
  new Intl.DateTimeFormat(locale, {
    timeZone: operationalZone,
    dateStyle: 'medium',
    ...(value.length > 10 && { timeStyle: 'short' }),
  }).format(new Date(value.length === 10 ? value + 'T12:00:00Z' : value));

export const formatReportNumber = (value, locale) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);

export function formattedMeasure(value, unit, locale, tr) {
  return (
    formatReportNumber(value, locale) +
    (unit === 'percent'
      ? '%'
      : unit === 'milliseconds'
        ? ' ' + tr('milliseconds')
        : '')
  );
}

const released = ({ state, value }) =>
  state === 'available' && Number.isFinite(value) && value >= 0;

export function reportStatus(row, tr) {
  return tr(
    'states.' + (released(row) && row.value === 0 ? 'zero' : row.state),
  );
}

export function ReportSeries({ rows, kind = 'period', locale, language, tr }) {
  const categorical = kind === 'category';
  const title = tr(categorical ? 'categories' : 'trend');
  const tableTitle = tr(categorical ? 'categoryTable' : 'trendTable');
  const label = (row) => {
    if (categorical) return row.label[language];
    const start = displayReportDate(row.startDate, locale);
    return row.startDate === row.endDate
      ? start
      : start + ' – ' + displayReportDate(row.endDate, locale);
  };
  // Category membership needs explicit clearance alongside its value.
  // Time-series can list the canonical calendar even for withheld observations.
  const visible = categorical
    ? rows.filter((row) => row.membershipReleased === true && released(row))
    : [...rows].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (!visible.length) return null;
  const unit = visible[0].unit ?? 'count';
  const canPlot = visible.every(
    (row) => released(row) && (row.unit ?? 'count') === unit,
  );
  const Chart = categorical || visible.length === 1 ? BarChart : LineChart;
  const chartData = canPlot
    ? visible.map((row) => ({
        label: label(row),
        short: categorical
          ? row.label[language]
          : displayReportDate(row.startDate, locale),
        value: row.value,
      }))
    : [];
  return (
    <Card className="min-w-0">
      <h2 className="text-section font-bold">{title}</h2>
      {canPlot && (
        <div aria-hidden="true" className="mt-3 h-48">
          <ResponsiveContainer width="100%" height="100%">
            <Chart
              data={chartData}
              margin={{ top: 12, right: 16, left: 8, bottom: 10 }}
              accessibilityLayer={false}
            >
              <CartesianGrid
                stroke="var(--color-border)"
                strokeDasharray="3 3"
                vertical={false}
              />
              <XAxis
                dataKey="short"
                tick={categorical ? false : { fontSize: 11 }}
                minTickGap={30}
              />
              <YAxis
                domain={[0, unit === 'percent' ? 100 : 'auto']}
                allowDecimals={unit !== 'count'}
                width={64}
                tick={{ fontSize: 11 }}
                tickFormatter={(value) =>
                  formattedMeasure(value, unit, locale, tr)
                }
              />
              <Tooltip
                labelFormatter={(_text, payload) =>
                  payload[0]?.payload?.label ?? ''
                }
                formatter={(value) => formattedMeasure(value, unit, locale, tr)}
              />
              {Chart === BarChart ? (
                <Bar
                  dataKey="value"
                  name={tr('unit.' + unit)}
                  fill="var(--color-dark-teal, #126965)"
                  maxBarSize={56}
                  isAnimationActive={false}
                />
              ) : (
                <Line
                  dataKey="value"
                  name={tr('unit.' + unit)}
                  type="linear"
                  connectNulls={false}
                  stroke="var(--color-dark-teal, #126965)"
                  strokeWidth={2}
                  isAnimationActive={false}
                  dot={visible.length < 12}
                />
              )}
            </Chart>
          </ResponsiveContainer>
        </div>
      )}
      <details className="mt-3" open={!canPlot}>
        <summary className="cursor-pointer font-semibold">{tableTitle}</summary>
        <table className="mt-2 w-full table-fixed text-left text-sm">
          <caption className="sr-only">{tableTitle}</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="w-1/2 py-2">
                {tr(categorical ? 'category' : 'period')}
              </th>
              <th scope="col">{tr('value')}</th>
              <th scope="col">{tr('status')}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={categorical ? row.key : row.startDate}
                className="border-b border-border last:border-0"
              >
                <th scope="row" className="break-words py-2 pr-2 font-medium">
                  {label(row)}
                </th>
                <td className="break-words">
                  {released(row)
                    ? formattedMeasure(
                        row.value,
                        row.unit ?? 'count',
                        locale,
                        tr,
                      )
                    : '—'}
                </td>
                <td className="break-words">{reportStatus(row, tr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </Card>
  );
}
