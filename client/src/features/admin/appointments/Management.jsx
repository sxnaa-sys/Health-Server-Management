import { useState } from 'react';
import { Link, NavLink, useSearchParams } from 'react-router';
import { Button } from '../../../components/Button.jsx';
import { SectionCard } from '../../../components/Card.jsx';
import {
  operationalCalendarDate,
  parseCalendarDate,
  shiftDate,
} from '../../../utils/date-time.js';
import { url } from '../../service-access/Shared.jsx';
import { useRead } from '../useManagementRead.js';
import { Input, Select } from '../../../components/forms/FilterFields.jsx';
import { AppointmentDetail } from './Detail.jsx';
import { root, statuses, useAppointmentCopy } from './shared.js';

export function Result({ state, retry, children }) {
  const { c, error } = useAppointmentCopy();
  if (state.error)
    return (
      <div className="mh-stack" role="alert">
        <p>{error(state.error)}</p>
        {retry && (
          <div>
            <Button onClick={retry}>{c('retry')}</Button>
          </div>
        )}
      </div>
    );
  if (!state.data) return <p role="status">{c('loading')}</p>;
  return children(state.data);
}

export default function AppointmentManagement({ view }) {
  const { c } = useAppointmentCopy();
  const section = view.split('/')[1];
  const detail = /^MH-A-\d{6,16}$/.test(section ?? '');
  return (
    <>
      <nav className="mh-inline appointment-sections" aria-label={c('title')}>
        {[
          [root, 'directory'],
          [root + '/pending', 'pending'],
          [root + '/review', 'review'],
          [root + '/calendar', 'calendar'],
        ].map(([path, label]) => (
          <NavLink
            end
            key={path}
            className="action"
            data-variant="outline"
            to={path}
          >
            {c(label)}
          </NavLink>
        ))}
      </nav>
      {detail ? (
        <AppointmentDetail key={section} reference={section} />
      ) : (
        <AppointmentList key={section ?? 'all'} section={section} />
      )}
    </>
  );
}

