import { percentage, sensitivePartition } from './statistics.js';

export function totalMeasure(values) {
  if (values.some((value) => value === null)) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(total) || total < 0)
    throw new Error('Invalid Doctor report measure.');
  return total;
}

function smallGroup(doctors, appointments, threshold) {
  const cells = [{ key: 'doctors', value: doctors }];
  if (appointments !== undefined)
    cells.push({ key: 'appointments', value: appointments });
  return (
    sensitivePartition(cells, { fixedPartition: true, threshold })
      .availability === 'suppressed'
  );
}

export function privateMeasure(value, doctors, appointments, threshold) {
  if (value === null) return { availability: 'unavailable', value: null };
  if (smallGroup(doctors, appointments, threshold))
    return { availability: 'suppressed', value: null };
  return { availability: 'available', value };
}

export function percentWithEvidence(
  numerator,
  denominator,
  doctors,
  appointments,
  threshold,
) {
  if (numerator === null || denominator === null)
    return { availability: 'unavailable', value: null };
  const ratio = percentage(numerator, denominator);
  if (!denominator) return ratio;
  if (smallGroup(doctors, appointments, threshold))
    return {
      availability: 'suppressed',
      value: null,
      numerator: null,
      denominator: null,
    };
  return ratio;
}

// A related result cannot be used to subtract a primary-suppressed measure.
export function suppressRelated(measures, keys, protectedCell = false) {
  if (
    !protectedCell &&
    !keys.some((key) => measures[key].availability === 'suppressed')
  )
    return;
  for (const key of keys) {
    if (measures[key].availability !== 'available') continue;
    measures[key] = {
      availability: 'suppressed',
      value: null,
      ...('denominator' in measures[key] && {
        numerator: null,
        denominator: null,
      }),
    };
  }
}

export function hasSmallDoctorGroup(rows, threshold) {
  const ids = new Set(rows.map(({ doctorId }) => String(doctorId)));
  return smallGroup(ids.size, rows.length, threshold);
}
