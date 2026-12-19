import { readFile } from 'node:fs/promises';
import { AuditLog } from '../auth/models.js';
import { manilaDate } from '../auth/policy.js';
import { catalogSchema } from '../auth/registration/validation.js';
import { reportingBuckets, timezone } from './calendar.js';
import { percentage, sensitivePartition } from './statistics.js';

export const patientPopulation = {
  status: { $in: ['ACTIVE', null] },
  archivedAt: { $exists: false },
};
export const registrationReport = 'patient_registration_trend';
export const registrationReportVersion = 2;
const population = 'current_non_archived_patient_profiles';
const historical = 'patient_profiles_created_in_period';
const unknown = 'unknown';
const label = (en, fil) => ({ en, fil });
const category = (key, en, fil) => ({ key, label: label(en, fil) });
const unknownCategory = category(
  unknown,
  'Unknown or invalid',
  'Hindi alam o di-wasto',
);
const ageGroups = [
  [5, category('age_0_4', '0–4 years', '0–4 na taon')],
  [13, category('age_5_12', '5–12 years', '5–12 na taon')],
  [18, category('age_13_17', '13–17 years', '13–17 taon')],
  [25, category('age_18_24', '18–24 years', '18–24 na taon')],
  [45, category('age_25_44', '25–44 years', '25–44 na taon')],
  [60, category('age_45_59', '45–59 years', '45–59 na taon')],
];
const oldest = category('age_60_plus', '60 years and above', '60 taon pataas');
const sexCategories = [
  ['FEMALE', category('female', 'Female', 'Babae')],
  ['MALE', category('male', 'Male', 'Lalaki')],
];
const dependencyCategories = [
  [
    'GUARDIAN_ASSISTED',
    category(
      'dependent',
      'Guardian-assisted profile',
      'Profile na may tulong ng tagapag-alaga',
    ),
  ],
  [
    'ONLINE_SELF',
    category(
      'independent',
      'Self-registered profile',
      'Sariling rehistradong profile',
    ),
  ],
];
const decisions = {
  patient_age_distribution: label(
    'Age distribution',
    'Distribusyon ayon sa edad',
  ),
  patient_demographic_distribution: label(
    'Recorded sex distribution',
    'Distribusyon ayon sa nakatalang kasarian',
  ),
  patient_municipality_distribution: label(
    'Municipality distribution',
    'Distribusyon ayon sa munisipalidad',
  ),
  patient_barangay_distribution: label(
    'Barangay distribution',
    'Distribusyon ayon sa barangay',
  ),
  patient_dependency_distribution: label(
    'Patient dependency distribution',
    'Distribusyon ayon sa pagdepende ng pasyente',
  ),
  patient_demographic_data_quality: label(
    'Demographic data quality',
    'Kalidad ng datos na demograpiko',
  ),
};
export const patientReportLabels = {
  availability: {
    available: label('Available', 'Magagamit'),
    suppressed: label('Suppressed for privacy', 'Itinago para sa pagkapribado'),
    unavailable: label('Unavailable', 'Hindi magagamit'),
    not_applicable: label('Not applicable', 'Hindi naaangkop'),
  },
  warnings: {
    PATIENT_PROFILE_CREATION_DATE_ONLY: label(
      'System profile creation date only',
      'Petsa lamang ng paglikha ng profile sa sistema',
    ),
    HISTORICAL_COVERAGE_NOT_ESTABLISHED: label(
      'Historical coverage is incomplete or unverified',
      'Hindi kumpleto o hindi nasuri ang saklaw ng kasaysayan',
    ),
  },
};

export const demographicIds = Object.keys(decisions);

export function publicPatientReports() {
  const report = (reportId, label, cohort, releasePolicy) => ({
    reportId,
    label,
    definitionVersion:
      reportId === registrationReport ? registrationReportVersion : 1,
    cohort,
    releasePolicy,
  });
  return [
    report(
      registrationReport,
      label(
        'Patient profile creation trend',
        'Takbo ng paglikha ng profile ng pasyente',
      ),
      historical,
      'closed_calendar_month',
    ),
    ...Object.entries(decisions).map(([id, labels]) =>
      report(id, labels, population, 'live_sensitive_withheld'),
    ),
  ];
}

