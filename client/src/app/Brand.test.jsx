import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrandLogo } from '../components/BrandLogo.jsx';
import { App } from './App.jsx';
import { createAppI18n } from './i18n.js';

function renderRoute(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App i18n={createAppI18n()} />
    </MemoryRouter>,
  );
}

describe('Phase 2.1 brand foundation', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllEnvs());

  it('provides an accessible standalone mark and treats the lockup icon as decorative', () => {
    const { rerender } = render(
      <I18nextProvider i18n={createAppI18n()}>
        <BrandLogo variant="symbol" size={24} />
      </I18nextProvider>,
    );
    const symbol = screen.getByRole('img', { name: 'Manito Health' });
    expect(symbol).toHaveAttribute('width', '24');
    const source = symbol.getAttribute('src');
    rerender(
      <I18nextProvider i18n={createAppI18n()}>
        <BrandLogo variant="compact" />
        <BrandLogo variant="stacked" tone="white" subtitle={false} />
      </I18nextProvider>,
    );
    expect(
      screen.getByRole('img', { name: 'Manito Health' }).getAttribute('src'),
    ).not.toBe(source);
    expect(screen.getByText('Manito Health')).toBeVisible();
    expect(screen.queryByText('Rural Health Unit')).not.toBeInTheDocument();
  });

  it('shows the brand specimens in development and localizes the preview without a reload', async () => {
    vi.stubEnv('DEV', true);
    renderRoute('/dev/brand');
    expect(
      await screen.findByRole('heading', { name: 'Brand foundation preview' }),
    ).toBeVisible();
    expect(screen.getByText('Compact symbol')).toBeVisible();
    expect(screen.getByText('A · Shared care')).toBeVisible();
    const header = screen.getByRole('banner');
    const selector = within(header).getByRole('combobox', {
      name: 'Interface language',
    });
    expect(
      within(selector)
        .getAllByRole('option')
        .map(({ textContent }) => textContent),
    ).toEqual(['English', 'Filipino']);
    await userEvent.selectOptions(selector, 'fil');
    expect(
      await screen.findByRole('heading', {
        name: 'Paunang tingin sa biswal na tatak',
      }),
    ).toBeVisible();
    expect(document.documentElement.lang).toBe('fil');
  });

  it('falls through to the not-found route when development routing is disabled', () => {
    vi.stubEnv('DEV', false);
    renderRoute('/dev/brand');
    expect(
      screen.getByRole('heading', { name: 'Page not found' }),
    ).toBeVisible();
    expect(
      screen.queryByText('Brand foundation preview'),
    ).not.toBeInTheDocument();
  });
});
