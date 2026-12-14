import { Appointment } from '../appointments/models.js';
import { AuditLog, DoctorProfile } from '../auth/models.js';
import { manilaDate } from '../auth/policy.js';
import { doctorEligibilityStages } from '../catalog/eligibility.js';
import { ScheduleException, WeeklySchedule } from '../scheduling/models.js';
import { rangeDays } from '../scheduling/rules.js';
import { reportingPeriod } from './calendar.js';
import {
  calculateCapacity,
  reservationSourcePipeline,
  scheduleSourcePipeline,
  workloadLimits,
} from './doctor-capacity.js';
import {
  assignedMeasures,
  assignedWorkloadPipeline,
  calculateOutcomes,
  historicalOutcomesPipeline,
  orphanOutcomePipeline,
} from './doctor-workload.js';

const metadata = (en, fil, description, descriptionFil, unit = 'count') => ({
  label: { en, fil },
  description: { en: description, fil: descriptionFil },
  unit,
});
const ms = (en, fil, description, descriptionFil) =>
  metadata(en, fil, description, descriptionFil, 'milliseconds');
const rate = (en, fil, description, descriptionFil) =>
  metadata(en, fil, description, descriptionFil, 'percent');
const measures = {
  assigned: metadata(
    'Assigned appointments',
    'Mga nakatalagang appointment',
    'Distinct appointments by actual assignment and current scheduled start.',
    'Mga natatanging appointment ayon sa aktuwal na nakatalaga at kasalukuyang simula ng iskedyul.',
  ),
  completed: metadata(
    'Completed appointment workload',
    'Mga natapos na appointment',
    'Distinct committed completions by the Doctor recorded in the outcome.',
    'Mga natatanging nakatalang pagkumpleto ayon sa doktor sa kinalabasan.',
  ),
  noShow: metadata(
    'Explicit no-shows',
    'Mga nakatalang hindi pagsipot',
    'Committed no-show outcomes attributed to the recorded Doctor.',
    'Mga nakatalang hindi pagsipot ayon sa doktor sa kinalabasan.',
  ),
  completionRate: rate(
    'Completion outcome rate',
    'Antas ng pagkumpleto',
    'Completions divided by completions and no-shows in the resolved scheduled cohort.',
    'Mga natapos na hinati sa kabuuang natapos at hindi sinipot sa pangkat na may tiyak na kinalabasan.',
  ),
  noShowRate: rate(
    'No-show outcome rate',
    'Antas ng hindi pagsipot',
    'No-shows divided by completions and no-shows in the same resolved scheduled cohort.',
    'Hindi sinipot na hinati sa kabuuang natapos at hindi sinipot sa parehong pangkat.',
  ),
  gross: ms(
    'Gross scheduled working time',
    'Kabuuang oras ng nakaiskedyul na trabaho',
    'Time in the effective-dated base schedule before breaks and exceptions.',
    'Oras sa umiiral na batayang iskedyul bago ibawas ang pahinga at mga eksepsiyon.',
  ),
  scheduledBreak: ms(
    'Scheduled break time',
    'Nakaiskedyul na oras ng pahinga',
    'Scheduled breaks that intersect the base working intervals.',
    'Mga pahingang sakop ng batayang iskedyul ng trabaho.',
  ),
  net: ms(
    'Net scheduled working time',
    'Natitirang oras matapos ang pahinga',
    'Base scheduled working time after scheduled breaks.',
    'Oras sa batayang iskedyul matapos ibawas ang mga nakaiskedyul na pahinga.',
  ),
  effective: ms(
    'Effective working capacity',
    'Epektibong oras ng trabaho',
    'Working time after evaluating approved exceptions under existing schedule rules.',
    'Oras ng trabaho matapos suriin ang aprubadong eksepsiyon ayon sa umiiral na mga tuntunin.',
  ),
  reserved: ms(
    'Reserved appointment time',
    'Oras na nakalaan sa mga appointment',
    'Confirmed and in-progress reservation time measured at the current snapshot.',
    'Oras na nakalaan sa kumpirmado at kasalukuyang isinasagawang appointment.',
  ),
  reservedWorking: ms(
    'Reserved working time',
    'Oras ng trabahong nakalaan',
    'The portion of reserved time within effective working time.',
    'Bahagi ng nakalaang oras na nasa loob ng epektibong oras ng trabaho.',
  ),
  unreserved: ms(
    'Unreserved working time',
    'Oras ng trabahong hindi nakalaan',
    'Effective working time left after subtracting reservations.',
    'Epektibong oras ng trabahong natitira matapos ibawas ang mga nakalaang oras.',
  ),
  remaining: ms(
    'Remaining availability',
    'Natitirang oras na magagamit',
    'Unreserved working time from the reporting reference instant onward.',
    'Oras ng trabahong hindi nakalaan mula sa oras ng pagbuo ng ulat.',
  ),
  occupancyRate: rate(
    'Reservation occupancy rate',
    'Antas ng nakalaang oras ng trabaho',
    'Summed reserved working time divided by summed effective working time.',
    'Kabuuang nakalaang oras ng trabaho na hinati sa kabuuang epektibong oras.',
  ),
  unreservedRate: rate(
    'Unreserved working-time rate',
    'Antas ng hindi nakalaang oras',
    'Summed unreserved working time divided by summed effective working time.',
    'Kabuuang hindi nakalaang oras na hinati sa kabuuang epektibong oras.',
  ),
  eligibleDuration: metadata(
    'Eligible completed appointments',
    'Mga natapos na appointment na maaaring isama',
    'Committed completions in the event cohort before duration validation.',
    'Mga nakatalang pagkumpleto bago suriin ang tagal.',
  ),
  validDuration: metadata(
    'Completions with duration evidence',
    'Mga pagkumpletong may ebidensiya ng tagal',
    'Eligible completions with corroborated actual start and completion.',
    'Mga pagkumpletong may pinatunayang aktuwal na simula at pagtatapos.',
  ),
  durationTotal: ms(
    'Total elapsed consultation duration',
    'Kabuuang lumipas na tagal ng konsultasyon',
    'Sum of validated elapsed times between recorded start and completion actions.',
    'Kabuuang lumipas na oras sa pagitan ng pinatunayang simula at pagkumpleto.',
  ),
  durationMean: ms(
    'Mean elapsed consultation duration',
    'Karaniwang lumipas na tagal ng konsultasyon',
    'Mean elapsed duration over completions with valid evidence.',
    'Karaniwang tagal para sa mga pagkumpletong may wastong ebidensiya.',
  ),
  durationCoverage: rate(
    'Consultation-duration evidence coverage',
    'Saklaw ng ebidensiya ng tagal ng konsultasyon',
    'Valid-duration completions divided by all eligible committed completions.',
    'Mga pagkumpletong may wastong tagal na hinati sa lahat ng karapat-dapat na pagkumpleto.',
  ),
};

