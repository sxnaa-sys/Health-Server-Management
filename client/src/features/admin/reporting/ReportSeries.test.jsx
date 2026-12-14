import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { appI18n as i18n } from '../../../app/i18n.js';
import { ReportRows } from './Analytics.jsx';
import { displayReportDate, ReportSeries } from './ReportSeries.jsx';

vi.mock('recharts', async (load) => {
  const recharts = await load();
  return {
    ...recharts,
    ResponsiveContainer: ({ children }) => (
      <recharts.ResponsiveContainer
        initialDimension={{ width: 720, height: 192 }}
      >
        {children}
      </recharts.ResponsiveContainer>
    ),
  };
});

const locale = 'en-PH';
const tr = (key) => i18n.t('analytics.' + key, { lng: 'en' });
const point = (startDate, endDate, value, state = 'available') => ({
  startDate,
  endDate,
  state,
  value,
});
const period = [
  point('2024-03-01', '2024-03-01', 8),
  point('2024-02-28', '2024-02-28', 7),
  point('2024-02-29', '2024-02-29', 0),
];
const label = (name) => ({ en: name, fil: name });

describe('isolated authorized reporting presentation', () => {
  it.each([
    ['daily', period],
    [
      'weekly',
      [
        point('2024-01-01', '2024-01-07', 11),
        point('2023-12-25', '2023-12-31', 0),
      ],
    ],
    [
      'monthly',
      [
        point('2024-03-01', '2024-03-31', 9),
        point('2024-02-01', '2024-02-29', 0),
      ],
    ],
  ])(
    'renders the %s line in chronological Manila order with a matching accessible table',
    (_type, rows) => {
      const { container } = render(
        <ReportSeries rows={rows} locale={locale} language="en" tr={tr} />,
      );
      expect(
        container.querySelector('.recharts-line-curve'),
      ).toBeInTheDocument();
      fireEvent.click(
        screen.getByText('Trend data table', { selector: 'summary' }),
      );
      const table = screen.getByRole('table', { name: 'Trend data table' });
      const headings = within(table).getAllByRole('rowheader');
      const chronological = [...rows].sort((a, b) =>
        a.startDate.localeCompare(b.startDate),
      );
      chronological.forEach((row, index) => {
        expect(headings[index]).toHaveTextContent(
          displayReportDate(row.startDate, locale),
        );
        expect(headings[index].closest('tr')).toHaveTextContent(
          String(row.value),
        );
      });
      expect(within(table).getByText('Verified zero')).toBeVisible();
      expect(displayReportDate('2024-02-29T16:01:00.000Z', locale)).toContain(
        'Mar 1, 2024',
      );
    },
  );

  it('withholds the line when a point is withheld, suppressed, unavailable, or contradictory', () => {
    const rows = [
      ...period,
      point('2024-03-02', '2024-03-02', 90471, 'withheld'),
      point('2024-03-03', '2024-03-03', 90472, 'suppressed'),
      point('2024-03-04', '2024-03-04', 90473, 'unavailable'),
      point('2024-03-05', '2024-03-05', null),
    ];
    const { container } = render(
      <ReportSeries locale={locale} language="en" rows={rows} tr={tr} />,
    );
    expect(container.querySelector('svg')).not.toBeInTheDocument();
    expect(screen.getByRole('table')).toBeVisible();
    expect(container).not.toHaveTextContent(/9047[123]/);
    for (const state of ['Withheld', 'Suppressed', 'Unavailable'])
      expect(screen.getByText(state)).toBeVisible();
  });

  it('uses real bars for only released category rows and omits uncleared labels and values', () => {
    const marker = 'CHECKPOINT_PRIVATE_CATEGORY_805';
    const long =
      'Mahabang pangalan ng kathang-isip na kategorya para sa pagsubok';
    const { container } = render(
      <ReportSeries
        kind="category"
        language="fil"
        locale="fil-PH"
        tr={tr}
        rows={[
          {
            key: 'zero',
            label: { en: 'Fictional category A', fil: long },
            state: 'available',
            value: 0,
            membershipReleased: true,
          },
          {
            key: 'one',
            label: label('Fictional category B'),
            state: 'available',
            value: 17,
            membershipReleased: true,
          },
          {
            key: 'hidden',
            label: label(marker),
            state: 'available',
            value: 90479,
            membershipReleased: false,
          },
          {
            key: 'withheld',
            label: label(marker),
            state: 'withheld',
            value: 90479,
            membershipReleased: true,
          },
        ]}
      />,
    );
    expect(
      container.querySelector('.recharts-bar-rectangles'),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByText('Category data table', { selector: 'summary' }),
    );
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('rowheader')).toHaveLength(2);
    expect(within(table).getByText(long)).toBeVisible();
    expect(within(table).getByText('17')).toBeVisible();
    expect(container).not.toHaveTextContent(
      /CHECKPOINT_PRIVATE_CATEGORY_805|90479/,
    );
  });

  it('shows only authorized rate evidence without deriving a denominator or complementary rate', () => {
    const rows = [
      ['Request decision rate', 62.3456, 5, 8],
      ['Confirmation rate', 80, 4, 5],
      ['Cancellation rate', 12.5, 1, 8],
      ['Completion outcome rate', 66.67, 2, 3],
      ['No-show outcome rate', 0, 0, 3],
      ['Reservation occupancy rate', 25, 900000, 3600000],
      ['Unreserved working-time rate', 75, 2700000, 3600000],
      ['Consultation evidence coverage', 88.89, 8, 9],
    ].map(([name, value, numerator, denominator]) => ({
      key: name,
      label: label(name),
      value,
      numerator,
      denominator,
      unit: 'percent',
      state: 'available',
    }));
    rows.push(
      {
        key: 'mean',
        label: label('Mean elapsed duration'),
        unit: 'milliseconds',
        value: 95_120,
        state: 'available',
      },
      {
        key: 'zero-denominator',
        label: label('No compatible evidence'),
        unit: 'percent',
        value: null,
        numerator: 0,
        denominator: 0,
        state: 'not_applicable',
      },
      {
        key: 'protected',
        label: label('Withheld rate'),
        unit: 'percent',
        value: 37,
        numerator: 17041,
        denominator: 91049,
        state: 'withheld',
      },
    );
    const { container } = render(
      <ReportRows
        projection={{
          title: label('Fictional rates'),
          summary: rows,
          timeSeries: [],
        }}
        locale={locale}
        language="en"
        t={(key, options) => i18n.t(key, { lng: 'en', ...options })}
      />,
    );
    expect(screen.getByText('62.35%')).toBeVisible();
    expect(screen.getAllByText('5 / 8')).toHaveLength(1);
    expect(screen.getByText('0%')).toBeVisible();
    expect(screen.getByText('Not applicable')).toBeVisible();
    expect(screen.getByText('95,120 ms')).toBeVisible();
    expect(container).not.toHaveTextContent(/17,041|91,049|37%/);
  });
});
