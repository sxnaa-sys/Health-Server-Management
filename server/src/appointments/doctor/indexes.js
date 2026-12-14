import { inspectIndexPlan, installIndexPlan } from '../../auth/indexes.js';
import { matchesCatalogIndex } from '../../catalog/indexes.js';
import {
  ClinicalRecord,
  encounterAppointmentIndex,
} from '../../patients/models.js';
import { syntheticAppointmentDatabase } from '../indexes.js';
import { Appointment, assignedAppointmentIndex } from '../models.js';

const assigned = [[Appointment.collection.name, [assignedAppointmentIndex]]];
const linked = [[ClinicalRecord.collection.name, [encounterAppointmentIndex]]];
export const doctorAppointmentIndexPlan = [...assigned, ...linked];
export function installSyntheticDoctorAppointmentIndexes(db) {
  if (!syntheticAppointmentDatabase(db))
    throw new Error('Dedicated loopback appointment tests required.');
  return installIndexPlan(db, doctorAppointmentIndexPlan);
}
export async function doctorAppointmentIndexesReady(db, use) {
  const plan = use === 'directory' ? assigned : linked;
  const inventory = await inspectIndexPlan(db, plan, { maxTimeMS: 2000 });
  return inventory.every(({ existing, planned }) =>
    planned.every((index) =>
      existing.some((entry) => matchesCatalogIndex(entry, index)),
    ),
  );
}
