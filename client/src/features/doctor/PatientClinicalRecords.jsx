import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import {
  formatCalendarDate,
  formatOperationalDate,
  operationalCalendarDate,
} from '../../utils/date-time.js';
import { patientAdminRead, patientAdminWrite } from '../auth/login-api.js';

const base = '/doctor/patients';
const sections = [
  'overview',
  'allergies',
  'conditions',
  'medications',
  'vitals',
  'history',
];
const kindSection = {
  ALLERGY: 'allergies',
  CONDITION: 'conditions',
  MEDICATION: 'medications',
  VITALS: 'vitals',
  ENCOUNTER: 'history',
};
const numbers = [
  'systolic',
  'diastolic',
  'temperature',
  'pulse',
  'respiration',
  'oxygenSaturation',
  'height',
  'weight',
];
const units = {
  systolic: 'mmHg',
  diastolic: 'mmHg',
  temperature: '°C',
  pulse: 'beats/min',
  respiration: 'breaths/min',
  oxygenSaturation: '%',
  height: 'cm',
  weight: 'kg',
};
const descriptors = {
  allergies: [
    ['assessment', ['DOCUMENTED', 'NO_KNOWN_ALLERGIES', 'UNKNOWN']],
    ['lifecycle', ['ACTIVE', 'INACTIVE', 'ENTERED_IN_ERROR']],
    ['substance', 'text'],
    ['reaction', 'text'],
    ['severity', ['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN']],
    ['clinicalDate', 'date'],
    ['notes', 'textarea'],
  ],
  conditions: [
    ['name', 'text'],
    ['status', ['CURRENT', 'HISTORICAL', 'UNCERTAIN']],
    ['clinicalDate', 'date'],
    ['notes', 'textarea'],
  ],
  medications: [
    ['name', 'text'],
    ['status', ['CURRENT', 'HISTORICAL', 'UNKNOWN']],
    ['dosage', 'text'],
    ['frequency', 'text'],
    ['route', 'text'],
    ['startDate', 'date'],
    ['endDate', 'date'],
    ['notes', 'textarea'],
  ],
  vitals: [
    ['measuredAt', 'datetime-local'],
    ['encounterId', 'text'],
    ...numbers.map((key) => [key, 'number']),
    ['notes', 'textarea'],
  ],
};
const sources = [
  'CLINICIAN',
  'PATIENT_REPORTED',
  'GUARDIAN_REPORTED',
  'PAPER_TRANSCRIPTION',
];
const urlFor = (row) => base + '/' + (row.patientId ?? row.id);
const accessLost = (error) => [401, 403, 404].includes(error?.status);
const fieldClass = 'mh-control mh-select';
const requiredFields = new Set([
  'assessment',
  'lifecycle',
  'name',
  'status',
  'measuredAt',
  'transcriptionStatus',
  'reason',
]);
const maxLengths = {
  name: 160,
  substance: 160,
  reaction: 500,
  originalAuthor: 160,
  paperReference: 100,
  notes: 3000,
  sourceNotes: 1500,
  reason: 500,
  encounterId: 24,
};
function useCopy() {
  const { t, i18n } = useTranslation();
  return {
    t,
    copy: (key, options) => t('doctorRecords.' + key, options),
    date: (value) =>
      value
        ? formatOperationalDate(new Date(value), i18n.resolvedLanguage)
        : t('doctorRecords.unknown'),
    day: (value) =>
      value
        ? formatCalendarDate(value, i18n.resolvedLanguage)
        : t('doctorRecords.unknown'),
  };
}
function message(error) {
  if (error?.status === 401) return 'signIn';
  if (error?.code === 'CARE_PILOT_UNAVAILABLE') return 'pilotUnavailable';
  if (accessLost(error)) return 'access';
  if (error?.code === 'ALLERGY_CONFLICT') return 'allergyConflict';
  if (error?.status === 409) return 'conflict';
  if (error?.status === 400) return 'invalid';
  if (error?.status === 429) return 'limited';
  return 'failed';
}
function useData(url, revision = 0, body = '') {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!url) return;
    let active = true;
    let requestVersion = 0;
    function load() {
      const version = ++requestVersion;
      const request = body
        ? patientAdminWrite(url, JSON.parse(body))
        : patientAdminRead(url);
      request.then(
        (data) => {
          if (active && version === requestVersion)
            setState({ url, body, revision, data });
        },
        (error) => {
          if (active && version === requestVersion)
            setState({ url, body, revision, error });
        },
      );
    }
    load();
    function focused() {
      if (document.visibilityState === 'visible') load();
    }
    const timer = setInterval(focused, 30000);
    window.addEventListener('focus', focused);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', focused);
    };
  }, [url, revision, body]);
  return state.url === url && state.body === body && state.revision === revision
    ? state
    : {};
}
function Result({ state, children }) {
  const { copy, t } = useCopy();
  if (state.error) return <p role="alert">{copy(message(state.error))}</p>;
  if (!state.data) return <p role="status">{t('ui.loading')}</p>;
  return children(state.data);
}
function age(birth) {
  if (!birth) return;
  const today = operationalCalendarDate();
  return (
    Number(today.slice(0, 4)) -
    Number(birth.slice(0, 4)) -
    Number(today.slice(5) < birth.slice(5))
  );
}
function Pager({ page, setPage, next }) {
  const { t } = useTranslation();
  if (page <= 1 && !next) return null;
  return (
    <nav className="mh-inline" aria-label={t('patientDirectory.pagination')}>
      <Button
        variant="secondary"
        disabled={page <= 1}
        onClick={() => setPage(page - 1)}
      >
        {t('patientDirectory.previous')}
      </Button>
      <span>{t('patientDirectory.page', { page })}</span>
      <Button
        variant="secondary"
        disabled={!next || page >= 1000}
        onClick={() => setPage(page + 1)}
      >
        {t('patientDirectory.next')}
      </Button>
    </nav>
  );
}
function Directory() {
  const { copy, t, date } = useCopy();
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [source, setSource] = useState('');
  const [size, setSize] = useState('10');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setTerm(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const entries = useData(
    base + '/search',
    revision,
    JSON.stringify({
      page,
      size,
      ...(term && { search: term }),
      ...(source && { source }),
    }),
  );
  const stats = useData(base + '/statistics', revision);
  return (
    <>
      <p>{copy('directoryHelp')}</p>
      <Button
        className="self-start"
        variant="secondary"
        onClick={() => refresh(revision + 1)}
      >
        {t('patientDirectory.refresh')}
      </Button>
      <Result state={stats}>
        {({ total, explicit }) => (
          <div className="grid grid-cols-2 gap-3">
            <SectionCard title={copy('total')}>
              <strong>{total}</strong>
            </SectionCard>
            <SectionCard title={copy('explicit')}>
              <strong>{explicit}</strong>
            </SectionCard>
          </div>
        )}
      </Result>
      <SectionCard title={t('patientDirectory.filters')}>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="mh-field">
            {t('patientDirectory.search')}
            <input
              className={fieldClass}
              maxLength={100}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="mh-field">
            {copy('source')}
            <select
              className={fieldClass}
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t('patientDirectory.all')}</option>
              {['EXPLICIT', 'WALK_IN', 'APPOINTMENT'].map((entry) => (
                <option key={entry} value={entry}>
                  {copy(entry)}
                </option>
              ))}
            </select>
          </label>
          <label className="mh-field">
            {t('patientDirectory.size')}
            <select
              className={fieldClass}
              value={size}
              onChange={(e) => {
                setSize(e.target.value);
                setPage(1);
              }}
            >
              {[10, 25, 50].map((entry) => (
                <option key={entry}>{entry}</option>
              ))}
            </select>
          </label>
        </div>
      </SectionCard>
      <Result state={entries}>
        {({ rows, total, size }) => (
          <SectionCard title={copy('matches', { count: total })}>
            {!rows.length && <p>{copy('emptyPatients')}</p>}
            <ul className="grid min-w-0 gap-3 md:grid-cols-2">
              {rows.map((row) => (
                <li
                  className="rounded-lg border border-border p-4 break-words"
                  key={row.id}
                >
                  <strong>{row.name}</strong>
                  <p>
                    {row.patientId ?? copy('unknown')} ·{' '}
                    {copy('years', {
                      count: age(row.dateOfBirth) ?? 0,
                      defaultValue: copy('unknown'),
                    })}{' '}
                    · {copy('active')}
                  </p>
                  <p>{row.sources.map((source) => copy(source)).join(' · ')}</p>
                  <p>
                    {copy('lastEncounter')} · {date(row.lastEncounter)}
                  </p>
                  <Link
                    className="underline text-dark-teal"
                    to={urlFor(row)}
                    aria-label={copy('view') + ' · ' + row.name}
                  >
                    {copy('view')}
                  </Link>
                </li>
              ))}
            </ul>
            <Pager page={page} setPage={setPage} next={page * size < total} />
          </SectionCard>
        )}
      </Result>
    </>
  );
}
function Facts({ data }) {
  const { copy, date, day } = useCopy();
  return (
    <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
      {Object.entries(data ?? {})
        .filter(([, value]) => value != null && value !== '')
        .flatMap(([key, value]) =>
          key === 'bloodPressure' ? Object.entries(value) : [[key, value]],
        )
        .map(([key, value]) => (
          <div className="min-w-0 break-words" key={key}>
            <dt className="font-semibold">{copy(key)}</dt>
            <dd className="whitespace-pre-wrap">
              {numbers.includes(key)
                ? value +
                  ' ' +
                  (key === 'pulse' || key === 'respiration'
                    ? copy(key + 'Unit')
                    : units[key])
                : ['measuredAt', 'encounteredAt', 'encodedAt'].includes(key)
                  ? date(value)
                  : [
                        'clinicalDate',
                        'startDate',
                        'endDate',
                        'originalDate',
                      ].includes(key)
                    ? day(value)
                    : [
                          'assessment',
                          'status',
                          'severity',
                          'lifecycle',
                          'encounterSource',
                          'transcriptionStatus',
                        ].includes(key) && /^[A-Z_]+$/.test(value)
                      ? copy(value)
                      : value}
            </dd>
          </div>
        ))}
    </dl>
  );
}
function RecordView({ record, onAmend, onVersions }) {
  const { copy, date } = useCopy();
  const data = record.data;
  const title =
    data.name ??
    data.substance ??
    (record.kind === 'ALLERGY'
      ? copy(data.assessment)
      : record.kind === 'VITALS'
        ? date(data.measuredAt)
        : date(data.encounteredAt));
  return (
    <SectionCard
      title={title}
      description={[
        copy(record.source),
        record.author,
        date(record.recordedAt),
        copy(record.status),
      ]
        .filter(Boolean)
        .join(' · ')}
    >
      {record.version > 0 && (
        <p>
          {copy('version', { version: record.version })} ·{' '}
          {date(record.correctedAt)}
        </p>
      )}
      <Facts data={data} />
      {record.paper && (
        <>
          <h3 className="font-bold">{copy('provenance')}</h3>
          <Facts data={record.paper} />
        </>
      )}
      {record.kind === 'ENCOUNTER' && (
        <Link className="underline" to={'/doctor/consultations/' + record.id}>
          {copy('view')}
        </Link>
      )}
      {(onVersions || onAmend) && (
        <div className="mh-inline">
          {onVersions && (
            <Button variant="secondary" onClick={() => onVersions(record)}>
              {copy('versions')}
            </Button>
          )}
          {onAmend && record.canAmend && (
            <Button variant="secondary" onClick={() => onAmend(record)}>
              {copy('amend')}
            </Button>
          )}
        </div>
      )}
    </SectionCard>
  );
}
const localTimestamp = (value) =>
  value
    ? new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 16)
    : '';