export const geographicCatalog = async () =>
  catalogSchema.parse(
    JSON.parse(
      await readFile(
        new URL('../reference-data/psgc-2026-10-12.json', import.meta.url),
        'utf8',
      ),
    ),
  );

const choose = (branches, fallback) => ({
  $switch: {
    branches: branches.map(([test, value]) => ({ case: test, then: value })),
    default: fallback,
  },
});
const eq = (left, right) => ({ $eq: [left, right] });
const missing = (path) => ({ $in: [{ $type: path }, ['missing', 'null']] });
const exact = (path, choices) =>
  choose(
    choices.map(([value, item]) => [eq(path, value), item.key]),
    unknown,
  );
const slice = (path, start, size) => ({ $substrBytes: [path, start, size] });

function birthStages(referenceDate) {
  return [
    {
      $set: {
        parsedBirth: {
          $cond: [
            eq({ $type: '$dateOfBirth' }, 'string'),
            {
              $dateFromString: {
                dateString: '$dateOfBirth',
                format: '%Y-%m-%d',
                timezone: 'UTC',
                onError: null,
                onNull: null,
              },
            },
            null,
          ],
        },
      },
    },
    {
      $set: {
        birthQuality: choose(
          [
            [missing('$dateOfBirth'), 'birth_missing'],
            [
              {
                $or: [
                  eq('$parsedBirth', null),
                  {
                    $ne: [
                      '$dateOfBirth',
                      {
                        $dateToString: {
                          date: '$parsedBirth',
                          format: '%Y-%m-%d',
                          timezone: 'UTC',
                          onNull: '',
                        },
                      },
                    ],
                  },
                  { $lt: ['$dateOfBirth', '0001-01-01'] },
                ],
              },
              'birth_invalid',
            ],
            [{ $gt: ['$dateOfBirth', referenceDate] }, 'birth_future'],
          ],
          'known',
        ),
      },
    },
    {
      $set: {
        age: {
          $cond: [
            eq('$birthQuality', 'known'),
            {
              $subtract: [
                {
                  $subtract: [
                    Number(referenceDate.slice(0, 4)),
                    { $year: '$parsedBirth' },
                  ],
                },
                {
                  $cond: [
                    {
                      $gt: [
                        slice('$dateOfBirth', 5, 5),
                        referenceDate.slice(5),
                      ],
                    },
                    1,
                    0,
                  ],
                },
              ],
            },
            null,
          ],
        },
      },
    },
  ];
}

function geography(catalog) {
  const locations = catalog.regions.flatMap((region) => [
    ...region.localities.map((row) => ({ ...row, region: region.code })),
    ...region.provinces.flatMap((province) =>
      province.localities.map((row) => ({
        ...row,
        region: region.code,
        province: province.code,
      })),
    ),
    ...region.specialAreas.flatMap((area) =>
      area.localities.map((row) => ({
        ...row,
        region: region.code,
        specialArea: area.code,
      })),
    ),
  ]);
  const places = locations.flatMap((locality) =>
    [
      ...locality.barangays,
      ...locality.submunicipalities.flatMap((group) => group.barangays),
    ].map((barangay) => ({
      region: locality.region,
      province: locality.province,
      municipality: locality.code,
      barangay: barangay.code,
      barangayName: barangay.name,
    })),
  );
  const match = ({ region, province, municipality, barangay }) => ({
    $and: [
      eq('$address.region', region),
      province
        ? eq('$address.province', province)
        : missing('$address.province'),
      eq('$address.municipality', municipality),
      eq('$address.barangay', barangay),
    ],
  });
  return {
    municipalities: locations.map(({ code, name }) => ({
      key: code,
      label: label(name, name),
    })),
    barangays: places.map(({ barangay, barangayName }) => ({
      key: barangay,
      label: label(barangayName, barangayName),
    })),
    municipality: choose(
      places.map((place) => [match(place), place.municipality]),
      unknown,
    ),
    barangay: choose(
      places.map((place) => [match(place), place.barangay]),
      unknown,
    ),
  };
}

