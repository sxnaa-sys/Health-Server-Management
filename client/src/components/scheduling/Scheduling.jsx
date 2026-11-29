import { useId, useState } from 'react';
import { DayPicker } from 'react-day-picker';
import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../Button.jsx';
import { Badge } from '../data-display/Identity.jsx';
import {
  FormDescription,
  FormMessage,
  RequiredIndicator,
} from '../forms/Fields.jsx';
import { Select } from '../forms/Selection.jsx';
import { Popover } from '../overlays/Overlays.jsx';
import {
  formatCalendarDate,
  formatClockTime,
  interfaceLocale,
  operationalCalendarDate,
  parseCalendarDate,
  toCalendarDate,
} from '../../utils/date-time.js';
import 'react-day-picker/style.css';
import './calendar.css';

export function Calendar({
  value,
  onChange,
  min,
  max,
  disabledDates = [],
  availableDates = [],
  label,
  autoFocus = false,
}) {
  const { t, i18n } = useTranslation();
  const locale = interfaceLocale(i18n.resolvedLanguage);
  // DayPicker returns dates whose calendar fields belong to its configured zone.
  // Rebuild a native UTC Date before passing those fields to Intl.
  const calendarDay = (date) =>
    new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const fmt = (date, options) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
      calendarDay(date),
    );
  const today = parseCalendarDate(operationalCalendarDate());
  const start =
    parseCalendarDate(min) ??
    new Date(Date.UTC(today.getUTCFullYear() - 125, 0, 1));
  const end =
    parseCalendarDate(max) ??
    new Date(Date.UTC(today.getUTCFullYear() + 10, 11, 31));
  return (
    <DayPicker
      className="mh-calendar"
      mode="single"
      role="group"
      lang={locale}
      timeZone="UTC"
      captionLayout="dropdown"
      navLayout="after"
      aria-label={label ?? t('ui.calendar')}
      today={today}
      startMonth={start}
      endMonth={end}
      selected={parseCalendarDate(value)}
      defaultMonth={parseCalendarDate(value)}
      autoFocus={autoFocus}
      onSelect={(date) =>
        onChange(date ? toCalendarDate(calendarDay(date)) : '')
      }
      disabled={[
        { before: start },
        { after: end },
        ...disabledDates.map(parseCalendarDate).filter(Boolean),
      ]}
      modifiers={{
        available: availableDates.map(parseCalendarDate).filter(Boolean),
      }}
      modifiersClassNames={{ available: 'mh-calendar-available' }}
      formatters={{
        formatCaption: (date) => fmt(date, { month: 'long', year: 'numeric' }),
        formatMonthDropdown: (date) => fmt(date, { month: 'short' }),
        formatWeekdayName: (date) => fmt(date, { weekday: 'short' }),
        formatYearDropdown: (date) => fmt(date, { year: 'numeric' }),
      }}
      labels={{
        labelNav: () => t('ui.calendarNavigation'),
        labelNext: () => t('ui.nextMonth'),
        labelPrevious: () => t('ui.previousMonth'),
        labelMonthDropdown: () => t('ui.month'),
        labelYearDropdown: () => t('ui.year'),
        labelGrid: (date) => fmt(date, { month: 'long', year: 'numeric' }),
        labelWeekday: (date) => fmt(date, { weekday: 'long' }),
        labelDayButton: (date, modifiers) =>
          [
            fmt(date, { dateStyle: 'full' }),
            modifiers.today && t('ui.today'),
            modifiers.selected && t('ui.selected'),
            modifiers.available && t('ui.available'),
          ]
            .filter(Boolean)
            .join(', '),
      }}
    />
  );
}
export function DatePicker({
  label,
  value = '',
  onChange,
  helper,
  error,
  required,
  disabled,
  clearable = !required,
  ...calendar
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const date = formatCalendarDate(value, i18n.resolvedLanguage);
  return (
    <div className="mh-field" role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className="mh-label">
        {label}
        {required && <RequiredIndicator />}
      </p>
      <div className="mh-inline">
        <Popover
          {...{ open, onOpenChange: setOpen }}
          label={label}
          trigger={
            <Button
              disabled={disabled}
              aria-invalid={error ? true : undefined}
              aria-labelledby={`${id}-label ${id}-value`}
              aria-describedby={
                [helper && `${id}-help`, error && `${id}-error`]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              leadingIcon={<CalendarDays size={18} aria-hidden="true" />}
            >
              <span id={`${id}-value`}>{date || t('ui.chooseDate')}</span>
            </Button>
          }
        >
          <Calendar
            {...calendar}
            label={label}
            value={value}
            autoFocus
            onChange={(next) => {
              if (next || clearable) onChange(next);
              setOpen(false);
            }}
          />
        </Popover>
        {clearable && value && (
          <Button
            variant="ghost"
            disabled={disabled}
            onClick={() => onChange('')}
          >
            {t('ui.clearDate')}
          </Button>
        )}
      </div>
      {helper && <FormDescription id={`${id}-help`}>{helper}</FormDescription>}
      {error && (
        <FormMessage id={`${id}-error`} role="alert">
          {error}
        </FormMessage>
      )}
    </div>
  );
}
export function DateRangePicker({
  label,
  value = {},
  onChange,
  error,
  ...props
}) {
  const { t } = useTranslation();
  const invalid = value.start && value.end && value.start > value.end;
  return (
    <fieldset className="mh-form-section">
      <legend className="mh-label">{label ?? t('ui.dateRange')}</legend>
      <div className="mh-grid">
        <DatePicker
          {...props}
          label={t('ui.startDate')}
          value={value.start}
          onChange={(start) => onChange({ ...value, start })}
        />
        <DatePicker
          {...props}
          label={t('ui.endDate')}
          value={value.end}
          onChange={(end) => onChange({ ...value, end })}
          error={error || (invalid ? t('ui.invalidRange') : undefined)}
        />
      </div>
      {(value.start || value.end) && (
        <Button
          variant="ghost"
          disabled={props.disabled}
          onClick={() => onChange({ start: '', end: '' })}
        >
          {t('ui.clearRange')}
        </Button>
      )}
    </fieldset>
  );
}
export function TimePicker({ options, ...props }) {
  const { i18n } = useTranslation();
  return (
    <Select
      {...props}
      options={options.map(({ value, label, ...option }) => ({
        ...option,
        value,
        label: label ?? formatClockTime(value, i18n.resolvedLanguage),
      }))}
    />
  );
}
export function AppointmentSlotPicker({
  label,
  slots,
  value,
  onChange,
  error,
  disabled,
}) {
  const { t, i18n } = useTranslation();
  const name = useId();
  return (
    <fieldset
      className="mh-form-section"
      disabled={disabled}
      aria-describedby={error ? `${name}-error` : undefined}
    >
      <legend className="mh-label">{label ?? t('ui.appointmentSlots')}</legend>
      {!slots.length && <FormDescription>{t('ui.noOptions')}</FormDescription>}
      <div className="mh-grid">
        {slots.map(({ id, time, label: text, state = 'available' }) => {
          const active = state === 'available';
          const selected = active && value === id;
          return (
            <label
              className="mh-slot"
              data-selected={selected || undefined}
              key={id}
            >
              <input
                type="radio"
                name={name}
                value={id}
                checked={selected}
                disabled={!active}
                onChange={() => onChange(id)}
              />
              <span>
                {text ?? formatClockTime(time, i18n.resolvedLanguage)}
              </span>{' '}
              <Badge
                variant={
                  active ? 'success' : state === 'full' ? 'warning' : 'neutral'
                }
              >
                {t(`ui.${selected ? 'selected' : state}`)}
              </Badge>
            </label>
          );
        })}
      </div>
      {error && (
        <FormMessage id={`${name}-error`} role="alert">
          {error}
        </FormMessage>
      )}
    </fieldset>
  );
}
