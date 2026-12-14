import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SectionCard } from '../../components/Card.jsx';
import { Button } from '../../components/Button.jsx';
import { operationalCalendarDate, shiftDate } from '../../utils/date-time.js';
import { patientAdminWrite } from '../auth/login-api.js';
import {
  clockMinutes,
  Hours,
  initialHours,
  Input,
  intervalText,
  Pager,
  Select,
  serialize,
  weekdays,
} from '../admin/DoctorSchedules.jsx';
import { Agenda } from './DoctorAccess.jsx';
import {
  ActionDialog,
  paths,
  Result,
  url,
  useAccessCopy,
  useRead,
} from './Shared.jsx';

const types = ['WEEKLY', 'FULL_DAY', 'PARTIAL_DAY', 'REPLACEMENT'];
const states = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'];
const reasons = ['OTHER', 'ADMINISTRATIVE_CORRECTION', 'ENTERED_IN_ERROR'];
const fields = ['search', 'doctor', 'type', 'status', 'from', 'until', 'page'];
function Proposal({ proposal }) {
  const { c, s, local } = useAccessCopy();
  return (
    <div className="mh-stack">
      <p>
        {local(proposal.from)} ·{' '}
        {local(
          proposal.until ?? (proposal.type === 'WEEKLY' ? null : proposal.from),
        )}
      </p>
      {proposal.interval && <p>{intervalText([proposal.interval])}</p>}
      {proposal.hours && (
        <p>
          {s('work')} {intervalText(proposal.hours.work)} · {s('breaks')}{' '}
          {intervalText(proposal.hours.breaks) || s('none')}
        </p>
      )}
      {proposal.days && (
        <dl className="grid gap-2 sm:grid-cols-2">
          {weekdays.map((day) => (
            <div key={day}>
              <dt className="font-semibold">{s(day)}</dt>
              <dd>
                {s('work')} {intervalText(proposal.days[day].work) || s('none')}
              </dd>
              <dd>
                {s('breaks')}{' '}
                {intervalText(proposal.days[day].breaks) || s('none')}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {proposal.type === 'FULL_DAY' && <p>{c('full_day')}</p>}
    </div>
  );
}

function NewRequest({ done, cancel }) {
  const { c, s, local, errorCopy } = useAccessCopy();
  const today = operationalCalendarDate();
  const [type, setType] = useState('WEEKLY');
  const [from, setFrom] = useState(shiftDate(today, 1));
  const [days, setDays] = useState(() =>
    Object.fromEntries(weekdays.map((day) => [day, initialHours()])),
  );
  const [hours, setHours] = useState(initialHours);
  const [preview, setPreview] = useState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  const [reason, setReason] = useState('');
  const state = useRead(
    from ? url(paths.schedule, { from, until: shiftDate(from, 6) }) : null,
  );
  return (
    <SectionCard title={c('newRequest')} description={c('pendingHelp')}>
      <form
        className="mh-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(undefined);
          const values = new FormData(event.currentTarget);
          if (!preview) {
            const base = {
              type,
              from,
              revision: state.data.scheduleRevision,
              confirmed: true,
            };
            const previous = state.data.versions.find(
              ({ _id }) => _id === values.get('previous'),
            );
            const interval = {
              start: clockMinutes(values.get('start')),
              end: clockMinutes(values.get('end')),
            };
            setPreview({
              ...base,
              ...(type === 'WEEKLY'
                ? {
                    until: values.get('until') || null,
                    days: Object.fromEntries(
                      weekdays.map((day) => [day, serialize(days[day])]),
                    ),
                    ...(previous && {
                      replaces: { id: previous._id, version: previous.__v },
                    }),
                  }
                : {
                    reason: values.get('category'),
                    ...(type === 'FULL_DAY' && {
                      until: values.get('until'),
                      acknowledgePartial: Boolean(values.get('acknowledge')),
                    }),
                    ...(type === 'PARTIAL_DAY' && { interval }),
                    ...(type === 'REPLACEMENT' && { hours: serialize(hours) }),
                  }),
            });
            return;
          }
          setBusy(true);
          try {
            await patientAdminWrite(paths.requests, {
              proposal: preview,
              reason,
            });
            done();
          } catch (failure) {
            setError(failure);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset
          className="mh-stack"
          hidden={Boolean(preview)}
          disabled={Boolean(preview)}
        >
          <Select
            label={c('requestType')}
            options={types.map((item) => [item, c(item.toLowerCase())])}
            defaultValue={type}
            onChange={(event) => setType(event.target.value)}
          />
          <Input
            type="date"
            label={s('from')}
            min={type === 'WEEKLY' ? shiftDate(today, 1) : today}
            value={from}
            required
            onChange={(event) => setFrom(event.target.value)}
          />
          {(type === 'WEEKLY' || type === 'FULL_DAY') && (
            <Input
              key={type}
              type="date"
              name="until"
              label={s(type === 'WEEKLY' ? 'until' : 'inclusiveUntil')}
              min={from}
              required={type === 'FULL_DAY'}
              defaultValue={type === 'FULL_DAY' ? from : undefined}
            />
          )}
          {type === 'WEEKLY' ? (
            <>
              <Select
                label={c('replaceVersion')}
                name="previous"
                empty={c('newVersion')}
                options={(state.data?.versions ?? []).map(
                  ({ _id, from, until }) => [
                    _id,
                    local(from) + ' · ' + local(until),
                  ],
                )}
              />
              {weekdays.map((day) => (
                <details
                  key={day}
                  className="mh-form-section"
                  open={day === 'mon' ? true : undefined}
                >
                  <summary>{s(day)}</summary>
                  <Hours
                    hours={days[day]}
                    change={(value) => setDays({ ...days, [day]: value })}
                  />
                </details>
              ))}
            </>
          ) : (
            <>
              <Select
                name="category"
                label={s('reason')}
                options={[
                  'LEAVE',
                  'UNAVAILABLE',
                  'SCHEDULE_CHANGE',
                  'OTHER',
                ].map((key) => [key, s(key)])}
                required
              />
              {type === 'PARTIAL_DAY' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    name="start"
                    label={s('start')}
                    placeholder="HH:mm"
                    maxLength={5}
                    required
                  />
                  <Input
                    name="end"
                    label={s('end')}
                    placeholder="HH:mm"
                    maxLength={5}
                    required
                  />
                </div>
              )}
              {type === 'REPLACEMENT' && (
                <Hours hours={hours} change={setHours} />
              )}
              {type === 'FULL_DAY' && (
                <label>
                  <input type="checkbox" name="acknowledge" />{' '}
                  {s('partialConfirm')}
                </label>
              )}
            </>
          )}
          <label className="mh-field">
            {c('explanation')}
            <textarea
              className="mh-control"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={500}
              required
            />
          </label>
        </fieldset>
        {from && (
          <details className="mh-form-section">
            <summary>{c('approvedSchedule')}</summary>
            <Result state={state}>
              {({ dates, eligibility }) => (
                <Agenda dates={dates} eligibility={eligibility} />
              )}
            </Result>
          </details>
        )}
        {preview && (
          <>
            <h3 className="font-semibold">{c('proposal')}</h3>
            <Proposal proposal={preview} />
            <p className="whitespace-pre-wrap break-words">{reason}</p>
            <label>
              <input type="checkbox" required /> {c('confirmChange')}
            </label>
          </>
        )}
        {error && <p role="alert">{errorCopy(error)}</p>}
        <div className="mh-inline">
          <Button type="submit" disabled={busy || !state.data}>
            {c(busy ? 'loading' : preview ? 'submit' : 'preview')}
          </Button>
          {preview && (
            <Button
              disabled={busy}
              onClick={() => {
                setPreview(undefined);
                setError(undefined);
              }}
            >
              {c('backToDraft')}
            </Button>
          )}
          <Button disabled={busy} onClick={cancel}>
            {c('cancel')}
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}

export function AvailabilityRequests({ admin, id }) {
  return id ? (
    <RequestDetail key={id} {...{ admin, id }} />
  ) : (
    <RequestList admin={admin} />
  );
}

function RequestList({ admin }) {
  const { c, s, instant, local } = useAccessCopy();
  const base = admin ? paths.reviews : paths.requests;
  const [filter, setFilter] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(false);
  const query = Object.fromEntries(
    [...filter].filter(
      ([key]) => fields.includes(key) && (admin || key !== 'doctor'),
    ),
  );
  const state = useRead(url(base, query), revision);
  return (
    <>
      {!admin && !creating && (
        <Button onClick={() => setCreating(true)}>{c('newRequest')}</Button>
      )}
      {creating && (
        <NewRequest
          cancel={() => setCreating(false)}
          done={() => {
            setCreating(false);
            setSaved(true);
            setRevision(revision + 1);
          }}
        />
      )}
      {saved && <p role="status">{c('requestSubmitted')}</p>}
      <SectionCard
        title={c('requestHistory')}
        description={!admin ? c('pendingHelp') : undefined}
      >
        <form
          key={JSON.stringify({ ...query, page: undefined })}
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            setFilter(
              Object.fromEntries(
                [...new FormData(event.currentTarget)].filter(
                  ([, value]) => value,
                ),
              ),
            );
          }}
        >
          {query.doctor && (
            <input type="hidden" name="doctor" value={query.doctor} />
          )}
          <Input
            label={c(admin ? 'searchAdminRequests' : 'searchRequests')}
            name="search"
            maxLength={120}
            defaultValue={query.search}
          />
          <Select
            label={c('requestType')}
            name="type"
            defaultValue={query.type}
            empty={s('any')}
            options={types.map((value) => [value, c(value.toLowerCase())])}
          />
          <Select
            label={c('status')}
            name="status"
            defaultValue={query.status}
            empty={s('any')}
            options={states.map((value) => [value, c(value.toLowerCase())])}
          />
          {admin && (
            <>
              <Input
                type="date"
                label={s('from')}
                name="from"
                defaultValue={query.from}
              />
              <Input
                type="date"
                label={s('until')}
                name="until"
                defaultValue={query.until}
              />
            </>
          )}
          <div className="mh-inline">
            <Button type="submit">{c('filter')}</Button>
            <Button onClick={() => setFilter({})}>{c('clear')}</Button>
          </div>
        </form>
        <Result state={state}>
          {(data) => (
            <>
              {data.counts && (
                <dl className="grid gap-2 sm:grid-cols-4">
                  {states.map((value) => (
                    <div key={value}>
                      <dt>{c(value.toLowerCase())}</dt>
                      <dd>{data.counts[value]}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {!data.rows.length && <p>{c('empty')}</p>}
              <ul className="divide-y divide-border">
                {data.rows.map((row) => (
                  <li key={row._id} className="mh-stack py-3">
                    <Link
                      className="font-semibold underline"
                      to={base + '/' + row._id}
                    >
                      {c(row.type.toLowerCase())} ·{' '}
                      {row.doctor?.displayName ?? row._id}
                    </Link>
                    {row.doctor && (
                      <Link
                        className="underline"
                        to={url(base, { doctor: row.doctor._id })}
                      >
                        {c('filterDoctor', { doctor: row.doctor.displayName })}
                      </Link>
                    )}
                    <p>
                      {c(row.status.toLowerCase())} · {local(row.from)} ·{' '}
                      {local(row.until)} · {instant(row.createdAt)}
                    </p>
                    {row.decisionReason && (
                      <p>
                        {c('decisionReason')} · {s(row.decisionReason)}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              <Pager data={data} go={(page) => setFilter({ ...query, page })} />
            </>
          )}
        </Result>
      </SectionCard>
    </>
  );
}

function RequestDetail({ admin, id }) {
  const { c, s, instant, errorCopy } = useAccessCopy();
  const [revision, setRevision] = useState(0);
  const base = admin ? paths.reviews : paths.requests;
  const path = base + '/' + id;
  const state = useRead(path, revision);
  return (
    <>
      <Link className="underline" to={base}>
        {c('back')}
      </Link>
      <Result state={state}>
        {(row) => {
          const done = () => setRevision(revision + 1);
          const change = (action, data) =>
            patientAdminWrite(path + '/' + action, {
              version: row.__v,
              confirmed: true,
              ...(action === 'reject' && { reason: data.get('reason') }),
            });
          return (
            <>
              <SectionCard
                title={c(row.type.toLowerCase())}
                description={row._id}
              >
                <p>
                  {row.doctor?.displayName} · {c(row.status.toLowerCase())} ·{' '}
                  {instant(row.createdAt)}
                </p>
                <p className="whitespace-pre-wrap break-words">{row.reason}</p>
                {row.decisionReason && (
                  <p>
                    {c('decisionReason')} · {s(row.decisionReason)}
                  </p>
                )}
                {admin && (
                  <p>
                    {c('revisions', {
                      base: row.baseRevision,
                      current: row.doctor?.scheduleRevision ?? 0,
                    })}
                  </p>
                )}
                {row.status === 'PENDING' && (
                  <div className="mh-inline">
                    {admin ? (
                      <>
                        <ActionDialog
                          label={c('approve')}
                          disabled={row.validation !== 'VALID'}
                          submit={() => change('approve')}
                          done={done}
                        >
                          <p>{c('approveHelp')}</p>
                        </ActionDialog>
                        <ActionDialog
                          label={c('reject')}
                          submit={(data) => change('reject', data)}
                          done={done}
                        >
                          <Select
                            name="reason"
                            label={c('decisionReason')}
                            empty={s('choose')}
                            options={reasons.map((key) => [key, s(key)])}
                            required
                          />
                        </ActionDialog>
                      </>
                    ) : (
                      <ActionDialog
                        label={c('withdraw')}
                        submit={() => change('withdraw')}
                        done={done}
                      >
                        <p>{c('pendingHelp')}</p>
                      </ActionDialog>
                    )}
                  </div>
                )}
                {admin && row.status === 'PENDING' && (
                  <p role="status">
                    {row.validation === 'VALID'
                      ? c('valid')
                      : errorCopy({ code: row.validation })}
                  </p>
                )}
              </SectionCard>
              <SectionCard title={c('proposal')}>
                <Proposal proposal={row.proposal} />
              </SectionCard>
              {admin && row.current && (
                <SectionCard
                  title={c('approvedSchedule')}
                  description={c('comparisonHelp')}
                >
                  <Agenda dates={row.current} eligibility={row.eligibility} />
                </SectionCard>
              )}
            </>
          );
        }}
      </Result>
    </>
  );
}
