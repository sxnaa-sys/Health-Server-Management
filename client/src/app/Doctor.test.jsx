import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';
import { createAppI18n } from './i18n.js';
import { monday } from '../features/doctor/Schedule.jsx';
import { createWorkspace } from '../features/doctor/workspace.js';

const now = new Date('2026-11-27T04:00:00Z');
const testDay = '2026-11-27';
const root = '/dev/doctor';
const fixtures = () => createWorkspace(() => now);
function show(path = root) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App i18n={createAppI18n()} />
    </MemoryRouter>,
  );
}
const heading = (name) => screen.findByRole('heading', { name, level: 1 });
const click = (name) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  localStorage.clear();
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('doctor workspace service', () => {
  it('derives Manila metrics, timeline ordering and a future-only next appointment', () => {
    const workspace = fixtures();
    const overview = workspace.dashboard();
    expect(overview.counts).toEqual([6, 2, 1, 2]);
    expect(overview.timeline.map(({ id }) => id)).toEqual(
      [1, 2, 3, 4, 5, 7, 6].map((id) => `APT-DEMO-00${id}`),
    );
    expect(overview.active.id).toBe('APT-DEMO-003');
    expect(overview.next.id).toBe('APT-DEMO-005');
    expect(overview.overdue.id).toBe('APT-DEMO-004');
    expect(monday('2026-11-29')).toBe('2026-11-23');
    expect(
      createWorkspace(() => new Date('2026-11-27T16:00:00Z')).dashboard().today,
    ).toBe('2026-11-28');
  });

  it('requires assignment and a separate clinical grant before exposing or changing notes', () => {
    const workspace = fixtures();
    expect(workspace.patient('PAT-DEMO-002').guardian).toBe('demoGuardian');
    expect(workspace.patient('PAT-DEMO-004')).toMatchObject({
      clinical: false,
      history: [],
    });
    expect(workspace.patient('PAT-DEMO-006')).toBeUndefined();
    expect(workspace.getAppointment('APT-DEMO-010')).toBeUndefined();
    expect(workspace.getConsultation('CON-DEMO-010')).toBeUndefined();
    expect(workspace.getConsultation('CON-DEMO-008')).toBeUndefined();
    expect(
      workspace.save('CON-DEMO-010', { summary: 'Synthetic note' }),
    ).toHaveProperty('error');
    expect(workspace.start('APT-DEMO-005', true)).toHaveProperty('error');
    expect(
      workspace.consultations().every((item) => !Object.hasOwn(item, 'notes')),
    ).toBe(true);
  });

  it('validates and applies start, draft, completion and no-show without inconsistent state', () => {
    const workspace = fixtures();
    expect(workspace.start('APT-DEMO-007', true)).toHaveProperty('error');
    expect(workspace.start('APT-DEMO-004', false)).toHaveProperty('error');
    expect(workspace.getAppointment('APT-DEMO-004').status).toBe('approved');
    const { id } = workspace.start('APT-DEMO-004', true);
    expect(workspace.getAppointment('APT-DEMO-004').status).toBe('inProgress');
    expect(workspace.noShow('APT-DEMO-004', true)).toHaveProperty('error');
    expect(workspace.complete(id, {}, true)).toHaveProperty(
      'error',
      'requiredSummary',
    );
    expect(workspace.save(id, { unknown: 'synthetic' })).toHaveProperty(
      'error',
      'invalidNotes',
    );
    workspace.save(id, { summary: 'Synthetic draft' });
    expect(workspace.getConsultation(id)).toMatchObject({
      status: 'draft',
      notes: { summary: 'Synthetic draft' },
    });
    workspace.complete(id, { summary: 'Synthetic visit' }, true);
    expect(workspace.getConsultation(id).status).toBe('finalized');
    expect(workspace.getAppointment('APT-DEMO-004').events.at(-1)).toEqual({
      status: 'completed',
      at: now.toISOString(),
    });
    expect(workspace.save(id, { summary: 'Replacement' })).toHaveProperty(
      'error',
    );
    expect(workspace.dashboard().counts).toEqual([6, 2, 2, 2]);
    expect(workspace.notifications().some((notice) => notice.id === id)).toBe(
      false,
    );
    expect(workspace.noShow('APT-DEMO-006', true)).toHaveProperty('error');
    let instant = now;
    const later = createWorkspace(() => instant);
    instant = new Date('2026-11-27T08:00:00Z');
    expect(later.getAppointment('APT-DEMO-006').status).toBe('approved');
    expect(later.noShow('APT-DEMO-006', false)).toHaveProperty('error');
    expect(later.noShow('APT-DEMO-006', true)).toHaveProperty('id');
    expect(later.getAppointment('APT-DEMO-006').status).toBe('noShow');
  });

  it('records availability as a pending request and preserves the approved blocks', () => {
    const workspace = fixtures();
    const blocks = workspace.blocks();
    const request = {
      date: testDay,
      start: '10:45',
      end: '11:15',
      type: 'unavailable',
      reason: 'Synthetic request',
    };
    expect(workspace.request({ ...request, end: '10:00' })).toHaveProperty(
      'error',
      'invalidRange',
    );
    expect(
      workspace.request({ ...request, date: '2026-02-30' }),
    ).toHaveProperty('error', 'invalidRequest');
    expect(
      workspace.request({ ...request, status: 'approved' }),
    ).toHaveProperty('error', 'invalidRequest');
    expect(workspace.request(request)).toHaveProperty('id');
    expect(workspace.requests()[0]).toMatchObject({
      status: 'pendingReview',
      conflicts: ['APT-DEMO-003', 'APT-DEMO-004'],
    });
    expect(workspace.blocks()).toEqual(blocks);
  });
});

