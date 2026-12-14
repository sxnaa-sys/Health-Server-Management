import { describe, expect, it } from 'vitest';
import en from '../../locales/en.json';
import fil from '../../locales/fil.json';
import { queryPath, scheduleStates, states, types } from './shared.jsx';

describe('notification management localization', () => {
  it('keeps English and Filipino key paths in sync', () => {
    function paths(value, parent = '') {
      return Object.entries(value)
        .flatMap(([key, nested]) =>
          typeof nested === 'object'
            ? paths(nested, parent + key + '.')
            : [parent + key],
        )
        .sort();
    }
    expect(paths(fil.notificationManagement)).toEqual(
      paths(en.notificationManagement),
    );
  });
  it('localizes all visible type and state values and distinguishes simulated delivery', () => {
    for (const locale of [en, fil]) {
      for (const type of types)
        expect(locale.notificationManagement.type[type]).toBeTruthy();
      for (const state of [...states, ...scheduleStates])
        expect(locale.notificationManagement.state[state]).toBeTruthy();
      expect(locale.notificationManagement.state.SIMULATED).toMatch(/simula/i);
    }
  });
  it('encodes an explicit profile context without including empty filters', () => {
    expect(
      queryPath('/patient/notifications', {
        patientId: 'abc',
        filter: '',
        page: 2,
      }),
    ).toBe('/patient/notifications?patientId=abc&page=2');
  });
});
