import { z } from 'zod';
import { calendarBounds, listQuery } from '../admin/rules.js';
import { date } from '../../scheduling/rules.js';
import { decisions } from '../rules.js';

export const doctorStates = [
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'NO_SHOW',
  'CANCELLED',
];
const key = z.uuid().transform((value) => value.toLowerCase());
export const doctorDecisions = {
  begin: decisions.begin.extend({ key }),
  complete: decisions.complete.extend({ key }),
  noShow: decisions.noShow.extend({ key }),
};
const { search, from, until, page, service, review } = listQuery.shape;
export const directoryQuery = z
  .strictObject({
    search,
    from,
    until,
    page,
    service,
    review,
    status: z.enum(doctorStates).optional(),
    sort: z.enum(['recent', 'time']).default('recent'),
  })
  .refine(
    ({ from, until }) =>
      !from || !until || listQuery.safeParse({ from, until }).success,
  );
export const agendaQuery = z
  .strictObject({
    date,
    view: z.enum(['daily', 'weekly']).default('daily'),
  })
  .refine(({ date, view }) => {
    const range = calendarBounds(date, view);
    return Boolean(range.from && range.until);
  });
