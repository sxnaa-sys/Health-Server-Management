import { Input, Select } from '../../components/forms/FilterFields.jsx';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import {
  formatCalendarDate,
  formatOperationalDate,
  operationalCalendarDate,
  parseCalendarDate,
  shiftDate,
} from '../../utils/date-time.js';
import { patientAdminWrite } from '../auth/login-api.js';
import { useSession } from '../auth/SessionProvider.jsx';
import { useRead } from './useManagementRead.js';

const root = '/admin/schedules';
export const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const types = ['FULL_DAY', 'PARTIAL_DAY', 'REPLACEMENT'];
const reasons = ['LEAVE', 'UNAVAILABLE', 'SCHEDULE_CHANGE', 'OTHER'];
const availableTabs = ['calendar', 'weekly', 'exceptions', 'activity'];
const url = (path, values) =>
  path +
  '?' +
  new URLSearchParams(Object.entries(values).filter(([, value]) => value));
const idPattern = /^[a-f0-9]{24}$/i;
export const monday = (date) =>
  shiftDate(date, -((parseCalendarDate(date).getUTCDay() + 6) % 7));
const errorKey = (error) =>
  ({
    SCHEDULE_INDEXES_REQUIRED: 'indexes',
    SCHEDULE_CONFLICT: 'conflict',
    SCHEDULE_NOT_FOUND: 'missing',
    DOCTOR_ARCHIVED: 'DOCTOR_ARCHIVED',
    INVALID_REQUEST: 'invalid',
    SCHEDULE_FUTURE_REQUIRED: 'futureRequired',
    SCHEDULE_PAST_DATE: 'pastDate',
    ACKNOWLEDGE_PARTIAL: 'partialConfirm',
    ACCESS_DENIED: 'denied',
    AUTHENTICATION_REQUIRED: 'denied',
    MFA_REQUIRED: 'denied',
    SESSION_EXPIRED: 'denied',
  })[error?.code] ?? 'failed';
const time = (minutes) =>
  String(Math.floor(minutes / 60)).padStart(2, '0') +
  ':' +
  String(minutes % 60).padStart(2, '0');
export const intervalText = (rows) =>
  rows.map(({ start, end }) => time(start) + '–' + time(end)).join(', ');
export const clockMinutes = (value) =>
  /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(value)
    ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
    : -1;
