import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';
import { createAppI18n } from './i18n.js';
import { operationalCalendarDate } from '../utils/date-time.js';
import {
  appointmentBuckets,
  appointmentDistribution,
  getDashboardOverview,
  inRange,
  manilaTimestamp,
  reportingRange,
  shiftDate,
  statusAt,
  validRange,
} from '../features/admin/reporting.js';
import {
  makePreviewData,
  reviewAppointment,
} from '../features/admin/preview-service.js';

const today = '2026-11-27';
const root = '/dev/admin';
function show(path = root) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App i18n={createAppI18n()} />
    </MemoryRouter>,
  );
}
const head = (name) => screen.findByRole('heading', { name, level: 1 });
const click = (name) => userEvent.click(screen.getByRole('button', { name }));
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllEnvs());

describe('Manila reporting', () => {
  it('uses inclusive Manila days, Monday weeks and month boundaries', () => {
    const manila = operationalCalendarDate(new Date('2026-11-29T16:00:00Z'));
    expect(manila).toBe('2026-11-30');
    expect(reportingRange('today', manila)).toEqual({
      start: manila,
      end: manila,
    });
    expect(reportingRange('week', manila)).toEqual({
      start: '2026-11-30',
      end: '2026-12-06',
    });
    expect(reportingRange('month', manila)).toEqual({
      start: '2026-11-01',
      end: '2026-11-30',
    });
    expect(inRange('2026-11-30', reportingRange('month', manila))).toBe(true);
    expect(validRange({ start: '2026-02-30', end: '2026-03-01' })).toBe(false);
    expect(validRange({ start: '2026-12-01', end: '2026-11-30' })).toBe(false);
  });

  it('derives each metric from one dataset and preserves the current-day snapshot', () => {
    const data = makePreviewData(today);
    const month = reportingRange('month', today);
    const overview = getDashboardOverview(data, month, today);
    expect(overview.metrics).toHaveLength(6);
    expect(overview.metrics[0]).toBe(data.patients.length);
    expect(overview.metrics[1]).toBe(6);
    expect(overview.metrics[3]).toBe(7);
    expect(overview.metrics[5]).toBe(
      data.reminders.filter(
        (row) =>
          ['sent', 'delivered'].includes(row.status) &&
          inRange(row.updated.slice(0, 10), month),
      ).length,
    );
    expect(
      getDashboardOverview(
        data,
        { start: '2025-01-01', end: '2025-01-03' },
        today,
      ).metrics,
    ).toEqual([0, 6, 0, 0, 0, 0]);
    expect(overview.recent).toHaveLength(6);
    expect(overview.recent.every((row) => inRange(row.date, month))).toBe(true);
    expect(
      data.patients.every(
        (row) =>
          Object.keys(row).sort().join(',') ===
          'guardian,id,name,registered,status',
      ),
    ).toBe(true);
  });

  it('aggregates scheduled dates without stacking completed and approved counts', () => {
    const data = makePreviewData(today);
    for (const preset of ['today', 'week', 'month']) {
      const range = reportingRange(preset, today);
      const { appointments } = getDashboardOverview(data, range, today);
      const buckets = appointmentBuckets(appointments, range);
      const distribution = appointmentDistribution(appointments);
      expect(distribution.reduce((sum, row) => sum + row.count, 0)).toBe(
        appointments.length,
      );
      expect(
        distribution.reduce((sum, row) => sum + row.percent, 0),
      ).toBeCloseTo(100);
      for (const status of ['approved', 'completed'])
        expect(buckets.reduce((sum, row) => sum + row[status], 0)).toBe(
          appointments.filter((row) => row.status === status).length,
        );
      if (preset === 'today') expect(buckets).toHaveLength(4);
    }
    expect(
      appointmentDistribution([]).every(
        (row) => row.count === 0 && row.percent === 0,
      ),
    ).toBe(true);
  });

  it('records proposals as an event and preserves earlier reporting snapshots', () => {
    const data = makePreviewData(today);
    const appointment = data.appointments.find(
      (row) => statusAt(row, today) === 'pending' && row.date < today,
    );
    const day = shiftDate(today, -1);
    const at = manilaTimestamp(today, '15:45');
    const proposal = reviewAppointment(
      data,
      appointment.id,
      { status: 'pending', date: today, time: '14:30' },
      at,
    );
    const approved = reviewAppointment(
      proposal,
      appointment.id,
      { status: 'approved' },
      at,
    );
    const old = getDashboardOverview(
      approved,
      { start: appointment.date, end: day },
      today,
    ).appointments.find((row) => row.id === appointment.id);
    expect(old.status).toBe('pending');
    expect(
      getDashboardOverview(
        approved,
        reportingRange('today', today),
        today,
      ).appointments.find((row) => row.id === appointment.id),
    ).toMatchObject({ date: today, time: '14:30', status: 'approved' });
    expect(approved.audit).toHaveLength(data.audit.length + 2);
  });
});

