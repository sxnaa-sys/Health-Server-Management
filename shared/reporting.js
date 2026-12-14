const overview = [
  'patient_profiles_total',
  'doctor_profiles_total',
  'doctor_profiles_eligible',
  'healthcare_services_total',
  'healthcare_services_active',
];
const current = (id, area, route, input) => ({
  id,
  area,
  route,
  input,
  dated: false,
});
const period = (id, area, route, input, monthly = false, future = false) => ({
  id,
  area,
  route,
  input,
  dated: true,
  monthly,
  future,
});
export const reportingSelections = [
  current('overview_current', 'overview', 'aggregate', { metrics: overview }),
  period('patient_registration_trend', 'patients', 'registrations', {}, true),
  ...[
    'patient_age_distribution',
    'patient_demographic_distribution',
    'patient_municipality_distribution',
    'patient_barangay_distribution',
    'patient_dependency_distribution',
    'patient_demographic_data_quality',
  ].map((id) => current(id, 'patients', 'demographics', { report: id })),
  ...[
    'appointment_status_distribution',
    'appointment_reporting_data_quality',
  ].map((id) =>
    current(id, 'appointments', 'appointments/activity', { report: id }),
  ),
  ...[
    'appointment_request_activity',
    'appointment_scheduled_placement',
    'appointment_confirmation_activity',
    'appointment_rejection_activity',
    'appointment_cancellation_activity',
    'appointment_completion_activity',
    'appointment_no_show_activity',
    'appointment_rescheduling_activity',
    'appointments_rescheduled_distinct',
  ].map((id) =>
    period(id, 'appointments', 'appointments/activity', { report: id }),
  ),
  period(
    'appointment_outcome_rates',
    'appointments',
    'appointments/outcomes',
    {},
  ),
  ...[
    'healthcare_service_demand',
    'healthcare_service_utilization',
    'healthcare_service_outcomes',
  ].map((id) => period(id, 'services', 'services/utilization', { report: id })),
  period('doctor_workload', 'doctors', 'doctors/workload', {}),
  period(
    'doctor_availability',
    'doctors',
    'doctors/availability',
    {},
    false,
    true,
  ),
  period(
    'doctor_consultation_duration',
    'doctors',
    'doctors/consultation-duration',
    {},
  ),
];

export const availabilityStates = [
  'available',
  'empty',
  'unavailable',
  'not_applicable',
  'suppressed',
  'withheld',
];

const translations = (en, fil) => ({ en, fil });
const overviewLabel = translations('Current overview', 'Kasalukuyang buod');
const rateLabels = {
  request_decision_rate: translations(
    'Request decision rate',
    'Bahagdan ng napagpasyahang kahilingan',
  ),
  confirmation_rate: translations(
    'Confirmation rate',
    'Bahagdan ng nakumpirma',
  ),
  cancellation_rate: translations('Cancellation rate', 'Bahagdan ng nakansela'),
  completion_outcome_rate: translations(
    'Completion outcome rate',
    'Bahagdan ng natapos',
  ),
  no_show_outcome_rate: translations(
    'No-show outcome rate',
    'Bahagdan ng hindi sumipot',
  ),
};
const overviewDefinition = {
  label: overviewLabel,
  definitionVersion: 1,
  description: translations(
    'Current Patient, Doctor, and service catalog totals.',
    'Kasalukuyang bilang ng mga profile ng pasyente at doktor at ng mga serbisyo.',
  ),
};

export function findReportDefinition(discovery, id) {
  if (id === 'overview_current') return overviewDefinition;
  for (const entries of [
    discovery.patientReports,
    discovery.appointmentReports,
    discovery.doctorReports,
  ])
    for (const definition of entries ?? [])
      if (definition.reportId === id) return definition;
}

const day = /^\d{4}-\d{2}-\d{2}$/;
const attributionCodes = new Set([
  'original_creation',
  'current_state',
  'current_scheduled_start',
  'event_occurrence',
  'original_creation_and_current_scheduled_start',
  'committed_outcome_occurrence',
  'resolved_scheduled_outcome',
  'committed_completion_occurrence',
  'manila_schedule_day',
]);
const cohortCodes = new Set([
  'current_non_archived_patient_profiles',
  'patient_profiles_created_in_period',
  'committed_events_in_period',
  'original_requests_in_period',
  'historical_service_attribution',
  'current_logical_appointments',
  'eligible_scheduled_appointments',
  'separate_request_and_scheduled_cohorts',
  'recorded_schedule_without_historical_eligibility',
  'current_eligible_doctor_profiles',
  'logical_assignments_and_committed_doctor_outcomes',
  'documented_completed_appointment_events',
]);
const warningCodes = new Set([
  'PATIENT_PROFILE_CREATION_DATE_ONLY',
  'HISTORICAL_COVERAGE_NOT_ESTABLISHED',
  'INCOMPLETE_LEGACY_DOCTOR_PROFILES',
  'AUTHORITATIVE_EVIDENCE_REQUIRED',
  'AUTHORITATIVE_DOCTOR_EVIDENCE_REQUIRED',
]);
const block = (reason) =>
  [
    'TEMPORAL_RELEASE_WITHHELD',
    'CANONICAL_CLOSED_MONTH_REQUIRED',
    'LIVE_SENSITIVE_RELEASE_WITHHELD',
  ].includes(reason);
const releaseState = (availability, reason) =>
  block(reason) && ['available', 'unavailable'].includes(availability)
    ? 'withheld'
    : availability;