const qualityCategories = [
  'birth_missing',
  'birth_invalid',
  'birth_future',
  'sex_missing',
  'sex_unknown',
  'sex_unrecognized',
  'geography_missing',
  'geography_inconsistent',
  'dependency_unknown',
];
export function demographicPlan(reportId, referenceDate, catalog, limit) {
  const base = [{ $match: patientPopulation }];
  const group = (expression) => ({
    $group: { _id: expression, value: { $sum: 1 } },
  });
  const spec = (categories, expression, stages = []) =>
    categories.length + 1 > limit
      ? null
      : {
          categories: [...categories, unknownCategory],
          pipeline: [...base, ...stages, group(expression)],
        };
  const sex = exact('$sex', sexCategories);
  const dependency = exact('$registrationSource', dependencyCategories);
  switch (reportId) {
    case 'patient_age_distribution':
      return spec(
        [...ageGroups.map(([, item]) => item), oldest],
        choose(
          [
            [eq('$age', null), unknown],
            ...ageGroups.map(([maximum, item]) => [
              { $lt: ['$age', maximum] },
              item.key,
            ]),
          ],
          oldest.key,
        ),
        birthStages(referenceDate),
      );
    case 'patient_demographic_distribution':
      return spec(
        sexCategories.map(([, item]) => item),
        sex,
      );
    case 'patient_dependency_distribution':
      return spec(
        dependencyCategories.map(([, item]) => item),
        dependency,
      );
  }
  const geo = geography(catalog);
  if (
    reportId === 'patient_municipality_distribution' ||
    reportId === 'patient_barangay_distribution'
  ) {
    const municipality = reportId === 'patient_municipality_distribution';
    const keys = municipality ? geo.municipalities : geo.barangays;
    if (keys.length + 1 > limit) return null;
    // The trusted registration catalog supplies canonical IDs. No stored labels reach the API.
    return spec(keys, municipality ? geo.municipality : geo.barangay);
  }
  if (reportId !== 'patient_demographic_data_quality')
    throw new Error('Unknown Patient report.');
  if (qualityCategories.length > limit) return null;
  const anyAddressMissing = {
    $or: [
      missing('$address'),
      {
        $and: [
          eq({ $type: '$address' }, 'object'),
          {
            $or: ['region', 'province', 'municipality', 'barangay'].map((key) =>
              missing('$address.' + key),
            ),
          },
        ],
      },
    ],
  };
  const indications = [
    ...qualityCategories.slice(0, 3).map((key) => eq('$birthQuality', key)),
    missing('$sex'),
    eq('$sex', 'UNKNOWN'),
    {
      $and: [
        eq(sex, unknown),
        { $not: [missing('$sex')] },
        { $ne: ['$sex', 'UNKNOWN'] },
      ],
    },
    anyAddressMissing,
    { $and: [eq(geo.barangay, unknown), { $not: [anyAddressMissing] }] },
    eq(dependency, unknown),
  ];
  return {
    categories: [],
    pipeline: [
      ...base,
      ...birthStages(referenceDate),
      {
        $group: {
          _id: null,
          population: { $sum: 1 },
          ...Object.fromEntries(
            qualityCategories.map((key, index) => [
              key,
              { $sum: { $cond: [indications[index], 1, 0] } },
            ]),
          ),
        },
      },
    ],
  };
}

export function evaluateDemographicPartition(categories, rows, threshold) {
  const counts = new Map(rows.map(({ _id, value }) => [_id, value]));
  const partition = sensitivePartition(
    categories.map(({ key }) => ({
      key,
      value: counts.get(key) ?? 0,
    })),
    { fixedPartition: true, threshold },
  );
  return {
    ...partition,
    cells: partition.cells.map(({ key, value, availability }) => {
      const ratio =
        partition.total === null ? null : percentage(value, partition.total);
      return {
        key,
        value,
        availability,
        percentage: ratio?.value ?? null,
        percentageAvailability: ratio?.availability ?? availability,
      };
    }),
  };
}

export const creationQualityPipeline = (now) => [
  {
    $group: {
      _id: choose(
        [
          [missing('$createdAt'), 'missing'],
          [{ $ne: [{ $type: '$createdAt' }, 'date'] }, 'malformed'],
          [{ $gt: ['$createdAt', now] }, 'future'],
        ],
        'dated',
      ),
      value: { $sum: 1 },
    },
  },
];

