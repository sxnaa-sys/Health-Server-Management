import { useState } from 'react';
import { Button } from '../../../components/Button.jsx';
import { paths, url } from '../../service-access/Shared.jsx';
import {
  formatCalendarDate,
  formatClockTime,
  interfaceLocale,
  operationalCalendarDate,
  shiftDate,
} from '../../../utils/date-time.js';
import { calendarDays } from './state.js';
import {
  DataState,
  root,
  useBookingCopy,
  useContextError,
  useBookingRead as useRead,
} from './Shared.jsx';

export function DirectoryStep({
  profile,
  doctor,
  service,
  selected,
  initialRef,
  choose,
  refreshContext,
}) {
  const { copy } = useBookingCopy();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const base = paths.directory + (doctor ? 'doctors' : 'services');
  const filters = {
    profile: profile.id,
    search,
    page,
    ...(doctor && { service: service.ref }),
  };
  const state = useRead(url(base, filters), revision);
  const suggested = useRead(
    !doctor && initialRef
      ? url(base + '/' + initialRef, { profile: profile.id })
      : null,
    revision,
  );
  useContextError(state.error ?? suggested.error, refreshContext);
  const option = (item) => {
    const usable = doctor || item.deliverable;
    return (
      <li key={item.ref}>
        <label className="booking-option">
          <input
            type="radio"
            name={doctor ? 'doctor' : 'service'}
            checked={selected?.ref === item.ref}
            disabled={!usable}
            onChange={() => choose(item)}
          />
          <span>
            <strong>{item.displayName ?? item.name}</strong>
            {!doctor && (
              <span className="block text-small">
                {copy('minutes', { count: item.durationMinutes })} ·{' '}
                {usable ? item.category : copy('unavailableService')}
              </span>
            )}
            {doctor && item.professionalTitle && (
              <span className="block text-small">{item.professionalTitle}</span>
            )}
            {!doctor && item.description && (
              <span className="block text-small">{item.description}</span>
            )}
          </span>
        </label>
      </li>
    );
  };
  return (
    <div className="mh-stack">
      <form
        className="mh-inline"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch(text.trim());
          setPage(1);
        }}
      >
        <label htmlFor="booking-search">
          {copy(doctor ? 'searchDoctors' : 'searchServices')}
        </label>
        <input
          id="booking-search"
          className="mh-control"
          maxLength={120}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit">{copy('search')}</Button>
      </form>
      <fieldset className="mh-stack">
        <legend className="font-semibold">
          {copy(doctor ? 'preference' : 'service')}
        </legend>
        <ul className="mh-stack">
          {doctor && (
            <li>
              <label className="booking-option">
                <input
                  type="radio"
                  name="doctor"
                  checked={selected === 'any'}
                  onChange={() => choose('any')}
                />
                <span>
                  <strong>{copy('anyDoctor')}</strong>
                  <span className="block text-small">{copy('anyHelp')}</span>
                </span>
              </label>
            </li>
          )}
          {suggested.data && option(suggested.data)}
        </ul>
        <DataState
          state={state}
          reload={() => setRevision((value) => value + 1)}
        >
          {(data) => (
            <>
              {!data.rows.length && (
                <p role="status">
                  {copy(doctor ? 'emptyDoctors' : 'emptyServices')}
                </p>
              )}
              <ul className="mh-stack">
                {data.rows
                  .filter(({ ref }) => ref !== suggested.data?.ref)
                  .map(option)}
              </ul>
              {(data.page > 1 || data.hasNext) && (
                <div className="mh-inline">
                  <Button
                    disabled={data.page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    {copy('previous')}
                  </Button>
                  <span>{copy('page', { page: data.page })}</span>
                  <Button
                    disabled={!data.hasNext}
                    onClick={() => setPage(page + 1)}
                  >
                    {copy('next')}
                  </Button>
                </div>
              )}
            </>
          )}
        </DataState>
      </fieldset>
    </div>
  );
}

