import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App.jsx';
import { createAppI18n } from './i18n.js';
import { patientDestination } from '../routes/SessionRoutes.jsx';

const account = {
  id: 'a'.repeat(24),
  role: 'PATIENT',
  displayName: 'Demo Account',
  maskedMobile: '••• ••• 0961',
  emailVerified: false,
};
const status = (code) =>
  new Response(JSON.stringify({ ok: false, error: { code } }), {
    status:
      code === 'SESSION_EXPIRED' || code === 'AUTHENTICATION_REQUIRED'
        ? 401
        : 503,
  });
const ok = (data) => new Response(JSON.stringify({ ok: true, data }));
const session = (idle = 1_800_000) => ({
  authenticationState: 'AUTHENTICATED',
  user: account,
  session: {
    serverTime: Date.now(),
    idleExpiresAt: Date.now() + idle,
    absoluteExpiresAt: Date.now() + 43_200_000,
  },
});
function show(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App i18n={createAppI18n()} />
    </MemoryRouter>,
  );
}
const heading = (name) => screen.findByRole('heading', { name });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('permits only exact known safe patient return paths', () => {
  expect(patientDestination('/patient/settings')).toBe('/patient/settings');
  for (const route of [
    'https://example.invalid',
    '//example.invalid',
    '%2Fpatient%2Fsettings',
    '/doctor/dashboard',
    '/patient/records/a',
    '/patient/dashboard?redirect=x',
  ])
    expect(patientDestination(route)).toBe('/patient/dashboard');
});

it('signs in with CSRF, restores the verified identity and blocks a staff route', async () => {
  let authenticated = false;
  const api = vi.fn(async (path, options) => {
    expect(options.credentials).toBe('same-origin');
    if (path.endsWith('/me'))
      return authenticated ? ok(session()) : status('AUTHENTICATION_REQUIRED');
    if (path.endsWith('/csrf')) return ok({ csrfToken: 'synthetic-csrf' });
    if (path.endsWith('/login')) {
      expect(options.headers['X-CSRF-Token']).toBe('synthetic-csrf');
      expect(JSON.parse(options.body)).toEqual({
        identifier: '09170000961',
        password: 'synthetic password',
      });
      authenticated = true;
      return ok(session());
    }
    throw Error('Unexpected endpoint');
  });
  vi.stubGlobal('fetch', api);
  const app = show('/patient/profile');
  await heading('Sign in');
  await userEvent.type(
    screen.getByRole('textbox', { name: /Email or Philippine mobile/ }),
    '09170000961',
  );
  await userEvent.type(
    screen.getByLabelText(/^Password/),
    'synthetic password',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await heading('My Profile');
  expect(screen.getByText('Verified mobile: ••• ••• 0961')).toBeVisible();
  expect(JSON.stringify(localStorage)).not.toContain('Demo Account');
  app.unmount();
  const restored = show('/patient/dashboard');
  expect(await heading('Welcome, Demo Account')).toBeVisible();
  const language = screen.getByLabelText('Interface language');
  fireEvent.change(language, { target: { value: 'fil' } });
  expect(await heading('Maligayang pagdating, Demo Account')).toBeVisible();
  restored.unmount();
  localStorage.clear();
  show('/admin/dashboard');
  expect(await heading('Access restricted')).toBeVisible();
  expect(screen.queryByText('Demo Administrator')).not.toBeInTheDocument();
});

it('continues explicitly and removes protected content if logout cannot be confirmed', async () => {
  let loggedOut = false;
  let canLogout = false;
  const api = vi.fn(async (path) => {
    if (path.endsWith('/me'))
      return loggedOut
        ? status('AUTHENTICATION_REQUIRED')
        : ok(session(120000));
    if (path.endsWith('/csrf')) return ok({ csrfToken: 'synthetic-csrf' });
    if (path.endsWith('/continue')) return ok(session());
    if (path.endsWith('/logout')) {
      if (!canLogout) return status('SERVICE_UNAVAILABLE');
      loggedOut = true;
      return new Response(null, { status: 204 });
    }
    throw Error('Unexpected endpoint');
  });
  vi.stubGlobal('fetch', api);
  show('/patient/dashboard');
  expect(
    await screen.findByRole('dialog', {
      name: 'Your session is about to expire',
    }),
  ).toBeVisible();
  await userEvent.click(
    screen.getByRole('button', { name: 'Continue session' }),
  );
  await heading('Welcome, Demo Account');
  expect(
    screen.getByRole('heading', { name: 'Upcoming appointment' }),
  ).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Quick access' })).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Sign out' }),
  ).not.toBeInTheDocument();
  screen.getByRole('button', { name: /Patient account menu/ }).focus();
  await userEvent.keyboard('{Enter}');
  expect(
    screen.getByRole('menuitem', { name: 'Account and Security' }),
  ).toBeVisible();
  await userEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
  await heading('Sign in');
  expect(
    await screen.findByText(/sign-out could not be confirmed/),
  ).toBeVisible();
  expect(screen.queryByText('Welcome, Demo Account')).not.toBeInTheDocument();
  canLogout = true;
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled();
});

