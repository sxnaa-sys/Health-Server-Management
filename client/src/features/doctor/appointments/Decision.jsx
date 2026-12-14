import { useRef, useState } from 'react';
import { Button } from '../../../components/Button.jsx';
import { Dialog } from '../../../components/overlays/Overlays.jsx';
import { useSession } from '../../auth/SessionProvider.jsx';
import { appointmentWrite } from '../../auth/login-api.js';
import { useAppointmentCopy } from './shared.js';

export function AppointmentDecision({
  row,
  path,
  action,
  done,
  refresh,
  onLoss,
}) {
  const { c, status, clinical, instant, time, error } = useAppointmentCopy();
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState();
  const [uncertain, setUncertain] = useState(false);
  const inFlight = useRef(false);
  const attempt = useRef();
  async function submit(event) {
    event.preventDefault();
    if (inFlight.current) return;
    const data = new FormData(event.currentTarget);
    attempt.current ??= {
      version: row.version,
      confirmed: true,
      key: crypto.randomUUID(),
      ...(action === 'no-show' && { reason: data.get('reason') }),
    };
    inFlight.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      const response = await appointmentWrite(
        path + '/' + action,
        attempt.current,
      );
      attempt.current = undefined;
      setUncertain(false);
      setOpen(false);
      done(response);
    } catch (failure) {
      if (failure.status === 401) void session.refresh(true);
      if ([401, 404].includes(failure.status)) onLoss(failure);
      if (!failure.status || failure.status >= 500) setUncertain(true);
      else if (!uncertain) attempt.current = undefined;
      setProblem(failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={c('actions.' + action)}
      description={c('help.' + action)}
      open={open}
      onOpenChange={(value) => {
        if (!busy && !uncertain) {
          setOpen(value);
          setProblem(undefined);
        }
      }}
      trigger={<Button>{c('actions.' + action)}</Button>}
    >
      <form className="mh-stack" onSubmit={submit}>
        <p className="font-semibold break-words">
          {row.appointmentId} · {row.patient?.name ?? c('historicalPatient')} ·{' '}
          {row.service.name}
        </p>
        <p>
          {row.doctor} · {status(row.status)}
        </p>
        <p>
          {instant(row.scheduled.start)} – {time(row.scheduled.end)}
        </p>
        {row.consultation && (
          <p>
            {c('consultation')} · {clinical(row.consultation.status)}
          </p>
        )}
        {problem && <p role="alert">{error(problem)}</p>}
        {uncertain && <p role="status">{c('uncertain')}</p>}
        <fieldset className="mh-stack" disabled={busy || uncertain}>
          {action === 'no-show' && (
            <label>
              {c('reason')}{' '}
              <textarea
                name="reason"
                className="mh-control block w-full"
                required
                maxLength={500}
              />
            </label>
          )}
          <label className="flex gap-2">
            <input type="checkbox" required /> {c('confirm')}
          </label>
        </fieldset>
        <div className="mh-inline">
          <Button
            type="submit"
            loading={busy}
            disabled={Boolean(problem?.status === 409 && !uncertain)}
          >
            {uncertain ? c('retry') : c('actions.' + action)}
          </Button>
          {problem && <Button onClick={refresh}>{c('refresh')}</Button>}
        </div>
      </form>
    </Dialog>
  );
}
