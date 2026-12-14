import { shiftDate } from '../../../utils/date-time.js';

export const emptyDraft = {
  service: null,
  doctor: null,
  date: null,
  slot: null,
  reason: '',
  acknowledged: false,
};

export function changeDraft(draft, patch) {
  const next = {
    ...draft,
    ...patch,
    acknowledged: patch.acknowledged ?? false,
  };
  if (Object.hasOwn(patch, 'service')) {
    next.doctor = null;
    next.date = null;
    next.slot = null;
  } else if (Object.hasOwn(patch, 'doctor')) {
    next.date = null;
    next.slot = null;
  } else if (Object.hasOwn(patch, 'date')) {
    next.slot = null;
  }
  return next;
}

export function bookingPayload(profile, draft, key) {
  const { service, doctor, date, slot, reason } = draft;
  const [hour, minute] = slot.localStart.split(':').map(Number);
  return {
    patientId: profile.id,
    serviceRef: service.ref,
    ...(doctor !== 'any' && { preferredDoctorRef: doctor.ref }),
    requested: { date, startMinute: hour * 60 + minute },
    expectedDurationMinutes: slot.duration,
    ...(reason.trim() && { reason: reason.trim() }),
    pendingApprovalAcknowledged: draft.acknowledged,
    key,
  };
}

export function calendarDays(month, today, maxDays, offset) {
  const length = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  const start = month + '-01';
  const from = start < today ? today : start;
  const remaining = Math.max(0, length - Number(from.slice(8)) + 1);
  const count = Math.max(0, Math.min(maxDays, remaining - offset));
  return {
    first: shiftDate(from, offset),
    total: length,
    days: Array.from({ length: count }, (_, day) =>
      shiftDate(from, offset + day),
    ),
    remaining,
  };
}
