import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';
import { createAppI18n, languageKey } from './i18n.js';
import { formatOperationalDate } from '../utils/date-time.js';

const response = (status, body) => Response.json(body, { status });
const healthy = () =>
  response(200, { ok: true, data: { status: 'operational' } });
const ready = () => response(200, { ok: true, data: { status: 'ready' } });
const disconnected = () =>
  response(503, { ok: false, error: { code: 'DATABASE_UNAVAILABLE' } });

function renderApp(path = '/dev') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App i18n={createAppI18n()} />
    </MemoryRouter>,
  );
}

describe('Phase 1 application', () => {
  let request;
  beforeEach(() => {
    localStorage.clear();
    request = vi.fn(async (path) =>
      path === '/api/health' ? healthy() : disconnected(),
    );
    vi.stubGlobal('fetch', request);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('renders the English welcome and uses actual health and readiness responses', async () => {
    renderApp();
    expect(
      await screen.findByRole('heading', { name: 'Welcome to Manito Health' }),
    ).toBeVisible();
    expect(screen.getByText('Rural Health Unit')).toBeVisible();
    expect(await screen.findByText('Connected')).toBeVisible();
    expect(screen.getByText('Database unavailable')).toBeVisible();
    expect(request.mock.calls.map(([path]) => path)).toEqual([
      '/api/health',
      '/api/ready',
    ]);
    expect(document.documentElement.lang).toBe('en');
  });

  it('switches to Filipino and restores the preference on a fresh mount', async () => {
    const initial = renderApp();
    await screen.findByText('Connected');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Interface language' }),
      'fil',
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Maligayang pagdating sa Manito Health',
      }),
    ).toBeVisible();
    expect(screen.getByText('Konektado')).toBeVisible();
    expect(screen.getByText('Hindi magamit ang database')).toBeVisible();
    expect(document.documentElement.lang).toBe('fil');
    expect(localStorage.getItem(languageKey)).toBe('fil');
    initial.unmount();
    renderApp();
    expect(
      screen.getByRole('combobox', { name: 'Wika ng interface' }),
    ).toHaveValue('fil');
    expect(await screen.findByText('Konektado')).toBeVisible();
  });

  it('announces loading and updates the status when a new check succeeds', async () => {
    let completeCheck;
    request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          completeCheck = resolve;
        }),
    );
    renderApp();
    await screen.findByRole('heading', { name: 'System status' });
    expect(
      within(screen.getByRole('status')).getAllByText('Checking'),
    ).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled();
    completeCheck(healthy());
    await screen.findByText('Connected');
    request.mockResolvedValueOnce(healthy()).mockResolvedValueOnce(ready());
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Ready')).toBeVisible();
    expect(screen.getByText(/Last checked.*Manila time/)).toBeVisible();
  });

  it('shows safe error states when responses fail or cannot be verified', async () => {
    request
      .mockRejectedValueOnce(new Error('private transport message'))
      .mockResolvedValueOnce(
        new Response('<html>private proxy error</html>', { status: 503 }),
      );
    renderApp();
    await waitFor(() =>
      expect(
        within(screen.getByRole('status')).getByText('Unavailable'),
      ).toBeVisible(),
    );
    expect(screen.getByText('Could not verify')).toBeVisible();
    expect(screen.queryByText(/private/)).not.toBeInTheDocument();
  });

  it('renders a localized not-found route and can return home', async () => {
    localStorage.setItem(languageKey, 'fil');
    renderApp('/unknown');
    expect(
      screen.getByRole('heading', { name: 'Hindi makita ang pahina' }),
    ).toBeVisible();
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('link', { name: 'Bumalik sa pangunahing pahina' }),
    );
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Kalusugan mo. Prayoridad namin.',
      }),
    ).toBeVisible();
    expect(request).not.toHaveBeenCalled();
  });

  it('formats operational dates using Manila even across a UTC date boundary', () => {
    const date = new Date('2026-11-25T18:30:00Z');
    const expected = new Intl.DateTimeFormat('fil-PH', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Manila',
    }).format(date);
    expect(formatOperationalDate(date, 'fil')).toBe(expected);
    expect(formatOperationalDate(date, 'en')).not.toBe(
      new Intl.DateTimeFormat('en-PH', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'UTC',
      }).format(date),
    );
  });
});
