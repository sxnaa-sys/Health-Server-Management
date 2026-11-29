import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPatientWorkspace } from '../features/patient/workspace.js';
import { App } from './App.jsx';
import { createAppI18n } from './i18n.js';

const now = new Date('2026-11-27T02:00:00Z');
const root = '/dev/patient';
function show(path = root) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App i18n={createAppI18n()} />
    </MemoryRouter>,
  );
}
const heading = (name) => screen.findByRole('heading', { name, level: 1 });
const click = (name) => userEvent.click(screen.getByRole('button', { name }));
const fixture = () => createPatientWorkspace(() => now);
const request = {
  patientId: 'PAT-DEMO-001',
  type: 'sampleVisit',
  doctor: '',
  date: '2026-11-28',
  time: '14:00',
};

beforeEach(() => {
  localStorage.clear();
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Patient preview service', () => {
  it('scopes appointments, clinical release and notification operations to the active authorized account profile', () => {
    const ws = fixture();
    expect(ws.getAppointment('APT-DEMO-007')).toBeUndefined();
    expect(ws.getRecord('REC-DEMO-002')).toBeUndefined();
    expect(ws.getRecord('REC-DEMO-001')).toHaveProperty(
      'content',
      'sampleSummary',
    );
    expect(ws.switchProfile('PAT-DEMO-003')).toBe(false);
    expect(ws.switchProfile('PAT-DEMO-004')).toBe(false);
    expect(ws.notifications()).toHaveLength(3);
    ws.markRead('NOTICE-DEMO-4');
    expect(ws.switchProfile('PAT-DEMO-002')).toBe(true);
    expect(ws.appointments().map(({ id }) => id)).toEqual(['APT-DEMO-006']);
    expect(ws.getRecord('REC-DEMO-001')).toBeUndefined();
    expect(ws.getRecord('REC-DEMO-003')).toBeUndefined();
    expect(ws.getAppointment('APT-DEMO-001')).toBeUndefined();
    expect(ws.notifications()).toMatchObject([
      { appointmentId: 'APT-DEMO-006', read: false },
    ]);
    ws.markAll();
    expect(ws.notifications()[0].read).toBe(true);
  });

  it('validates eligibility, Manila time and idempotency before creating a pending request', () => {
    const ws = fixture();
    const token = {};
    expect(ws.slots('2026-11-27').map(({ id }) => id)).toEqual([
      '10:30',
      '14:00',
    ]);
    expect(ws.slots('2026-11-29')).toEqual([]);
    expect(
      ws.book({ ...request, patientId: 'PAT-DEMO-003' }, token),
    ).toHaveProperty('error');
    expect(ws.book({ ...request, assigned: 'impostor' }, token)).toHaveProperty(
      'error',
    );
    expect(
      ws.book(
        { ...request, type: 'followUp', doctor: 'Demo Doctor 001' },
        token,
      ),
    ).toHaveProperty('error');
    const result = ws.book(request, token);
    expect(ws.book(request, token)).toEqual(result);
    expect(ws.getAppointment(result.id)).toMatchObject({
      status: 'pending',
      requested: { date: request.date, time: request.time },
      confirmed: null,
      assigned: '',
    });
    expect(
      ws.dashboard().pending.filter(({ id }) => id === result.id),
    ).toHaveLength(1);
    let clock = new Date('2026-11-27T15:59:00Z');
    const dynamic = createPatientWorkspace(() => clock);
    expect(dynamic.slots('2026-11-28')).toHaveLength(3);
    clock = new Date('2026-11-27T16:00:00Z');
    expect(dynamic.slots('2026-11-27')).toEqual([]);
  });

  it('retains confirmed slots through cancellation, reschedule and proposal responses', () => {
    const ws = fixture();
    const id = 'APT-DEMO-001';
    const previous = ws.getAppointment(id).confirmed;
    expect(ws.respond(id, 'accepted', false)).toHaveProperty('error');
    expect(ws.respond(id, 'accepted', true)).toEqual({ id });
    expect(ws.getAppointment(id)).toMatchObject({
      confirmed: previous,
      status: 'approved',
      proposal: { response: 'accepted' },
    });
    expect(
      ws.change(id, 'reschedule', { ...previous, confirm: true }),
    ).toHaveProperty('error');
    expect(ws.change(id, 'reschedule', { ...request, confirm: true })).toEqual({
      id,
    });
    expect(ws.getAppointment(id)).toMatchObject({
      confirmed: previous,
      changes: { kind: 'reschedule', status: 'pending' },
    });
    expect(ws.change(id, 'cancellation', { confirm: true })).toHaveProperty(
      'error',
    );
    expect(
      ws.change('APT-DEMO-003', 'cancellation', { confirm: true }),
    ).toHaveProperty('error');
    const cancellation = fixture();
    expect(cancellation.change(id, 'cancellation', { confirm: true })).toEqual({
      id,
    });
    expect(cancellation.getAppointment(id)).toMatchObject({
      status: 'approved',
      confirmed: previous,
      changes: { kind: 'cancellation', status: 'pending' },
    });
  });

  it('keeps dependent authorization and replacement contact pending', () => {
    const ws = fixture();
    expect(
      ws.requestDependent({
        first: 'Demo',
        last: 'Dependent',
        birth: '2026-02-30',
        relation: 'parent',
        acknowledge: true,
      }),
    ).toHaveProperty('error');
    expect(
      ws.requestDependent({
        first: 'Demo',
        last: 'Dependent',
        birth: '2018-01-01',
        relation: 'parent',
        acknowledge: true,
      }),
    ).toEqual({ ok: true });
    expect(ws.families().at(-1)).toMatchObject({ status: 'verification' });
    expect(ws.eligible()).toHaveLength(2);
    expect(ws.requestContact('email', 'invalid')).toHaveProperty('error');
    expect(ws.requestContact('email', 'demo@example.invalid')).toEqual({
      ok: true,
    });
    expect(ws.contact()).toEqual({ email: 'verification' });
    expect(ws.requestContact('mobile', '123')).toHaveProperty('error');
    ws.setReminders(false);
    ws.switchProfile('PAT-DEMO-002');
    expect(ws.reminders()).toEqual({
      enabled: false,
      mobile: '+63 ••• ••• ••••',
    });
  });
});