const labels = (value) => {
  if (
    !value ||
    typeof value.en !== 'string' ||
    typeof value.fil !== 'string' ||
    value.en.length > 300 ||
    value.fil.length > 300
  )
    throw new Error('Invalid report label.');
  return { en: value.en, fil: value.fil };
};
const duration = new Set(['count', 'milliseconds', 'percent']);
const approvedNumber = (value, status) =>
  status === 'available' && Number.isFinite(value) && value >= 0 ? value : null;

function measure(key, definition, source, reason) {
  if (!definition || !Number.isSafeInteger(definition.definitionVersion ?? 1))
    throw new Error('Invalid report definition.');
  const { availability } = source;
  if (!availabilityStates.includes(availability))
    throw new Error('Invalid report availability.');
  const state = releaseState(availability, reason);
  const value = approvedNumber(source.value, state);
  const unit = definition.unit ?? source.unit;
  if (
    state === 'available' &&
    (value === null || (unit === 'percent' && value > 100))
  )
    throw new Error('Invalid report value.');
  const related =
    state === 'available' &&
    Number.isSafeInteger(source.numerator) &&
    Number.isSafeInteger(source.denominator) &&
    source.numerator >= 0 &&
    source.denominator > 0 &&
    source.denominator >= source.numerator;
  return {
    key,
    label: labels(definition.label),
    ...(definition.description && {
      description:
        typeof definition.description === 'string'
          ? labels({ en: definition.description, fil: definition.label.fil })
          : labels(definition.description),
    }),
    definitionVersion: definition.definitionVersion ?? 1,
    unit: duration.has(unit) ? unit : 'count',
    state,
    value,
    numerator: related ? source.numerator : null,
    denominator: related ? source.denominator : null,
    ...(attributionCodes.has(source.dateAttribution) && {
      attribution: source.dateAttribution,
    }),
  };
}

export function presentReport(selection, data, discovery) {
  const definition = findReportDefinition(discovery, selection.id);
  if (
    !definition ||
    data.timezone !== 'Asia/Manila' ||
    typeof data.generatedAt !== 'string' ||
    !Number.isFinite(Date.parse(data.generatedAt))
  )
    throw new Error('Invalid report projection.');
  const period =
    data.period &&
    day.test(data.period.startDate) &&
    day.test(data.period.endDate)
      ? { startDate: data.period.startDate, endDate: data.period.endDate }
      : null;
  if (selection.dated && !period) throw new Error('Missing report period.');
  const inheritAvailability = (row) =>
    data.availability === 'available'
      ? row
      : { ...row, availability: data.availability };
  const summary =
    selection.route === 'aggregate'
      ? selection.input.metrics.map((key) => {
          const row = data.results?.find(({ metric }) => metric === key);
          const metric = discovery.metrics?.find(
            ({ metric }) => metric === key,
          );
          return measure(key, metric, row?.result ?? {}, row?.result?.reason);
        })
      : [
          measure(
            selection.id,
            definition,
            {
              availability: data.availability,
              value: data.result ?? data.value,
              dateAttribution: data.dateAttribution,
            },
            data.reason,
          ),
          ...(definition.measures ?? []).map((entry) => {
            const row = data.measures?.find(
              ({ metric }) => metric === entry.metric,
            );
            return measure(
              entry.metric,
              entry,
              inheritAvailability(row ?? {}),
              data.reason,
            );
          }),
          ...Object.entries(rateLabels).flatMap(([key, label]) => {
            const row = data.rates?.find((entry) => entry.key === key);
            return row
              ? [
                  measure(
                    key,
                    { label, unit: 'percent' },
                    inheritAvailability(row),
                    data.reason,
                  ),
                ]
              : [];
          }),
        ];
  const timeSeries = (data.buckets ?? []).flatMap((bucket) => {
    if (!day.test(bucket.startDate) || !day.test(bucket.endDate)) return [];
    const state = inheritAvailability(bucket).availability ?? data.availability;
    if (!availabilityStates.includes(state))
      throw new Error('Invalid reporting bucket.');
    const availability = releaseState(state, data.reason);
    if (
      availability === 'available' &&
      approvedNumber(bucket.value, availability) === null
    )
      throw new Error('Invalid reporting bucket value.');
    return [
      {
        startDate: bucket.startDate,
        endDate: bucket.endDate,
        state: availability,
        value: approvedNumber(bucket.value, availability),
      },
    ];
  });
  return {
    id: selection.id,
    title: labels(definition.label),
    definitionVersion: definition.definitionVersion,
    period,
    generatedAt: data.generatedAt,
    timezone: data.timezone,
    summary,
    timeSeries,
    warnings: [
      ...new Set(
        [
          ...(data.dataQuality?.warnings ?? []),
          ...(data.results ?? []).flatMap(
            ({ dataQuality }) => dataQuality?.warnings ?? [],
          ),
        ].filter((warning) => warningCodes.has(warning)),
      ),
    ],
    ...(cohortCodes.has(data.cohort) && { cohort: data.cohort }),
    ...(typeof data.referenceDate === 'string' &&
      day.test(data.referenceDate) && { referenceDate: data.referenceDate }),
    ...(typeof data.observationCutoff === 'string' &&
      Number.isFinite(Date.parse(data.observationCutoff)) && {
        observationCutoff: data.observationCutoff,
      }),
  };
}
