import { useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Textarea, TextInput } from '../../components/forms/Fields.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import {
  formatCalendarRange,
  manilaTimestamp,
  operationalCalendarDate,
  parseCalendarDate,
  shiftDate,
} from '../../utils/date-time.js';
import { useTranslation } from 'react-i18next';
import { appointmentStatuses } from '@manito/shared';
import {
  DoctorLink,
  Empty,
  Filter,
  PageHeading,
  Status,
  useDoctorCopy,
} from './common.jsx';
import { changeTypes } from './workspace.js';

export function monday(value) {
  return shiftDate(value, -((parseCalendarDate(value).getUTCDay() + 6) % 7));
}

function AvailabilityForm({ day, workspace, act, close }) {
  const { d } = useDoctorCopy();
  const [values, setValues] = useState({
    date: day,
    start: '',
    end: '',
    type: 'unavailable',
    reason: '',
  });
  const [failure, setFailure] = useState(null);
  const conflicting =
    values.start < values.end ? workspace.conflicts(values) : [];
  const field = (name, type) => ({
    type,
    label: d(name === 'start' ? 'startTime' : name),
    value: values[name],
    required: true,
    onChange: (event) => setValues({ ...values, [name]: event.target.value }),
    error: failure?.fields?.includes(name) ? d(failure.error) : undefined,
  });
  return (
    <form
      className="mh-stack mt-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const result = act('request', values);
        if (result.error) setFailure(result);
        else close();
      }}
    >
      <TextInput {...field('date', 'date')} />
      <div className="doctor-filters">
        <TextInput {...field('start', 'time')} />
        <TextInput {...field('end', 'time')} />
      </div>
      <Filter
        label={d('changeType')}
        value={values.type}
        onChange={(type) => setValues({ ...values, type })}
        options={changeTypes.map((type) => [type, d(`block.${type}`)])}
      />
      <Textarea {...field('reason')} maxLength={400} />
      {conflicting.length > 0 && (
        <p role="status" className="doctor-notice">
          {d('conflict', { ids: conflicting.join(', ') })}
        </p>
      )}
      <Button type="submit" variant="primary">
        {d('submitRequest')}
      </Button>
    </form>
  );
}