function Statistics({ revision }) {
  const { c, date } = useAppointmentCopy();
  const state = useRead(root + '/stats', revision);
  return (
    <SectionCard title={c('overview')}>
      <Result state={state}>
        {(data) => (
          <>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              {['total', 'pending', 'confirmed', 'today', 'review'].map(
                (name) => (
                  <div
                    key={name}
                    className="rounded-lg border border-border p-3"
                  >
                    <dt className="text-small">{c('counts.' + name)}</dt>
                    <dd className="text-card font-bold">{data[name]}</dd>
                  </div>
                ),
              )}
            </dl>
            <p className="mt-2 text-small text-muted">
              {c('todayScope', { date: date(data.date) })}
            </p>
          </>
        )}
      </Result>
    </SectionCard>
  );
}
const formFilters = [
  'search',
  'from',
  'until',
  'status',
  'service',
  'preferred',
  'doctor',
  'review',
  'sort',
];
const calendarFilters = ['status', 'service', 'doctor'];
function AppointmentList({ section }) {
  const { c, status, date } = useAppointmentCopy();
  const [params, setParams] = useSearchParams();
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((value) => value + 1);
  const calendar = section === 'calendar';
  const group = ['pending', 'review'].includes(section) ? section : 'all';
  const calendarMode = params.get('view') === 'daily' ? 'daily' : 'weekly';
  const day = parseCalendarDate(params.get('date'))
    ? params.get('date')
    : operationalCalendarDate();
  const page = params.get('page') ?? '1';
  const fields = calendar ? calendarFilters : formFilters;
  const filters = Object.fromEntries(
    fields.map((key) => [key, params.get(key) ?? '']),
  );
  const options = useRead(root + '/options', revision);
  const state = useRead(
    url(
      root + (calendar ? '/calendar' : ''),
      calendar
        ? { ...filters, date: day, view: calendarMode }
        : { ...filters, page, group },
    ),
    revision,
  );
  const update = (changes) =>
    setParams(
      Object.fromEntries(
        Object.entries({
          ...filters,
          ...(calendar && { date: day, view: calendarMode }),
          ...changes,
        }).filter(([, value]) => value),
      ),
    );
  return (
    <>
      {group === 'all' && !calendar && <Statistics revision={revision} />}
      <SectionCard
        title={c(calendar ? 'calendar' : group === 'all' ? 'directory' : group)}
        description={
          group === 'pending'
            ? c('pendingHelp')
            : group === 'review'
              ? c('reviewHelp')
              : undefined
        }
        actions={<Button onClick={reload}>{c('refresh')}</Button>}
      >
        <form
          key={params.toString()}
          className="mh-stack"
          onSubmit={(event) => {
            event.preventDefault();
            update(Object.fromEntries(new FormData(event.currentTarget)));
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {!calendar && (
              <>
                <Input
                  name="search"
                  label={c('search')}
                  maxLength={100}
                  defaultValue={filters.search}
                />
                <Input
                  name="from"
                  label={c('from')}
                  type="date"
                  defaultValue={filters.from}
                />
                <Input
                  name="until"
                  label={c('until')}
                  type="date"
                  defaultValue={filters.until}
                />
              </>
            )}
            {group === 'all' && (
              <Select
                name="status"
                label={c('status')}
                empty={c('all')}
                defaultValue={filters.status}
                options={statuses.map((value) => [value, status(value)])}
              />
            )}
            <Select
              name="service"
              disabled={!options.data}
              key={options.data ? 'service' : 'service-loading'}
              label={c('service')}
              empty={c('all')}
              defaultValue={filters.service}
              options={(options.data?.services ?? []).map(({ id, name }) => [
                id,
                name,
              ])}
            />
            <Select
              name="doctor"
              disabled={!options.data}
              key={options.data ? 'doctor' : 'doctor-loading'}
              label={c('assigned')}
              empty={c('all')}
              defaultValue={filters.doctor}
              options={(options.data?.doctors ?? []).map(({ id, name }) => [
                id,
                name,
              ])}
            />
            {!calendar && (
              <>
                <Select
                  name="preferred"
                  disabled={!options.data}
                  key={options.data ? 'preferred' : 'preferred-loading'}
                  label={c('preferred')}
                  empty={c('all')}
                  defaultValue={filters.preferred}
                  options={(options.data?.doctors ?? []).map(({ id, name }) => [
                    id,
                    name,
                  ])}
                />
                {group !== 'review' && (
                  <Select
                    name="review"
                    label={c('review')}
                    empty={c('all')}
                    defaultValue={filters.review}
                    options={['yes', 'no'].map((value) => [value, c(value)])}
                  />
                )}
                <Select
                  name="sort"
                  label={c('sort')}
                  empty={c('defaultSort')}
                  defaultValue={filters.sort}
                  options={['time', 'oldest', 'newest'].map((value) => [
                    value,
                    c(value),
                  ])}
                />
              </>
            )}
          </div>
          {options.error && (
            <div role="alert" className="mh-inline">
              <p>{c('optionsUnavailable')}</p>
              <Button onClick={reload}>{c('retry')}</Button>
            </div>
          )}
          {options.data?.capped && <p>{c('optionsCapped')}</p>}
          <div className="mh-inline">
            <Button type="submit" variant="primary">
              {c('filter')}
            </Button>
            <Button onClick={() => setParams({})}>{c('reset')}</Button>
          </div>
        </form>
        {calendar && (
          <div className="mh-inline my-4">
            <Button
              aria-pressed={calendarMode === 'daily'}
              onClick={() => update({ view: 'daily' })}
            >
              {c('daily')}
            </Button>
            <Button
              aria-pressed={calendarMode === 'weekly'}
              onClick={() => update({ view: 'weekly' })}
            >
              {c('weekly')}
            </Button>
            <Button
              onClick={() =>
                update({
                  date: shiftDate(day, calendarMode === 'daily' ? -1 : -7),
                })
              }
            >
              {c('previous')}
            </Button>
            <Button
              onClick={() =>
                update({ date: state.data?.date ?? operationalCalendarDate() })
              }
            >
              {c('today')}
            </Button>
            <Button
              onClick={() =>
                update({
                  date: shiftDate(day, calendarMode === 'daily' ? 1 : 7),
                })
              }
            >
              {c('next')}
            </Button>
          </div>
        )}
        <div className="mt-4">
          <Result state={state} retry={reload}>
            {(data) => (
              <>
                <p className="mb-2 text-small" role="status">
                  {c('results', { count: data.total })}
                </p>
                {calendar ? (
                  <div
                    className={
                      calendarMode === 'weekly'
                        ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-4'
                        : ''
                    }
                  >
                    {Array.from(
                      { length: calendarMode === 'daily' ? 1 : 7 },
                      (_, index) => {
                        const dayKey = shiftDate(data.from, index);
                        return (
                          <section
                            className="rounded-lg border border-border p-3"
                            key={dayKey}
                          >
                            <h3 className="font-semibold">{date(dayKey)}</h3>
                            <Cards
                              rows={data.rows.filter(
                                (row) =>
                                  (row.scheduled ?? row.requested).date ===
                                  dayKey,
                              )}
                            />
                          </section>
                        );
                      },
                    )}
                  </div>
                ) : (
                  <>
                    <div className="hidden lg:block">
                      <Rows rows={data.rows} />
                    </div>
                    <div className="lg:hidden">
                      <Cards rows={data.rows} />
                    </div>
                    {(data.hasNext || data.page > 1) && (
                      <div className="mh-inline mt-3">
                        <Button
                          disabled={data.page <= 1}
                          onClick={() => update({ page: data.page - 1 })}
                        >
                          {c('previous')}
                        </Button>
                        <span>{c('page', { page: data.page })}</span>
                        <Button
                          disabled={!data.hasNext}
                          onClick={() => update({ page: data.page + 1 })}
                        >
                          {c('next')}
                        </Button>
                      </div>
                    )}
                    {data.capped && <p>{c('capped')}</p>}
                  </>
                )}
              </>
            )}
          </Result>
        </div>
      </SectionCard>
    </>
  );
}

function AppointmentLink({ row }) {
  return (
    <Link
      className="font-semibold underline break-words"
      to={root + '/' + row.appointmentId}
    >
      {row.appointmentId}
    </Link>
  );
}
export function Status({ row }) {
  const { c, status } = useAppointmentCopy();
  return (
    <div>
      <p className="font-semibold">{status(row.status)}</p>
      {row.reviewRequired && <p className="text-small">{c('review')}</p>}
      {row.status === 'PENDING_APPROVAL' && (
        <p className="text-small">
          {c(row.started ? 'elapsedPending' : 'noReservation')}
        </p>
      )}
    </div>
  );
}
function Rows({ rows }) {
  const { c, instant } = useAppointmentCopy();
  if (!rows.length) return <p>{c('empty')}</p>;
  return (
    <table className="w-full table-fixed text-left text-small">
      <thead>
        <tr className="border-b border-border">
          {[
            'reference',
            'patient',
            'service',
            'appointmentTime',
            'staffing',
            'status',
          ].map((key) => (
            <th key={key} scope="col" className="p-2">
              {c(key)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.appointmentId}
            className="border-b border-border align-top"
          >
            <td className="p-2">
              <AppointmentLink row={row} />
              <p>{instant(row.createdAt)}</p>
            </td>
            <td className="p-2 break-words">
              {row.patient?.name ?? c('historicalPatient')}
              <p>{row.patient?.id}</p>
              {row.requesterKind === 'GUARDIAN' && <p>{c('guardian')}</p>}
            </td>
            <td className="p-2 break-words">{row.service.name}</td>
            <td className="p-2">
              {instant((row.scheduled ?? row.requested).start)}
              {row.scheduled && (
                <p>
                  {c('originalTime', { time: instant(row.requested.start) })}
                </p>
              )}
            </td>
            <td className="p-2 break-words">
              <p>
                {c('preferred')}:{' '}
                {row.preferredName ??
                  c(row.preferred ? 'historicalDoctor' : 'anyDoctor')}
              </p>
              <p>
                {c('assigned')}: {row.assignedName ?? c('unassigned')}
              </p>
            </td>
            <td className="p-2">
              <Status row={row} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function Cards({ rows }) {
  const { c, instant, time } = useAppointmentCopy();
  if (!rows.length) return <p className="mt-2">{c('empty')}</p>;
  return (
    <ul className="mt-2 space-y-2">
      {rows.map((row) => {
        const range = row.scheduled ?? row.requested;
        return (
          <li
            key={row.appointmentId}
            className="rounded-lg border border-border p-3 break-words"
          >
            <AppointmentLink row={row} />
            <p>
              {row.patient?.name ?? c('historicalPatient')} {row.patient?.id}
            </p>
            {row.requesterKind === 'GUARDIAN' && <p>{c('guardian')}</p>}
            <p>{row.service.name}</p>
            <p>
              {instant(range.start)} – {time(range.end)}
            </p>
            {row.scheduled && (
              <p>{c('originalTime', { time: instant(row.requested.start) })}</p>
            )}
            <p>
              {c('preferred')}:{' '}
              {row.preferredName ??
                c(row.preferred ? 'historicalDoctor' : 'anyDoctor')}
            </p>
            <p>
              {c('assigned')}: {row.assignedName ?? c('unassigned')}
            </p>
            <Status row={row} />
          </li>
        );
      })}
    </ul>
  );
}
