import { useTranslation } from 'react-i18next';
import {
  formatCalendarDate,
  formatOperationalDate,
  formatOperationalTime,
} from '../../../utils/date-time.js';

export const root = '/admin/appointments';
export const statuses = [
  'PENDING_APPROVAL',
  'CONFIRMED',
  'REJECTED',
  'CANCELLED',
  'IN_PROGRESS',
  'COMPLETED',
  'NO_SHOW',
];
export const publicReasons = [
  'SERVICE_UNAVAILABLE',
  'SCHEDULING_CONFLICT',
  'REQUEST_INCOMPLETE',
  'PATIENT_REQUEST',
  'OTHER',
];
export const changeReasons = [
  'SCHEDULE_CHANGE',
  'STAFFING_CHANGE',
  'PATIENT_REQUEST',
  'ADMINISTRATIVE_CORRECTION',
  'OTHER',
];
export function useAppointmentCopy() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;
  return {
    c: (key, values) => t('adminAppointments.' + key, values),
    status: (value) => t('patientBooking.status.' + value),
    reason: (value) => t('adminAppointments.reasons.' + value),
    date: (value) => formatCalendarDate(value, language, 'full'),
    instant: (value) =>
      value && formatOperationalDate(new Date(value), language),
    time: (value) => formatOperationalTime(new Date(value), language),
    error: (failure) =>
      t(
        'adminAppointments.errors.' +
          ({
            APPOINTMENT_DENIED: 'denied',
            MFA_REQUIRED: 'mfa',
            APPOINTMENT_NOT_FOUND: 'notFound',
            APPOINTMENT_STALE: 'stale',
            INVALID_APPOINTMENT_TRANSITION: 'stale',
            APPOINTMENT_ALTERNATIVE_REQUIRED: 'alternative',
            APPOINTMENT_REQUESTER_UNAVAILABLE: 'requester',
            APPOINTMENT_PATIENT_UNAVAILABLE: 'patient',
            APPOINTMENT_SERVICE_UNAVAILABLE: 'service',
            APPOINTMENT_SERVICE_DURATION_CHANGED: 'duration',
            APPOINTMENT_DOCTOR_UNAVAILABLE: 'doctor',
            APPOINTMENT_SCHEDULE_CONFLICT: 'schedule',
            DOCTOR_APPOINTMENT_CONFLICT: 'doctorBusy',
            PATIENT_APPOINTMENT_CONFLICT: 'patientBusy',
            APPOINTMENT_TIME_ELAPSED: 'elapsed',
            APPOINTMENT_OUTSIDE_INTERVAL: 'early',
            APPOINTMENT_REVIEW_UNAVAILABLE: 'review',
            APPOINTMENT_INDEXES_REQUIRED: 'indexes',
            APPOINTMENT_IDEMPOTENCY_CONFLICT: 'key',
            INVALID_APPOINTMENT_TIME: 'invalid',
            INVALID_REQUEST: 'invalid',
            APPOINTMENT_SEARCH_TOO_BROAD: 'range',
            APPOINTMENT_CALENDAR_TOO_BROAD: 'range',
            AVAILABILITY_QUERY_LIMIT: 'range',
            RATE_LIMIT_EXCEEDED: 'rate',
            RATE_LIMITED: 'rate',
          }[failure?.code] ?? 'unavailable'),
        {
          defaultValue: t('adminAppointments.errors.unavailable'),
        },
      ),
  };
}
export const minutes = (value) => {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
};
export const localClock = (value) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value));
export function allowedActions(row) {
  if (row.status === 'PENDING_APPROVAL')
    return [
      ...(!row.started && !row.approvalIssue ? ['approve'] : []),
      'reject',
      'cancel',
    ];
  if (row.status !== 'CONFIRMED') return [];
  return [
    'reschedule',
    ...(!row.started ? ['cancel'] : []),
    ...(row.reviewRequired ? ['resolve'] : []),
    ...(row.elapsed ? ['noShow'] : []),
  ];
}