export const doctorReports = {
  doctor_workload: {
    definition: metadata(
      'Doctor workload',
      'Dami ng gawaing pangdoktor',
      'Appointment assignments and committed workload outcomes.',
      'Mga nakatalagang appointment at nakatalang kinalabasan ng doktor.',
    ),
    fields: ['assigned', 'completed', 'noShow', 'completionRate', 'noShowRate'],
  },
  doctor_availability: {
    definition: metadata(
      'Doctor capacity and availability',
      'Oras ng trabaho at pagkakaroon ng doktor',
      'Recorded working, reservation and remaining availability measures.',
      'Mga sukat ng nakatalang oras ng trabaho, oras na nakalaan at natitirang oras.',
    ),
    fields: [
      'gross',
      'scheduledBreak',
      'net',
      'effective',
      'reserved',
      'reservedWorking',
      'unreserved',
      'remaining',
      'occupancyRate',
      'unreservedRate',
    ],
  },
  doctor_consultation_duration: {
    definition: metadata(
      'Elapsed consultation duration',
      'Lumipas na tagal ng konsultasyon',
      'Elapsed time between corroborated appointment start and completion actions.',
      'Lumipas na oras sa pagitan ng pinatunayang pagsisimula at pagkumpleto ng appointment.',
    ),
    fields: [
      'eligibleDuration',
      'validDuration',
      'durationTotal',
      'durationMean',
      'durationCoverage',
    ],
  },
};

