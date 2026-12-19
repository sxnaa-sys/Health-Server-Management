import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import {
  formatCalendarDate,
  formatOperationalDate,
} from '../../utils/date-time.js';
import { patientAdminRead, patientAdminWrite } from '../auth/login-api.js';

const base = '/doctor/consultations';
const fields = [
  'concern',
  'history',
  'observations',
  'assessment',
  'followUp',
  'referrals',
  'notes',
];
const paperFields = [
  'originalDate',
  'originalAuthor',
  'paperReference',
  'transcriptionStatus',
  'sourceNotes',
];
const measures = {
  systolic: 'mmHg',
  diastolic: 'mmHg',
  temperature: '°C',
  pulse: 'beats/min',
  respiration: 'breaths/min',
  oxygenSaturation: '%',
  height: 'cm',
  weight: 'kg',
};
const inputClass = 'mh-control mh-select';
const rowUrl = (row) => base + '/' + row.id;
const patientPath = (patient) =>
  '/doctor/patients/' + (patient.patientId ?? patient.id);
const denied = (error) => [401, 403, 404].includes(error?.status);
const failKey = (error) =>
  error?.status === 409
    ? 'conflict'
    : error?.status === 400
      ? 'invalid'
      : denied(error)
        ? 'access'
        : 'failed';
const manilaLocal = (value) =>
  value
    ? new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 16)
    : '';
const toInstant = (value) =>
  value ? new Date(value + '+08:00').toISOString() : undefined;
