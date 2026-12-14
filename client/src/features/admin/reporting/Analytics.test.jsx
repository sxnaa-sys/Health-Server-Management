import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../app/i18n.js';
import Analytics from './Analytics.jsx';
import { reportingSelections } from '@manito/shared';
import { patientAdminRead } from '../../auth/login-api.js';
import { reportRead } from './api.js';

vi.mock('../../auth/login-api.js', () => ({ patientAdminRead: vi.fn() }));
vi.mock('./api.js', () => ({
  reportRead: vi.fn(),
  reportingRoot: '/admin/reporting',
}));
const session = vi.hoisted(() => ({ endRevokedSession: vi.fn() }));
vi.mock('../../auth/SessionProvider.jsx', () => ({
  useSession: () => session,
}));
vi.mock('./ReportActions.jsx', () => ({ default: () => null }));

const generatedAt = '2026-12-13T01:00:00.000Z';
const period = { startDate: '2026-11-01', endDate: '2026-11-30' };
const label = (value) => ({ en: value, fil: value });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('Administrator analytics', () => {
  beforeEach(() => vi.resetAllMocks());

  it('shows the disabled state without querying reports for a password-only session', () => {
    render(<Analytics passwordOnly />);
    expect(screen.getByText('Reporting unavailable')).toBeVisible();
    expect(patientAdminRead).not.toHaveBeenCalled();
  });

  it('announces loading and distinguishes verified zero from empty and unavailable results', async () => {
    const loading = deferred();
    const metrics = reportingSelections[0].input.metrics;
    patientAdminRead.mockResolvedValue({
      generatedAt,
      metrics: metrics.map((metric) => ({
        metric,
        label: label(metric),
        definitionVersion: 1,
      })),
    });
    reportRead.mockReturnValue(loading.promise);
    render(<Analytics />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    await screen.findByRole('tab', { name: 'Overview' });
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    await act(async () =>
      loading.resolve({
        timezone: 'Asia/Manila',
        generatedAt,
        results: metrics.map((metric, index) => ({
          metric,
          result: [
            { availability: 'available', value: 0 },
            { availability: 'empty', value: null },
            { availability: 'unavailable', value: null },
            { availability: 'not_applicable', value: null },
            { availability: 'suppressed', value: null },
          ][index],
        })),
      }),
    );
    const table = await screen.findByRole('table', {
      name: 'Current overview',
    });
    expect(table).toHaveTextContent('Verified zero');
    expect(table).toHaveTextContent('Empty');
    expect(table).toHaveTextContent('Unavailable');
    expect(table).toHaveTextContent('Not applicable');
    expect(table).toHaveTextContent('Suppressed');
  });

  it('clears protected reporting context on final authorization denial', async () => {
    patientAdminRead.mockResolvedValue({ generatedAt });
    reportRead.mockRejectedValue({ status: 403, code: 'REPORTING_DENIED' });
    render(<Analytics />);
    await waitFor(() =>
      expect(session.endRevokedSession).toHaveBeenCalledOnce(),
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('discards results from an abandoned report, even after selecting that report again', async () => {
    const first = deferred();
    const latest = deferred();
    const metadata = {
      generatedAt,
      patientReports: [
        {
          reportId: 'patient_registration_trend',
          label: label('Registration report'),
          definitionVersion: 1,
        },
        {
          reportId: 'patient_age_distribution',
          label: label('Age report'),
          definitionVersion: 1,
        },
      ],
    };
    patientAdminRead.mockResolvedValue(metadata);
    reportRead.mockResolvedValueOnce({ timezone: 'Asia/Manila', generatedAt });
    reportRead.mockReturnValueOnce(first.promise);
    reportRead.mockResolvedValueOnce({
      timezone: 'Asia/Manila',
      generatedAt,
      availability: 'unavailable',
      reason: 'LIVE_SENSITIVE_RELEASE_WITHHELD',
    });
    reportRead.mockReturnValueOnce(latest.promise);

    render(<Analytics />);
    const patients = await screen.findByRole('tab', { name: 'Patients' });
    fireEvent.mouseDown(patients, { button: 0, ctrlKey: false });
    const selector = await screen.findByRole('combobox', {
      name: 'Report',
      exact: true,
    });
    const abandoned = reportRead.mock.calls[1][2];
    fireEvent.change(selector, {
      target: { value: 'patient_age_distribution' },
    });
    expect(
      await screen.findByRole('table', { name: 'Age report' }),
    ).toBeVisible();
    expect(abandoned.aborted).toBe(true);
    fireEvent.change(selector, {
      target: { value: 'patient_registration_trend' },
    });

    await act(async () =>
      first.resolve({
        timezone: 'Asia/Manila',
        generatedAt,
        availability: 'available',
        period,
        result: 54321,
      }),
    );
    expect(screen.queryByText('54,321')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('table', { name: 'Registration report' }),
    ).not.toBeInTheDocument();
    await act(async () =>
      latest.resolve({
        timezone: 'Asia/Manila',
        generatedAt,
        availability: 'suppressed',
        period,
      }),
    );
    await waitFor(() => expect(screen.getByText('Suppressed')).toBeVisible());
  });
});
