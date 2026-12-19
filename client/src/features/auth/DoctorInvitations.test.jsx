import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { createAppI18n } from '../../app/i18n.js';
import { DoctorInvitations } from './DoctorInvitations.jsx';
import { invitationWrite, listInvitations } from './login-api.js';

vi.mock('./login-api.js', () => ({
  invitationWrite: vi.fn(),
  listInvitations: vi.fn(),
}));

const invitation = {
  _id: 'synthetic-invitation-id',
  input: {
    username: 'synthetic.doctor',
    firstName: 'Synthetic',
    lastName: 'Doctor',
  },
  status: 'INVITED',
  createdAt: '2026-12-19T08:00:00.000Z',
  expiresAt: '2026-12-20T08:00:00.000Z',
  regenerationCount: 0,
  canRegenerate: true,
};

async function setup(language = 'en') {
  const i18n = createAppI18n();
  await i18n.changeLanguage(language);
  const user = userEvent.setup();
  const view = render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={['/admin/doctors/invitations']}>
        <DoctorInvitations localPasswordOnly={false} />
      </MemoryRouter>
    </I18nextProvider>,
  );
  return { user, ...view };
}

describe('Doctor invitation management', () => {
  beforeEach(() => {
    listInvitations.mockResolvedValue([invitation]);
    invitationWrite.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('reloads metadata after reopening and never persists or replays the link', async () => {
    const first = await setup();
    expect(await screen.findByText('synthetic.doctor')).toBeVisible();
    expect(screen.getByText('Created')).toBeVisible();
    expect(screen.getByText('Expires')).toBeVisible();
    expect(
      screen.queryByLabelText('Secure setup link'),
    ).not.toBeInTheDocument();
    first.unmount();

    await setup();
    expect(await screen.findByText('synthetic.doctor')).toBeVisible();
    expect(listInvitations).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByLabelText('Secure setup link'),
    ).not.toBeInTheDocument();
  });

  it('requires confirmation, shows the regenerated link once, and copies with feedback', async () => {
    const { user } = await setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    expect(navigator.clipboard.writeText).toBe(writeText);
    await user.click(
      await screen.findByRole('button', { name: 'Regenerate link' }),
    );
    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(invitationWrite).not.toHaveBeenCalled();
    invitationWrite.mockResolvedValueOnce({
      id: invitation._id,
      simulation: true,
      link: 'http://localhost:5174/staff/setup#invite=synthetic-secret',
    });
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Regenerate link' }),
    );
    const field = await screen.findByLabelText('Secure setup link');
    expect(field).toHaveValue(
      'http://localhost:5174/staff/setup#invite=synthetic-secret',
    );
    expect(invitationWrite).toHaveBeenCalledWith('/regenerate', {
      id: invitation._id,
      version: 0,
    });
    await user.click(
      screen.getByRole('button', { name: 'Copy invitation link' }),
    );
    expect(writeText).toHaveBeenCalledWith(field.value);
    expect(await screen.findByRole('status')).toHaveTextContent('Link copied.');
  });

  it('shows fresh-MFA errors and localizes the invitation state in Filipino', async () => {
    invitationWrite.mockRejectedValueOnce({ code: 'MFA_REQUIRED' });
    const { user } = await setup('fil');
    await user.click(
      await screen.findByRole('button', { name: 'Gumawa ng bagong link' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Gumawa ng bagong link' }),
    );
    expect(
      await screen.findByText(/Mag-sign out at kumpletuhin ang MFA/),
    ).toBeVisible();
    expect(screen.getByText('Ginawa')).toBeVisible();
    expect(screen.getByText('Mag-e-expire')).toBeVisible();
  });

  it('still revokes the active third replacement and makes the next step clear', async () => {
    listInvitations.mockResolvedValueOnce([
      { ...invitation, regenerationCount: 3, canRegenerate: false },
    ]);
    const { user } = await setup();
    expect(await screen.findByText(/All 3 replacements/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Regenerate link' }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    listInvitations.mockResolvedValueOnce([
      { ...invitation, status: 'REVOKED', canRegenerate: false },
    ]);
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Confirm revocation',
      }),
    );
    expect(await screen.findByText('Invitation revoked.')).toBeVisible();
    expect(invitationWrite).toHaveBeenCalledWith('/revoke', {
      id: invitation._id,
    });
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
  });

  it('keeps the replacement link during a list outage and only retries the read', async () => {
    const { user } = await setup();
    await user.click(
      await screen.findByRole('button', { name: 'Regenerate link' }),
    );
    invitationWrite.mockResolvedValueOnce({
      id: invitation._id,
      simulation: true,
      link: 'synthetic-link',
    });
    listInvitations.mockRejectedValueOnce(new Error());
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Regenerate link',
      }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Reload invitations' }),
    );
    expect(await screen.findByText('synthetic.doctor')).toBeVisible();
    expect(screen.getByLabelText('Secure setup link')).toHaveValue(
      'synthetic-link',
    );
    expect(invitationWrite).toHaveBeenCalledTimes(1);
  });
});