export function initialHours(current) {
  return Object.fromEntries(
    ['work', 'breaks'].map((key) => [
      key,
      (current?.[key] ?? []).map(({ start, end }) => ({
        start: time(start),
        end: time(end),
      })),
    ]),
  );
}
export function serialize(hours) {
  return Object.fromEntries(
    ['work', 'breaks'].map((key) => [
      key,
      hours[key].map(({ start, end }) => ({
        start: clockMinutes(start),
        end: clockMinutes(end),
      })),
    ]),
  );
}
function useCopy() {
  const { t, i18n } = useTranslation();
  return {
    c: (key, values) => t('schedules.' + key, values),
    date: (value) => formatCalendarDate(value, i18n.resolvedLanguage),
    instant: (value) =>
      formatOperationalDate(new Date(value), i18n.resolvedLanguage),
  };
}
function Result({ state, children }) {
  const { c } = useCopy();
  if (state.error) return <p role="alert">{c(errorKey(state.error))}</p>;
  return state.data === undefined ? (
    <p role="status">{c('loading')}</p>
  ) : (
    children(state.data)
  );
}
export function Pager({ data, go }) {
  const { c } = useCopy();
  if (data.page <= 1 && !data.hasNext) return null;
  return (
    <nav className="mh-inline mt-3" aria-label={c('pages')}>
      <Button disabled={data.page <= 1} onClick={() => go(data.page - 1)}>
        {c('previous')}
      </Button>
      <span>{c('page', { page: data.page })}</span>
      <Button
        disabled={!data.hasNext || data.page >= 999}
        onClick={() => go(data.page + 1)}
      >
        {c('next')}
      </Button>
    </nav>
  );
}
export { Input, Select };
function useQueryFilters() {
  const [params, set] = useSearchParams();
  const safe = Object.fromEntries(
    [...params].filter(([key]) =>
      [
        'search',
        'specialty',
        'status',
        'scope',
        'service',
        'serviceEligibility',
        'page',
        'date',
      ].includes(key),
    ),
  );
  const date =
    parseCalendarDate(safe.date) &&
    safe.date >= '1900-01-08' &&
    safe.date < '9998-12-24'
      ? safe.date
      : operationalCalendarDate();
  const update = (values) =>
    set(
      Object.fromEntries(Object.entries(values).filter(([, value]) => value)),
    );
  return { safe, date, update };
}
function ReferenceFilter({ kind, value }) {
  const { c } = useCopy();
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [page, setPage] = useState(1);
  const [choice, setChoice] = useState(value ? { _id: value } : undefined);
  const [open, setOpen] = useState(false);
  const state = useRead(
    open
      ? url('/admin/' + (kind === 'specialty' ? 'specialties' : 'services'), {
          search,
          page,
        })
      : null,
  );
  const identify = useRead(
    choice && !choice.name && kind === 'service'
      ? '/admin/services/' + choice._id
      : null,
  );
  const label = choice?.name ?? identify.data?.name;
  const apply = () => {
    setPage(1);
    setSearch(draft);
  };
  return (
    <details
      className="mh-form-section"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {c(kind)}
        {label ? ' · ' + label : choice ? ' · ' + c('selected') : ''}
      </summary>
      <input type="hidden" name={kind} value={choice?._id ?? ''} />
      <div className="mh-field-toolbar my-3">
        <Input
          label={c('search')}
          value={draft}
          maxLength={100}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              apply();
            }
          }}
        />
        <Button onClick={apply}>{c('filter')}</Button>
        {choice && (
          <Button onClick={() => setChoice(undefined)}>{c('clear')}</Button>
        )}
      </div>
      {open && (
        <Result state={state}>
          {(data) => (
            <>
              {!data.rows.length && <p>{c('empty')}</p>}
              <ul className="grid gap-1">
                {data.rows.map((row) => (
                  <li key={row._id}>
                    <Button
                      aria-pressed={choice?._id === row._id}
                      onClick={() => setChoice(row)}
                    >
                      {row.name}
                    </Button>
                  </li>
                ))}
              </ul>
              <Pager
                data={{ ...data, hasNext: data.page * data.size < data.total }}
                go={setPage}
              />
            </>
          )}
        </Result>
      )}
    </details>
  );
}
export function DateNavigation({ date: value, step, change }) {
  const { c } = useCopy();
  return (
    <nav aria-label={c('dateNav')} className="mh-date-toolbar">
      <Input
        label={c('localDate')}
        type="date"
        min="1900-01-08"
        max="9998-12-23"
        value={value}
        onChange={(event) => {
          const selected = event.target.value;
          if (selected && event.target.validity.valid) change(selected);
        }}
      />
      <div className="mh-date-actions">
        <Button onClick={() => change(shiftDate(value, -step))}>
          {c('previous')}
        </Button>
        <Button onClick={() => change(operationalCalendarDate())}>
          {c('today')}
        </Button>
        <Button onClick={() => change(shiftDate(value, step))}>
          {c('next')}
        </Button>
      </div>
    </nav>
  );
}
export function Intervals({ item, eligibility }) {
  const { c, date } = useCopy();
  return (
    <div className="mh-stack gap-2">
      <p className="font-semibold">
        {c(item.state)}
        {item.replacement ? ' · ' + c('REPLACEMENT') : ''}
      </p>
      {item.period && (
        <p>
          {c('period', {
            from: date(item.period.from),
            until: item.period.until ? date(item.period.until) : c('openEnded'),
          })}
        </p>
      )}
      <dl className="grid gap-1">
        {Object.entries({
          configured: item.configured,
          breaks: item.breaks,
          partial: item.partial,
          effective: item.effective,
          usable: item.usable,
        }).map(([key, rows]) => (
          <div key={key}>
            <dt className="font-medium">{c(key)}</dt>
            <dd>{rows.length ? intervalText(rows) : c('none')}</dd>
          </div>
        ))}
      </dl>
      {item.noEffect && <p>{c('noEffect')}</p>}
      {!item.operational && <p>{c(eligibility)}</p>}
      {item.review && <p>{c('reviewRequired')}</p>}
      {item.service === false && <p>{c('serviceIneligible')}</p>}
    </div>
  );
}