const attribution = {
  assigned: 'current_scheduled_start',
  completed: 'committed_outcome_occurrence',
  noShow: 'committed_outcome_occurrence',
  completionRate: 'resolved_scheduled_outcome',
  noShowRate: 'resolved_scheduled_outcome',
  eligibleDuration: 'committed_completion_occurrence',
  validDuration: 'committed_completion_occurrence',
  durationTotal: 'committed_completion_occurrence',
  durationMean: 'committed_completion_occurrence',
  durationCoverage: 'committed_completion_occurrence',
};
const denominators = {
  completionRate: 'completed_plus_no_shows',
  noShowRate: 'completed_plus_no_shows',
  occupancyRate: 'summed_effective_working_duration',
  unreservedRate: 'summed_effective_working_duration',
  durationMean: 'completions_with_valid_duration',
  durationCoverage: 'eligible_committed_completions',
};
const ids = {
  assigned: 'doctor_assigned_appointment_workload',
  completed: 'doctor_completed_appointment_workload',
  noShow: 'doctor_no_show_activity',
  completionRate: 'doctor_completion_outcome_rate',
  noShowRate: 'doctor_no_show_outcome_rate',
  gross: 'doctor_gross_scheduled_duration',
  scheduledBreak: 'doctor_scheduled_break_duration',
  net: 'doctor_net_scheduled_duration',
  effective: 'doctor_effective_working_duration',
  reserved: 'doctor_reserved_appointment_duration',
  reservedWorking: 'doctor_reserved_working_duration',
  unreserved: 'doctor_unreserved_working_duration',
  remaining: 'doctor_remaining_availability_duration',
  occupancyRate: 'doctor_reservation_occupancy_rate',
  unreservedRate: 'doctor_unreserved_working_time_rate',
  eligibleDuration: 'doctor_consultation_duration_eligible_completions',
  validDuration: 'doctor_consultation_duration_valid_completions',
  durationTotal: 'doctor_consultation_elapsed_duration_total',
  durationMean: 'doctor_consultation_elapsed_duration_mean',
  durationCoverage: 'doctor_consultation_duration_coverage',
};

const metricDefinition = (field) => ({
  metric: ids[field],
  ...measures[field],
  dateAttribution: attribution[field] ?? 'manila_schedule_day',
  ...(denominators[field] && { denominatorDefinition: denominators[field] }),
});

export function publicDoctorReports() {
  return Object.entries(doctorReports).map(
    ([reportId, { definition, fields }]) => ({
      reportId,
      definitionVersion: 1,
      label: definition.label,
      description: definition.description,
      releasePolicy: 'doctor_contributors_and_temporal_withheld',
      measures: fields.map(metricDefinition),
    }),
  );
}

export function doctorDisclosure(report, scope) {
  const { period, granularity, buckets, now } = scope;
  const { definition, fields } = doctorReports[report];
  const historical = period.startDate < manilaDate(now);
  const closed =
    granularity === 'month' &&
    buckets.length === 1 &&
    !buckets[0].partial &&
    period.endDate < manilaDate(now).slice(0, 7) + '-01';
  const capacity = report === 'doctor_availability';
  return {
    reportId: report,
    definitionVersion: 1,
    label: definition.label,
    description: definition.description,
    cohort: capacity
      ? historical
        ? 'recorded_schedule_without_historical_eligibility'
        : 'current_eligible_doctor_profiles'
      : report === 'doctor_workload'
        ? 'logical_assignments_and_committed_doctor_outcomes'
        : 'documented_completed_appointment_events',
    period,
    granularity,
    observationCutoff: now,
    availability: 'unavailable',
    reason: 'TEMPORAL_RELEASE_WITHHELD',
    historicalReleaseCandidate: closed,
    dataQuality: {
      availability: 'unavailable',
      warnings: ['AUTHORITATIVE_DOCTOR_EVIDENCE_REQUIRED'],
    },
    measures: fields.map((field) => ({
      ...metricDefinition(field),
      availability: 'unavailable',
      value: null,
      ...(denominators[field] && { numerator: null, denominator: null }),
    })),
    buckets: buckets.map((bucket) => ({
      ...bucket,
      availability: 'unavailable',
    })),
  };
}