function moveMonth(month, offset) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function ScheduleStep({
  maxDays,
  profile,
  service,
  doctor,
  date,
  slot,
  selectDate,
  selectSlot,
  refreshContext,
}) {
  const { copy, language } = useBookingCopy();
  const today = operationalCalendarDate();
  const [month, setMonth] = useState(date?.slice(0, 7) ?? today.slice(0, 7));
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const { days, first, total, remaining } = calendarDays(
    month,
    today,
    maxDays,
    offset,
  );
  const filters = {
    patientProfileId: profile.id,
    serviceRef: service.ref,
    preferredDoctorRef: doctor === 'any' ? undefined : doctor?.ref,
  };
  const dates = useRead(
    days.length
      ? url(root + '/availability/dates', {
          ...filters,
          fromDate: first,
          toDate: days.at(-1),
        })
      : null,
    revision,
  );
  const daily = useRead(
    date ? url(root + '/availability/daily', { ...filters, date }) : null,
    revision,
  );
  useContextError(dates.error ?? daily.error, refreshContext);
  function changeMonth(direction) {
    setMonth(moveMonth(month, direction));
    setOffset(0);
    selectDate(undefined);
  }
  const start = new Date(month + '-01T00:00:00Z');
  const weekdays = new Intl.DateTimeFormat(interfaceLocale(language), {
    weekday: 'short',
    timeZone: 'UTC',
  });
  const monthLabel = new Intl.DateTimeFormat(interfaceLocale(language), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(start);
  const permitted = new Set(dates.data?.availableDates ?? []);
  return (
    <div className="mh-stack">
      <p>{copy('manila')}</p>
      <div className="booking-month">
        <Button
          aria-label={copy('previousMonth')}
          disabled={month <= today.slice(0, 7)}
          onClick={() => changeMonth(-1)}
        >
          ‹
        </Button>
        <h3 className="font-semibold" aria-live="polite">
          {monthLabel}
        </h3>
        <Button
          aria-label={copy('nextMonth')}
          disabled={month >= '9998-12'}
          onClick={() => changeMonth(1)}
        >
          ›
        </Button>
      </div>
      {remaining > maxDays && (
        <div className="mh-inline">
          <Button
            disabled={offset === 0}
            onClick={() => {
              setOffset(Math.max(0, offset - maxDays));
              selectDate(undefined);
            }}
          >
            {copy('previousDates')}
          </Button>
          <Button
            disabled={offset + maxDays >= remaining}
            onClick={() => {
              setOffset(offset + maxDays);
              selectDate(undefined);
            }}
          >
            {copy('nextDates')}
          </Button>
        </div>
      )}
      <div
        className="booking-calendar"
        role="group"
        aria-label={monthLabel}
        aria-busy={!dates.data && !dates.error}
      >
        {Array.from({ length: 7 }, (_, index) => (
          <span key={'weekday-' + index} className="booking-weekday">
            {weekdays.format(new Date(Date.UTC(2024, 8, 1 + index)))}
          </span>
        ))}
        {Array.from({ length: start.getUTCDay() }, (_, index) => (
          <span aria-hidden="true" key={'blank-' + index} />
        ))}
        {Array.from({ length: total }, (_, index) => {
          const day = shiftDate(month + '-01', index);
          return (
            <Button
              className="booking-day"
              key={day}
              disabled={!permitted.has(day)}
              aria-pressed={date === day}
              aria-label={formatCalendarDate(day, language, 'full')}
              variant={date === day ? 'primary' : 'outline'}
              onClick={() => selectDate(day)}
            >
              {index + 1}
            </Button>
          );
        })}
      </div>
      <DataState
        state={dates}
        reload={() => {
          selectDate(undefined);
          setRevision(revision + 1);
        }}
      >
        {(data) =>
          data.availableDates.length ? (
            <p>{copy('selectDate')}</p>
          ) : (
            <p role="status">{copy('emptyDates')}</p>
          )
        }
      </DataState>
      {date && (
        <fieldset className="mh-stack">
          <legend className="font-semibold">
            {copy('selectTime')} · {formatCalendarDate(date, language)}
          </legend>
          <DataState
            state={daily}
            reload={() => {
              selectSlot(undefined);
              setRevision(revision + 1);
            }}
          >
            {(data) =>
              data.slots.length ? (
                <div className="booking-times">
                  {data.slots.map((item) => (
                    <label className="booking-option" key={item.start}>
                      <input
                        type="radio"
                        name="time"
                        checked={slot?.start === item.start}
                        onChange={() =>
                          selectSlot({
                            ...item,
                            duration: data.durationMinutes,
                          })
                        }
                      />
                      <span>
                        {formatClockTime(item.localStart, language)}–
                        {item.localEnd === '24:00'
                          ? copy('midnight')
                          : formatClockTime(item.localEnd, language)}{' '}
                        <span className="block text-small">
                          {copy('minutes', { count: data.durationMinutes })}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p role="status">{copy('emptyTimes')}</p>
              )
            }
          </DataState>
        </fieldset>
      )}
    </div>
  );
}
