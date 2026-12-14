import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import {
  formatCalendarDate,
  formatOperationalDate,
} from '../../utils/date-time.js';
import { useRead } from '../admin/useManagementRead.js';

export { useRead };
export const paths = {
  profile: '/doctor/professional-profile',
  schedule: '/doctor/schedule',
  ownServices: '/doctor/services',
  requests: '/doctor/availability-requests',
  reviews: '/admin/availability-requests',
  directory: '/patient/directory/',
};
export function url(path, params) {
  const query = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== '' && value != null),
  );
  return path + (query.size ? '?' + query : '');
}
export function useAccessCopy() {
  const { t, i18n } = useTranslation();
  const c = (key, options) => t('serviceAccess.' + key, options);
  const s = (key, options) => t('schedules.' + key, options);
  const local = (value) =>
    value ? formatCalendarDate(value, i18n.resolvedLanguage) : s('openEnded');
  const instant = (value) =>
    value && formatOperationalDate(new Date(value), i18n.resolvedLanguage);
  const errorCopy = (error) => {
    const key = {
      CONFLICT: 'stale',
      SCHEDULE_CONFLICT: 'stale',
      PENDING_PROPOSAL_CONFLICT: 'pendingConflict',
      DOCTOR_INELIGIBLE: 'ineligible',
      PROFILE_INCOMPLETE: 'incomplete',
      PROFILE_UNAVAILABLE: 'contextUnavailable',
      ACCESS_DENIED: 'denied',
      INVALID_REQUEST: 'invalid',
      INVALID_INPUT: 'invalid',
      SCHEDULE_FUTURE_REQUIRED: 'futureRequired',
      SCHEDULE_PAST_DATE: 'pastDate',
      ACKNOWLEDGE_PARTIAL: 'partialConfirm',
      REQUEST_INDEXES_REQUIRED: 'indexes',
      SCHEDULE_INDEXES_REQUIRED: 'indexes',
      DIRECTORY_INDEXES_REQUIRED: 'indexes',
      CATALOG_INDEXES_REQUIRED: 'indexes',
      SCHEDULE_NOT_FOUND: 'missing',
      CATALOG_UNAVAILABLE: 'missing',
    }[error?.code];
    if (
      key === 'futureRequired' ||
      key === 'pastDate' ||
      key === 'partialConfirm'
    )
      return s(key);
    return c(key ?? 'failed');
  };
  return { c, s, local, instant, errorCopy };
}

export function Result({ state, children }) {
  const { c, errorCopy } = useAccessCopy();
  if (state.error) return <p role="alert">{errorCopy(state.error)}</p>;
  return state.data === undefined ? (
    <p role="status">{c('loading')}</p>
  ) : (
    children(state.data)
  );
}

export function ActionDialog({ label, submit, done, children, disabled }) {
  const { c, errorCopy } = useAccessCopy();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  return (
    <Dialog
      title={label}
      open={open}
      trigger={<Button disabled={disabled}>{label}</Button>}
      onOpenChange={(value) => {
        if (!busy) {
          setOpen(value);
          setError(undefined);
        }
      }}
    >
      {open && (
        <form
          className="mh-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError(undefined);
            try {
              await submit(new FormData(event.currentTarget));
              setOpen(false);
              done();
            } catch (failure) {
              setError(failure);
            } finally {
              setBusy(false);
            }
          }}
        >
          {children}
          <label>
            <input type="checkbox" required /> {c('confirmChange')}
          </label>
          {error && <p role="alert">{errorCopy(error)}</p>}
          <div className="mh-inline">
            <Button type="submit" disabled={busy}>
              {c(busy ? 'loading' : 'confirm')}
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setError(undefined);
              }}
            >
              {c('cancel')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
