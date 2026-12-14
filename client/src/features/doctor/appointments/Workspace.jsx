import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router';
import { Button } from '../../../components/Button.jsx';
import { SectionCard } from '../../../components/Card.jsx';
import {
  operationalCalendarDate,
  shiftDate,
} from '../../../utils/date-time.js';
import { Input, Select } from '../../../components/forms/FilterFields.jsx';
import { useRead } from '../../admin/useManagementRead.js';
import { AppointmentDecision } from './Decision.jsx';
import { actions, root, statuses, useAppointmentCopy } from './shared.js';

const windows = { daily: 1, weekly: 7 };
const requestUrl = (path, filters) => {
  const query = new URLSearchParams(
    Object.entries(filters).filter(([, value]) => value),
  );
  return root + path + (query.size ? '?' + query : '');
};
function useRefresh() {
  const [revision, update] = useState(0);
  const refresh = () => update((value) => value + 1);
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === 'visible') update((value) => value + 1);
    };
    document.addEventListener('visibilitychange', recheck);
    return () => document.removeEventListener('visibilitychange', recheck);
  }, []);
  return { revision, refresh };
}
function Result({ state, refresh, children }) {
  const { c, error } = useAppointmentCopy();
  if (state.error)
    return (
      <div className="mh-stack" role="alert">
        <p>{error(state.error)}</p>
        {refresh && (
          <div>
            <Button onClick={refresh}>{c('retry')}</Button>
          </div>
        )}
      </div>
    );
  if (!state.data) return <p role="status">{c('loading')}</p>;
  return children(state.data);
}

export function DoctorAppointmentMetrics() {
  const { c, date } = useAppointmentCopy();
  const { revision, refresh } = useRefresh();
  const state = useRead(root + '/stats', revision, { abortable: true });
  return (
    <SectionCard
      title={c('overview')}
      actions={<Button onClick={refresh}>{c('refresh')}</Button>}
    >
      <Result state={state} refresh={refresh}>
        {(data) => (
          <>
            <p className="text-small mb-3">
              {c('countsScope', { date: date(data.date) })}
            </p>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {['today', 'confirmed', 'inProgress', 'completed', 'review'].map(
                (field) => (
                  <div
                    key={field}
                    className="rounded-lg border border-border p-3"
                  >
                    <dt>{c('counts.' + field)}</dt>
                    <dd className="font-bold text-card">{data[field]}</dd>
                  </div>
                ),
              )}
            </dl>
            {data.unfinished > 0 && (
              <Link
                className="underline inline-block mt-3"
                to={root + '/unfinished'}
              >
                {c('olderCount', { count: data.unfinished })}
              </Link>
            )}
          </>
        )}
      </Result>
      <Link className="underline inline-block mt-3" to={root + '/daily'}>
        {c('daily')}
      </Link>
    </SectionCard>
  );
}

function AppointmentRows({ rows }) {
  const { c, status, instant, time } = useAppointmentCopy();
  if (!rows.length) return <p>{c('empty')}</p>;
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {rows.map((row) => (
        <li
          key={row.appointmentId}
          className="rounded-lg border border-border p-3 break-words"
        >
          <Link
            className="font-semibold underline"
            to={root + '/' + row.appointmentId}
          >
            {row.appointmentId}
          </Link>
          <p>
            {instant(row.scheduled.start)} – {time(row.scheduled.end)}
          </p>
          <p>
            {row.patient?.name ?? c('historicalPatient')} · {row.service.name}
          </p>
          <p>
            {status(row.status)}
            {row.reviewRequired && ' · ' + c('review')}
          </p>
          {row.unfinished && <p>{c('unfinishedIndicator')}</p>}
        </li>
      ))}
    </ul>
  );
}
function Agenda({ mode }) {
  const { c, date } = useAppointmentCopy();
  const [day, setDay] = useState(operationalCalendarDate);
  const { revision, refresh } = useRefresh();
  const days = windows[mode];
  const state = useRead(
    requestUrl('/calendar', { date: day, view: mode }),
    revision,
    { abortable: true },
  );
  return (
    <SectionCard title={c(mode)} description={c('agendaHelp')}>
      <div className="flex flex-wrap items-end gap-2 mb-4">
        <Input
          label={c('date')}
          type="date"
          value={day}
          onChange={(event) => {
            if (event.target.value) setDay(event.target.value);
          }}
        />
        <Button onClick={() => setDay(shiftDate(day, -days))}>
          {c('previous')}
        </Button>
        <Button onClick={() => setDay(operationalCalendarDate())}>
          {c('today')}
        </Button>
        <Button onClick={() => setDay(shiftDate(day, days))}>
          {c('next')}
        </Button>
      </div>
      <Result state={state} refresh={refresh}>
        {(data) => (
          <div className="grid gap-3">
            {Array.from({ length: days }, (_, index) => {
              const current = shiftDate(data.from, index);
              return (
                <section
                  key={current}
                  aria-label={date(current)}
                  className="border-b border-border pb-3"
                >
                  <h3 className="font-semibold mb-2">{date(current)}</h3>
                  <AppointmentRows
                    rows={data.rows.filter(
                      (row) => row.scheduled.date === current,
                    )}
                  />
                </section>
              );
            })}
          </div>
        )}
      </Result>
    </SectionCard>
  );
}

