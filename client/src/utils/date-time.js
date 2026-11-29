import { APP_TIMEZONE } from '@manito/shared';

export function interfaceLocale(language) {
  return language === 'fil' ? 'fil-PH' : 'en-PH';
}

function formatter(language, options, timeZone = APP_TIMEZONE) {
  return new Intl.DateTimeFormat(interfaceLocale(language), {
    ...options,
    timeZone,
  });
}
export function parseCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || toCalendarDate(date) !== value
    ? undefined
    : date;
}
export function toCalendarDate(date) {
  return date?.toISOString().slice(0, 10);
}
export function operationalCalendarDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}
export function formatCalendarDate(value, language, dateStyle = 'medium') {
  const date = parseCalendarDate(value);
  return date ? formatter(language, { dateStyle }, 'UTC').format(date) : '';
}
export function formatOperationalDate(date, language) {
  return formatter(language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
export function formatOperationalTime(date, language) {
  return formatter(language, { timeStyle: 'short' }).format(date);
}
export function formatClockTime(value, language) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return '';
  return formatter(language, { timeStyle: 'short' }, 'UTC').format(
    new Date(`2000-01-01T${value}:00Z`),
  );
}
export function formatCalendarRange(start, end, language) {
  const first = parseCalendarDate(start);
  const last = parseCalendarDate(end);
  return first && last && first <= last
    ? formatter(language, { dateStyle: 'medium' }, 'UTC').formatRange(
        first,
        last,
      )
    : '';
}
export function formatRelativeTime(value, unit, language) {
  return new Intl.RelativeTimeFormat(interfaceLocale(language), {
    numeric: 'auto',
  }).format(value, unit);
}

export function shiftDate(date, offset) {
  return toCalendarDate(
    new Date(parseCalendarDate(date).getTime() + offset * 86400000),
  );
}

export function manilaTimestamp(date, time) {
  return `${date}T${time}:00+08:00`;
}
