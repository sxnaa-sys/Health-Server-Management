import { useRead } from '../../admin/useManagementRead.js';
import { useCallback, useEffect } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../components/Button.jsx';
import { formatOperationalDate } from '../../../utils/date-time.js';

export const useBookingRead = (path, revision) =>
  useRead(path, revision, { abortable: true });
export const root = '/patient/appointments';
export const statuses = {
  active: ['PENDING_APPROVAL', 'CONFIRMED', 'IN_PROGRESS'],
  history: ['REJECTED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'],
};
export function useBookingCopy() {
  const { t, i18n } = useTranslation();
  const copy = useCallback(
    (key, values) => t('patientBooking.' + key, values),
    [t],
  );
  return {
    copy,
    language: i18n.resolvedLanguage,
  };
}
export const can = (profile, scope) =>
  profile?.kind === 'own' || profile?.approvedScopes?.includes(scope);

export function AppointmentLink({ to, children, primary = false, ...props }) {
  return (
    <Link
      className="action"
      data-variant={primary ? 'primary' : 'outline'}
      to={to}
      {...props}
    >
      {children}
    </Link>
  );
}

export function DataState({ state, reload, children }) {
  const { copy } = useBookingCopy();
  if (state.error)
    return (
      <div className="mh-stack" role="alert">
        <p>{copy(errorKey(state.error))}</p>
        {reload && (
          <div>
            <Button onClick={reload}>{copy('retry')}</Button>
          </div>
        )}
      </div>
    );
  if (!state.data) return <p role="status">{copy('loading')}</p>;
  return children(state.data);
}

export const errorKey = (error) =>
  ({
    APPOINTMENT_NOT_FOUND: 'errors.notFound',
    PROFILE_UNAVAILABLE: 'errors.notFound',
    APPOINTMENT_DENIED: 'errors.notFound',
    APPOINTMENT_STALE: 'errors.stale',
    INVALID_APPOINTMENT_TRANSITION: 'errors.stale',
    APPOINTMENT_SERVICE_DURATION_CHANGED: 'errors.duration',
    AVAILABILITY_SERVICE_UNAVAILABLE: 'errors.service',
    AVAILABILITY_DOCTOR_UNAVAILABLE: 'errors.doctor',
    APPOINTMENT_SLOT_UNAVAILABLE: 'errors.slot',
    APPOINTMENT_TIME_ELAPSED: 'errors.slot',
    APPOINTMENT_IDEMPOTENCY_CONFLICT: 'errors.key',
    APPOINTMENT_INDEXES_REQUIRED: 'errors.setup',
    AVAILABILITY_INDEXES_REQUIRED: 'errors.setup',
    RATE_LIMIT_EXCEEDED: 'errors.rate',
    RATE_LIMITED: 'errors.rate',
    INVALID_REQUEST: 'errors.invalid',
    INVALID_AVAILABILITY_GRID: 'errors.slot',
    AVAILABILITY_QUERY_LIMIT: 'errors.range',
  })[error?.code] ?? 'errors.unavailable';

export function useContextError(error, refresh) {
  useEffect(() => {
    if (['APPOINTMENT_NOT_FOUND', 'PROFILE_UNAVAILABLE'].includes(error?.code))
      void refresh();
  }, [error, refresh]);
}

export function AppointmentSummary({ row, profile, details = false }) {
  const { copy, language } = useBookingCopy();
  const time = row.scheduled ?? row.requested;
  return (
    <div className="mh-stack min-w-0">
      <p className="text-small text-muted">{row.appointmentId}</p>
      <p className="font-semibold">
        <span className="booking-status">{copy('status.' + row.status)}</span>
      </p>
      {row.pastDue && (
        <p className="text-small font-semibold">{copy('pastDue')}</p>
      )}
      <dl className="booking-summary">
        {profile && (
          <div>
            <dt>{copy('recipient')}</dt>
            <dd>{profile.displayName}</dd>
          </div>
        )}
        <div>
          <dt>{copy('service')}</dt>
          <dd>{row.service.name}</dd>
        </div>
        <div>
          <dt>{copy(row.scheduled ? 'scheduled' : 'requested')}</dt>
          <dd>
            <time dateTime={time.start}>
              {formatOperationalDate(new Date(time.start), language)}
            </time>{' '}
            · {copy('minutes', { count: row.service.duration })}
          </dd>
        </div>
        <div>
          <dt>{copy('preference')}</dt>
          <dd>
            {row.preferredDoctor ??
              copy(row.preferred ? 'preferredSaved' : 'anyDoctor')}
          </dd>
        </div>
        <div>
          <dt>{copy('assigned')}</dt>
          <dd>
            {row.assignedDoctor ??
              copy(row.scheduled ? 'assignedSaved' : 'unassigned')}
          </dd>
        </div>
        {details && row.service.preparation && (
          <div>
            <dt>{copy('preparation')}</dt>
            <dd>{row.service.preparation}</dd>
          </div>
        )}
        {details && row.reason && (
          <div>
            <dt>{copy('reason')}</dt>
            <dd>{row.reason}</dd>
          </div>
        )}
      </dl>
      {details && <p>{copy('explanation.' + row.status)}</p>}
      {details && row.publicReason && (
        <p>
          {copy('decisionReasonLabel')}:{' '}
          {copy('decisionReasons.' + row.publicReason)}
        </p>
      )}
    </div>
  );
}