function useCopy() {
  const { t, i18n } = useTranslation();
  return {
    t,
    copy: (key, options) => t('consultations.' + key, options),
    date: (value) =>
      value
        ? formatOperationalDate(new Date(value), i18n.resolvedLanguage)
        : t('consultations.unknown'),
    day: (value) =>
      value
        ? formatCalendarDate(value, i18n.resolvedLanguage)
        : t('consultations.unknown'),
  };
}
function useData(path, revision = 0, body = '') {
  const [state, setState] = useState();
  useEffect(() => {
    if (!path) return;
    let active = true,
      sequence = 0;
    const load = () => {
      const id = ++sequence;
      const request = body
        ? patientAdminWrite(path, JSON.parse(body))
        : patientAdminRead(path);
      request.then(
        (data) => {
          if (active && sequence === id)
            setState({ path, revision, body, data });
        },
        (error) => {
          if (active && sequence === id)
            setState({ path, revision, body, error });
        },
      );
    };
    load();
    const poll = () => {
      if (document.visibilityState === 'visible') load();
    };
    const timer = setInterval(poll, 30000);
    window.addEventListener('focus', poll);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', poll);
    };
  }, [path, revision, body]);
  return path &&
    state?.path === path &&
    state?.revision === revision &&
    state?.body === body
    ? state
    : {};
}
function useDebounce(value) {
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(value.trim()), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return search;
}
function useUnsaved(dirty) {
  const { copy } = useCopy();
  const message = copy('discard');
  useEffect(() => {
    if (!dirty) return;
    const unload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const click = (event) => {
      if (!event.target.closest?.('a[href], [role=menuitem]')) return;
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [dirty, message]);
}
function Result({ state, children }) {
  const { copy, t } = useCopy();
  if (state.error) return <p role="alert">{copy(failKey(state.error))}</p>;
  if (!state.data) return <p role="status">{t('ui.loading')}</p>;
  return children(state.data);
}
function Pager({ page, setPage, next }) {
  const { t } = useCopy();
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
function Field({
  name,
  type = 'text',
  options,
  value,
  onChange,
  required,
  maxLength,
}) {
  const { copy } = useCopy();
  const props = {
    name,
    value,
    onChange,
    required,
    className: inputClass,
    maxLength,
  };
  return (
    <label className="mh-field">
      {copy(name)}
      {options ? (
        <select {...props}>
          {options.map((key) => (
            <option value={key} key={key}>
              {copy(key)}
            </option>
          ))}
        </select>
      ) : type === 'textarea' ? (
        <textarea rows={3} {...props} />
      ) : (
        <input {...props} type={type} />
      )}
    </label>
  );
}
export function ConsultationMetrics() {
  const { copy } = useCopy();
  const state = useData(base + '/statistics');
  return (
    <Result state={state}>
      {(values) => (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {['drafts', 'today', 'month', 'historical'].map((key) => (
            <SectionCard key={key} title={copy(key)}>
              <strong>{values[key]}</strong>
            </SectionCard>
          ))}
        </div>
      )}
    </Result>
  );
}
function Directory() {
  const { copy, date } = useCopy();
  const [params] = useSearchParams();
  const patient = params.get('patient') ?? '';
  const [filters, setFilters] = useState({
    search: '',
    view: 'ALL',
    from: '',
    to: '',
  });
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const search = useDebounce(filters.search);
  const options = Object.fromEntries(
    Object.entries({ ...filters, search, page, patient }).filter(
      ([, value]) => value,
    ),
  );
  const state = useData(base + '/search', revision, JSON.stringify(options));
  function update(key, value) {
    setFilters((old) => ({ ...old, [key]: value }));
    setPage(1);
  }
  return (
    <>
      <p>{copy('intro')}</p>
      <div className="mh-inline">
        <Link
          className="underline"
          to={
            base +
            '/new' +
            (patient ? '?patient=' + encodeURIComponent(patient) : '')
          }
        >
          {copy('new')}
        </Link>
        <Button variant="secondary" onClick={() => refresh(revision + 1)}>
          {copy('refresh')}
        </Button>
      </div>
      <ConsultationMetrics />
      <SectionCard title={copy('filters')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            name="search"
            maxLength={100}
            value={filters.search}
            onChange={(e) => update('search', e.target.value)}
          />
          <Field
            name="view"
            options={['ALL', 'DRAFT', 'FINALIZED', 'HISTORICAL', 'ABANDONED']}
            value={filters.view}
            onChange={(e) => update('view', e.target.value)}
          />
          {['from', 'to'].map((key) => (
            <Field
              key={key}
              name={key}
              type="date"
              value={filters[key]}
              onChange={(e) => update(key, e.target.value)}
            />
          ))}
        </div>
      </SectionCard>
      <Result state={state}>
        {({ rows, total, size }) => (
          <SectionCard title={copy('results', { count: total })}>
            {!rows.length && <p>{copy('empty')}</p>}
            <ul className="grid gap-3 md:grid-cols-2">
              {rows.map((row) => (
                <li
                  className="rounded-lg border border-border p-4 break-words"
                  key={row.id}
                >
                  <strong>
                    {row.patient.name} · {row.patient.patientId}
                  </strong>
                  <p>
                    {copy('reference')} · {row.id}
                  </p>
                  <p>
                    {copy(row.status)} · {copy(row.source)} ·{' '}
                    {date(row.encounteredAt)}
                  </p>
                  <p>
                    {row.doctor}
                    {row.revision > 0 &&
                      ' · ' + copy('version', { version: row.revision })}
                  </p>
                  <Link
                    className="underline text-dark-teal"
                    to={rowUrl(row) + (row.status === 'DRAFT' ? '/edit' : '')}
                  >
                    {copy(row.status === 'DRAFT' ? 'resume' : 'details')}
                  </Link>
                </li>
              ))}
            </ul>
            <Pager {...{ page, setPage }} next={page * size < total} />
          </SectionCard>
        )}
      </Result>
    </>
  );
}
function NewConsultation() {
  const [params] = useSearchParams();
  const initial = params.get('patient') ?? '';
  const [input, setInput] = useState(initial);
  const [patient, setPatient] = useState();
  const [source, setSource] = useState('WALK_IN');
  const [entryKey, setEntryKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  const { copy } = useCopy();
  const navigate = useNavigate();
  const search = useDebounce(input);
  const patients = useData(
    '/doctor/patients/search',
    0,
    JSON.stringify(search ? { search } : {}),
  );
  const selected =
    patient ??
    patients.data?.rows.find(
      (row) => row.patientId === initial || row.id === initial,
    );
  async function begin(event) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await patientAdminWrite(base, {
        patient: selected.patientId ?? selected.id,
        source,
        entryKey,
      });
      navigate(base + '/' + result.id + '/edit');
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <SectionCard title={copy('selectPatient')}>
      <Link className="underline" to={base}>
        {copy('back')}
      </Link>
      <form className="mh-stack" onSubmit={begin}>
        <Field
          name="search"
          maxLength={100}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setPatient(undefined);
            setEntryKey(crypto.randomUUID());
          }}
        />
        <Result state={patients}>
          {({ rows }) => (
            <fieldset className="mh-form-section">
              <legend>{copy('selectPatient')}</legend>
              {!rows.length && <p>{copy('noPatients')}</p>}
              {rows.map((row) => (
                <label className="flex gap-2 py-1" key={row.id}>
                  <input
                    type="radio"
                    name="patient"
                    checked={selected?.id === row.id}
                    onChange={() => {
                      setPatient(row);
                      setEntryKey(crypto.randomUUID());
                    }}
                  />
                  <span>
                    {row.name} · {row.patientId}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
        </Result>
        <Field
          name="source"
          options={['WALK_IN', 'HISTORICAL_PAPER']}
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setEntryKey(crypto.randomUUID());
          }}
        />
        {error && <p role="alert">{copy(failKey(error))}</p>}
        <Button type="submit" disabled={busy || !selected}>
          {copy(busy ? 'saving' : 'create')}
        </Button>
      </form>
    </SectionCard>
  );
}
function PatientHeader({ row }) {
  const { copy, day } = useCopy();
  return (
    <SectionCard
      title={row.patient.name}
      description={[
        row.patient.patientId,
        row.patient.dateOfBirth && day(row.patient.dateOfBirth),
        copy(row.status),
        row.canWrite ? copy('writeScope') : copy('readScope'),
      ]
        .filter(Boolean)
        .join(' · ')}
    >
      <p>
        {copy('doctor')} · {row.doctor ?? copy('unknown')}
      </p>
      <Link className="underline" to={patientPath(row.patient)}>
        {copy('medicalHistory')}
      </Link>
    </SectionCard>
  );
}
function VitalValues({ sets }) {
  const { date, t, copy } = useCopy();
  return (
    <ul className="mh-stack">
      {sets.map(({ id, version, data, source }) => (
        <li
          key={id + ':' + version}
          className="rounded-md border border-border p-3"
        >
          <strong>
            {date(data.measuredAt)} · {copy('version', { version })}
          </strong>
          {source && <p>{t('doctorRecords.' + source)}</p>}
          <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {Object.entries({ ...data, ...data.bloodPressure })
              .filter(([field]) => field in measures)
              .map(([field, value]) => (
                <div key={field}>
                  <dt>{t('doctorRecords.' + field)}</dt>
                  <dd>
                    {value}{' '}
                    {['pulse', 'respiration'].includes(field)
                      ? t('doctorRecords.' + field + 'Unit')
                      : measures[field]}
                  </dd>
                </div>
              ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}
function Documentation({ clinical, vitals }) {
  const { copy, date, day } = useCopy();
  return (
    <div className="mh-stack">
      <section>
        <h3 className="font-semibold">{copy('encounteredAt')}</h3>
        <p>
          {date(clinical.encounteredAt)} · {copy(clinical.encounterSource)}
        </p>
      </section>
      {[
        'concern',
        'history',
        'observations',
        'assessment',
        'followUp',
        'referrals',
        'notes',
      ]
        .filter((field) => clinical[field])
        .map((field) => (
          <section key={field}>
            <h3 className="font-semibold">{copy(field)}</h3>
            <p className="whitespace-pre-wrap break-words">{clinical[field]}</p>
          </section>
        ))}
      {clinical.followUpDate && (
        <p>
          {copy('followUpDate')} · {day(clinical.followUpDate)}
        </p>
      )}
      {clinical.paper && (
        <section>
          <h3 className="font-semibold">{copy('paper')}</h3>
          {[
            'originalDate',
            'originalAuthor',
            'paperReference',
            'transcriptionStatus',
            'notes',
            'encodedAt',
          ]
            .filter((key) => clinical.paper[key])
            .map((key) => (
              <p className="break-words" key={key}>
                {copy(key === 'notes' ? 'sourceNotes' : key)} ·{' '}
                {key === 'originalDate'
                  ? day(clinical.paper[key])
                  : key === 'encodedAt'
                    ? date(clinical.paper[key])
                    : key === 'transcriptionStatus'
                      ? copy(clinical.paper[key])
                      : clinical.paper[key]}
              </p>
            ))}
        </section>
      )}
      <section>
        <h3 className="font-semibold">{copy('vitals')}</h3>
        {vitals.length ? (
          <VitalValues sets={vitals} />
        ) : (
          <p>{copy('noVitals')}</p>
        )}
      </section>
    </div>
  );
}
function initialForm(row) {
  const { clinical } = row;
  return {
    ...Object.fromEntries(
      [...fields, 'followUpDate'].map((field) => [
        field,
        clinical[field] ?? '',
      ]),
    ),
    encounteredAt: manilaLocal(clinical.encounteredAt),
    ...Object.fromEntries(
      paperFields.map((field) => [
        field,
        clinical.paper?.[field === 'sourceNotes' ? 'notes' : field] ??
          (field === 'transcriptionStatus' ? 'TRANSCRIBED' : ''),
      ]),
    ),
  };
}
function payload(form, refs, historical, linked) {
  const inputs = Object.fromEntries(
    [...fields, 'followUpDate']
      .filter((key) => form[key]?.trim())
      .map((key) => [key, form[key].trim()]),
  );
  return {
    ...inputs,
    ...(!linked && { encounteredAt: toInstant(form.encounteredAt) }),
    vitalRefs: refs.map(({ id, version }) => ({ recordId: id, version })),
    ...(historical && {
      paper: Object.fromEntries(
        paperFields
          .filter((key) => form[key]?.trim())
          .map((key) => [
            key === 'sourceNotes' ? 'notes' : key,
            form[key].trim(),
          ]),
      ),
    }),
  };
}
function VitalPicker({ url, selected, onChange, onLoss }) {
  const { copy, date, t } = useCopy();
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState();
  const [busy, setBusy] = useState(false);
  const [entryKey, setEntryKey] = useState(() => crypto.randomUUID());
  const state = useData(url + '/vitals?page=' + page, revision);
  async function add(event) {
    event.preventDefault();
    if (busy) return;
    const items = Object.fromEntries(
      [...new FormData(event.currentTarget)].filter(
        ([, value]) => value !== '',
      ),
    );
    const data = { measuredAt: toInstant(items.measurement) };
    for (const key of Object.keys(measures))
      if (items[key] !== undefined) data[key] = Number(items[key]);
    if (data.systolic !== undefined || data.diastolic !== undefined) {
      data.bloodPressure = {
        systolic: data.systolic,
        diastolic: data.diastolic,
      };
      delete data.systolic;
      delete data.diastolic;
    }
    setBusy(true);
    setError(undefined);
    try {
      const row = await patientAdminWrite(url + '/vitals', {
        source: 'CLINICIAN',
        entryKey,
        data,
      });
      onChange([
        ...selected,
        { id: row.id, version: row.version, data, source: 'CLINICIAN' },
      ]);
      setEntryKey(crypto.randomUUID());
      setAdding(false);
      refresh(revision + 1);
    } catch (failure) {
      if (denied(failure)) onLoss(failure);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <SectionCard title={copy('vitals')}>
      <VitalValues sets={selected} />
      <Result state={state}>
        {({ records, hasNext }) => (
          <>
            {!records.length && <p>{copy('noVitals')}</p>}
            {records
              .filter((row) => row.status === 'FINALIZED')
              .map((row) => {
                const chosen = selected.some(({ id }) => id === row.id);
                return (
                  <label className="flex gap-2 py-2" key={row.id}>
                    <input
                      type="checkbox"
                      checked={chosen}
                      disabled={!chosen && selected.length >= 8}
                      onChange={() =>
                        onChange(
                          chosen
                            ? selected.filter(({ id }) => id !== row.id)
                            : [...selected, row],
                        )
                      }
                    />
                    <span>
                      {date(row.data.measuredAt)} ·{' '}
                      {copy('version', { version: row.version })} · {row.author}
                    </span>
                  </label>
                );
              })}
            <Pager {...{ page, setPage }} next={hasNext} />
          </>
        )}
      </Result>
      <Dialog
        title={copy('recordVitals')}
        open={adding}
        onOpenChange={(open) => {
          if (!busy) {
            setAdding(open);
            setError(undefined);
          }
        }}
        trigger={
          <Button variant="secondary" disabled={selected.length >= 8}>
            {copy('recordVitals')}
          </Button>
        }
      >
        <form className="mh-stack" onSubmit={add}>
          <label className="mh-field">
            {t('doctorRecords.measuredAt')}
            <input
              required
              type="datetime-local"
              name="measurement"
              className={inputClass}
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(measures).map(([key, unit]) => (
              <label className="mh-field" key={key}>
                {t('doctorRecords.' + key)} ({unit})
                <input
                  type="number"
                  step="any"
                  name={key}
                  className={inputClass}
                />
              </label>
            ))}
          </div>
          {error && <p role="alert">{copy(failKey(error))}</p>}
          <Button type="submit" disabled={busy}>
            {copy(busy ? 'saving' : 'recordVitals')}
          </Button>
        </form>
      </Dialog>
    </SectionCard>
  );
}
function HistoryReference({ patient }) {
  const [open, setOpen] = useState(false);
  const { copy, t, date } = useCopy();
  const state = useData(open ? patientPath(patient) : null);
  return (
    <SectionCard title={copy('medicalHistory')}>
      <Button
        variant="secondary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {copy(open ? 'hideHistory' : 'showHistory')}
      </Button>
      {open && (
        <Result state={state}>
          {({ allergyStatus, records }) => (
            <>
              <p>
                {t('doctorRecords.allergyStatus')} ·{' '}
                {t('doctorRecords.' + allergyStatus)}
              </p>
              <ul className="mh-stack">
                {records
                  .filter(({ kind }) => kind !== 'VITALS')
                  .map(({ id, kind, source, recordedAt, data }) => (
                    <li key={id} className="break-words">
                      <strong>
                        {data.name ??
                          data.substance ??
                          (kind === 'ENCOUNTER'
                            ? t('doctorRecords.history')
                            : t('doctorRecords.' + data.assessment))}
                      </strong>
                      <p>
                        {t('doctorRecords.' + source)} · {date(recordedAt)}
                      </p>
                      {kind === 'ENCOUNTER' && (
                        <Link className="underline" to={base + '/' + id}>
                          {copy('details')}
                        </Link>
                      )}
                    </li>
                  ))}
              </ul>
            </>
          )}
        </Result>
      )}
    </SectionCard>
  );
}
function Editor({ row, onLoss, amend = false }) {
  const { copy, date } = useCopy();
  const navigate = useNavigate();
  const historical = row.clinical.encounterSource === 'HISTORICAL_PAPER';
  const linked = row.clinical.encounterSource === 'APPOINTMENT';
  const [form, setForm] = useState(() => initialForm(row));
  const [references, setReferences] = useState(row.vitals);
  const [version, setVersion] = useState(amend ? row.revision : row.version);
  const [reason, setReason] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  const [notice, setNotice] = useState('');
  const [review, setReview] = useState(false);
  const [latest, setLatest] = useState();
  useUnsaved(dirty);
  const values = () => payload(form, references, historical, linked);
  async function save(next) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setNotice('');
    try {
      const result = await patientAdminWrite(
        rowUrl(row) + (amend ? '/amendments' : '/draft'),
        {
          version,
          clinical: values(),
          ...(amend && { confirmed: true, reason }),
        },
        amend ? 'POST' : 'PATCH',
      );
      setVersion(result.version);
      setDirty(false);
      if (amend) navigate(rowUrl(row));
      else if (next) navigate(rowUrl(row) + '/review');
      else setNotice('saved');
    } catch (failure) {
      if (denied(failure)) onLoss(failure);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function showLatest() {
    try {
      setLatest(await patientAdminRead(rowUrl(row)));
    } catch (failure) {
      if (denied(failure)) onLoss(failure);
      else setError(failure);
    }
  }
  const value = (key) => ({
    value: form[key],
    onChange: (event) => {
      setForm({ ...form, [key]: event.target.value });
      setDirty(true);
    },
  });
  return (
    <>
      <Link className="underline" to={rowUrl(row)}>
        {copy('back')}
      </Link>
      <PatientHeader row={row} />
      <SectionCard
        title={copy(amend ? 'amend' : 'editor')}
        description={copy('editorHelp')}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            name="encounteredAt"
            disabled={linked}
            type="datetime-local"
            {...value('encounteredAt')}
          />
          <Field name="followUpDate" type="date" {...value('followUpDate')} />
          {fields.map((key) => (
            <Field
              key={key}
              name={key}
              type="textarea"
              maxLength={key === 'notes' ? 5000 : 3000}
              {...value(key)}
            />
          ))}
        </div>
      </SectionCard>
      {historical && (
        <SectionCard title={copy('paper')} description={copy('paperHelp')}>
          <div className="grid gap-3 sm:grid-cols-2">
            {paperFields.map((key) => (
              <Field
                key={key}
                name={key}
                type={
                  key === 'originalDate'
                    ? 'date'
                    : key === 'sourceNotes'
                      ? 'textarea'
                      : 'text'
                }
                maxLength={
                  {
                    originalAuthor: 160,
                    paperReference: 100,
                    sourceNotes: 1500,
                  }[key]
                }
                options={
                  key === 'transcriptionStatus'
                    ? ['TRANSCRIBED', 'SOURCE_REVIEWED']
                    : undefined
                }
                {...value(key)}
              />
            ))}
          </div>
        </SectionCard>
      )}
      <HistoryReference patient={row.patient} />
      <VitalPicker
        url={patientPath(row.patient)}
        selected={references}
        onChange={(items) => {
          setReferences(items);
          setDirty(true);
        }}
        onLoss={onLoss}
      />
      {amend && (
        <Field
          name="reason"
          type="textarea"
          maxLength={500}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setDirty(true);
          }}
        />
      )}
      {error && <p role="alert">{copy(failKey(error))}</p>}
      {error?.status === 409 && (
        <Button variant="secondary" onClick={showLatest}>
          {copy('checkLatest')}
        </Button>
      )}
      {latest && (
        <SectionCard
          title={copy('latest')}
          description={date(latest.finalizedAt)}
        >
          <Documentation clinical={latest.clinical} vitals={latest.vitals} />
        </SectionCard>
      )}
      {notice && <p role="status">{copy(notice)}</p>}
      <div className="mh-inline">
        {!amend && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void save(false)}
          >
            {copy(busy ? 'saving' : 'saveDraft')}
          </Button>
        )}
        <Button
          disabled={busy || (amend && !reason.trim())}
          onClick={() => (amend ? setReview(true) : void save(true))}
        >
          {copy(amend ? 'reviewAmendment' : 'review')}
        </Button>
      </div>
      <Dialog
        title={copy('reviewAmendment')}
        open={review}
        onOpenChange={(open) => {
          if (!busy) setReview(open);
        }}
      >
        <div className="mh-stack">
          <SectionCard title={copy('original')}>
            <Documentation clinical={row.clinical} vitals={row.vitals} />
          </SectionCard>
          <SectionCard title={copy('proposed')}>
            <Documentation
              clinical={{
                ...values(),
                encounterSource: row.clinical.encounterSource,
              }}
              vitals={references}
            />
          </SectionCard>
          <p>
            {copy('changed')} ·{' '}
            {[...fields, 'encounteredAt', 'followUpDate', ...paperFields]
              .filter((key) => form[key] !== initialForm(row)[key])
              .map((key) => copy(key))
              .join(', ')}
          </p>
          <p className="break-words">
            {copy('reason')} · {reason}
          </p>
          <p>
            {copy('doctor')} · {row.doctor} · {date(new Date())}
          </p>
          {error && <p role="alert">{copy(failKey(error))}</p>}
          <Button disabled={busy} onClick={() => void save(false)}>
            {copy(busy ? 'saving' : 'confirmAmendment')}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
function Review({ row, onLoss }) {
  const { copy } = useCopy();
  const navigate = useNavigate();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  async function finalize(event) {
    event.preventDefault();
    if (!confirmed || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await patientAdminWrite(rowUrl(row) + '/finalize', {
        version: row.version,
        confirmed: true,
      });
      navigate(rowUrl(row), { replace: true });
    } catch (failure) {
      if (denied(failure)) onLoss(failure);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PatientHeader row={row} />
      <SectionCard title={copy('review')}>
        <Documentation clinical={row.clinical} vitals={row.vitals} />
      </SectionCard>
      <form className="mh-stack" onSubmit={finalize}>
        <label>
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />{' '}
          {copy('confirmation')}
        </label>
        {error && <p role="alert">{copy(failKey(error))}</p>}
        <div className="mh-inline">
          <Link className="underline" to={rowUrl(row) + '/edit'}>
            {copy('edit')}
          </Link>
          <Button type="submit" disabled={!confirmed || busy}>
            {copy(busy ? 'saving' : 'finalize')}
          </Button>
        </div>
      </form>
    </>
  );
}
function Versions({ row }) {
  const [page, setPage] = useState(1);
  const { copy, date } = useCopy();
  const state = useData(rowUrl(row) + '/amendments?page=' + page);
  return (
    <Result state={state}>
      {({ original, versions, effective, hasNext }) => (
        <>
          <p>
            {copy('effective')} · {copy('version', { version: effective })}
          </p>
          {[original, ...versions].map((item) => (
            <SectionCard
              key={item.version}
              title={
                item.version === 0
                  ? copy('original')
                  : copy('version', { version: item.version })
              }
              description={[item.doctor, date(item.at)]
                .filter(Boolean)
                .join(' · ')}
            >
              {item.reason && (
                <p className="break-words">
                  {copy('reason')} · {item.reason}
                </p>
              )}
              <Documentation clinical={item.clinical} vitals={item.vitals} />
            </SectionCard>
          ))}
          <Pager {...{ page, setPage }} next={hasNext} />
        </>
      )}
    </Result>
  );
}
function SummaryForm({ row, current, onLoss, reload }) {
  const { copy } = useCopy();
  const [source] = useState({
    sourceVersion: row.revision,
    version: current?.version,
  });
  const [form, setForm] = useState({
    title: current?.title ?? '',
    summary: current?.summary ?? '',
    followUp: current?.followUp ?? '',
    followUpDate: current?.followUpDate ?? '',
    audience: current?.audience ?? 'PATIENT',
  });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  useUnsaved(dirty);
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await patientAdminWrite(rowUrl(row) + '/summaries', {
        ...source,
        title: form.title || undefined,
        summary: form.summary,
        followUp: form.followUp || undefined,
        followUpDate: form.followUpDate || undefined,
        audience: form.audience,
      });
      setDirty(false);
      reload();
    } catch (failure) {
      if (denied(failure)) onLoss(failure);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="mh-stack" onSubmit={save}>
      <p>{copy('summaryHelp')}</p>
      {['title', 'summary', 'followUp', 'followUpDate'].map((key) => (
        <Field
          key={key}
          name={key}
          type={key === 'followUpDate' ? 'date' : 'textarea'}
          required={key === 'summary'}
          maxLength={key === 'summary' ? 5000 : key === 'followUp' ? 2000 : 160}
          value={form[key]}
          onChange={(event) => {
            setForm({ ...form, [key]: event.target.value });
            setDirty(true);
          }}
        />
      ))}
      <Field
        name="audience"
        options={['PATIENT', 'PATIENT_AND_GUARDIAN']}
        value={form.audience}
        onChange={(event) => {
          setForm({ ...form, audience: event.target.value });
          setDirty(true);
        }}
      />
      {error && <p role="alert">{copy(failKey(error))}</p>}
      <Button type="submit" disabled={busy}>
        {copy(busy ? 'saving' : 'saveSummary')}
      </Button>
    </form>
  );
}
function Summaries({ row, onLoss }) {
  const { copy } = useCopy();
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const state = useData(rowUrl(row) + '/summaries?page=' + page, revision);
  return (
    <SectionCard title={copy('summaryDraft')}>
      {revision > 0 && <p role="status">{copy('saved')}</p>}
      <Result state={state}>
        {({ drafts, releases = [], hasNext, canRelease }) => (
          <>
            {drafts.map((draft) => (
              <section
                className="rounded border border-border p-3"
                key={draft.sourceVersion}
              >
                <h3 className="font-bold">
                  {copy('version', { version: draft.sourceVersion })}
                  {draft.stale && ' · ' + copy('stale')}
                </h3>
                <p className="whitespace-pre-wrap break-words">
                  {draft.summary}
                </p>
                {draft.followUp && (
                  <p className="whitespace-pre-wrap break-words">
                    {draft.followUp}
                  </p>
                )}
                {canRelease && !draft.stale && (
                  <ReleaseSummary
                    row={row}
                    draft={draft}
                    onLoss={onLoss}
                    reload={() => refresh(revision + 1)}
                  />
                )}
              </section>
            ))}
            {releases.length > 0 && (
              <section className="mh-stack">
                <h3 className="font-bold">{copy('releaseHistory')}</h3>
                {releases.map((release) => (
                  <section
                    className="rounded border border-border p-3"
                    key={release.id}
                  >
                    <p>{copy(release.status)}</p>
                    <p>{copy('version', { version: release.sourceVersion })}</p>
                    <p className="whitespace-pre-wrap break-words">
                      {release.summary}
                    </p>
                    {release.status === 'RELEASED' && canRelease && (
                      <WithdrawSummary
                        row={row}
                        release={release}
                        onLoss={onLoss}
                        reload={() => refresh(revision + 1)}
                      />
                    )}
                  </section>
                ))}
              </section>
            )}
            <Pager {...{ page, setPage }} next={hasNext} />
            {page === 1 && row.canWrite && (
              <SummaryForm
                row={row}
                current={drafts.find((draft) => !draft.stale)}
                onLoss={onLoss}
                reload={() => refresh(revision + 1)}
              />
            )}
          </>
        )}
      </Result>
    </SectionCard>
  );
}
function ReleaseSummary({ row, draft, onLoss, reload }) {
  const { copy } = useCopy();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  async function release() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await patientAdminWrite(rowUrl(row) + '/summaries/release', {
        summaryId: draft.id,
        version: draft.version,
        confirmed: true,
      });
      setOpen(false);
      reload();
    } catch (failure) {
      if (denied(failure)) onLoss(failure);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={copy('releaseSummary')}
      description={copy('releaseSummaryHelp')}
      open={open}
      onOpenChange={(next) => !busy && setOpen(next)}
      trigger={<Button variant="secondary">{copy('releaseSummary')}</Button>}
    >
      <div className="mh-stack">
        <p className="whitespace-pre-wrap break-words">{draft.summary}</p>
        <p>
          {copy('audience')} · {copy(draft.audience)}
        </p>
        {error && <p role="alert">{copy(failKey(error))}</p>}
        <Button disabled={busy} onClick={release}>
          {copy(busy ? 'saving' : 'confirmRelease')}
        </Button>
      </div>
    </Dialog>
  );
}
function WithdrawSummary({ row, release, onLoss, reload }) {
  const { copy } = useCopy();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('CLINICAL_CORRECTION');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  async function withdraw(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await patientAdminWrite(rowUrl(row) + '/summaries/withdraw', {
        summaryId: release.id,
        version: release.version,
        reason,
        confirmed: true,
      });
      setOpen(false);
      reload();
    } catch (failure) {
      if (denied(failure)) onLoss(failure);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={copy('withdrawSummary')}
      description={copy('withdrawSummaryHelp')}
      open={open}
      onOpenChange={(next) => !busy && setOpen(next)}
      trigger={<Button variant="secondary">{copy('withdrawSummary')}</Button>}
    >
      <form className="mh-stack" onSubmit={withdraw}>
        <Field
          name="reason"
          options={['CLINICAL_CORRECTION', 'ENTERED_IN_ERROR', 'OTHER']}
          required
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        {error && <p role="alert">{copy(failKey(error))}</p>}
        <Button type="submit" disabled={busy}>
          {copy(busy ? 'saving' : 'confirmWithdrawal')}
        </Button>
      </form>
    </Dialog>
  );
}
function Details({ row, onLoss, reload }) {
  const { copy, date } = useCopy();
  const [abandon, setAbandon] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState();
  const [busy, setBusy] = useState(false);
  async function abandonDraft(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await patientAdminWrite(rowUrl(row) + '/abandon', {
        version: row.version,
        reason,
        confirmed: true,
      });
      setAbandon(false);
      reload();
    } catch (failure) {
      if (denied(failure)) onLoss(failure);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PatientHeader row={row} />
      <SectionCard title={copy('details')}>
        <p>
          {copy('reference')} · {row.id}
        </p>
        <p>
          {copy('createdAt')} · {date(row.createdAt)}
        </p>
        {row.finalizedAt && (
          <p>
            {copy('finalizedAt')} · {date(row.finalizedAt)} ·{' '}
            {copy('version', { version: row.revision })}
          </p>
        )}
        {row.abandonedAt && (
          <p>
            {copy('ABANDONED')} · {date(row.abandonedAt)} ·{' '}
            {row.abandonedReason}
          </p>
        )}
        <Documentation clinical={row.clinical} vitals={row.vitals} />
      </SectionCard>
      <div className="mh-inline">
        {row.status === 'DRAFT' && row.canWrite && (
          <>
            <Link className="underline" to={rowUrl(row) + '/edit'}>
              {copy('resume')}
            </Link>
            {row.clinical.encounterSource !== 'APPOINTMENT' && (
              <Dialog
                title={copy('abandon')}
                description={copy('abandonHelp')}
                open={abandon}
                onOpenChange={(open) => {
                  if (!busy) setAbandon(open);
                }}
                trigger={<Button variant="secondary">{copy('abandon')}</Button>}
              >
                <form className="mh-stack" onSubmit={abandonDraft}>
                  <Field
                    name="reason"
                    type="textarea"
                    required
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  {error && <p role="alert">{copy(failKey(error))}</p>}
                  <Button type="submit" disabled={busy}>
                    {copy('confirmAbandon')}
                  </Button>
                </form>
              </Dialog>
            )}
          </>
        )}
        {row.status === 'FINALIZED' && (
          <>
            <Link className="underline" to={rowUrl(row) + '/amendments'}>
              {copy('versions')}
            </Link>
            {row.canWrite && (
              <Link className="underline" to={rowUrl(row) + '/amend'}>
                {copy('amend')}
              </Link>
            )}
          </>
        )}
      </div>
      {row.status === 'FINALIZED' && row.canWrite && (
        <Summaries row={row} onLoss={onLoss} />
      )}
    </>
  );
}
function ConsultationPage({ id, mode }) {
  const { copy } = useCopy();
  const [revision, refresh] = useState(0);
  const [lost, setLost] = useState();
  const state = useData(base + '/' + id, revision);
  return (
    <>
      <Link className="underline" to={base}>
        {copy('back')}
      </Link>
      {!lost && state.data?.appointment && (
        <Link
          className="underline"
          to={'/doctor/appointments/' + state.data.appointment}
        >
          {copy('backToAppointment')}
        </Link>
      )}
      {lost ? (
        <p role="alert">{copy(failKey(lost))}</p>
      ) : (
        <Result state={state}>
          {(row) => {
            if (mode === 'amendments')
              return row.status === 'FINALIZED' ? (
                <Versions row={row} />
              ) : (
                <p role="alert">{copy('access')}</p>
              );
            if (['edit', 'review', 'amend'].includes(mode)) {
              const required = mode === 'amend' ? 'FINALIZED' : 'DRAFT';
              if (row.status !== required || !row.canWrite)
                return <p role="alert">{copy('access')}</p>;
              if (mode === 'review')
                return <Review key={row.version} row={row} onLoss={setLost} />;
              return (
                <Editor row={row} onLoss={setLost} amend={mode === 'amend'} />
              );
            }
            return (
              <Details
                row={row}
                onLoss={setLost}
                reload={() => refresh(revision + 1)}
              />
            );
          }}
        </Result>
      )}
    </>
  );
}
export function Consultations({ view }) {
  const { copy } = useCopy();
  if (view === 'consultations') return <Directory />;
  if (view === 'consultations/new') return <NewConsultation />;
  const [, id, mode, extra] = view.split('/');
  if (
    !/^[0-9a-f]{24}$/i.test(id) ||
    extra !== undefined ||
    (mode && !['edit', 'review', 'amend', 'amendments'].includes(mode))
  )
    return <p role="alert">{copy('access')}</p>;
  return <ConsultationPage key={view} {...{ id, mode }} />;
}