const committedCreation = {
  eventType: 'PATIENT_PROFILE_CREATED',
  resourceType: 'PATIENT_PROFILE',
  outcome: 'SUCCESS',
};

export function registrationCreationPipeline(period, granularity) {
  const validCreation = {
    ...committedCreation,
    $expr: {
      $and: [
        { $eq: [{ $type: '$occurredAt' }, 'date'] },
        { $eq: [{ $type: '$targetReference' }, 'objectId'] },
      ],
    },
  };
  return [
    {
      $match: {
        ...validCreation,
        occurredAt: { $gte: period.first, $lt: period.after },
      },
    },
    {
      $group: { _id: '$targetReference', occurredAt: { $min: '$occurredAt' } },
    },
    {
      // A repeated creation record cannot move an existing contributor to a later month.
      $lookup: {
        from: AuditLog.collection.name,
        localField: '_id',
        foreignField: 'targetReference',
        as: 'original',
        pipeline: [
          { $match: validCreation },
          { $sort: { occurredAt: 1 } },
          { $limit: 1 },
          { $project: { _id: 0, occurredAt: 1 } },
        ],
      },
    },
    {
      $match: {
        $expr: { $eq: ['$occurredAt', { $first: '$original.occurredAt' }] },
      },
    },
    {
      $group: {
        _id: {
          $dateToString: {
            date: {
              $dateTrunc: {
                date: '$occurredAt',
                unit: granularity,
                timezone,
                ...(granularity === 'week' && { startOfWeek: 'monday' }),
              },
            },
            timezone,
            format: '%Y-%m-%d',
          },
        },
        value: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ];
}

export function registrationResult(period, granularity, now, rows, env) {
  const buckets = reportingBuckets(
    period,
    granularity,
    env.REPORTING_MAX_DAILY_BUCKETS,
  );
  const currentMonth = manilaDate(now).slice(0, 7) + '-01';
  const stable =
    granularity === 'month' &&
    buckets?.length === 1 &&
    !buckets[0].partial &&
    period.endDate < currentMonth;
  const cells = stable
    ? sensitivePartition(
        [{ key: buckets[0].key, value: rows[0]?.value ?? 0 }],
        {
          fixedPartition: true,
          threshold: env.REPORTING_SMALL_CELL_THRESHOLD,
        },
      )
    : { availability: 'unavailable', total: null };
  return {
    reportId: registrationReport,
    definitionVersion: registrationReportVersion,
    cohort: historical,
    period,
    granularity,
    availability: cells.availability,
    result: cells.total,
    buckets:
      buckets?.map((item) => ({
        ...item,
        availability: cells.availability,
        value: cells.total,
      })) ?? [],
    dataQuality: {
      warnings: [
        'PATIENT_PROFILE_CREATION_DATE_ONLY',
        'HISTORICAL_COVERAGE_NOT_ESTABLISHED',
      ],
    },
    ...(stable ? {} : { reason: 'CANONICAL_CLOSED_MONTH_REQUIRED' }),
  };
}

export function withheldDemographic(reportId, referenceDate, plan, rows, env) {
  // Evaluate the fixed partition even though the live cohort cannot be published.
  // The public status and category shape are independent of the private evaluation.
  if (plan?.categories.length)
    evaluateDemographicPartition(
      plan.categories,
      rows,
      env.REPORTING_SMALL_CELL_THRESHOLD,
    );
  return {
    reportId,
    definitionVersion: 1,
    cohort: population,
    referenceDate,
    label: decisions[reportId],
    availability: 'unavailable',
    reason: plan ? 'LIVE_SENSITIVE_RELEASE_WITHHELD' : 'CATEGORY_LIMIT',
    denominator: { availability: 'unavailable', count: null },
    categories:
      plan?.categories.map(({ key, label, labelKey }) => ({
        key,
        ...(label && { label }),
        ...(labelKey && { labelKey }),
        availability: 'unavailable',
        count: null,
        percentage: null,
      })) ?? [],
  };
}
