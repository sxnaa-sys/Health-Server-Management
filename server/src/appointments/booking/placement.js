import { readWindows } from '../../scheduling/queries.js';
import { ScheduleError } from '../../scheduling/service.js';
import { fail, future, interval } from '../rules.js';
import {
  eligibleDoctors,
  loadReservations,
  publishedService,
} from '../availability/queries.js';
import { evaluate, limits, checkBudget } from '../availability/rules.js';

export async function validateBookingPlacement(env, data, session, now) {
  const deadline = performance.now() + limits.totalMs;
  const service = await publishedService(data.serviceRef, session);
  if (service.durationMinutes !== data.expectedDurationMinutes)
    fail('APPOINTMENT_SERVICE_DURATION_CHANGED');
  const from = data.requested.date;
  const step = env.APPOINTMENT_SLOT_INTERVAL_MINUTES;
  if (data.requested.startMinute % step !== 0)
    fail('INVALID_AVAILABILITY_GRID', 400);
  future(interval(data.requested, service.durationMinutes), now);
  const doctors = await eligibleDoctors(
    service._id,
    data.preferredDoctorRef,
    session,
  );
  if (!doctors.length) fail('APPOINTMENT_SLOT_UNAVAILABLE');
  checkBudget(deadline);
  let windows;
  try {
    windows = await readWindows(doctors, from, from, undefined, session, {
      rowLimit: limits.rows,
      maxTimeMS: limits.queryMs,
    });
  } catch (error) {
    if (
      error instanceof ScheduleError &&
      error.code === 'AVAILABILITY_QUERY_LIMIT'
    )
      fail(error.code, error.status);
    throw error;
  }
  const busy = await loadReservations(
    doctors,
    data.patientId,
    from,
    from,
    session,
  );
  const proposal = evaluate({
    mode: 'proposal',
    query: { ...data, startMinute: data.requested.startMinute },
    from,
    until: from,
    service: service.durationMinutes,
    doctors,
    windows,
    ...busy,
    step,
    now,
    deadline,
  });
  if (!proposal.available) fail('APPOINTMENT_SLOT_UNAVAILABLE');
  return {
    service,
    preferred: data.preferredDoctorRef ? doctors[0] : undefined,
  };
}