describe('administrator development preview', () => {
  it('renders six stats and chart summaries, with loading, empty, and retry states', async () => {
    show();
    await head('Dashboard');
    expect(
      screen.queryByRole('link', { name: 'Register patient' }),
    ).not.toBeInTheDocument();
    const region = screen.getByRole('region', {
      name: 'Operational statistics',
    });
    expect(within(region).getAllByRole('heading')).toHaveLength(6);
    expect(screen.getByText('View chart data')).toBeVisible();
    const scenario = screen.getByRole('combobox', { name: 'Data scenario' });
    await userEvent.selectOptions(scenario, 'loading');
    expect(region).toHaveAttribute('aria-busy', 'true');
    await userEvent.selectOptions(scenario, 'empty');
    expect(screen.getByText(/no synthetic records/)).toBeVisible();
    await userEvent.selectOptions(scenario, 'error');
    expect(screen.getByText(/Preview data could not be loaded/)).toBeVisible();
    await click('Retry preview');
    expect(screen.getByText('View chart data')).toBeVisible();
  });

  it('collapses and restores the sidebar and opens a keyboard-dismissable mobile drawer', async () => {
    const app = show();
    await head('Dashboard');
    expect(screen.getByText('Workspace')).toBeVisible();
    expect(screen.getByText('Administration')).toBeVisible();
    expect(screen.getByText('Administrator portal')).toBeVisible();
    await click('Collapse sidebar');
    expect(localStorage.getItem('manito-admin-sidebar')).toBe('collapsed');
    expect(
      within(
        screen.getByRole('navigation', { name: 'Portal navigation' }),
      ).getByRole('link', { name: 'Dashboard' }),
    ).toHaveAttribute('aria-current', 'page');
    app.unmount();
    show();
    await head('Dashboard');
    expect(
      screen.getByRole('button', { name: 'Expand sidebar' }),
    ).toBeVisible();
    const toggle = screen.getByRole('button', { name: 'Open navigation' });
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    expect(
      await screen.findByRole('dialog', { name: 'Portal navigation' }),
    ).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });

  it('includes the visible account name in its menu and moves focus to the new route', async () => {
    show();
    await head('Dashboard');
    const trigger = screen.getByRole('button', {
      name: /account.*Demo Administrator/i,
    });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(menu).toBeVisible();
    expect(screen.getByRole('banner')).toContainElement(menu);
    expect(screen.getByRole('main')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    const navigation = screen.getByRole('navigation', {
      name: 'Portal navigation',
    });
    await userEvent.click(
      within(navigation).getByRole('link', { name: 'Appointments' }),
    );
    await head('Appointments');
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('validates custom date ranges and preserves the selected period when switching language', async () => {
    show();
    await head('Dashboard');
    await click('Today');
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await click('This week');
    expect(screen.getByRole('button', { name: 'This week' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await click('Custom range');
    const dialog = screen.getByRole('dialog', { name: 'Custom range' });
    const start = within(dialog).getByLabelText(/^Start date/);
    const end = within(dialog).getByLabelText(/^End date/);
    fireEvent.change(start, { target: { value: '2025-01-02' } });
    fireEvent.change(end, { target: { value: '2025-01-01' } });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Apply range' }),
    );
    expect(await within(dialog).findByText(/Enter valid dates/)).toBeVisible();
    fireEvent.change(end, { target: { value: '2025-01-02' } });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Apply range' }),
    );
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Interface language' }),
      'fil',
    );
    expect(screen.getByText('Mga rehistradong pasyente')).toBeVisible();
    expect(screen.getByText('Buod ng mga appointment')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Pumili ng saklaw' }),
    ).toHaveAttribute('data-variant', 'secondary');
  });

  it('searches modules and synthetic records with labeled groups and Escape', async () => {
    show();
    await head('Dashboard');
    const trigger = screen.getByRole('button', { name: 'Search workspace' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Search workspace' });
    const field = within(dialog).getByRole('searchbox');
    await userEvent.type(field, 'missing fixture');
    expect(
      within(dialog).getByText(/No modules or preview records/),
    ).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    await userEvent.click(trigger);
    const search = screen.getByRole('dialog', { name: 'Search workspace' });
    await userEvent.type(within(search).getByRole('searchbox'), 'P-001');
    await userEvent.click(within(search).getByRole('link', { name: /P-001/ }));
    await head('Patient Records');
    expect(screen.getByText(/Clinical access requires separate/)).toBeVisible();
    expect(screen.getByRole('cell', { name: 'P-001' })).toBeVisible();
  });

  it('marks notifications read, including a synthetic delivery failure', async () => {
    show();
    await head('Dashboard');
    await click(/Notifications, unread:/);
    const dialog = screen.getByRole('dialog', { name: 'Notifications' });
    expect(
      within(dialog).getAllByText('SMS delivery failure').length,
    ).toBeGreaterThan(1);
    await userEvent.click(
      within(dialog).getAllByRole('button', { name: 'Mark as read' })[0],
    );
    expect(within(dialog).getByText('Read')).toBeVisible();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Mark all as read' }),
    );
    expect(within(dialog).queryByText('Unread')).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(
      screen.getByRole('button', { name: 'Notifications, unread: 0' }),
    ).toBeVisible();
  });

  it('reviews synthetic appointments with confirmation and a required decline reason', async () => {
    show(root + '/appointments?status=pending');
    await head('Appointments');
    const first = screen.getAllByRole('button', { name: /Review APT-/ })[0];
    const id = first.getAttribute('aria-label').split(' ')[1];
    await userEvent.click(first);
    const dialog = screen.getByRole('dialog', { name: `Review ${id}` });
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Decline' }),
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Confirm' }),
    );
    expect(
      within(dialog).getByText('Explain the reason for declining.'),
    ).toBeVisible();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    );
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Approve' }),
    );
    expect(
      within(dialog).getByText(/Confirm the simulated approval/),
    ).toBeVisible();
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Confirm' }),
    );
    expect(screen.getByText(/No patient was contacted/)).toBeVisible();
    expect(screen.queryByRole('cell', { name: id })).not.toBeInTheDocument();
  });

  it('proposes a new appointment time in memory and then records a reasoned decline', async () => {
    show(root + '/appointments?status=pending');
    await head('Appointments');
    const first = screen.getAllByRole('button', { name: /Review APT-/ })[0];
    const label = first.getAttribute('aria-label');
    const id = label.split(' ')[1];
    await userEvent.click(first);
    let review = screen.getByRole('dialog', { name: label });
    await userEvent.click(
      within(review).getByRole('button', { name: 'Propose reschedule' }),
    );
    fireEvent.change(within(review).getByLabelText(/^Proposed date/), {
      target: { value: operationalCalendarDate() },
    });
    await userEvent.selectOptions(
      within(review).getByRole('combobox', { name: 'Proposed time' }),
      '08:30',
    );
    await userEvent.click(
      within(review).getByRole('button', { name: 'Confirm' }),
    );
    expect(screen.getByRole('cell', { name: id })).toBeVisible();
    expect(screen.getByText(/No patient was contacted/)).toBeVisible();
    await click(label);
    review = screen.getByRole('dialog', { name: label });
    await userEvent.click(
      within(review).getByRole('button', { name: 'Decline' }),
    );
    await userEvent.type(
      within(review).getByRole('textbox', { name: 'Administrative reason' }),
      'Example scheduling conflict',
    );
    await userEvent.click(
      within(review).getByRole('button', { name: 'Confirm' }),
    );
    expect(screen.queryByRole('cell', { name: id })).not.toBeInTheDocument();
  });

  it('ignores the retired patient registration action in preview links', async () => {
    show(root + '/patients?action=register');
    await head('Patient Records');
    expect(
      screen.queryByRole('button', { name: 'Register patient' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/entry point for assisted registration/i),
    ).not.toBeInTheDocument();
  });

  it('exits the preview without storing account or fixture data', async () => {
    show();
    await head('Dashboard');
    const trigger = screen.getByRole('button', {
      name: 'Account menu · Demo Administrator',
    });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Sign out of preview' }),
    );
    await head('Sign in');
    expect(Object.keys(localStorage)).toEqual(['manito-health-language']);
  });

  it.each(['/admin/dashboard', '/dev/admin', '/dev/admin/patients'])(
    'blocks %s in production',
    async (path) => {
      vi.stubEnv('DEV', false);
      show(path);
      if (path.startsWith('/dev'))
        expect(await head('Page not found')).toBeVisible();
      else
        expect(
          await head('Sign-in service is temporarily unavailable.'),
        ).toBeVisible();
    },
  );
});
