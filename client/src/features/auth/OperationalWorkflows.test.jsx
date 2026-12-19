import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { createAppI18n } from '../../app/i18n.js';
import { StaffManagement } from './StaffManagement.jsx';
import {
  AdminRecordCorrections,
  DoctorRecordCorrections,
} from '../patient/RecordCorrections.jsx';
import { patientAdminRead, patientAdminWrite } from './login-api.js';

vi.mock('./login-api.js', () => ({
  patientAdminRead: vi.fn(),
  patientAdminWrite: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const mount = (component) => {
  const i18n = createAppI18n();
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>{component}</MemoryRouter>
    </I18nextProvider>,
  );
  return { user: userEvent.setup(), t: i18n.t.bind(i18n) };
};
const button = (name) => screen.getByRole('button', { name });
const staff = (index) => ({
  _id: String(index).padStart(24, '0'),
  username: 'synthetic.' + index,
  role: 'DOCTOR',
  status: 'ACTIVE',
});

it('ignores late directory results, clears prior details and navigates back from a final cursor', async () => {
  let release;
  patientAdminRead
    .mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    )
    .mockResolvedValueOnce(Array.from({ length: 25 }, (_, i) => staff(i)))
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([staff(1)]);
  const { user, t } = mount(<StaffManagement />);
  await user.type(screen.getByRole('textbox'), '  syn  ');
  await user.click(button('Search'));
  await screen.findByText('synthetic.1');
  release([staff(100)]);
  await user.click(
    screen.getAllByRole('button', { name: 'Account details' })[0],
  );
  expect(
    within(screen.getByRole('dialog')).getByText('synthetic.0'),
  ).toBeVisible();
  await user.keyboard('{Escape}');
  await user.click(button('Next page'));
  expect(await screen.findByText('No matching accounts.')).toBeVisible();
  expect(patientAdminRead.mock.calls[2][0]).toBe(
    '/staff/accounts?search=syn&after=' + staff(24)._id,
  );
  await user.click(button(t('patientDirectory.previous')));
  expect(await screen.findByText('synthetic.1')).toBeVisible();
  expect(screen.queryByText('synthetic.100')).toBeNull();
});

it.each([
  ['admin', AdminRecordCorrections],
  ['doctor', DoctorRecordCorrections],
])(
  'limits %s correction actions to the current review stage',
  async (role, Queue) => {
    const row = {
      id: 'synthetic',
      category: role === 'admin' ? 'ADDRESS' : 'SUMMARY',
      status: 'PENDING',
      description: 'Synthetic request',
      createdAt: '2026-12-19T00:00:00Z',
      version: 2,
    };
    patientAdminRead
      .mockResolvedValueOnce({ rows: [row] })
      .mockResolvedValueOnce({
        rows: [{ ...row, status: 'UNDER_REVIEW', version: 3 }],
      });
    patientAdminWrite.mockResolvedValueOnce({});
    const { user, t } = mount(<Queue />);
    await screen.findByText('Synthetic request');
    const reviewed = t('healthRecords.UNDER_REVIEW');
    const resolved = t('healthRecords.RESOLVED');
    expect(screen.queryByRole('button', { name: resolved })).toBeNull();
    await user.type(screen.getByRole('textbox'), 'Synthetic review');
    await user.click(button(reviewed));
    expect(
      await screen.findByRole('button', { name: resolved }),
    ).toBeDisabled();
    expect(screen.queryByRole('button', { name: reviewed })).toBeNull();
    expect(patientAdminWrite).toHaveBeenCalledWith(
      '/' + role + '/record-corrections/synthetic/review',
      { status: 'UNDER_REVIEW', version: 2, reason: 'Synthetic review' },
    );
  },
);
