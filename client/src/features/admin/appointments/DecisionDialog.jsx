import { useRef, useState } from 'react';
import { Button } from '../../../components/Button.jsx';
import { Dialog } from '../../../components/overlays/Overlays.jsx';
import { appointmentWrite } from '../../auth/login-api.js';
import { useSession } from '../../auth/SessionProvider.jsx';
import { url } from '../../service-access/Shared.jsx';
import { useRead } from '../useManagementRead.js';
import { Input, Select } from '../DoctorSchedules.jsx';
import { Interval } from './Detail.jsx';
import { Result } from './Management.jsx';
import {
  changeReasons,
  localClock,
  minutes,
  publicReasons,
  useAppointmentCopy,
} from './shared.js';

export function DecisionDialog({ action, row, path, refresh, done }) {
  const { c, reason, error } = useAppointmentCopy();
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState();
  const [uncertain, setUncertain] = useState(false);
  const [revision, setRevision] = useState(0);
  const [doctor, setDoctor] = useState('');
  const [proposal, setProposal] = useState();
  const [date, setDate] = useState(row.scheduled?.date ?? '');
  const [time, setTime] = useState(
    row.scheduled ? localClock(row.scheduled.start) : '',
  );
  const attempt = useRef();
  const inFlight = useRef(false);
  const placement = ['approve', 'reschedule'].includes(action);
  const notice = ['reject', 'cancel'].includes(action);
  const filter = proposal && {
    date: proposal.date,
    startMinute: proposal.startMinute,
  };
  const candidateState = useRead(
    open && placement && (action === 'approve' || proposal)
      ? url(path + '/candidates', filter ?? {})
      : null,
    revision,
  );
  const candidates = candidateState.data?.candidates ?? [];
  const selected = candidates.find(({ id }) => id === doctor);
  const alternative = Boolean(
    row.preferredId &&
    selected &&
    row.preferredId !== doctor &&
    (action === 'approve' || row.assignedId !== doctor),
  );
  function changeOpen(value) {
    if (busy || (uncertain && !value)) return;
    setOpen(value);
    if (value) {
      setProblem(undefined);
      setDoctor('');
      setProposal(undefined);
      setRevision((value) => value + 1);
    }
  }
  function find(event) {
    event.preventDefault();
    setDoctor('');
    setProposal({ date, startMinute: minutes(time) });
    setRevision((value) => value + 1);
  }

  async function submit(event) {
    event.preventDefault();
    if (inFlight.current || (placement && !selected)) return;
    const fields = new FormData(event.currentTarget);
    const note = fields.get('notes')?.trim();
    const payload = {
      version: row.version,
      confirmed: true,
      ...(placement && { doctorId: selected.id }),
      ...(action === 'reschedule' && { scheduled: proposal }),
      ...(notice && { publicReason: fields.get('reason') }),
      ...(['resolve', 'reschedule', 'noShow'].includes(action) && {
        reason: fields.get('reason'),
      }),
      ...(alternative && {
        alternative: {
          confirmed: true,
          reason: fields.get('alternativeReason'),
        },
      }),
      ...(note && { notes: note }),
    };
    if (!attempt.current)
      attempt.current = { ...payload, key: crypto.randomUUID() };
    inFlight.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      await appointmentWrite(
        path + '/' + (action === 'noShow' ? 'no-show' : action),
        attempt.current,
      );
      attempt.current = undefined;
      setUncertain(false);
      setOpen(false);
      done();
    } catch (failure) {
      if (failure.status === 401) void session.refresh(true);
      if (!failure.status || failure.status >= 500) {
        setUncertain(true);
      } else if (!uncertain) {
        attempt.current = undefined;
      }
      setProblem(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={c('actions.' + action)}
      open={open}
      onOpenChange={changeOpen}
      trigger={<Button>{c('actions.' + action)}</Button>}
    >
      <div className="mh-stack">
        <p className="font-semibold">
          {row.appointmentId} · {row.patient?.name} · {row.service.name}
        </p>
        <p>{c(row.requesterKind === 'GUARDIAN' ? 'guardian' : 'self')}</p>
        <p>
          {c('requested')}: <Interval range={row.requested} />
        </p>
        <p>
          {c('preferred')}:{' '}
          {row.preferredName ??
            c(row.preferred ? 'historicalDoctor' : 'anyDoctor')}
        </p>
        {row.scheduled && (
          <p>
            {c('reserved')}: <Interval range={row.scheduled} /> ·{' '}
            {row.assignedName ?? c('historicalDoctor')}
          </p>
        )}
        {action === 'approve' && <p>{c('approvalHelp')}</p>}
        {action === 'reschedule' && (
          <form className="mh-stack" onSubmit={find}>
            <p>{c('rescheduleHelp')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                required
                label={c('proposedDate')}
                name="date"
                type="date"
                value={date}
                disabled={busy || uncertain}
                onChange={(event) => {
                  setDate(event.target.value);
                  setProposal(undefined);
                  setDoctor('');
                }}
              />
              <Input
                required
                label={c('proposedTime')}
                name="time"
                type="time"
                value={time}
                disabled={busy || uncertain}
                onChange={(event) => {
                  setTime(event.target.value);
                  setProposal(undefined);
                  setDoctor('');
                }}
              />
            </div>
            <div>
              <Button type="submit" disabled={busy || uncertain}>
                {c('find')}
              </Button>
            </div>
          </form>
        )}
        {placement && (action === 'approve' || proposal) && (
          <Result
            state={candidateState}
            retry={() => setRevision(revision + 1)}
          >
            {(data) => (
              <>
                <p>
                  {c('proposed')}: <Interval range={data.range} /> ·{' '}
                  {c('duration', { count: data.duration })}
                </p>
                {row.preferred &&
                  !data.candidates.some(({ preferred }) => preferred) && (
                    <p>{c('preferredUnavailable')}</p>
                  )}
                {!data.candidates.length && <p>{c('noCandidates')}</p>}
                {data.candidates.length > 0 && (
                  <label>
                    {c('candidate')}
                    <select
                      className="mh-control block w-full"
                      value={doctor}
                      disabled={uncertain || busy}
                      onChange={(event) => setDoctor(event.target.value)}
                    >
                      <option value="">{c('select')}</option>
                      {data.candidates.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                          {entry.preferred ? ' · ' + c('preferred') : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
          </Result>
        )}
        {selected && (
          <p>
            {c('proposedDoctor')}: {selected.name}
          </p>
        )}
        {problem && <p role="alert">{error(problem)}</p>}
        {uncertain && <p role="status">{c('uncertain')}</p>}
        <form className="mh-stack" onSubmit={submit} key={doctor}>
          <fieldset disabled={busy || uncertain} className="mh-stack">
            {alternative && (
              <>
                <label className="flex gap-2">
                  <input type="checkbox" required />
                  {c('alternativeAck')}
                </label>
                <Select
                  name="alternativeReason"
                  label={c('alternativeReason')}
                  required
                  empty={c('select')}
                  options={changeReasons.map((value) => [value, reason(value)])}
                />
              </>
            )}
            {(notice ||
              ['resolve', 'reschedule', 'noShow'].includes(action)) && (
              <Select
                name="reason"
                label={c(notice ? 'publicReason' : 'decisionReason')}
                required
                empty={c('select')}
                options={(notice ? publicReasons : changeReasons).map(
                  (value) => [value, reason(value)],
                )}
              />
            )}
            {['approve', 'reject', 'cancel'].includes(action) && (
              <label>
                {c('notes')}
                <textarea
                  className="mh-control block w-full"
                  name="notes"
                  maxLength={1000}
                  rows={3}
                />
              </label>
            )}
            <label className="flex gap-2">
              <input type="checkbox" required />
              {c('confirm')}
            </label>
          </fieldset>
          <div className="mh-inline">
            <Button
              variant="primary"
              type="submit"
              loading={busy}
              disabled={placement && !selected}
            >
              {c(uncertain ? 'retry' : 'actions.' + action)}
            </Button>
            {problem && (
              <Button onClick={refresh} disabled={busy}>
                {c('refresh')}
              </Button>
            )}
          </div>
        </form>
      </div>
    </Dialog>
  );
}
