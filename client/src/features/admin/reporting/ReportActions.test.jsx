import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '../../../app/i18n.js';
import ReportActions from './ReportActions.jsx';
import { requestReportFile } from './api.js';

vi.mock('../../auth/SessionProvider.jsx', () => ({
  useSession: () => ({ logout: vi.fn() }),
}));
vi.mock('./api.js', () => ({ requestReportFile: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

it('suppresses a delayed download after session-bound content unmounts', async () => {
  let release;
  requestReportFile.mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const createObjectURL = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createObjectURL;
    },
  );
  const { unmount } = render(
    <ReportActions
      selected={{ id: 'overview_current' }}
      params={{}}
      locale="en"
      title="Overview"
      period="Current snapshot"
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Export report' }));
  fireEvent.click(screen.getByRole('button', { name: 'Prepare report' }));
  const [, , signal] = requestReportFile.mock.calls[0];
  expect(signal.aborted).toBe(false);
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => release(new Blob(['test'])));
  expect(createObjectURL).not.toHaveBeenCalled();
});
