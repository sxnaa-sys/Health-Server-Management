import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { patientAdminRead } from '../auth/login-api.js';
import { useNotificationRead } from './shared.jsx';

vi.mock('../auth/login-api.js', () => ({ patientAdminRead: vi.fn() }));
vi.mock('../auth/SessionProvider.jsx', () => ({ useSession: () => null }));

function pending() {
  let finish;
  const response = new Promise((resolve) => {
    finish = resolve;
  });
  return { response, finish };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.mocked(patientAdminRead).mockReset();
});

describe('notification foreground reads', () => {
  it('drops earlier profiles, aborts pending requests and rejects their delayed responses', async () => {
    const first = pending();
    const second = pending();
    const current = pending();
    vi.mocked(patientAdminRead)
      .mockReturnValueOnce(first.response)
      .mockReturnValueOnce(second.response)
      .mockReturnValueOnce(current.response);
    const hook = renderHook(({ path }) => useNotificationRead(path), {
      initialProps: { path: '/notifications?patientId=first' },
    });
    const firstSignal = vi.mocked(patientAdminRead).mock.calls[0][1];
    hook.rerender({ path: '/notifications?patientId=second' });
    expect(firstSignal.aborted).toBe(true);
    hook.rerender({ path: '/notifications?patientId=first' });
    expect(vi.mocked(patientAdminRead).mock.calls[1][1].aborted).toBe(true);
    await act(() => current.finish({ unread: 2 }));
    await act(() => first.finish({ unread: 99 }));
    await act(() => second.finish({ unread: 40 }));
    expect(hook.result.current.data).toEqual({ unread: 2 });
  });

  it('performs consecutive reads only, pauses background polling and clears the timer on unmount', async () => {
    vi.useFakeTimers();
    const visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('visible');
    const first = pending();
    const second = pending();
    vi.mocked(patientAdminRead)
      .mockReturnValueOnce(first.response)
      .mockReturnValueOnce(second.response)
      .mockResolvedValue({ unread: 0 });
    const hook = renderHook(() =>
      useNotificationRead('/notifications', 0, 60_000),
    );
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(patientAdminRead).toHaveBeenCalledTimes(1);
    await act(() => first.finish({ unread: 1 }));
    visibility.mockReturnValue('hidden');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(patientAdminRead).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('visible');
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(patientAdminRead).toHaveBeenCalledTimes(2);
    await act(() => second.finish({ unread: 0 }));
    hook.unmount();
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(patientAdminRead).toHaveBeenCalledTimes(2);
  });
});
