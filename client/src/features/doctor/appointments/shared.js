import { useTranslation } from 'react-i18next';
import {
  formatCalendarDate,
  formatOperationalDate,
  formatOperationalTime,
} from '../../../utils/date-time.js';

export const root = '/doctor/appointments';
export const statuses = [
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'NO_SHOW',
  'CANCELLED',
];
export function actions(row) {
  if (row.status === 'CONFIRMED') {
    if (row.elapsed && !row.startedAt && !row.consultation) return ['no-show'];
    if (row.withinInterval && row.canDocument && !row.reviewRequired)
      return ['start'];
  }
  if (
    row.status === 'IN_PROGRESS' &&
    row.canDocument &&
    row.consultation?.status === 'FINALIZED'
  )
    return ['complete'];
  return [];
}
const errors = {
  APPOINTMENT_DENIED: 'denied',
  APPOINTMENT_NOT_FOUND: 'notFound',
  APPOINTMENT_STALE: 'stale',
  INVALID_APPOINTMENT_TRANSITION: 'stale',
  APPOINTMENT_CLINICAL_ACCESS_REQUIRED: 'clinical',
  APPOINTMENT_PATIENT_UNAVAILABLE: 'clinical',
  APPOINTMENT_CONSULTATION_CONFLICT: 'relationship',
  APPOINTMENT_CONSULTATION_NOT_FINALIZED: 'finalize',
  APPOINTMENT_OUTSIDE_INTERVAL: 'timing',
  APPOINTMENT_REVIEW_REQUIRED: 'review',
  APPOINTMENT_IDEMPOTENCY_CONFLICT: 'key',
  APPOINTMENT_INDEXES_REQUIRED: 'indexes',
  APPOINTMENTS_UNAVAILABLE: 'unavailable',
  APPOINTMENT_SEARCH_TOO_BROAD: 'range',
  RATE_LIMITED: 'rate',
  RATE_LIMIT_EXCEEDED: 'rate',
  INVALID_REQUEST: 'invalid',
  INVALID_APPOINTMENT_REQUEST: 'invalid',
  MFA_REQUIRED: 'mfa',
};
export function useAppointmentCopy() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage;
  return {
    c: (key, options) => t('doctorAppointments.' + key, options),
    date: (value) => formatCalendarDate(value, language, 'full'),
    instant: (value) => formatOperationalDate(new Date(value), language),
    time: (value) => formatOperationalTime(new Date(value), language),
    status: (value) => t('patientBooking.status.' + value),
    event: (value) => t('adminAppointments.events.' + value),
    clinical: (value) => t('consultations.' + value),
    error: (failure) =>
      t(
        'doctorAppointments.errors.' +
          (errors[failure?.code] ??
            (failure?.status === 401 ? 'denied' : 'unavailable')),
      ),
  };
}