describe('Patient preview pages', () => {
  it('provides four mobile tabs and shows populated, empty, loading and retry states', async () => {
    show();
    expect(await heading('Welcome, Demo Patient 001')).toBeVisible();
    expect(
      within(
        screen.getByRole('navigation', { name: 'Patient tabs' }),
      ).getAllByRole('link'),
    ).toHaveLength(4);
    expect(screen.getByText('1 request awaiting review')).toBeVisible();
    const scenario = screen.getByLabelText('Preview scenario');
    fireEvent.change(scenario, { target: { value: 'empty' } });
    expect(screen.getByText('No upcoming appointments')).toBeVisible();
    fireEvent.change(scenario, { target: { value: 'loading' } });
    expect(await heading('Loading the patient workspace…')).toBeVisible();
    fireEvent.change(scenario, { target: { value: 'error' } });
    expect(await heading('Could not load the patient workspace')).toBeVisible();
    await click('Try again');
    expect(await heading('Welcome, Demo Patient 001')).toBeVisible();
  });

  it('guides booking through optional doctor, date selection, Filipino switching, review and submission', async () => {
    show(`${root}/appointments/new`);
    expect(await heading('Book an appointment')).toBeVisible();
    await click('Continue');
    await click('Continue');
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a visit type');
    await userEvent.click(screen.getByRole('radio', { name: 'Sample visit' }));
    await click('Continue');
    expect(
      screen.getByRole('radio', { name: 'Any available doctor' }),
    ).toBeChecked();
    await click('Continue');
    await userEvent.click(
      screen.getByRole('button', { name: /Preferred date/ }),
    );
    const date = screen.getByRole('button', {
      name: /Saturday, November 28, 2026/,
    });
    await userEvent.click(date);
    await userEvent.click(screen.getByRole('radio', { name: /2:00 PM/ }));
    await click('Continue');
    fireEvent.change(screen.getByLabelText('Interface language'), {
      target: { value: 'fil' },
    });
    expect(await heading('Humiling ng appointment')).toBeVisible();
    expect(screen.getByText('Halimbawang pagbisita')).toBeVisible();
    await click('Isumite ang kahilingan');
    expect(
      await heading('Naisumite ang kahilingan sa appointment'),
    ).toBeVisible();
    expect(screen.getByText('APT-DEMO-010')).toBeVisible();
    expect(JSON.stringify(localStorage)).not.toContain('APT-DEMO-010');
  });

  it('clears booking details only after confirming an active profile switch', async () => {
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    show(`${root}/appointments/new`);
    await heading('Book an appointment');
    await click('Continue');
    await userEvent.click(screen.getByRole('radio', { name: 'Sample visit' }));
    const picker = screen.getByLabelText('Active patient profile');
    fireEvent.change(picker, { target: { value: 'PAT-DEMO-002' } });
    expect(screen.getByRole('radio', { name: 'Sample visit' })).toBeChecked();
    fireEvent.change(picker, { target: { value: 'PAT-DEMO-002' } });
    expect(await heading('Welcome, Demo Dependent 001')).toBeVisible();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('scopes notification lists and record links when switching profiles', async () => {
    show(`${root}/notifications`);
    await heading('Notifications');
    expect(
      screen.getAllByRole('button', { name: 'Mark as read' }),
    ).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Active patient profile'), {
      target: { value: 'PAT-DEMO-002' },
    });
    expect(
      screen.getAllByRole('button', { name: 'Mark as read' }),
    ).toHaveLength(1);
    await click('Mark all as read');
    expect(
      screen.getByRole('button', { name: 'Mark all as read' }),
    ).toBeDisabled();
  });

  it.each([
    'appointments/APT-DEMO-007',
    'records/REC-DEMO-002',
    'records/REC-DEMO-003',
    'records/REC-DEMO-004',
  ])('denies %s via direct route', async (route) => {
    show(`${root}/${route}`);
    expect(await heading('Access restricted')).toBeVisible();
    expect(
      screen.queryByText(
        /Private synthetic draft|Restricted synthetic dependent content|Unrelated synthetic content/,
      ),
    ).not.toBeInTheDocument();
  });

  it.each(['/patient/dashboard', '/dev/patient/records/REC-DEMO-001'])(
    'excludes %s from production',
    async (path) => {
      vi.stubEnv('DEV', false);
      show(path);
      if (path.startsWith('/dev'))
        expect(await heading('Page not found')).toBeVisible();
      else
        expect(
          await heading('Sign-in service is temporarily unavailable.'),
        ).toBeVisible();
    },
  );
});