const maxToday = () => operationalCalendarDate();
function ClinicalField({ field, type, value }) {
  const { copy } = useCopy();
  const required = requiredFields.has(field);
  return (
    <label className="mh-field">
      {copy(field)}
      {units[field] &&
        ' (' +
          (field === 'pulse' || field === 'respiration'
            ? copy(field + 'Unit')
            : units[field]) +
          ')'}
      {Array.isArray(type) ? (
        <select
          name={field}
          className={fieldClass}
          defaultValue={value ?? ''}
          required={required}
        >
          <option value="">{copy('choose')}</option>
          {type.map((entry) => (
            <option key={entry} value={entry}>
              {copy(entry)}
            </option>
          ))}
        </select>
      ) : type === 'textarea' ? (
        <textarea
          name={field}
          className={fieldClass}
          rows={3}
          maxLength={maxLengths[field]}
          required={required}
          defaultValue={value ?? ''}
        />
      ) : (
        <input
          className={fieldClass}
          name={field}
          type={type}
          step={type === 'number' ? 'any' : undefined}
          max={type === 'date' ? maxToday() : undefined}
          defaultValue={
            type === 'datetime-local' ? localTimestamp(value) : (value ?? '')
          }
          maxLength={maxLengths[field] ?? 100}
          required={required}
        />
      )}
    </label>
  );
}
function ClinicalForm({
  section,
  entry,
  submit,
  completed,
  removeAccess,
  path,
}) {
  const { copy, t } = useCopy();
  const encounters = useData(
    section === 'vitals' && !entry
      ? path.replace(/\/vitals$/, '/history') + '?size=25'
      : null,
  );
  const [latest, setLatest] = useState();
  async function checkLatest() {
    try {
      setLatest(await patientAdminRead(path + '/' + entry.id + '/versions'));
    } catch (failure) {
      if (accessLost(failure)) removeAccess(failure);
      else setError(failure);
    }
  }
  const [source, setSource] = useState(entry?.source ?? 'CLINICIAN');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  const [entryKey, setEntryKey] = useState(() => crypto.randomUUID());
  const [assessment, setAssessment] = useState(entry?.data.assessment ?? '');
  useEffect(() => {
    if (!dirty) return;
    const handler = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const raw = Object.fromEntries(
      [...new FormData(event.currentTarget)].filter(
        ([, value]) => value !== '',
      ),
    );
    const data = Object.fromEntries(
      descriptors[section]
        .map(([field]) => field)
        .filter((field) => raw[field] !== undefined)
        .map((field) => [
          field,
          numbers.includes(field)
            ? Number(raw[field])
            : field === 'measuredAt'
              ? new Date(raw[field] + '+08:00').toISOString()
              : raw[field],
        ]),
    );
    if (
      section === 'vitals' &&
      (data.systolic !== undefined || data.diastolic !== undefined)
    ) {
      data.bloodPressure = {
        systolic: data.systolic,
        diastolic: data.diastolic,
      };
      delete data.systolic;
      delete data.diastolic;
    }
    const paper =
      source === 'PAPER_TRANSCRIPTION'
        ? {
            originalDate: raw.originalDate,
            originalAuthor: raw.originalAuthor,
            paperReference: raw.paperReference,
            transcriptionStatus: raw.transcriptionStatus,
            notes: raw.sourceNotes,
          }
        : undefined;
    setBusy(true);
    setError(undefined);
    try {
      await submit({
        source,
        data,
        paper,
        ...(entry
          ? { version: entry.version, reason: raw.reason }
          : { entryKey }),
      });
      setDirty(false);
      setEntryKey(crypto.randomUUID());
      completed();
    } catch (failure) {
      if (accessLost(failure)) removeAccess(failure);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="mh-stack" onSubmit={save} onChange={() => setDirty(true)}>
      <p>{copy('documentationOnly')}</p>
      <label className="mh-field">
        {copy('source')}
        <select
          className={fieldClass}
          name="source"
          value={source}
          onChange={(e) => setSource(e.target.value)}
        >
          {sources
            .filter(
              (item) =>
                entry?.source !== 'PAPER_TRANSCRIPTION' ||
                item === 'PAPER_TRANSCRIPTION',
            )
            .map((item) => (
              <option key={item} value={item}>
                {copy(item)}
              </option>
            ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {descriptors[section].map(([field, type]) => {
          if (field === 'assessment')
            return (
              <label className="mh-field" key={field}>
                {copy(field)}
                <select
                  name={field}
                  required
                  className={fieldClass}
                  value={assessment}
                  onChange={(e) => setAssessment(e.target.value)}
                >
                  <option value="">{copy('choose')}</option>
                  {type
                    .filter(
                      (key) =>
                        key !== 'NO_KNOWN_ALLERGIES' || source === 'CLINICIAN',
                    )
                    .map((key) => (
                      <option value={key} key={key}>
                        {copy(key)}
                      </option>
                    ))}
                </select>
              </label>
            );
          if (
            section === 'allergies' &&
            ['substance', 'reaction', 'severity'].includes(field) &&
            assessment !== 'DOCUMENTED'
          )
            return null;
          if (field === 'encounterId') {
            if (entry || !encounters.data?.records.length) return null;
            return (
              <label className="mh-field" key={field}>
                {copy(field)}
                <select name={field} className={fieldClass} defaultValue="">
                  <option value="">{copy('unknown')}</option>
                  {encounters.data.records.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.author ?? copy('unknown')} ·{' '}
                      {localTimestamp(row.data.encounteredAt).replace('T', ' ')}
                    </option>
                  ))}
                </select>
              </label>
            );
          }
          return (
            <ClinicalField
              key={field}
              field={field}
              type={type}
              value={
                entry?.data[field] ??
                entry?.data.bloodPressure?.[field] ??
                (field === 'lifecycle' ? 'ACTIVE' : undefined)
              }
            />
          );
        })}
      </div>
      {source === 'PAPER_TRANSCRIPTION' && (
        <fieldset className="mh-form-section">
          <legend>{copy('provenance')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ['originalDate', 'date'],
              ['originalAuthor', 'text'],
              ['paperReference', 'text'],
              ['transcriptionStatus', ['TRANSCRIBED', 'SOURCE_REVIEWED']],
              ['sourceNotes', 'textarea'],
            ].map(([field, type]) => (
              <ClinicalField
                key={field}
                field={field}
                type={type}
                value={
                  field === 'sourceNotes'
                    ? entry?.paper?.notes
                    : entry?.paper?.[field]
                }
              />
            ))}
          </div>
        </fieldset>
      )}
      {entry && <ClinicalField field="reason" type="textarea" />}
      {error && <p role="alert">{copy(message(error))}</p>}
      {entry && error?.status === 409 && (
        <Button variant="secondary" onClick={checkLatest}>
          {t('patientDirectory.checkLatest')}
        </Button>
      )}
      {latest && (
        <SectionCard
          title={copy('version', { version: latest.effectiveVersion })}
        >
          <Facts data={(latest.versions[0] ?? latest.original).data} />
        </SectionCard>
      )}

      <Button type="submit" disabled={busy}>
        {busy ? t('ui.loading') : copy('save')}
      </Button>
    </form>
  );
}
function Versions({ url, record }) {
  const [page, setPage] = useState(1);
  const { copy, date } = useCopy();
  const state = useData(
    record ? url + '/' + record.id + '/versions?page=' + page : null,
  );
  return (
    <Result state={state}>
      {({ original, versions, effectiveVersion, hasNext }) => (
        <>
          <p>{copy('version', { version: effectiveVersion })}</p>
          {[original, ...versions].map((row) => (
            <SectionCard
              key={row.version}
              title={
                row.version === 0
                  ? copy('original')
                  : copy('version', { version: row.version })
              }
              description={[row.author, copy(row.source), date(row.at)]
                .filter(Boolean)
                .join(' · ')}
            >
              <Facts data={row.data} />
              {row.reason && (
                <p className="break-words">
                  {copy('reason')} · {row.reason}
                </p>
              )}
            </SectionCard>
          ))}
          <Pager {...{ page, setPage }} next={hasNext} />
        </>
      )}
    </Result>
  );
}
function RecordPage({ patientId, section }) {
  const { copy, t, day } = useCopy();
  const [revision, refresh] = useState(0);
  const [page, setPage] = useState(1);
  const [dates, setDates] = useState({ from: '', to: '' });
  const [editor, setEditor] = useState();
  const [version, setVersion] = useState();
  const [denied, setDenied] = useState();
  const [notice, setNotice] = useState(false);
  const [dirty, setDirty] = useState(false);
  const patientUrl = base + '/' + encodeURIComponent(patientId);
  const state = useData(patientUrl, revision);
  const params = new URLSearchParams(
    Object.entries({ page, ...dates }).filter(([, value]) => value),
  );
  const path = patientUrl + '/' + section;
  const list = useData(
    state.data && section !== 'overview' ? path + '?' + params : null,
    revision,
  );
  const lost =
    denied ||
    (accessLost(state.error) && state.error) ||
    (accessLost(list.error) && list.error);
  if (lost) return <p role="alert">{copy(message(lost))}</p>;
  function close() {
    if (dirty && !window.confirm(copy('discard'))) return;
    setEditor(undefined);
    setDirty(false);
  }
  return (
    <Result state={state}>
      {({ patient, allergyStatus, records, canWrite }) => (
        <>
          <Link to={base} className="underline">
            {copy('back')}
          </Link>
          <SectionCard
            title={patient.name}
            description={[
              patient.patientId,
              patient.dateOfBirth && day(patient.dateOfBirth),
              patient.dateOfBirth &&
                copy('years', { count: age(patient.dateOfBirth) }),
              copy('active'),
            ]
              .filter(Boolean)
              .join(' · ')}
          >
            <p>{copy(canWrite ? 'writeAccess' : 'readAccess')}</p>
            <div className="mh-inline">
              {canWrite && (
                <Link
                  className="underline"
                  to={
                    '/doctor/consultations/new?patient=' +
                    encodeURIComponent(patient.patientId ?? patient.id)
                  }
                >
                  {t('consultations.new')}
                </Link>
              )}
              <Link
                className="underline"
                to={
                  '/doctor/consultations?patient=' +
                  encodeURIComponent(patient.patientId ?? patient.id)
                }
              >
                {t('consultations.consultationHistory')}
              </Link>
            </div>
          </SectionCard>
          <nav className="mh-inline" aria-label={copy('navigation')}>
            {sections.map((key) => (
              <Link
                key={key}
                className={
                  'rounded-md border px-3 py-2 ' +
                  (section === key
                    ? 'bg-light-teal text-dark-teal'
                    : 'bg-surface')
                }
                aria-current={section === key ? 'page' : undefined}
                onClick={(event) => {
                  if (dirty && !window.confirm(copy('discard')))
                    event.preventDefault();
                }}
                to={urlFor(patient) + (key === 'overview' ? '' : '/' + key)}
              >
                {copy(key)}
              </Link>
            ))}
          </nav>
          {notice && <p role="status">{copy('saved')}</p>}
          {section === 'overview' ? (
            <>
              <SectionCard
                title={copy('allergyStatus')}
                description={copy(allergyStatus)}
              />
              {sections.slice(1).map((key) => (
                <SectionCard key={key} title={copy(key)}>
                  {records
                    .filter((row) => kindSection[row.kind] === key)
                    .slice(0, key === 'vitals' ? 1 : 2)
                    .map((row) => (
                      <RecordView key={row.id} record={row} />
                    ))}
                  {!records.some((row) => kindSection[row.kind] === key) && (
                    <p>{copy('emptyRecords')}</p>
                  )}
                </SectionCard>
              ))}
            </>
          ) : (
            <>
              <div className="mh-inline">
                <Button
                  variant="secondary"
                  onClick={() => refresh(revision + 1)}
                >
                  {t('patientDirectory.refresh')}
                </Button>
                {canWrite && section !== 'history' && (
                  <Button
                    onClick={() => {
                      setNotice(false);
                      setEditor({});
                    }}
                  >
                    {copy('add')}
                  </Button>
                )}
              </div>
              {section === 'vitals' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {['from', 'to'].map((key) => (
                    <label className="mh-field" key={key}>
                      {t('patientDirectory.' + key)}
                      <input
                        type="date"
                        className={fieldClass}
                        value={dates[key]}
                        onChange={(event) => {
                          setDates({ ...dates, [key]: event.target.value });
                          setPage(1);
                        }}
                      />
                    </label>
                  ))}
                </div>
              )}
              <Result state={list}>
                {({ records, hasNext }) => (
                  <>
                    {!records.length && <p>{copy('emptyRecords')}</p>}
                    {records.map((record) => (
                      <RecordView
                        key={record.id}
                        record={record}
                        onVersions={setVersion}
                        onAmend={
                          canWrite && section !== 'history'
                            ? (entry) => {
                                setNotice(false);
                                setEditor({ entry });
                              }
                            : null
                        }
                      />
                    ))}
                    <Pager {...{ page, setPage }} next={hasNext} />
                  </>
                )}
              </Result>
              <Dialog
                title={copy(editor?.entry ? 'amend' : 'add')}
                open={Boolean(editor) && canWrite}
                onOpenChange={(open) => {
                  if (!open) close();
                }}
              >
                {editor && canWrite && (
                  <div onChange={() => setDirty(true)}>
                    <ClinicalForm
                      section={section}
                      path={path}
                      entry={editor.entry}
                      removeAccess={setDenied}
                      submit={(body) =>
                        patientAdminWrite(
                          editor.entry
                            ? path + '/' + editor.entry.id + '/amend'
                            : path,
                          body,
                        )
                      }
                      completed={() => {
                        setEditor(undefined);
                        setDirty(false);
                        setNotice(true);
                        refresh(revision + 1);
                      }}
                    />
                  </div>
                )}
              </Dialog>
              <Dialog
                title={copy('versions')}
                open={Boolean(version)}
                onOpenChange={(open) => {
                  if (!open) setVersion(undefined);
                }}
              >
                {version && (
                  <Versions key={version.id} url={path} record={version} />
                )}
              </Dialog>
            </>
          )}
        </>
      )}
    </Result>
  );
}
export function PatientClinicalRecords({ view }) {
  const { copy } = useCopy();
  if (view === 'patients') return <Directory />;
  const [, patientId, section = 'overview', extra] = view.split('/');
  if (
    !/^(MH-[0-9]{6,}|[0-9a-f]{24})$/i.test(patientId) ||
    !sections.includes(section) ||
    extra !== undefined
  )
    return <p role="alert">{copy('access')}</p>;
  return <RecordPage key={view} {...{ patientId, section }} />;
}
