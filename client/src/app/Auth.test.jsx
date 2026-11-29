import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { App } from './App.jsx';
import { createAppI18n } from './i18n.js';
import {
  ageOn,
  credentialSchemas,
  fieldErrors,
  parseIdentifier,
  registrationErrors,
  updateAddress,
} from '../features/auth/validation.js';
import {
  createChallenge,
  checkChallenge,
  resendChallenge,
  otpSettings,
  demo,
} from '../features/auth/demo-service.js';

function show(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App i18n={createAppI18n()} />
    </MemoryRouter>,
  );
}
async function enabled(label, role = 'button') {
  const control = await screen.findByRole(role, { name: label });
  await waitFor(() => expect(control).toBeEnabled());
  return control;
}
const change = (id, value) =>
  fireEvent.change(document.getElementById(`auth-${id}`), {
    target: { value },
  });
const click = (label) =>
  userEvent.click(screen.getByRole('button', { name: label }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('authentication interface validation', () => {
  it('recognizes normalized mobile numbers and email without requiring a long login password', () => {
    expect(parseIdentifier(' 0917 123-4567 ')).toEqual({
      channel: 'sms',
      value: '+639171234567',
    });
    expect(parseIdentifier(' trial@example.invalid ')).toEqual({
      channel: 'email',
      value: 'trial@example.invalid',
    });
    expect(parseIdentifier('+63917xxxx567')).toBeNull();
    expect(
      fieldErrors(credentialSchemas.login, {
        identifier: '9171234567',
        password: ' x ',
      }),
    ).toEqual({});
    expect(
      fieldErrors(credentialSchemas.login, { identifier: 'x', password: '' }),
    ).toEqual({ identifier: 'identifier', password: 'required' });
  });

  it('handles exact adulthood, leap days, impossible dates, and Manila midnight', () => {
    expect(ageOn('2008-11-27', '2026-11-27')).toBe(18);
    expect(ageOn('2008-11-28', '2026-11-27')).toBe(17);
    expect(ageOn('2008-02-29', '2026-02-28')).toBe(17);
    expect(ageOn('2008-02-29', '2026-03-01')).toBe(18);
    expect(ageOn('2026-11-28', '2026-11-27')).toBeNull();
    expect(ageOn('2026-02-29', '2026-11-27')).toBeNull();
    vi.spyOn(Date, 'now').mockReturnValue(
      new Date('2026-11-26T16:00:00Z').getTime(),
    );
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-26T16:00:00Z'));
    expect(ageOn('2008-11-27')).toBe(18);
    vi.useRealTimers();
  });

  it('accepts Unicode names, rejects control characters, and validates guardian ages', () => {
    const patient = {
      patientfirst: 'Niña María',
      patientmiddle: '',
      patientlast: 'Dela-Cruz',
      patientsuffix: '',
      patientbirth: '1985-01-01',
    };
    expect(registrationErrors(0, patient, false, [])).toEqual({});
    expect(
      registrationErrors(0, { ...patient, patientfirst: 'Niña\t' }, false, [])
        .patientfirst,
    ).toBe('name');
    expect(
      registrationErrors(
        0,
        { ...patient, patientbirth: '2020-01-01' },
        false,
        [],
      ).patientbirth,
    ).toBe('adult');
    const guardian = {
      guardianfirst: 'Ana',
      guardianmiddle: '',
      guardianlast: 'Reyes',
      guardiansuffix: '',
      guardianbirth: '1984-01-01',
      relationship: 'mother',
    };
    expect(
      registrationErrors(0, { ...guardian, ...patient }, true, []).patientbirth,
    ).toBe('minor');
    expect(
      registrationErrors(
        0,
        { ...guardian, ...patient, patientbirth: '2020-01-01' },
        true,
        [],
      ),
    ).toEqual({});
  });

  it('counts Unicode password characters and accepts a passphrase with spaces', () => {
    expect(
      fieldErrors(credentialSchemas.reset, {
        password: 'eleven chars'.slice(0, 11),
        confirmation: 'x',
      }),
    ).toMatchObject({ password: 'passwordMin', confirmation: 'mismatch' });
    const password = '  Ñandú sa bukid  ';
    expect(
      fieldErrors(credentialSchemas.reset, {
        password,
        confirmation: password,
      }),
    ).toEqual({});
    expect(
      fieldErrors(credentialSchemas.reset, {
        password: '🔒'.repeat(15),
        confirmation: '🔒'.repeat(15),
      }),
    ).toEqual({});
    expect(
      updateAddress(
        {
          homepage: 'x',
          homedisplay: 'A',
          homemunicipality: 'b',
          homebarangay: 'c',
        },
        'home',
        'province',
        'd',
      ),
    ).toMatchObject({
      homeprovince: 'd',
      homemunicipality: '',
      homebarangay: '',
    });
  });

  it('expires codes, locks on repeated mistakes and rejects rapid resends and stale codes', () => {
    const challenge = createChallenge(
      { channel: 'sms', value: '+639171234567' },
      null,
      0,
      () => '123456',
    );
    expect(checkChallenge(challenge, '123456', 1)).toEqual({
      status: 'accepted',
      challenge: null,
    });
    expect(
      checkChallenge(challenge, '123456', otpSettings.lifetime).status,
    ).toBe('expired');
    let failed = challenge;
    for (let i = 0; i < otpSettings.attempts; i++)
      failed = checkChallenge(failed, '000000', 1).challenge;
    expect(checkChallenge(failed, '123456', 1).status).toBe('locked');
    expect(resendChallenge(failed, otpSettings.cooldown - 1)).toBe(failed);
    const next = resendChallenge(failed, otpSettings.cooldown);
    expect(next.code).not.toBe(challenge.code);
    expect(
      checkChallenge(next, challenge.code, otpSettings.cooldown).status,
    ).toBe('incorrect');
  });
});

describe('public auth screens', () => {
  it('shows a unified login, supports visibility and keyboard validation, and keeps failures generic', async () => {
    show('/login?preview=1&redirect=https://example.invalid');
    const button = await enabled('Sign in');
    const login = screen.getByRole('textbox', {
      name: 'Email or Philippine mobile number',
    });
    expect(screen.queryByText(/Appointment intent/)).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(login).toHaveFocus();
    await userEvent.type(login, 'test@example.invalid');
    await userEvent.type(screen.getByLabelText(/^Password/), 'demo pass');
    await click('Show password');
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute('type', 'text');
    await userEvent.type(screen.getByLabelText(/^Password/), '{Enter}');
    expect(
      await screen.findByText(/Sign-in could not be completed/),
    ).toBeVisible();
    expect(
      screen.queryByRole('combobox', { name: /role/i }),
    ).not.toBeInTheDocument();
  });

  async function startRegistration(guardian = false) {
    show('/register?preview=1');
    const path = await enabled(
      guardian ? /Register for a minor/ : /Register for myself/,
      'radio',
    );
    await userEvent.click(path);
    await click('Continue');
  }
  async function personal(guardian) {
    if (guardian) {
      change('guardianfirst', 'Ana');
      change('guardianlast', 'Dela-Cruz');
      change('guardianbirth', '1983-01-01');
      change('relationship', 'mother');
    }
    change('patientfirst', 'Niña');
    change('patientlast', 'Dela-Cruz');
    change('patientbirth', guardian ? '2020-01-01' : '1985-01-01');
    await click('Continue');
  }
  async function contact() {
    await screen.findByRole('heading', { name: 'Contact information' });
    change('phone', '0917 123-4567');
    change('homeprovince', 'fixture-province-a');
    change('homemunicipality', 'fixture-town-a');
    change('homebarangay', 'fixture-village-a');
    change('homemunicipality', 'fixture-town-b');
    expect(document.getElementById('auth-homebarangay')).toHaveValue('');
    change('homebarangay', 'fixture-village-b');
    await click('Continue');
  }
  async function security() {
    await screen.findByRole('heading', { name: 'Account security' });
    change('password', 'Ñandú sa bukid ngayon');
    change('confirmation', 'Ñandú sa bukid ngayon');
    await click('Continue');
    await screen.findByRole('heading', { name: 'Review and acknowledge' });
  }
  async function verify(code) {
    const field = screen.getByRole('textbox', { name: 'Six-digit code' });
    await userEvent.clear(field);
    await userEvent.paste(code);
    await click('Verify code');
  }

  it('keeps adult registration in memory through review, legal reading, editing, and OTP', async () => {
    await startRegistration();
    await click('Continue');
    expect(screen.getByLabelText(/^First name/)).toHaveFocus();
    await personal();
    await contact();
    await security();
    expect(screen.queryByText('Ñandú sa bukid')).not.toBeInTheDocument();
    await click('Edit Patient information');
    expect(screen.getByLabelText(/^First name/)).toHaveValue('Niña');
    await click('Continue to review');
    const privacy = screen.getByRole('checkbox', {
      name: /read the Privacy Notice/,
    });
    const terms = screen.getByRole('checkbox', { name: /agree to the Terms/ });
    expect(privacy).not.toBeChecked();
    expect(terms).not.toBeChecked();
    await click('Privacy Notice');
    const notice = screen.getByRole('dialog', { name: 'Privacy Notice' });
    expect(within(notice).getByText(/Capstone draft/)).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await click('Continue to verification');
    expect(privacy).toHaveFocus();
    await userEvent.click(privacy);
    await userEvent.click(terms);
    await click('Continue to verification');
    const message = await screen.findByText(/Development code:/);
    expect(screen.getByText(/\+63917 ••• 4567/)).toBeVisible();
    const code = message.textContent.match(/\d{6}/)[0];
    const wrong = code === '000000' ? '111111' : '000000';
    await verify(wrong);
    expect(await screen.findByText(/The code does not match/)).toBeVisible();
    expect(
      screen.queryByText(/No actual account has been created/),
    ).not.toBeInTheDocument();
    await verify(code);
    expect(
      await screen.findByText(/No actual account has been created/),
    ).toBeVisible();
    expect(screen.queryByText(/Development code/)).not.toBeInTheDocument();
    expect(JSON.stringify(localStorage)).not.toMatch(/Niña|9171234567/);
  });

  it('submits server-bound registration and uses the current backend OTP across language changes', async () => {
    const oldChallenge = '95d20f37-5d1a-48bd-bc0b-7800515ba901';
    const nextChallenge = '95d20f37-5d1a-48bd-bc0b-7800515ba902';
    let draft = { status: 'EMPTY' };
    const pending = (id) => ({
      status: 'PENDING',
      serverTime: Date.now(),
      simulated: true,
      challengeStatus: 'PENDING',
      challengeId: id,
      maskedMobile: '+63917 ••• 4567',
      expiresAt: new Date(Date.now() + 300000).toISOString(),
      resendAvailableAt: new Date(Date.now() - 5000).toISOString(),
      attemptsRemaining: 5,
    });
    const reply = (data) =>
      new Response(JSON.stringify({ ok: true, data }), { status: 200 });
    const api = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url, options) => {
        expect(options.credentials).toBe('same-origin');
        if (url === '/api/auth/registration')
          return reply({
            csrfToken: 'fixture-csrf',
            catalog: demo.places,
            ...draft,
          });
        expect(options.headers['X-CSRF-Token']).toBe('fixture-csrf');
        const body = JSON.parse(options.body);
        if (url.endsWith('/register')) {
          expect(body).toMatchObject({
            mode: 'self',
            mobileNumber: '0917 123-4567',
            privacy: true,
            terms: true,
          });
          expect(body).not.toHaveProperty('role');
          draft = pending(oldChallenge);
        } else if (url.endsWith('/resend')) draft = pending(nextChallenge);
        else if (url.endsWith('/simulation'))
          return reply({
            code: body.challengeId === oldChallenge ? '003002' : '000079',
          });
        else if (url.endsWith('/check')) {
          expect(body).toEqual({ challengeId: nextChallenge, code: '000079' });
          draft = { status: 'ACTIVE', simulated: true };
        }
        return reply(draft);
      });
    show('/register');
    await userEvent.click(await enabled(/Register for myself/, 'radio'));
    await click('Continue');
    await personal();
    await contact();
    await security();
    await userEvent.click(
      screen.getByRole('checkbox', { name: /read the Privacy Notice/ }),
    );
    await userEvent.click(
      screen.getByRole('checkbox', { name: /agree to the Terms/ }),
    );
    await click('Continue to verification');
    expect(await screen.findByText(/Development code: 003002/)).toBeVisible();
    const clipboardUser = userEvent.setup();
    await clipboardUser.click(
      screen.getByRole('button', { name: 'Copy code' }),
    );
    expect(await navigator.clipboard.readText()).toBe('003002');
    await click('Resend code');
    expect(await screen.findByText(/Development code: 000079/)).toBeVisible();
    const i18n = screen.getByLabelText('Interface language');
    fireEvent.change(i18n, { target: { value: 'fil' } });
    expect(await screen.findByText(/000079/)).toBeVisible();
    fireEvent.change(i18n, { target: { value: 'en' } });
    await verify('000079');
    expect(
      await screen.findByRole('heading', {
        name: 'Patient registration complete',
      }),
    ).toBeVisible();
    expect(screen.queryByText(/000079/)).not.toBeInTheDocument();
    expect(JSON.stringify(localStorage)).not.toMatch(/000079|0917 123|Ñandú/);
    expect(
      api.mock.calls.filter(([path]) => path.endsWith('/register')),
    ).toHaveLength(1);
  });

  it('supports the guardian path, shared address and separate authority acknowledgment', async () => {
    await startRegistration(true);
    await personal(true);
    const shared = screen.getByRole('checkbox', { name: /guardian’s address/ });
    expect(shared).toBeChecked();
    await userEvent.click(shared);
    expect(
      screen.getByRole('group', { name: 'Minor’s residential address' }),
    ).toBeVisible();
    await userEvent.click(shared);
    await contact();
    await security();
    expect(
      screen.getByRole('checkbox', { name: /authorized to register/ }),
    ).not.toBeChecked();
    expect(screen.getByText(/Ana Dela-Cruz/)).toBeVisible();
    await userEvent.click(
      screen.getByRole('checkbox', { name: /read the Privacy Notice/ }),
    );
    await userEvent.click(
      screen.getByRole('checkbox', { name: /agree to the Terms/ }),
    );
    await click('Continue to verification');
    expect(
      screen.getByRole('checkbox', { name: /authorized to register/ }),
    ).toHaveFocus();
    expect(screen.queryByText(/Development code:/)).not.toBeInTheDocument();
  });

  it('warns before abandoning a draft and preserves it through language changes', async () => {
    await startRegistration();
    change('patientfirst', 'Niña');
    const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click('Back');
    expect(confirmation).toHaveBeenCalledOnce();
    expect(screen.getByLabelText(/^First name/)).toHaveValue('Niña');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Interface language' }),
      'fil',
    );
    expect(screen.getByLabelText(/^Unang pangalan/)).toHaveValue('Niña');
    confirmation.mockReturnValue(true);
    await click('Bumalik');
    expect(
      screen.getByRole('group', { name: /Sino ang ipaparehistro/ }),
    ).toBeVisible();
  });

  it.each([
    ['preview@example.invalid', 'Email destination'],
    ['09171234567', 'Mobile destination'],
  ])(
    'verifies recovery through the selected identifier format (%s)',
    async (identifier, destination) => {
      show('/forgot-password?preview=1');
      const next = await enabled('Continue');
      change('identifier', identifier);
      await userEvent.click(next);
      const message = await screen.findByText(/Development code:/);
      expect(screen.getByText(new RegExp(destination))).toBeVisible();
      expect(
        screen.getByText(/If the information matches an eligible account/),
      ).toBeVisible();
      const field = screen.getByRole('textbox', { name: 'Six-digit code' });
      await userEvent.type(field, 'abc');
      expect(field).toHaveValue('');
      await verify(message.textContent.match(/\d{6}/)[0]);
      await screen.findByRole('heading', { name: 'Reset password' });
      change('password', 'a safe long phrase');
      change('confirmation', 'a safe long phrase');
      await click('Reset password');
      expect(
        await screen.findByText(/No account password was changed/),
      ).toBeVisible();
    },
  );

  it('blocks direct resets without a verified challenge', async () => {
    show('/reset-password?preview=1');
    await screen.findByRole('heading', { name: 'Reset password' });
    expect(
      await screen.findByText(/recovery request is missing or expired/),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Reset password' }),
    ).toBeDisabled();
  });

  it('uses synthetic service failures without exposing account existence', async () => {
    show('/dev/auth');
    const testFailure = await screen.findByRole('link', {
      name: 'Try a sign-in service failure',
    });
    await userEvent.click(testFailure);
    const submit = await enabled('Sign in');
    change('identifier', 'preview@example.invalid');
    change('password', 'anything');
    await userEvent.click(submit);
    expect(
      await screen.findByText(/service could not be reached/),
    ).toBeVisible();
  });

  it('renders production login and excludes development role selection and showcase', async () => {
    vi.stubEnv('DEV', false);
    const app = show('/login?intent=appointment&role=ADMIN');
    expect(
      await screen.findByRole('button', { name: 'Sign in' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('textbox', { name: /Email or Philippine mobile/ }),
    ).toBeEnabled();
    expect(
      screen.queryByRole('combobox', { name: /role/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Appointment intent/)).toBeVisible();
    expect(
      screen.queryByText(/Development simulation/),
    ).not.toBeInTheDocument();
    app.unmount();
    show('/dev/auth');
    expect(
      await screen.findByRole('heading', { name: 'Page not found' }),
    ).toBeVisible();
  });

  it('shows fixture role destinations without navigating to them or creating a session', async () => {
    show('/dev/auth');
    await screen.findByRole('heading', { name: 'Authentication showcase' });
    for (const [label, path] of [
      ['ADMIN', '/admin/dashboard'],
      ['DOCTOR', '/doctor/dashboard'],
      ['PATIENT', '/patient/dashboard'],
    ]) {
      await click(label);
      expect(screen.getByRole('status')).toHaveTextContent(path);
    }
    expect(
      screen.getByRole('heading', { name: 'Authentication showcase' }),
    ).toBeVisible();
  });
});