function Directory({ unfinished }) {
  const { c, status } = useAppointmentCopy();
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [form, reset] = useState(0);
  const { revision, refresh } = useRefresh();
  const options = useRead(!unfinished && root + '/options', revision, {
    abortable: true,
  });
  const state = useRead(
    requestUrl('', {
      ...filters,
      ...(unfinished && { status: 'IN_PROGRESS', sort: 'time' }),
      page,
    }),
    revision,
    { abortable: true },
  );
  return (
    <SectionCard
      title={c(unfinished ? 'unfinished' : 'directory')}
      description={unfinished ? c('unfinishedHelp') : undefined}
    >
      {!unfinished && (
        <form
          key={form}
          className="mh-stack mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters(Object.fromEntries(new FormData(event.currentTarget)));
            setPage(1);
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input name="search" label={c('search')} maxLength={100} />
            <Input name="from" label={c('from')} type="date" />
            <Input name="until" label={c('until')} type="date" />
            <Select
              name="status"
              label={c('status')}
              empty={c('all')}
              options={statuses.map((value) => [value, status(value)])}
            />
            <Select
              name="service"
              label={c('service')}
              empty={c('all')}
              options={(options.data?.services ?? []).map(({ id, name }) => [
                id,
                name,
              ])}
            />
            <Select
              name="review"
              label={c('review')}
              empty={c('all')}
              options={['yes', 'no'].map((value) => [value, c(value)])}
            />
            <Select
              name="sort"
              label={c('sort')}
              options={['recent', 'time'].map((value) => [value, c(value)])}
            />
          </div>
          {options.error && <p role="alert">{c('optionsUnavailable')}</p>}
          {options.data?.capped && <p>{c('optionsCapped')}</p>}
          <div className="mh-inline">
            <Button type="submit">{c('apply')}</Button>
            <Button
              onClick={() => {
                reset(form + 1);
                setFilters({});
                setPage(1);
              }}
            >
              {c('reset')}
            </Button>
          </div>
        </form>
      )}
      <Result state={state} refresh={refresh}>
        {(data) => (
          <>
            <p className="mb-2" role="status">
              {c('results', { count: data.total })}
            </p>
            <AppointmentRows rows={data.rows} />
            <div className="mh-inline mt-3">
              <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
                {c('previous')}
              </Button>
              <span>{c('page', { page })}</span>
              <Button
                disabled={!data.hasNext}
                onClick={() => setPage(page + 1)}
              >
                {c('next')}
              </Button>
            </div>
            {data.capped && <p>{c('narrow')}</p>}
          </>
        )}
      </Result>
    </SectionCard>
  );
}

function History({ path, revision }) {
  const { c, status, instant, event, time } = useAppointmentCopy();
  const [page, setPage] = useState(1);
  const state = useRead(path + '/history?page=' + page, revision, {
    abortable: true,
  });
  return (
    <SectionCard title={c('history')}>
      <Result state={state}>
        {(data) => (
          <>
            {!data.rows.length && <p>{c('emptyHistory')}</p>}
            <ol className="mh-stack">
              {data.rows.map((item, index) => (
                <li key={index} className="border-b border-border pb-2">
                  <p className="font-semibold">{event(item.eventType)}</p>
                  <p>
                    {instant(item.occurredAt)} · {c('roles.' + item.actorKind)}
                  </p>
                  <p>
                    {item.from ? status(item.from) + ' → ' : ''}
                    {status(item.to)}
                  </p>
                  {item.previous && (
                    <p>
                      {c('previousInterval')} · {instant(item.previous.start)} –{' '}
                      {time(item.previous.end)}
                    </p>
                  )}
                  {item.current && (
                    <p>
                      {c('scheduled')} · {instant(item.current.start)} –{' '}
                      {time(item.current.end)}
                    </p>
                  )}
                </li>
              ))}
            </ol>
            <div className="mh-inline mt-3">
              <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
                {c('previous')}
              </Button>
              <span>{c('page', { page })}</span>
              <Button
                disabled={!data.hasNext}
                onClick={() => setPage(page + 1)}
              >
                {c('next')}
              </Button>
            </div>
          </>
        )}
      </Result>
    </SectionCard>
  );
}