it('redirects a server-expired session to sign-in with an explicit message', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => status('SESSION_EXPIRED')),
  );
  show('/patient/dashboard');
  await heading('Sign in');
  expect(screen.getByText(/Your session expired/)).toBeVisible();
  expect(screen.queryByText(/Welcome/)).not.toBeInTheDocument();
});

it('requires staff MFA before showing an authenticated Doctor dashboard', async () => {
  let authenticated = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path, options) => {
      const doctor = {
        ...session(),
        user: { ...account, role: 'DOCTOR', displayName: 'Synthetic Doctor' },
      };
      if (path.endsWith('/me'))
        return authenticated ? ok(doctor) : status('AUTHENTICATION_REQUIRED');
      if (path.endsWith('/csrf')) return ok({ csrfToken: 'synthetic-csrf' });
      if (path.endsWith('/login') || path.endsWith('/mfa/status'))
        return ok({ authenticationState: 'MFA_VERIFICATION_REQUIRED' });
      if (path.endsWith('/mfa/verify')) {
        expect(JSON.parse(options.body)).toEqual({ code: '012345' });
        authenticated = true;
        return ok(doctor);
      }
      throw Error('Unexpected endpoint');
    }),
  );
  show('/login');
  await heading('Sign in');
  await userEvent.type(
    screen.getByRole('textbox', { name: /Email or Philippine mobile/ }),
    'doctor@example.test',
  );
  await userEvent.type(
    screen.getByLabelText(/^Password/),
    'synthetic password',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await heading('Verify staff sign-in');
  expect(screen.queryByText('Synthetic Doctor')).not.toBeInTheDocument();
  await userEvent.type(
    await screen.findByLabelText('Six-digit authenticator code'),
    '012345',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Verify' }));
  expect(await heading('Doctor dashboard')).toBeVisible();
  expect(screen.getByText('Synthetic Doctor')).toBeVisible();
});

it('resets through a restricted verified context and returns to sign-in', async () => {
  let requested = false;
  let verified = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path, options) => {
      if (path.endsWith('/me')) return status('AUTHENTICATION_REQUIRED');
      if (path.endsWith('/csrf')) return ok({ csrfToken: 'synthetic' });
      if (path.endsWith('/recovery/status'))
        return ok({
          active: requested,
          verified,
          expiresAt: Date.now() + 300_000,
        });
      if (path.endsWith('/recovery/request')) {
        expect(JSON.parse(options.body)).toEqual({ identifier: '09170000961' });
        requested = true;
        return new Response(null, { status: 202 });
      }
      if (path.endsWith('/recovery/check')) {
        expect(JSON.parse(options.body)).toEqual({ code: '000123' });
        verified = true;
        return ok({ verified });
      }
      if (path.endsWith('/recovery/reset')) {
        expect(JSON.parse(options.body)).toEqual({
          password: 'synthetic replacement phrase',
        });
        return new Response(null, { status: 204 });
      }
      throw Error('Unexpected endpoint');
    }),
  );
  show('/forgot-password');
  await userEvent.type(
    await screen.findByRole('textbox', { name: /Email or Philippine mobile/ }),
    '09170000961',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByText(/If the information matches/)).toBeVisible();
  await userEvent.type(
    screen.getByRole('textbox', { name: 'Six-digit code' }),
    '000123',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Verify', exact: true }),
  );
  await heading('Reset password');
  await userEvent.type(
    screen.getByLabelText(/^New password/),
    'synthetic replacement phrase',
  );
  await userEvent.type(
    screen.getByLabelText(/^Confirm password/),
    'synthetic replacement phrase',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Reset password' }));
  await heading('Sign in');
  expect(screen.getByText(/Your password has been reset/)).toBeVisible();
});
