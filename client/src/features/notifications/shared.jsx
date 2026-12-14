import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { useSession } from '../auth/SessionProvider.jsx';
import { patientAdminRead } from '../auth/login-api.js';
import { formatOperationalDate } from '../../utils/date-time.js';

export const adminRoot = '/admin/notifications';
export const patientRoot = '/patient/notifications';
export const preferencesRoot = '/patient/notification-preferences';
export const types = [
  'APPOINTMENT_CONFIRMED',
  'APPOINTMENT_REJECTED',
  'APPOINTMENT_CANCELLED',
  'APPOINTMENT_RESCHEDULED',
  'APPOINTMENT_REMINDER',
];
export const states = [
  'PENDING',
  'PROCESSING',
  'RETRY_SCHEDULED',
  'SIMULATED',
  'FAILED',
  'SUPPRESSED',
  'CANCELLED',
];
export const scheduleStates = [
  'SCHEDULED',
  'BLOCKED',
  'MATERIALIZED',
  'SUPPRESSED',
  'EXPIRED',
  'CANCELLED',
];
export const queryPath = (path, query) =>
  path +
  '?' +
  new URLSearchParams(
    Object.entries(query).filter(([, value]) => value !== ''),
  );

export function useNotificationCopy() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;
  const n = (key, values) => t('notificationManagement.' + key, values);
  return {
    n,
    t,
    options: (values, group) =>
      values.map((value) => ({ value, label: n(group + '.' + value) })),
    instant: (value) => {
      if (!value) return '—';
      return formatOperationalDate(new Date(value), language);
    },
    failure: (error) =>
      n(
        {
          MFA_REQUIRED: 'mfa',
          NOTIFICATION_DENIED: 'denied',
          NOTIFICATION_NOT_FOUND: 'denied',
          NOTIFICATION_RETRY_NOT_DUE: 'notDue',
          NOTIFICATION_RECOVERY_UNAVAILABLE: 'notRecoverable',
          NOTIFICATION_STALE: 'stale',
          INVALID_NOTIFICATION_RANGE: 'rangeError',
          NOTIFICATION_CONTACT_UNAVAILABLE: 'contactRequired',
          RATE_LIMIT_EXCEEDED: 'rate',
        }[error?.code] ?? 'unavailable',
      ),
  };
}

// Each scope has its own abortable request and one timer scheduled after a response.
export function useNotificationRead(path, revision = 0, interval = 0) {
  const { refresh } = useSession() ?? {};
  const [value, setValue] = useState({});
  const [scope, setScope] = useState(path);
  if (scope !== path) {
    setScope(path);
    setValue({});
  }
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    let timer;
    let controller;
    async function read() {
      if (cancelled || controller) return;
      controller = new AbortController();
      try {
        const data = await patientAdminRead(path, controller.signal);
        if (!cancelled) setValue({ path, data });
      } catch (error) {
        if (!cancelled) {
          setValue({ path, error });
          if (error.status === 401) void refresh?.(true);
        }
      } finally {
        controller = undefined;
        if (!cancelled && interval && document.visibilityState === 'visible')
          timer = setTimeout(read, interval);
      }
    }
    function visibility() {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') void read();
    }
    void read();
    if (interval) document.addEventListener('visibilitychange', visibility);
    return () => {
      cancelled = true;
      controller?.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [path, revision, interval, refresh]);
  return path && value.path === path ? value : {};
}

export function Pagination({ page, hasMore, onPage }) {
  const { n } = useNotificationCopy();
  return (
    <nav
      className="flex flex-wrap items-center justify-between gap-3"
      aria-label={n('pagination')}
    >
      <Button
        variant="outline"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        {n('previous')}
      </Button>
      <p aria-live="polite">{n('page', { page })}</p>
      <Button
        variant="outline"
        disabled={!hasMore || page >= 100}
        onClick={() => onPage(page + 1)}
      >
        {n('next')}
      </Button>
    </nav>
  );
}

export function ReadFeedback({ state, children }) {
  const { n, t, failure } = useNotificationCopy();
  if (state.error) return <p role="alert">{failure(state.error)}</p>;
  if (!state.data) return <p role="status">{t('ui.loading')}</p>;
  if (state.data.rows && !state.data.rows.length)
    return <p role="status">{n('empty')}</p>;
  return children;
}