describe('doctor preview routes', () => {
  it('renders dashboard states, statistics and quick actions', async () => {
    show();
    expect(await heading('Welcome, Doctor')).toBeVisible();
    expect(
      screen
        .getAllByRole('heading', { level: 2 })
        .map((node) => node.textContent),
    ).toEqual(
      expect.arrayContaining([
        'Today’s appointments',
        'Upcoming visits today',
        'Completed today',
        'Pending documentation',
        'Next appointment',
        'Active consultation',
      ]),
    );
    const picker = screen.getByLabelText('Preview scenario');
    fireEvent.change(picker, { target: { value: 'empty' } });
    expect(
      screen.getByText('No appointments on today’s timeline.'),
    ).toBeVisible();
    fireEvent.change(picker, { target: { value: 'loading' } });
    expect(screen.getByText('Loading the doctor workspace…')).toBeVisible();
    fireEvent.change(picker, { target: { value: 'error' } });
    expect(await heading('Could not load the workspace.')).toBeVisible();
    await click('Try again');
    expect(await heading('Welcome, Doctor')).toBeVisible();
    await userEvent.click(
      screen.getByRole('link', { name: 'Review consultation notes' }),
    );
    expect(await heading('Consultation History')).toBeVisible();
    expect(screen.getByLabelText('Documentation status')).toHaveValue(
      'pending',
    );
  });

  it.each([
    'appointments/APT-DEMO-010',
    'patients/PAT-DEMO-006',
    'consultations/CON-DEMO-008',
    'consultations/CON-DEMO-010',
  ])('denies direct access to %s', async (path) => {
    show(`${root}/${path}`);
    expect(await heading('Access restricted')).toBeVisible();
    expect(screen.queryByText('Demo Patient 006')).toBeNull();
  });

  it('keeps unsaved and saved text in memory through language changes and clears it on exit', async () => {
    show(`${root}/appointments/APT-DEMO-004`);
    expect(await heading('Appointment details')).toBeVisible();
    await click('Start consultation');
    await click('Patient is present');
    expect(await heading('Consultation workspace')).toBeVisible();
    await click('Complete visit');
    expect(
      screen.getByText(
        'Enter a consultation summary before completing the visit.',
      ),
    ).toBeVisible();
    const summary = screen.getByRole('textbox', {
      name: 'Consultation summary',
    });
    await userEvent.type(summary, 'Synthetic note for tests');
    expect(screen.getByText('You have unsaved changes.')).toBeVisible();
    const selector = screen
      .getAllByRole('combobox')
      .find((node) =>
        Array.from(node.options).some((option) => option.value === 'fil'),
      );
    fireEvent.change(selector, { target: { value: 'fil' } });
    expect(await heading('Workspace ng konsultasyon')).toBeVisible();
    expect(
      screen.getByRole('textbox', { name: 'Buod ng konsultasyon' }),
    ).toHaveValue('Synthetic note for tests');
    await click('I-save ang burador');
    expect(screen.getByText(/Nai-save ang burador sa memory ·/)).toBeVisible();
    await click('Tapusin ang pagbisita');
    const dialog = screen.getByRole('alertdialog');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Tapusin ang pagbisita' }),
    );
    expect(
      screen.getByRole('textbox', { name: 'Buod ng konsultasyon' }),
    ).toHaveAttribute('readonly');
    expect(JSON.stringify(localStorage)).not.toContain(
      'Synthetic note for tests',
    );
    expect(sessionStorage.length).toBe(0);
    await click('Account ng doktor · Demo Doctor 001');
    await userEvent.click(
      screen.getByRole('menuitem', { name: 'Lumabas sa Preview' }),
    );
    expect(
      screen.queryByText('Synthetic note for tests'),
    ).not.toBeInTheDocument();
  });

  it('shows only authorized search hits and supports notification read actions', async () => {
    show();
    await heading('Welcome, Doctor');
    await click('Search workspace');
    const search = within(screen.getByRole('dialog')).getByRole('searchbox');
    await userEvent.type(search, 'PAT-DEMO-006');
    expect(screen.getByText('No workspace results found.')).toBeVisible();
    await userEvent.clear(search);
    await userEvent.type(search, 'PAT-DEMO-002');
    expect(screen.getByRole('link', { name: /PAT-DEMO-002/ })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await click('Notifications · 4 unread');
    expect(
      screen.getByText('An assigned appointment is ready to review.'),
    ).toBeVisible();
    expect(
      screen.getAllByText(
        'An authorized consultation still needs documentation.',
      ),
    ).toHaveLength(2);
    await click('Mark all as read');
    expect(
      screen.getByRole('button', { name: 'Mark all as read' }),
    ).toBeDisabled();
  });

  it('changes schedule periods and submits a conflict-aware pending request', async () => {
    show(`${root}/schedule`);
    expect(await heading('My Schedule')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Calendar view'), {
      target: { value: 'week' },
    });
    expect(screen.getAllByRole('region').length).toBeGreaterThanOrEqual(7);
    await click('Next');
    expect(screen.queryByText('Demo Patient 004')).not.toBeInTheDocument();
    await click('Today');
    fireEvent.change(screen.getByLabelText('Calendar view'), {
      target: { value: 'day' },
    });
    await click('Request availability change');
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(/Start time/), {
      target: { value: '10:45' },
    });
    fireEvent.change(dialog.getByLabelText(/End time/), {
      target: { value: '11:15' },
    });
    await userEvent.type(
      dialog.getByRole('textbox', { name: /Reason/ }),
      'Synthetic request',
    );
    expect(dialog.getByText(/Overlaps assigned visits/)).toBeVisible();
    await userEvent.click(
      dialog.getByRole('button', { name: 'Submit request' }),
    );
    expect(screen.getByText(/REQ-DEMO-1/)).toBeVisible();
    expect(screen.getByText('Pending review')).toBeVisible();
  });

  it('requires no-show confirmation and updates the appointment detail', async () => {
    show(`${root}/appointments/APT-DEMO-015`);
    expect(await heading('Appointment details')).toBeVisible();
    expect(screen.getByText('Awaiting consultation')).toBeVisible();
    await click('Report no-show');
    await userEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    expect(screen.getByText('Awaiting consultation')).toBeVisible();
    await click('Report no-show');
    await userEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Report no-show',
      }),
    );
    expect(screen.getByText('No-show recorded in the preview.')).toBeVisible();
    expect(screen.getByText('No-show')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Report no-show' }),
    ).not.toBeInTheDocument();
  });

  it.each(['/doctor/dashboard', '/dev/doctor/dashboard'])(
    'excludes %s from production routing',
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