function Availability({ day, workspace, act }) {
  const { d, date, clock } = useDoctorCopy();
  const [open, setOpen] = useState(false);
  const requests = workspace.requests();
  return (
    <SectionCard
      title={d('requests')}
      description={d('requestsHelp')}
      actions={
        <Dialog
          title={d('requestChange')}
          description={d('requestsHelp')}
          open={open}
          onOpenChange={setOpen}
          trigger={<Button>{d('requestChange')}</Button>}
        >
          {open && (
            <AvailabilityForm
              {...{ day, workspace, act }}
              close={() => setOpen(false)}
            />
          )}
        </Dialog>
      }
    >
      {requests.length ? (
        <ul className="doctor-list">
          {requests.map((entry) => (
            <li className="doctor-row" key={entry.id}>
              <div>
                <p className="font-bold">
                  {d(`block.${entry.type}`)} · {date(entry.date)}
                </p>
                <p>
                  {clock(entry.start)} – {clock(entry.end)} · {entry.id}
                </p>
                {entry.conflicts.length > 0 && (
                  <p className="text-small">
                    {d('conflict', { ids: entry.conflicts.join(', ') })}
                  </p>
                )}
              </div>
              <p>{d(entry.status)}</p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty label="emptyRequests" />
      )}
    </SectionCard>
  );
}

const minutes = (time) => {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
};

function ScheduleDay({ value, now, events, selected, today }) {
  const { d, date, clock, timeNow } = useDoctorCopy();
  const marker = value === today;
  return (
    <section
      className="doctor-day"
      aria-label={date(value, 'full')}
      data-selected={selected}
    >
      <h3 className="font-bold">{date(value, 'full')}</h3>
      <p className="text-small text-muted">
        {[marker && d('today'), selected && d('selected')]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <div className="doctor-day-agenda">
        {events.length ? (
          events.map((entry) => (
            <ScheduleEvent key={entry.id ?? entry.start} {...{ entry, now }} />
          ))
        ) : (
          <p className="text-small text-muted">{d('emptySchedule')}</p>
        )}
      </div>
      {events.length > 0 && (
        <div className="doctor-day-track" aria-hidden="true">
          {['08:00', '12:00', '17:30'].map((time) => (
            <span
              key={time}
              style={{ top: `${((minutes(time) - 480) / 570) * 100}%` }}
            >
              {clock(time)}
            </span>
          ))}
          {events.map((entry) => (
            <i
              key={entry.id ?? entry.start}
              data-kind={entry.id ? 'appointment' : entry.type}
              style={{
                top: `${((minutes(entry.start) - 480) / 570) * 100}%`,
                height: `${((minutes(entry.end) - minutes(entry.start)) / 570) * 100}%`,
              }}
            />
          ))}
          {marker &&
            now >= new Date(manilaTimestamp(value, '08:00')) &&
            now <= new Date(manilaTimestamp(value, '17:30')) && (
              <b
                style={{
                  top: `${((now - new Date(manilaTimestamp(value, '08:00'))) / 34200000) * 100}%`,
                }}
              />
            )}
        </div>
      )}
      {marker && (
        <p className="doctor-now text-small">
          {d('now', { time: timeNow(now) })}
        </p>
      )}
    </section>
  );
}

function ScheduleEvent({ entry, now }) {
  const { d, clock } = useDoctorCopy();
  return (
    <div
      className="doctor-slot"
      data-kind={entry.id ? 'appointment' : entry.type}
    >
      <p className="text-small font-semibold">
        {clock(entry.start)} – {clock(entry.end)}
      </p>
      {entry.id ? (
        <>
          <p>{entry.name}</p>
          <Status {...{ entry, now }} />
          <DoctorLink
            to={`appointments/${entry.id}`}
            aria-label={`${d('viewAppointment')} ${entry.id}`}
          >
            {entry.id}
          </DoctorLink>
        </>
      ) : (
        <p>{d(`block.${entry.type}`)}</p>
      )}
    </div>
  );
}

export function Schedule({ workspace, now, act, view, setView }) {
  const { d, date } = useDoctorCopy();
  const { i18n } = useTranslation();
  const today = operationalCalendarDate(now);
  const [day, setDay] = useState(today);
  const week = view === 'week';
  const first = week ? monday(day) : day;
  const days = Array.from({ length: week ? 7 : 1 }, (_, offset) =>
    shiftDate(first, offset),
  );
  const move = (direction) => setDay(shiftDate(day, direction * days.length));
  const events = [
    ...workspace.blocks(),
    ...workspace
      .appointments()
      .filter(({ status }) => status !== 'pending' && status !== 'declined'),
  ].sort((a, b) => a.start.localeCompare(b.start));
  const heading = week
    ? formatCalendarRange(first, days.at(-1), i18n.resolvedLanguage)
    : date(day, 'full');
  return (
    <>
      <PageHeading title={d('nav.schedule')} description={d('scheduleIntro')} />
      <SectionCard title={heading}>
        <div className="doctor-filters">
          <div className="mh-inline">
            <Button onClick={() => move(-1)}>{d('previous')}</Button>
            <Button onClick={() => setDay(today)}>{d('today')}</Button>
            <Button onClick={() => move(1)}>{d('nextPeriod')}</Button>
          </div>
          <TextInput
            label={d('date')}
            type="date"
            value={day}
            onChange={(event) =>
              parseCalendarDate(event.target.value) &&
              setDay(event.target.value)
            }
          />
          <Filter
            label={d('calendarView')}
            value={view}
            onChange={setView}
            options={['day', 'week'].map((value) => [value, d(value)])}
          />
        </div>
        <p className="text-small text-muted my-3">
          {d('legend')} ·{' '}
          {[
            'approved',
            ...appointmentStatuses.filter(
              (status) => !['approved', 'pending', 'declined'].includes(status),
            ),
          ]
            .map((status) => d(`status.${status}`))
            .join(' · ')}
        </p>
        <div className="doctor-calendar" data-week={week}>
          {days.map((value) => (
            <ScheduleDay
              key={value}
              {...{ value, now, today }}
              selected={day === value}
              events={events.filter(({ date }) => date === value)}
            />
          ))}
        </div>
      </SectionCard>
      <Availability {...{ day, workspace, act }} />
    </>
  );
}