function Directory() {
  const { c } = useCopy();
  const { safe, date, update } = useQueryFilters();
  const [daily, setDaily] = useState(false);
  const { service, serviceEligibility, date: ignored, ...filters } = safe;
  void ignored;
  const request = daily
    ? {
        ...filters,
        date,
        service,
        serviceEligibility: service ? serviceEligibility : undefined,
      }
    : filters;
  const path = url(root + (daily ? '/daily' : ''), request);
  const result = useRead(path);
  const submit = (event) => {
    event.preventDefault();
    const submitted = Object.fromEntries(new FormData(event.currentTarget));
    if (!submitted.service) delete submitted.serviceEligibility;
    update({
      ...submitted,
      date,
      scope: safe.scope,
    });
  };
  return (
    <>
      <div className="mh-inline">
        <Button aria-pressed={!daily} onClick={() => setDaily(false)}>
          {c('directory')}
        </Button>
        <Button aria-pressed={daily} onClick={() => setDaily(true)}>
          {c('daily')}
        </Button>
      </div>
      <SectionCard
        title={c(daily ? 'daily' : 'directory')}
        description={c('timezone')}
      >
        {daily && (
          <DateNavigation
            {...{ date }}
            step={1}
            change={(value) => update({ ...safe, date: value, page: '' })}
          />
        )}
        <div className="mh-inline mt-3">
          <Button
            aria-pressed={safe.scope !== 'archived'}
            onClick={() => update({ ...safe, scope: '', page: '' })}
          >
            {c('current')}
          </Button>
          <Button
            aria-pressed={safe.scope === 'archived'}
            onClick={() => update({ ...safe, scope: 'archived', page: '' })}
          >
            {c('archived')}
          </Button>
        </div>
        <form
          key={JSON.stringify({
            ...filters,
            service,
            serviceEligibility,
            page: undefined,
          })}
          className="mh-stack my-3"
          onSubmit={submit}
        >
          <Input
            name="search"
            label={c('searchDoctors')}
            defaultValue={filters.search}
            maxLength={100}
          />
          <Select
            name="status"
            label={c('operational')}
            defaultValue={filters.status}
            empty={c('any')}
            options={['ACTIVE', 'INACTIVE', 'UNAVAILABLE'].map((value) => [
              value,
              c(value),
            ])}
          />
          <ReferenceFilter kind="specialty" value={filters.specialty} />
          {daily && (
            <>
              <ReferenceFilter kind="service" value={service} />
              <Select
                name="serviceEligibility"
                label={c('serviceEligibility')}
                defaultValue={serviceEligibility}
                empty={c('any')}
                options={[
                  ['eligible', c('serviceEligible')],
                  ['ineligible', c('serviceIneligibleChoice')],
                ]}
              />
            </>
          )}
          <div className="mh-inline">
            <Button type="submit">{c('filter')}</Button>
            <Button onClick={() => update({ date, scope: safe.scope })}>
              {c('clear')}
            </Button>
          </div>
        </form>
        <Result state={result}>
          {(data) => (
            <>
              {!data.rows.length && <p>{c('empty')}</p>}
              <ul className="grid gap-3 sm:grid-cols-2">
                {data.rows.map((row) => {
                  const doctor = daily ? row.doctor : row;
                  return (
                    <li
                      className="rounded-lg border border-border p-3 min-w-0"
                      key={doctor._id}
                    >
                      <Link
                        className="font-bold underline break-words"
                        to={url(root + '/' + doctor._id, { date, service })}
                      >
                        {doctor.displayName}
                      </Link>
                      <p>
                        {[doctor.doctorId, doctor.primarySpecialty]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {daily ? (
                        <Intervals
                          item={row.dates[0]}
                          eligibility={doctor.eligibility}
                        />
                      ) : (
                        <p>{c(doctor.eligibility)}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Pager data={data} go={(page) => update({ ...safe, page })} />
            </>
          )}
        </Result>
      </SectionCard>
    </>
  );
}

function EditorDialog({
  label,
  disabled,
  submit,
  done,
  children,
  onOpened,
  onClosed,
  commit = 'save',
}) {
  const { c } = useCopy();
  const { refresh } = useSession() ?? {};
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState();
  useEffect(() => {
    if (!open || !dirty) return;
    const protect = (event) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [open, dirty]);
  function close() {
    if (busy || (dirty && !window.confirm(c('discard')))) return;
    setOpen(false);
    setDirty(false);
    setError(undefined);
    onClosed?.();
  }
  return (
    <Dialog
      title={label}
      open={open}
      onOpenChange={(value) => {
        if (!value) return close();
        setOpen(true);
        onOpened?.();
      }}
      trigger={<Button disabled={disabled}>{label}</Button>}
    >
      {open && (
        <form
          className="mh-stack"
          onChange={() => setDirty(true)}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setError(undefined);
            try {
              await submit(new FormData(event.currentTarget));
              setOpen(false);
              setDirty(false);
              done();
            } catch (error) {
              setError(error);
              if (error.status === 401) refresh?.(true);
            } finally {
              setBusy(false);
            }
          }}
        >
          {children(() => setDirty(true))}
          {error && <p role="alert">{c(errorKey(error))}</p>}
          <div className="mh-inline">
            <Button type="submit" disabled={busy}>
              {c(busy ? 'loading' : commit)}
            </Button>
            <Button disabled={busy} onClick={close}>
              {c('cancel')}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function Hours({ hours, change }) {
  const { c } = useCopy();
  return ['work', 'breaks'].map((key) => (
    <div className="mh-stack" key={key}>
      <h4 className="font-medium">{c(key)}</h4>
      {!hours[key].length && <p>{c('none')}</p>}
      {hours[key].map((row, index) => (
        <fieldset className="grid items-end gap-2 sm:grid-cols-3" key={index}>
          <legend className="sr-only">
            {c(key)} {index + 1}
          </legend>
          {['start', 'end'].map((field) => (
            <Input
              key={field}
              label={c(field)}
              value={row[field]}
              maxLength={5}
              required
              placeholder="HH:mm"
              onChange={(event) =>
                change({
                  ...hours,
                  [key]: hours[key].map((item, i) =>
                    i === index
                      ? { ...item, [field]: event.target.value }
                      : item,
                  ),
                })
              }
            />
          ))}
          <Button
            onClick={() =>
              change({
                ...hours,
                [key]: hours[key].filter((_row, i) => i !== index),
              })
            }
          >
            {c('remove')}
          </Button>
        </fieldset>
      ))}
      <Button
        disabled={hours[key].length >= 12}
        onClick={() =>
          change({ ...hours, [key]: [...hours[key], { start: '', end: '' }] })
        }
      >
        {c(key === 'work' ? 'addWork' : 'addBreak')}
      </Button>
    </div>
  ));
}
function WeeklyEditor({ path, revision, current, ready, reload }) {
  const { c, date } = useCopy();
  const initialDays = () =>
    Object.fromEntries(
      weekdays.map((key) => [key, initialHours(current?.days?.[key])]),
    );
  const [days, setDays] = useState(initialDays);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const tomorrow = shiftDate(operationalCalendarDate(), 1);
  const options = weekdays.map((key) => [key, c(key)]);
  const button = current ? 'successor' : 'newWeekly';
  return (
    <EditorDialog
      label={c(button)}
      onClosed={() => {
        setDays(initialDays());
        setSource('');
        setTarget('');
      }}
      disabled={!ready}
      done={reload}
      submit={(data) =>
        patientAdminWrite(path + '/weekly', {
          revision,
          confirmed: true,
          from: data.get('from'),
          until: data.get('until') || null,
          days: Object.fromEntries(
            weekdays.map((key) => [key, serialize(days[key])]),
          ),
          ...(current && {
            replaces: { id: current._id, version: current.__v },
          }),
        })
      }
    >
      {(dirty) => (
        <>
          <p>{c('futureRequired')}</p>
          {current && (
            <p>
              {c('replaces', {
                from: date(current.from),
                until: current.until ? date(current.until) : c('openEnded'),
              })}
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              name="from"
              label={c('from')}
              type="date"
              min={tomorrow}
              defaultValue={current?.from > tomorrow ? current.from : tomorrow}
              required
            />
            <Input name="until" label={c('until')} type="date" min={tomorrow} />
          </div>
          <div className="grid items-end gap-2 sm:grid-cols-3">
            <Select
              label={c('copyFrom')}
              options={options}
              empty={c('choose')}
              onChange={(event) => setSource(event.target.value)}
            />
            <Select
              label={c('copyTo')}
              options={options}
              empty={c('choose')}
              onChange={(event) => setTarget(event.target.value)}
            />
            <Button
              disabled={!source || !target || source === target}
              onClick={() => {
                if (
                  !window.confirm(
                    c('copyConfirm', { from: c(source), to: c(target) }),
                  )
                )
                  return;
                dirty();
                setDays({
                  ...days,
                  [target]: { ...days[target], work: [...days[source].work] },
                });
              }}
            >
              {c('copy')}
            </Button>
          </div>
          {weekdays.map((key) => (
            <details
              key={key}
              className="mh-form-section"
              open={key === 'mon' ? true : undefined}
            >
              <summary className="font-semibold">
                {c(key)} ·{' '}
                {days[key].work.length
                  ? c('intervalCount', { count: days[key].work.length })
                  : c('NON_WORKING')}
              </summary>
              <Hours
                hours={days[key]}
                change={(value) => {
                  dirty();
                  setDays({ ...days, [key]: value });
                }}
              />
            </details>
          ))}
          <label>
            <input type="checkbox" required /> {c('confirmWeekly')}
          </label>
        </>
      )}
    </EditorDialog>
  );
}

function ExceptionsEditor({ path, revision, ready, reload, selectedDate }) {
  const { c, date } = useCopy();
  const today = operationalCalendarDate();
  const start = selectedDate >= today ? selectedDate : today;
  const [type, setType] = useState(types[0]);
  const [hours, setHours] = useState(initialHours());
  const [from, setFrom] = useState(start);
  const [until, setUntil] = useState(start);
  const [open, setOpen] = useState(false);
  const impact = useRead(
    open && type === 'FULL_DAY' && from && until && from <= until
      ? url(path + '/exception-impact', { from, until })
      : null,
  );
  return (
    <EditorDialog
      label={c('newException')}
      onOpened={() => setOpen(true)}
      onClosed={() => {
        setOpen(false);
        setType(types[0]);
        setHours(initialHours());
        setFrom(start);
        setUntil(start);
      }}
      done={reload}
      disabled={!ready}
      submit={(data) => {
        const selected = data.get('type');
        return patientAdminWrite(path + '/exceptions', {
          revision,
          confirmed: true,
          type: selected,
          from: data.get('from'),
          reason: data.get('reason'),
          notes: data.get('notes') || undefined,
          ...(selected === 'FULL_DAY' && {
            until: data.get('until'),
            acknowledgePartial: Boolean(data.get('acknowledge')),
          }),
          ...(selected === 'PARTIAL_DAY' && {
            interval: {
              start: clockMinutes(data.get('start')),
              end: clockMinutes(data.get('end')),
            },
          }),
          ...(selected === 'REPLACEMENT' && { hours: serialize(hours) }),
        });
      }}
    >
      {(dirty) => (
        <>
          <Select
            label={c('exceptionType')}
            name="type"
            options={types.map((value) => [value, c(value)])}
            defaultValue={type}
            required
            onChange={(event) => setType(event.target.value)}
          />
          <Input
            name="from"
            type="date"
            label={c('from')}
            min={today}
            defaultValue={start}
            required
            onChange={(event) => {
              setFrom(event.target.value);
              setOpen(true);
            }}
          />
          {type === 'FULL_DAY' && (
            <>
              <Input
                name="until"
                type="date"
                label={c('inclusiveUntil')}
                min={today}
                defaultValue={start}
                required
                onChange={(event) => {
                  setUntil(event.target.value);
                  setOpen(true);
                }}
              />
              <Button onClick={() => setOpen(true)}>{c('checkImpact')}</Button>
              {open && (
                <Result state={impact}>
                  {({ rows, count }) => (
                    <>
                      <p>{c('impact', { count })}</p>
                      <ul>
                        {rows.map((row) => (
                          <li key={row._id}>
                            {date(row.from)} · {intervalText([row.interval])}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </Result>
              )}
              <label>
                <input type="checkbox" name="acknowledge" />{' '}
                {c('partialConfirm')}
              </label>
            </>
          )}
          {type === 'PARTIAL_DAY' && (
            <>
              <Input
                name="start"
                label={c('start')}
                placeholder="HH:mm"
                maxLength={5}
                required
              />
              <Input
                name="end"
                label={c('end')}
                placeholder="HH:mm"
                maxLength={5}
                required
              />
            </>
          )}
          {type === 'REPLACEMENT' && (
            <Hours
              hours={hours}
              change={(value) => {
                dirty();
                setHours(value);
              }}
            />
          )}
          <Select
            name="reason"
            label={c('reason')}
            empty={c('choose')}
            options={reasons.map((value) => [value, c(value)])}
            required
          />
          <label className="mh-field">
            {c('notes')}
            <textarea
              className="mh-control"
              name="notes"
              maxLength={1000}
              rows={3}
            />
          </label>
          <label>
            <input type="checkbox" required /> {c('confirmException')}
          </label>
        </>
      )}
    </EditorDialog>
  );
}

function NotesContent({ path, id }) {
  const { c } = useCopy();
  const state = useRead(path + '/exceptions/' + id);
  return (
    <Result state={state}>
      {(value) => (
        <p className="whitespace-pre-wrap break-words">
          {value.notes || c('none')}
        </p>
      )}
    </Result>
  );
}

function RestrictedNotes({ path, id }) {
  const { c } = useCopy();
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={c('notes')}
      open={open}
      onOpenChange={setOpen}
      trigger={<Button>{c('viewNotes')}</Button>}
    >
      {open && <NotesContent path={path} id={id} />}
    </Dialog>
  );
}

function History({ path, tab, revision, ready, reload, selectedDate }) {
  const { c, date, instant } = useCopy();
  const [page, setPage] = useState(1);
  const history = useRead(url(path + '/' + tab, { page }));
  return (
    <>
      {tab === 'weekly' && (
        <WeeklyEditor {...{ path, revision, ready, reload }} key="new" />
      )}
      {tab === 'exceptions' && (
        <ExceptionsEditor
          {...{ path, revision, ready, reload, selectedDate }}
        />
      )}
      <Result state={history}>
        {(data) => (
          <>
            {!data.rows.length && <p>{c('empty')}</p>}
            <ul className="divide-y divide-border">
              {data.rows.map((row) => (
                <li className="mh-stack py-3" key={row._id}>
                  {tab === 'activity' ? (
                    <>
                      <strong>{c(row.eventType)}</strong>
                      <p>
                        {instant(row.occurredAt)} · {row.actor ?? c('unknown')}
                      </p>
                    </>
                  ) : (
                    <>
                      <strong>
                        {tab === 'exceptions' ? c(row.type) : c('weekly')}
                      </strong>
                      <p>
                        {c('period', {
                          from: date(row.from),
                          until: row.until ? date(row.until) : c('openEnded'),
                        })}{' '}
                        · {c(row.state)}
                      </p>
                      {tab === 'weekly' && (
                        <>
                          <details>
                            <summary>{c('configured')}</summary>
                            <dl>
                              {weekdays.map((key) => (
                                <div key={key}>
                                  <dt>{c(key)}</dt>
                                  <dd>
                                    {intervalText(
                                      row.days?.[key]?.work ?? [],
                                    ) || c('none')}
                                    {row.days?.[key]?.breaks?.length > 0 &&
                                      ' · ' +
                                        c('breaks') +
                                        ' ' +
                                        intervalText(row.days[key].breaks)}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          </details>
                          {row.state !== 'WITHDRAWN' &&
                            (!row.until ||
                              row.until >= operationalCalendarDate()) && (
                              <WeeklyEditor
                                {...{ path, revision, ready, reload }}
                                current={row}
                              />
                            )}
                        </>
                      )}
                      {tab === 'exceptions' && (
                        <>
                          <p>
                            {c(row.reason)}
                            {row.interval &&
                              ' · ' + intervalText([row.interval])}
                          </p>
                          {row.hours && (
                            <p>
                              {c('configured')} {intervalText(row.hours.work)} ·{' '}
                              {c('breaks')}{' '}
                              {intervalText(row.hours.breaks) || c('none')}
                            </p>
                          )}
                          {row.cancelledFrom && (
                            <p>
                              {c('cancelledFrom', {
                                date: date(row.cancelledFrom),
                              })}{' '}
                              · {c(row.cancellationReason)}
                            </p>
                          )}
                          <div className="mh-inline">
                            <RestrictedNotes path={path} id={row._id} />
                            {row.state === 'ACTIVE' &&
                              row.until > operationalCalendarDate() && (
                                <EditorDialog
                                  label={c('cancelException')}
                                  disabled={!ready}
                                  done={reload}
                                  commit="confirm"
                                  submit={(data) =>
                                    patientAdminWrite(
                                      path +
                                        '/exceptions/' +
                                        row._id +
                                        '/cancel',
                                      {
                                        revision,
                                        version: row.__v,
                                        confirmed: true,
                                        reason: data.get('reason'),
                                      },
                                    )
                                  }
                                >
                                  {() => (
                                    <>
                                      <p>
                                        {c('cancelledFrom', {
                                          date: date(
                                            row.from > operationalCalendarDate()
                                              ? row.from
                                              : shiftDate(
                                                  operationalCalendarDate(),
                                                  1,
                                                ),
                                          ),
                                        })}
                                      </p>
                                      <Select
                                        name="reason"
                                        required
                                        label={c('reason')}
                                        empty={c('choose')}
                                        options={[
                                          'ADMINISTRATIVE_CORRECTION',
                                          'OTHER',
                                        ].map((reason) => [reason, c(reason)])}
                                      />
                                    </>
                                  )}
                                </EditorDialog>
                              )}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
            <Pager data={data} go={setPage} />
          </>
        )}
      </Result>
    </>
  );
}

function DoctorSchedule({ id }) {
  const { c, date: format } = useCopy();
  const { safe, date, update } = useQueryFilters();
  const [tab, setTab] = useState('calendar');
  const [refresh, setRefresh] = useState(0);
  const [saved, setSaved] = useState(false);
  const path = root + '/' + id;
  const from = monday(date);
  const request = url(path + '/calendar', {
    from,
    until: shiftDate(from, 6),
    service: safe.service,
  });
  const state = useRead(request, refresh);
  const readiness = useRead(root + '/readiness', refresh);
  const reload = () => {
    setSaved(true);
    setRefresh(refresh + 1);
  };
  return (
    <>
      <div className="mh-inline">
        <Link className="underline" to={root}>
          {c('back')}
        </Link>
        <Button
          onClick={() => {
            setSaved(false);
            setRefresh(refresh + 1);
          }}
        >
          {c('refresh')}
        </Button>
      </div>
      {readiness.data?.ready === false && <p role="status">{c('indexes')}</p>}
      {saved && <p role="status">{c('saved')}</p>}
      <Result state={state}>
        {({ doctor, dates }) => {
          const revision = doctor.scheduleRevision ?? 0;
          const ready = !doctor.archivedAt && readiness.data?.ready === true;
          return (
            <>
              <SectionCard
                title={doctor.displayName}
                description={[doctor.doctorId, c('timezone')]
                  .filter(Boolean)
                  .join(' · ')}
              >
                <p>{c(doctor.eligibility)}</p>
                {doctor.scheduleReviewRequired && <p>{c('reviewRequired')}</p>}
                {!doctor.archivedAt && doctor.scheduleReviewRequired && (
                  <EditorDialog
                    label={c('review')}
                    disabled={!ready}
                    done={reload}
                    commit="confirm"
                    submit={() =>
                      patientAdminWrite(path + '/review', {
                        revision,
                        confirmed: true,
                      })
                    }
                  >
                    {() => <p>{c('reviewHelp')}</p>}
                  </EditorDialog>
                )}
                <nav className="mh-inline" aria-label={c('sections')}>
                  {availableTabs.map((part) => (
                    <Button
                      key={part}
                      aria-pressed={tab === part}
                      onClick={() => setTab(part)}
                    >
                      {c(part)}
                    </Button>
                  ))}
                </nav>
              </SectionCard>
              {tab === 'calendar' ? (
                <SectionCard title={c('calendar')}>
                  <DateNavigation
                    date={date}
                    step={7}
                    change={(value) => update({ ...safe, date: value })}
                  />
                  <form
                    className="mh-stack my-3"
                    key={safe.service}
                    onSubmit={(event) => {
                      event.preventDefault();
                      update({
                        ...safe,
                        service: new FormData(event.currentTarget).get(
                          'service',
                        ),
                      });
                    }}
                  >
                    <ReferenceFilter kind="service" value={safe.service} />
                    <Button type="submit">{c('filter')}</Button>
                  </form>
                  <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-7">
                    {dates.map((item, index) => (
                      <li
                        className="rounded-lg border border-border p-2 min-w-0 break-words"
                        key={item.date}
                      >
                        <h3 className="font-bold">
                          {c(weekdays[index])} · {format(item.date)}
                        </h3>
                        <Intervals
                          item={item}
                          eligibility={doctor.eligibility}
                        />
                      </li>
                    ))}
                  </ol>
                </SectionCard>
              ) : (
                <SectionCard title={c(tab)} key={tab + refresh}>
                  <History
                    {...{ path, tab, revision, ready, reload }}
                    selectedDate={date}
                  />
                </SectionCard>
              )}
            </>
          );
        }}
      </Result>
    </>
  );
}

export function DoctorSchedules({ view }) {
  const { c } = useCopy();
  const params = useParams();
  const id = view.split('/')[1] ?? params.id;
  if (view === 'schedules') return <Directory />;
  return idPattern.test(id ?? '') ? (
    <DoctorSchedule key={id} id={id} />
  ) : (
    <p role="alert">{c('missing')}</p>
  );
}