function Detail({ reference }) {
  const { c, status, clinical, instant, time, error } = useAppointmentCopy();
  const { revision, refresh } = useRefresh();
  const [notice, setNotice] = useState(false);
  const [lost, setLost] = useState();
  const path = root + '/' + reference;
  const state = useRead(path, revision, { abortable: true });
  if (lost) return <p role="alert">{error(lost)}</p>;
  return (
    <>
      {notice && <p role="status">{c('saved')}</p>}
      <Result state={state} refresh={refresh}>
        {(row) => (
          <>
            <SectionCard
              title={row.appointmentId}
              description={c('manila')}
              actions={<Button onClick={refresh}>{c('refresh')}</Button>}
            >
              <dl className="grid gap-3 sm:grid-cols-2 break-words">
                <div>
                  <dt className="font-semibold">{c('patient')}</dt>
                  <dd>
                    {row.patient?.name ?? c('historicalPatient')}{' '}
                    {row.patient?.id}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('service')}</dt>
                  <dd>
                    {row.service.name} ·{' '}
                    {c('duration', { count: row.service.duration })}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('assigned')}</dt>
                  <dd>{row.doctor}</dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('status')}</dt>
                  <dd>{status(row.status)}</dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('scheduled')}</dt>
                  <dd>
                    {instant(row.scheduled.start)} – {time(row.scheduled.end)}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('requested')}</dt>
                  <dd>
                    {instant(row.requested.start)} – {time(row.requested.end)}
                  </dd>
                </div>
                {row.startedAt && (
                  <div>
                    <dt className="font-semibold">{c('started')}</dt>
                    <dd>{instant(row.startedAt)}</dd>
                  </div>
                )}
                {row.completedAt && (
                  <div>
                    <dt className="font-semibold">{c('completedAt')}</dt>
                    <dd>{instant(row.completedAt)}</dd>
                  </div>
                )}
                {row.reason && (
                  <div>
                    <dt className="font-semibold">{c('bookingReason')}</dt>
                    <dd>{row.reason}</dd>
                  </div>
                )}
              </dl>
              {row.reviewRequired && (
                <p className="mt-3" role="status">
                  {c('reviewMessage')}
                  {row.reviewReason &&
                    ' ' + c('reviewReasons.' + row.reviewReason)}
                </p>
              )}
              {row.unfinished && (
                <p className="mt-3">{c('unfinishedIndicator')}</p>
              )}
              {row.status === 'CONFIRMED' &&
                !row.elapsed &&
                !row.withinInterval && (
                  <p className="mt-3">{c('errors.timing')}</p>
                )}
            </SectionCard>
            <SectionCard title={c('consultation')}>
              {row.consultation && (
                <div className="mh-inline">
                  <p>{clinical(row.consultation.status)}</p>
                  <Link
                    className="underline"
                    to={'/doctor/consultations/' + row.consultation.id}
                  >
                    {c('openConsultation')}
                  </Link>
                </div>
              )}
              {!row.canDocument && <p>{c('clinicalUnavailable')}</p>}
              {row.status === 'IN_PROGRESS' &&
                row.canDocument &&
                row.consultation?.status !== 'FINALIZED' && (
                  <p>{c('errors.finalize')}</p>
                )}
              <div className="mh-inline mt-3">
                {actions(row).map((action) => (
                  <AppointmentDecision
                    key={action}
                    {...{ row, action, path, refresh }}
                    onLoss={setLost}
                    done={() => {
                      setNotice(true);
                      refresh();
                    }}
                  />
                ))}
              </div>
            </SectionCard>
            <History path={path} revision={revision} />
          </>
        )}
      </Result>
    </>
  );
}

export default function DoctorAppointmentWorkspace({ view }) {
  const { c } = useAppointmentCopy();
  const section = view.split('/')[1];
  return (
    <>
      <nav className="mh-inline" aria-label={c('title')}>
        {['directory', 'daily', 'weekly', 'unfinished'].map((item) => (
          <NavLink
            key={item}
            end
            to={root + (item === 'directory' ? '' : '/' + item)}
            className="action"
            data-variant="outline"
          >
            {c(item)}
          </NavLink>
        ))}
      </nav>
      {/^MH-A-\d{6,16}$/.test(section ?? '') ? (
        <Detail key={section} reference={section} />
      ) : windows[section] ? (
        <Agenda key={section} mode={section} />
      ) : (
        <Directory
          key={section ?? 'directory'}
          unfinished={section === 'unfinished'}
        />
      )}
    </>
  );
}
