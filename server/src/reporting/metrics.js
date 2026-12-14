import { Appointment } from '../appointments/models.js';
import { AuditLog, DoctorProfile, PatientProfile } from '../auth/models.js';
import {
  activeCatalog,
  doctorEligibilityStages,
} from '../catalog/eligibility.js';
import { HealthcareService } from '../catalog/models.js';
import { Notification, NotificationAttempt } from '../notifications/models.js';
import { granularities } from './calendar.js';
import { patientPopulation } from './patient-reports.js';
import {
  appointmentReleasePolicy,
  placementStatuses,
} from './appointment-reports.js';

const current = (label, fil, description, model, match, stages = []) => ({
  label,
  fil,
  description,
  model,
  match,
  stages,
  kind: 'current',
});
const period = (
  label,
  fil,
  description,
  model,
  timestamp,
  match = {},
  fields = {},
) => ({
  label,
  fil,
  description,
  model,
  timestamp,
  match,
  ...fields,
  kind: 'period',
});
const notArchived = { archivedAt: { $exists: false } };

export const completionFilter = {
  resourceType: 'APPOINTMENT',
  eventType: 'APPOINTMENT_COMPLETED',
  outcome: 'SUCCESS',
  'appointmentChange.from': 'IN_PROGRESS',
  'appointmentChange.to': 'COMPLETED',
  targetReference: { $type: 'objectId' },
};
export const receiptFilter = {
  mode: 'simulation',
  'simulationReceipt.outcome': 'SIMULATED',
  notificationId: { $type: 'objectId' },
};

export const registry = new Map(
  Object.entries({
    patient_profiles_total: current(
      'Current Patient profiles',
      'Kasalukuyang mga profile ng pasyente',
      'Non-archived Patient profiles, including dependents.',
      PatientProfile,
      patientPopulation,
    ),
    patient_profiles_registered: period(
      'Patient profiles created',
      'Mga nalikhang profile ng pasyente',
      'First committed system creation event per Patient profile, including profiles later archived. Legacy records without creation evidence are outside this cohort.',
      AuditLog,
      'occurredAt',
      {},
      {
        evidence: 'patient_creation',
        definitionVersion: 3,
        releasePolicy: 'closed_calendar_month',
      },
    ),
    doctor_profiles_total: current(
      'Current Doctor profiles',
      'Kasalukuyang mga profile ng doktor',
      'Non-archived Doctor profiles, including incomplete legacy profiles.',
      DoctorProfile,
      notArchived,
    ),
    doctor_profiles_eligible: current(
      'Doctors with general eligibility',
      'Mga doktor na karapat-dapat sa pangkalahatan',
      'Current operational and professional eligibility, independent of service assignments, publication and availability.',
      DoctorProfile,
      notArchived,
      [...doctorEligibilityStages(), { $match: { eligibility: 'ELIGIBLE' } }],
    ),
    healthcare_services_total: current(
      'Current healthcare services',
      'Kasalukuyang mga serbisyong pangkalusugan',
      'Non-archived service entities.',
      HealthcareService,
      { ...notArchived, status: { $ne: 'ARCHIVED' } },
    ),
    healthcare_services_active: current(
      'Operationally active healthcare services',
      'Mga aktibong serbisyong pangkalusugan',
      'Operationally active services, independently of publication and bookability.',
      HealthcareService,
      activeCatalog,
    ),
    appointment_requests_total: period(
      'Appointment requests submitted',
      'Mga naisumiteng kahilingan sa appointment',
      'Logical appointment requests by system creation timestamp, regardless of later status.',
      Appointment,
      'createdAt',
      {},
      { definitionVersion: 2, releasePolicy: appointmentReleasePolicy },
    ),
    appointments_scheduled_total: period(
      'Appointments by current scheduled start',
      'Mga appointment ayon sa kasalukuyang iskedyul',
      'Current placement for confirmed, in-progress, completed or no-show appointments. This is not historical schedule occupancy.',
      Appointment,
      'scheduled.start',
      { status: { $in: placementStatuses } },
      {
        observedPlacement: true,
        definitionVersion: 2,
        releasePolicy: appointmentReleasePolicy,
      },
    ),
    appointments_completed_total: period(
      'Appointments with verified completion',
      'Mga appointment na napatunayang natapos',
      'Distinct appointments with committed completion evidence, by transition occurrence date.',
      AuditLog,
      'occurredAt',
      completionFilter,
      {
        distinct: 'targetReference',
        evidence: 'completion',
        definitionVersion: 2,
        releasePolicy: appointmentReleasePolicy,
      },
    ),
    notifications_created_total: period(
      'Logical notifications created',
      'Mga nalikhang lohikal na abiso',
      'Logical notification records. Independent inbox notices, attempt rows and unmaterialized reminder schedules are excluded.',
      Notification,
      'createdAt',
    ),
    notifications_simulated_delivered_total: period(
      'Successful simulated deliveries',
      'Mga matagumpay na simuladong pagpapadala',
      'Distinct logical notifications with a successful immutable simulation receipt. This does not measure carrier or handset delivery.',
      NotificationAttempt,
      'simulationReceipt.executedAt',
      receiptFilter,
      { distinct: 'notificationId', evidence: 'receipt' },
    ),
  }),
);

export function publicDefinitions() {
  return Array.from(
    registry,
    ([
      metric,
      {
        label,
        fil,
        description,
        kind,
        observedPlacement,
        definitionVersion,
        releasePolicy,
      },
    ]) => ({
      metric,
      definitionVersion: definitionVersion ?? 1,
      label: { en: label, fil },
      description,
      unit: 'count',
      kind,
      availability: 'supported',
      filters: [],
      dateRange:
        kind === 'current' ? 'not_applicable' : 'manila_inclusive_no_future',
      granularities: kind === 'current' ? [] : granularities,
      ...(releasePolicy && { releasePolicy }),
      ...(observedPlacement && { attribution: 'current_placement' }),
    }),
  );
}