const assertBounded = (rows, maximum) => {
  if (rows.length > maximum) {
    const error = new Error(
      'Doctor reporting evidence exceeds supported limits.',
    );
    error.code = 'REPORTING_DOCTOR_SCOPE_LIMIT';
    throw error;
  }
  return rows;
};

export function doctorProfilePipeline(historical) {
  return [
    ...(historical
      ? []
      : [
          { $match: { archivedAt: { $exists: false } } },
          ...doctorEligibilityStages(),
          { $match: { eligibility: 'ELIGIBLE' } },
        ]),
    { $limit: workloadLimits.doctors + 1 },
    { $project: { _id: 1, scheduleReviewRequired: 1 } },
  ];
}

export async function doctorReportCalculation(
  report,
  { period, buckets, now, query, budget, env },
) {
  const threshold = env.REPORTING_SMALL_CELL_THRESHOLD;
  if (report === 'doctor_availability') {
    const historical = period.startDate < manilaDate(now);
    const doctors = assertBounded(
      await query(DoctorProfile, doctorProfilePipeline(historical)),
      workloadLimits.doctors,
    );
    if (
      doctors.length * rangeDays(period.startDate, period.endDate) >
      workloadLimits.doctorDays
    )
      throw Object.assign(
        new Error('Doctor reporting period exceeds supported limits.'),
        { code: 'REPORTING_DOCTOR_SCOPE_LIMIT' },
      );
    const ids = doctors.map(({ _id }) => _id);
    const weekly = assertBounded(
      await query(WeeklySchedule, scheduleSourcePipeline(ids, period, false)),
      workloadLimits.rows,
    );
    const exceptions = assertBounded(
      await query(ScheduleException, scheduleSourcePipeline(ids, period, true)),
      workloadLimits.rows,
    );
    const reservations = historical
      ? []
      : assertBounded(
          await query(Appointment, reservationSourcePipeline(ids, period)),
          workloadLimits.rows,
        );
    const summarize = (window) => {
      budget();
      return calculateCapacity(
        doctors,
        weekly,
        exceptions,
        reservations,
        window,
        now,
        historical,
        threshold,
      );
    };
    return {
      totals: summarize(period),
      buckets: buckets.map(({ key, startDate, endDate }) => ({
        key,
        measures: summarize(
          reportingPeriod({ startDate, endDate }, now, env, {
            allowFuture: true,
          }),
        ),
      })),
    };
  }
  const outcomes = assertBounded(
    await query(Appointment, historicalOutcomesPipeline()),
    workloadLimits.rows,
  );
  const orphans =
    (await query(AuditLog, orphanOutcomePipeline(period, now))).length > 0;
  const added =
    report === 'doctor_workload'
      ? assertBounded(
          await query(Appointment, assignedWorkloadPipeline(period)),
          workloadLimits.rows,
        )
      : [];
  if ((outcomes.length + added.length) * buckets.length > 30_000)
    throw Object.assign(
      new Error('Doctor reporting cohort exceeds supported limits.'),
      { code: 'REPORTING_DOCTOR_SCOPE_LIMIT' },
    );
  const summarize = (window) => {
    budget();
    return {
      ...(report === 'doctor_workload' && {
        assigned: assignedMeasures(
          added.filter(
            ({ date }) => date >= window.first && date < window.after,
          ),
          threshold,
        ),
      }),
      ...calculateOutcomes(outcomes, window, now, threshold, orphans),
    };
  };
  return {
    totals: summarize(period),
    buckets: buckets.map(({ key, startDate, endDate }) => ({
      key,
      measures: summarize(reportingPeriod({ startDate, endDate }, now, env)),
    })),
  };
}
