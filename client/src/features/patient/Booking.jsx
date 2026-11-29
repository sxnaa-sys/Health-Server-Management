import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import {
  AppointmentSlotPicker,
  DatePicker,
} from '../../components/scheduling/Scheduling.jsx';
import { operationalCalendarDate, shiftDate } from '../../utils/date-time.js';
import { account, preferredDoctors, types } from './workspace.js';
import {
  base,
  Facts,
  Heading,
  PatientLink,
  ScheduleText,
  Status,
  usePatientCopy,
} from './ui.jsx';

export function ScheduleFields({ workspace, now, value, onChange, error }) {
  const { p } = usePatientCopy();
  const today = operationalCalendarDate(now);
  const dates = Array.from({ length: 11 }, (_, index) =>
    shiftDate(today, index),
  );
  const unavailable = dates.filter((date) => !workspace.slots(date).length);
  return (
    <div className="mh-stack">
      <DatePicker
        label={p('preferredDate')}
        required
        value={value.date}
        min={today}
        max={dates.at(-1)}
        disabledDates={unavailable}
        availableDates={dates.filter((date) => !unavailable.includes(date))}
        onChange={(date) => onChange({ date, time: '' })}
        helper={p('syntheticSlots')}
      />
      {value.date && (
        <AppointmentSlotPicker
          label={p('preferredTime')}
          slots={workspace.slots(value.date)}
          value={value.time}
          onChange={(time) => onChange({ time })}
        />
      )}
      {error && (
        <p role="alert" className="patient-warning">
          {p(error)}
        </p>
      )}
    </div>
  );
}

const fresh = () => ({ type: '', doctor: '', date: '', time: '' });
export function Booking({ workspace, now, run, setDirty, switchProfile }) {
  const { p } = usePatientCopy();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState(() => ({
    ...fresh(),
    patientId: workspace.profile().id,
  }));
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const token = useRef({});
  const stepFocus = useRef(null);
  useEffect(() => {
    if (step || result) stepFocus.current?.focus();
  }, [step, result]);
  useEffect(() => () => setDirty(false), [setDirty]);
  const profiles = workspace.eligible();
  const selected = profiles.find(({ id }) => id === values.patientId);

  function setFields(delta) {
    setValues((current) => ({ ...current, ...delta }));
    setError('');
    setDirty(true);
  }
  function choosePatient(id) {
    if (id === values.patientId) return;
    if ((values.type || values.date) && !window.confirm(p('discard'))) return;
    setFields({ ...fresh(), patientId: id });
  }
  function move(next) {
    setError('');
    setStep(next);
  }
  function continueBooking() {
    if (step === 0 && !selected) return setError('invalidBooking');
    if (step === 1 && !types.includes(values.type))
      return setError('chooseVisit');
    if (
      step === 3 &&
      !workspace.slots(values.date).some(({ id }) => id === values.time)
    )
      return setError('slotUnavailable');
    move(step + 1);
  }
  function submit() {
    const response = run('book', values, token.current);
    if (response.error) {
      move(3);
      setError(response.error);
      return;
    }
    setDirty(false);
    switchProfile(response.patientId, true);
    setResult(response);
  }
  if (result)
    return (
      <>
        <div tabIndex={-1} ref={stepFocus}>
          <Heading description={p('submittedHelp')}>{p('submitted')}</Heading>
        </div>
        <SectionCard title={result.id}>
          <Facts
            rows={[
              [p('requested'), <ScheduleText value={values} />],
              [p('statusLabel'), <Status status="pending" />],
            ]}
          />
          <div className="mh-inline mt-4">
            <PatientLink primary to="appointments">
              {p('nav.appointments')}
            </PatientLink>
            <PatientLink to="dashboard">{p('nav.dashboard')}</PatientLink>
          </div>
        </SectionCard>
      </>
    );
  return (
    <>
      <Heading description={p('approvalHelp')}>{p('book')}</Heading>
      <ol className="patient-progress" aria-label={p('bookingProgress')}>
        {Array.from({ length: 5 }, (_, index) => (
          <li key={index} aria-current={step === index ? 'step' : undefined}>
            <span>{index + 1}</span> {p(`step.${index}`)}
          </li>
        ))}
      </ol>
      <SectionCard
        title={
          <span tabIndex={-1} ref={stepFocus}>
            {p(`step.${step}`)}
          </span>
        }
      >
        {step < 3 && (
          <fieldset className="patient-choice">
            <legend className="sr-only">{p(`step.${step}`)}</legend>
            {(step === 0
              ? profiles.map(({ id, name, relation }) => [
                  id,
                  `${name} · ${p(`relation.${relation}`)} · ${id}`,
                ])
              : step === 1
                ? types.map((id) => [id, p(`type.${id}`)])
                : [
                    ['', p('anyDoctor')],
                    ...preferredDoctors(values.type).map((id) => [id, id]),
                  ]
            ).map(([id, label]) => {
              const key = ['patientId', 'type', 'doctor'][step];
              return (
                <label key={id}>
                  <input
                    type="radio"
                    name={key}
                    checked={values[key] === id}
                    onChange={() =>
                      step === 0
                        ? choosePatient(id)
                        : setFields(
                            step === 1
                              ? { type: id, doctor: '' }
                              : { doctor: id },
                          )
                    }
                  />
                  {label}
                </label>
              );
            })}
            {step === 2 && <p className="text-muted">{p('doctorHelp')}</p>}
          </fieldset>
        )}
        {step === 3 && (
          <ScheduleFields
            {...{ workspace, now, value: values, error }}
            onChange={setFields}
          />
        )}
        {step === 4 && (
          <>
            <Facts
              rows={[
                [p('patient'), selected?.name],
                [p('visit'), p(`type.${values.type}`)],
                [p('preferredDoctor'), values.doctor || p('anyDoctor')],
                [p('requested'), <ScheduleText value={values} />],
                [p('mobile'), account.mobile],
              ]}
            />
            <div className="mh-inline mt-4">
              {[0, 1, 2, 3].map((index) => (
                <Button key={index} onClick={() => move(index)}>
                  {p('editStep', { step: p(`step.${index}`) })}
                </Button>
              ))}
            </div>
            <p className="patient-note mt-4">{p('approvalHelp')}</p>
          </>
        )}
        {error && step !== 3 && (
          <p role="alert" className="patient-warning mt-3">
            {p(error)}
          </p>
        )}
        <div className="mh-inline mt-5">
          {step > 0 && (
            <Button onClick={() => move(step - 1)}>{p('back')}</Button>
          )}
          <Button
            variant="primary"
            onClick={step === 4 ? submit : continueBooking}
          >
            {p(step === 4 ? 'submitBooking' : 'continue')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              if (
                (step === 0 && !values.type && !values.date) ||
                window.confirm(p('discard'))
              ) {
                setDirty(false);
                navigate(`${base}/appointments`);
              }
            }}
          >
            {p('cancelBooking')}
          </Button>
        </div>
      </SectionCard>
    </>
  );
}
