import { describe, expect, it } from 'vitest';
import { actions } from './shared.js';
import en from '../../../locales/en.json';
import fil from '../../../locales/fil.json';

describe('Doctor appointment controls', () => {
  it('offers start only with current timing, authorization and no unresolved review', () => {
    const row = {
      status: 'CONFIRMED',
      canDocument: true,
      withinInterval: true,
    };
    expect(actions(row)).toEqual(['start']);
    for (const change of [
      { reviewRequired: true },
      { canDocument: false },
      { withinInterval: false },
    ])
      expect(actions({ ...row, ...change })).toEqual([]);
  });
  it('offers completion only for a finalized authorized consultation', () => {
    const row = {
      status: 'IN_PROGRESS',
      canDocument: true,
      consultation: { status: 'FINALIZED' },
      reviewRequired: true,
    };
    expect(actions(row)).toEqual(['complete']);
    expect(actions({ ...row, consultation: { status: 'DRAFT' } })).toEqual([]);
    expect(actions({ ...row, canDocument: false })).toEqual([]);
    expect(actions({ ...row, status: 'COMPLETED' })).toEqual([]);
  });
  it('keeps no-show separate from a clinically started appointment', () => {
    expect(actions({ status: 'CONFIRMED', elapsed: true })).toEqual([
      'no-show',
    ]);
    expect(
      actions({
        status: 'CONFIRMED',
        elapsed: true,
        consultation: { status: 'DRAFT' },
      }),
    ).toEqual([]);
    expect(actions({ status: 'IN_PROGRESS', elapsed: true })).toEqual([]);
  });
  it('has matching Doctor appointment translation keys', () => {
    const keys = (tree) =>
      Object.entries(tree).flatMap(([name, value]) =>
        typeof value === 'string'
          ? [name]
          : keys(value).map((key) => name + '.' + key),
      );
    expect(keys(fil.doctorAppointments).sort()).toEqual(
      keys(en.doctorAppointments).sort(),
    );
  });
});
