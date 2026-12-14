import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/Button.jsx';
import { Card } from '../../../components/Card.jsx';
import { Dialog } from '../../../components/overlays/Overlays.jsx';
import { formatOperationalDate } from '../../../utils/date-time.js';
import { appointmentWrite } from '../../auth/login-api.js';
import { useSession } from '../../auth/SessionProvider.jsx';
import { DirectoryStep, ScheduleStep } from './BookingSteps.jsx';
import {
  AppointmentLink,
  AppointmentSummary,
  can,
  errorKey,
  root,
  useBookingCopy,
} from './Shared.jsx';

import { bookingPayload, changeDraft, emptyDraft } from './state.js';

export function BookingFlow({
  profile,
  context,
  maxDays,
  initialRef,
  pageRoot,
}) {
  const { copy, language } = useBookingCopy();
  const session = useSession();
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState(emptyDraft);
  const [receipt, setReceipt] = useState();
  const [error, setError] = useState();
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [abandon, setAbandon] = useState(false);
  const [calendar, refreshCalendar] = useState(0);
  const heading = useRef(null);
  const flight = useRef(null);
  const intent = useRef(null);
  const { service, doctor, date, slot, reason, acknowledged } = draft;
  const dirty = Boolean((service || reason || uncertain) && !receipt);
  useEffect(() => () => flight.current?.abort(), []);
  useEffect(() => {
    heading.current?.focus();
  }, [step, receipt]);
  useEffect(() => {
    if (!dirty) return;
    const unload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const leave = (event) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      )
        return;
      const link = event.target.closest?.('a[href]');
      if (
        !link ||
        link.target === '_blank' ||
        link.hasAttribute('data-abandon') ||
        link.pathname === window.location.pathname
      )
        return;
      if (!window.confirm(copy('abandonDescription'))) event.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', leave, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', leave, true);
    };
  }, [dirty, language, copy]);

  function update(patch) {
    intent.current = null;
    setDraft((current) => changeDraft(current, patch));
    setError(undefined);
  }

  async function submit(event) {
    event.preventDefault();
    if (
      !acknowledged ||
      !slot ||
      !can(profile, 'REQUEST_APPOINTMENT') ||
      flight.current
    )
      return;
    intent.current ??= bookingPayload(profile, draft, crypto.randomUUID());
    const controller = new AbortController();
    flight.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const result = await appointmentWrite(
        root,
        intent.current,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (
        !/^MH-A-\d{6,16}$/.test(result?.appointmentId) ||
        !result.service ||
        !result.requested?.start ||
        !result.status
      )
        throw new Error('Invalid booking receipt');
      setReceipt(result);
      setDraft(emptyDraft);
      intent.current = null;
      setUncertain(false);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure.status === 401) void session.refresh(true);
      if (failure.code === 'APPOINTMENT_NOT_FOUND') void context.refresh();
      if (!failure.status || failure.status >= 500 || uncertain) {
        setUncertain(true);
      } else if (
        failure.code === 'AVAILABILITY_SERVICE_UNAVAILABLE' ||
        failure.code === 'APPOINTMENT_SERVICE_DURATION_CHANGED'
      ) {
        update({ service: null });
        setStep(2);
      } else if (failure.code === 'AVAILABILITY_DOCTOR_UNAVAILABLE') {
        update({ doctor: null });
        setStep(3);
      } else if (
        [
          'APPOINTMENT_SLOT_UNAVAILABLE',
          'APPOINTMENT_TIME_ELAPSED',
          'INVALID_AVAILABILITY_GRID',
        ].includes(failure.code)
      ) {
        update({ slot: null });
        refreshCalendar((current) => current + 1);
        setStep(4);
      }
      setError(failure);
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        flight.current = null;
      }
    }
  }

  if (receipt)
    return (
      <Card className="p-4 sm:p-6">
        <h2 className="text-card font-bold mb-3" ref={heading} tabIndex={-1}>
          {copy('submitted')}
        </h2>
        <AppointmentSummary row={receipt} profile={profile} details />
        <div className="mh-inline mt-4">
          {can(profile, 'VIEW_APPOINTMENTS') && (
            <AppointmentLink
              primary
              to={pageRoot + '/' + receipt.appointmentId}
            >
              {copy('viewAppointment')}
            </AppointmentLink>
          )}
          <AppointmentLink to={pageRoot}>{copy('returnList')}</AppointmentLink>
        </div>
      </Card>
    );

  const invalidReason = /[<>\p{Cc}\p{Cf}]/u.test(reason.trim());
  const advance = [
    false,
    can(profile, 'REQUEST_APPOINTMENT'),
    service,
    doctor,
    slot,
    !invalidReason,
  ][step];
  return (
    <div className="booking-layout">
      <div className="panel p-4 sm:p-6 min-w-0">
        <ol className="booking-progress" aria-label={copy('bookingSteps')}>
          {Array.from({ length: 6 }, (_, i) => i + 1).map((index) => (
            <li key={index} aria-current={index === step ? 'step' : undefined}>
              <span aria-hidden="true">{index < step ? '✓' : index}</span>
              <span
                className={
                  index === step ? 'booking-current' : 'booking-step-label'
                }
              >
                {copy('step.' + index)}
              </span>
              {index < step && (
                <span className="sr-only">{copy('stepComplete')}</span>
              )}
            </li>
          ))}
        </ol>
        <h2 ref={heading} tabIndex={-1} className="font-bold text-card mb-4">
          {copy('step.' + step)}
        </h2>
        {error && (
          <p className="mb-3" role="alert">
            {copy(errorKey(error))}
          </p>
        )}
        {step === 1 && (
          <div className="mh-stack">
            <p>{copy('selectProfile')}</p>
            {profile && (
              <p className="font-semibold">
                {copy(profile.kind === 'own' ? 'forSelf' : 'forDependent', {
                  name: profile.displayName,
                })}
              </p>
            )}
            {!advance && <p role="status">{copy('chooseBookingProfile')}</p>}
            <p>{copy('nonEmergency')}</p>
          </div>
        )}
        {step === 2 && (
          <DirectoryStep
            {...{ profile, initialRef }}
            refreshContext={context.refresh}
            selected={service}
            choose={(value) => update({ service: value })}
          />
        )}
        {step === 3 && (
          <DirectoryStep
            doctor
            {...{ profile, service }}
            refreshContext={context.refresh}
            selected={doctor}
            choose={(value) => update({ doctor: value })}
          />
        )}
        {step === 4 && (
          <ScheduleStep
            key={calendar}
            {...{ maxDays, profile, service, doctor, date, slot }}
            refreshContext={context.refresh}
            selectDate={(value) => update({ date: value })}
            selectSlot={(value) => update({ slot: value })}
          />
        )}
        {step === 5 && (
          <div className="mh-stack">
            <label htmlFor="visit-reason">{copy('optionalReason')}</label>
            <textarea
              className="mh-control"
              id="visit-reason"
              value={reason}
              rows={4}
              maxLength={500}
              aria-describedby={
                invalidReason
                  ? 'visit-reason-help visit-reason-error'
                  : 'visit-reason-help'
              }
              aria-invalid={invalidReason || undefined}
              onChange={(event) => update({ reason: event.target.value })}
            />
            <p id="visit-reason-help" className="text-small text-muted">
              {copy('reasonHelp')}
            </p>
            {invalidReason && (
              <p id="visit-reason-error" role="alert">
                {copy('reasonInvalid')}
              </p>
            )}
            {service.preparation && (
              <div>
                <h3 className="font-semibold">{copy('preparation')}</h3>
                <p className="whitespace-pre-wrap break-words">
                  {service.preparation}
                </p>
              </div>
            )}
          </div>
        )}
        {step === 6 && (
          <form className="mh-stack" onSubmit={submit}>
            <p>{copy('reviewHelp')}</p>
            <DraftSummary {...{ profile, service, doctor, slot }} />
            {reason.trim() && (
              <p className="whitespace-pre-wrap break-words">
                {copy('reason')} · {reason.trim()}
              </p>
            )}
            <label className="booking-option">
              <input
                type="checkbox"
                checked={acknowledged}
                disabled={busy || uncertain}
                onChange={(event) =>
                  update({ acknowledged: event.target.checked })
                }
              />
              <span>{copy('acknowledge')}</span>
            </label>
            {uncertain && <p role="alert">{copy('uncertain')}</p>}
            <div className="mh-inline">
              <Button
                type="submit"
                disabled={!acknowledged}
                loading={busy}
                variant="primary"
              >
                {copy(uncertain ? 'retrySame' : 'submit')}
              </Button>
            </div>
          </form>
        )}
        <div className="booking-actions mh-inline">
          {step > 1 && (
            <Button
              disabled={busy || uncertain}
              onClick={() => {
                setError(undefined);
                setStep(step - 1);
              }}
            >
              {copy('back')}
            </Button>
          )}
          {step < 6 && (
            <Button
              variant="primary"
              disabled={!advance}
              onClick={() => {
                setError(undefined);
                setStep(step + 1);
              }}
            >
              {copy('continue')}
            </Button>
          )}
          {dirty && (
            <Dialog
              title={copy('abandon')}
              description={copy('abandonDescription')}
              open={abandon}
              onOpenChange={setAbandon}
              trigger={<Button disabled={busy}>{copy('abandon')}</Button>}
            >
              <div className="mh-inline">
                <Button onClick={() => setAbandon(false)}>
                  {copy('keepDraft')}
                </Button>
                <AppointmentLink to={pageRoot} data-abandon>
                  {copy('returnList')}
                </AppointmentLink>
              </div>
            </Dialog>
          )}
        </div>
      </div>
      {step !== 6 && (profile || service || slot) && (
        <aside className="panel p-4 min-w-0">
          <DraftSummary {...{ profile, service, doctor, slot }} />
        </aside>
      )}
    </div>
  );
}

function DraftSummary({ profile, service, doctor, slot }) {
  const { copy, language } = useBookingCopy();
  return (
    <section aria-label={copy('summary')}>
      <h3 className="font-bold mb-2">{copy('summary')}</h3>
      <dl className="booking-summary">
        {profile && (
          <div>
            <dt>{copy('recipient')}</dt>
            <dd>{profile.displayName}</dd>
          </div>
        )}
        {service && (
          <div>
            <dt>{copy('service')}</dt>
            <dd>
              {service.name} ·{' '}
              {copy('minutes', {
                count: slot?.duration ?? service.durationMinutes,
              })}
            </dd>
          </div>
        )}
        {doctor && (
          <div>
            <dt>{copy('preference')}</dt>
            <dd>{doctor === 'any' ? copy('anyDoctor') : doctor.displayName}</dd>
          </div>
        )}
        {slot && (
          <div>
            <dt>{copy('requested')}</dt>
            <dd>
              {formatOperationalDate(new Date(slot.start), language)} ·{' '}
              {copy('manila')}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
