import {
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { HeroFacilityPhoto } from '../features/public/HeroFacilityPhoto.jsx';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';
import { createAppI18n, languageKey } from './i18n.js';

function show(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App i18n={createAppI18n()} />
    </MemoryRouter>,
  );
}

describe('public landing page', () => {
  let request;
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    request = vi.fn();
    vi.stubGlobal('fetch', request);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('shows the approved logo, factual sections, steps, and SMS example without requesting status', () => {
    show();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Your health. Our priority.',
      }),
    ).toBeVisible();
    const logo = within(
      screen.getByRole('banner', { name: 'Manito Health' }),
    ).getByRole('link', {
      name: 'Manito Health',
    });
    expect(logo).toHaveAttribute('href', '#home');
    expect(logo.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringMatching(/data:image\/svg\+xml|manito-health-symbol/),
    );
    expect(
      screen.queryByRole('heading', { name: 'Healthcare services' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('General consultation')).not.toBeInTheDocument();
    expect(screen.getByText('Manito RHU facility photo')).toBeVisible();
    expect(screen.getByText('Photo pending')).toBeVisible();
    const steps = within(screen.getByRole('region', { name: 'How it works' }));
    expect(steps.getAllByRole('listitem')).toHaveLength(4);
    expect(
      steps
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual([
      'Create an account',
      'Request a visit',
      'Wait for confirmation',
      'SMS reminders',
    ]);
    expect(steps.getByText(/Appointments require RHU approval/)).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Appointment reminders by text' }),
    ).toBeVisible();
    expect(screen.getByText('Example message')).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'About Manito Health' }),
    ).toBeVisible();
    expect(
      screen.getByText(/official contact details and operating hours/i),
    ).toBeVisible();
    expect(
      screen.getByRole('complementary', { name: 'Medical emergencies' }),
    ).toBeVisible();
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByText('Database readiness')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Development previews' }),
    ).not.toBeInTheDocument();
  });

  it('falls back after a missing image and can load a replacement with meaningful alt text', () => {
    const i18n = createAppI18n();
    const frame = (src) => (
      <I18nextProvider i18n={i18n}>
        <HeroFacilityPhoto photo={{ src, objectPosition: '50% 40%' }} />
      </I18nextProvider>
    );
    const { rerender } = render(frame('/images/missing.webp'));
    const image = screen.getByRole('img', {
      name: 'The Rural Health Unit facility in Manito, Albay',
    });
    expect(image).toHaveStyle({ objectPosition: '50% 40%' });
    fireEvent.error(image);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('Photo pending')).toBeVisible();
    rerender(frame('/images/manito-rhu.jpg'));
    expect(screen.getByRole('img')).toHaveAttribute(
      'src',
      '/images/manito-rhu.jpg',
    );
    expect(screen.queryByText('Photo pending')).not.toBeInTheDocument();
  });

  it('links every public section from the header and footer and marks the selected anchor', async () => {
    show();
    const header = within(
      screen.getByRole('navigation', { name: 'Main navigation' }),
    );
    const footer = within(
      screen.getByRole('navigation', { name: 'Footer navigation' }),
    );
    for (const [name, id] of [
      ['Home', 'home'],
      ['How it works', 'how-it-works'],
      ['About', 'about'],
      ['Contact', 'contact'],
    ]) {
      expect(header.getByRole('link', { name })).toHaveAttribute(
        'href',
        `#${id}`,
      );
      expect(footer.getByRole('link', { name })).toHaveAttribute(
        'href',
        `#${id}`,
      );
      expect(document.getElementById(id)).toBeInTheDocument();
    }
    expect(
      header.queryByRole('link', { name: 'Services' }),
    ).not.toBeInTheDocument();
    expect(
      footer.queryByRole('link', { name: 'Services' }),
    ).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: 'Learn more' }));
    await waitFor(() => expect(window.location.hash).toBe('#how-it-works'));
    await waitFor(() =>
      expect(
        header.getByRole('link', { name: 'How it works' }),
      ).toHaveAttribute('aria-current', 'location'),
    );
    await user.click(footer.getByRole('link', { name: 'Contact' }));
    await waitFor(() => expect(window.location.hash).toBe('#contact'));
  });

  it('opens the mobile drawer with keyboard focus and restores focus after Escape', async () => {
    const user = userEvent.setup();
    show();
    const toggle = screen.getByRole('button', { name: 'Open menu' });
    toggle.focus();
    await user.keyboard('{Enter}');
    const drawer = screen.getByRole('dialog', { name: 'Menu' });
    expect(within(drawer).getByRole('link', { name: 'Sign in' })).toBeVisible();
    expect(
      within(drawer).getByRole('link', { name: 'Book an appointment' }),
    ).toBeVisible();
    expect(within(drawer).getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });

  it('takes mobile booking to unified sign-in with the approved intent', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('link', {
        name: 'Book an appointment',
      }),
    );
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByText(/Appointment intent/)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/auth/me']);
  });

  it.each([
    ['Book an appointment', 'Sign in', '/login?intent=appointment'],
    ['Sign in', 'Sign in', '/login'],
    ['Create an account', 'Create a patient account', '/register'],
    ['Privacy Notice', 'Privacy Notice', '/privacy'],
    ['Terms of Use', 'Terms of Use', '/terms'],
  ])(
    'links %s to its interface and only initializes registration on entry',
    async (action, title, href) => {
      show();
      const trigger = screen.getAllByRole('link', { name: action })[0];
      expect(trigger).toHaveAttribute('href', href);
      expect(request).not.toHaveBeenCalled();
      await userEvent.click(trigger);
      expect(
        await screen.findByRole('heading', { name: title, level: 1 }),
      ).toBeVisible();
      const paths = request.mock.calls.map(([path]) => path);
      if (href === '/register')
        expect(paths).toEqual(['/api/auth/me', '/api/auth/registration']);
      else if (href.startsWith('/login'))
        expect(paths).toEqual(['/api/auth/me']);
      else expect(paths).toEqual([]);
    },
  );

  it('expands and collapses the native FAQ control', async () => {
    show();
    const question = screen.getByText('What is Manito Health?');
    const details = question.closest('details');
    expect(details).not.toHaveAttribute('open');
    await userEvent.click(question);
    expect(details).toHaveAttribute('open');
    await userEvent.click(question);
    expect(details).not.toHaveAttribute('open');
  });

  it('switches public copy, accessible labels and page metadata, then persists the choice', async () => {
    const first = show();
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Interface language' }),
      'fil',
    );
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Kalusugan mo. Prayoridad namin.',
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Buksan ang menu' }),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Mga paalala sa SMS' }),
    ).toBeVisible();
    expect(screen.getByText('Hinihintay pa ang larawan')).toBeVisible();
    expect(document.documentElement.lang).toBe('fil');
    expect(document.title).toBe(
      'Manito Health | Yunit ng Kalusugan sa Kanayunan',
    );
    expect(localStorage.getItem(languageKey)).toBe('fil');
    first.unmount();
    show();
    expect(
      screen.getByRole('combobox', { name: 'Wika ng interface' }),
    ).toHaveValue('fil');
  });

  it('keeps development navigation available from the status route only in development', async () => {
    request.mockImplementation(async (path) =>
      Response.json({
        ok: true,
        data: { status: path === '/api/health' ? 'operational' : 'ready' },
      }),
    );
    vi.stubEnv('DEV', true);
    show('/dev');
    const nav = within(
      await screen.findByRole('navigation', { name: 'Development previews' }),
    );
    expect(nav.getByRole('link', { name: 'Brand preview' })).toHaveAttribute(
      'href',
      '/dev/brand',
    );
    expect(
      nav.getByRole('link', { name: 'Component showcase' }),
    ).toHaveAttribute('href', '/dev/components');
    expect(
      nav.getByRole('link', { name: 'Public landing page' }),
    ).toHaveAttribute('href', '/');
    expect(await screen.findByText('Connected')).toBeVisible();
    expect(screen.getByText('Ready')).toBeVisible();
  });

  it.each(['/dev', '/dev/brand', '/dev/components'])(
    'excludes %s when development routing is disabled',
    (path) => {
      vi.stubEnv('DEV', false);
      show(path);
      expect(
        screen.getByRole('heading', { name: 'Page not found' }),
      ).toBeVisible();
      expect(request).not.toHaveBeenCalled();
    },
  );
});
