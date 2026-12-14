import { describe, expect, it } from 'vitest';
import { presentReport, reportingSelections } from '@manito/shared';
import { csvCell, makeCsv, printableReport } from './export-formats.js';

const label = { en: 'Duration', fil: 'Tagal ng konsultasyon' };
const selection = reportingSelections.find(
  ({ id }) => id === 'doctor_consultation_duration',
);
const metric = { metric: 'duration', label, unit: 'milliseconds' };
const discovery = {
  doctorReports: [
    { reportId: selection.id, label, measures: [metric], definitionVersion: 1 },
  ],
};
const date = { startDate: '2026-11-01', endDate: '2026-11-30' };
const unavailable = {
  timezone: 'Asia/Manila',
  generatedAt: '2026-12-13T00:00:00Z',
  period: date,
  availability: 'unavailable',
  reason: 'TEMPORAL_RELEASE_WITHHELD',
  rawMarker: 'UNRELEASED_FIXTURE',
  measures: [
    {
      metric: 'duration',
      value: 31943,
      numerator: 91,
      denominator: 97,
      availability: 'available',
    },
  ],
  buckets: [{ ...date, value: 31943, availability: 'available' }],
};

describe('analytics export presentation', () => {
  it('neutralizes spreadsheet text prefixes and preserves typed numbers and quoted lines', () => {
    for (const value of [
      '=1',
      ' +1',
      '-1',
      '@a',
      '\t+1',
      '\u200b＝1',
      '\rvalue',
      '\nvalue',
      '\u00a0+1',
    ])
      expect(csvCell(value)).toBe('"\'' + value + '"');
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell('a,"b"\r\nc')).toBe('"a,""b""\r\nc"');
  });

  it('removes extra fields and nested numerics from withheld projections in every rendered representation', async () => {
    const report = presentReport(selection, unavailable, discovery);
    expect(report.summary).toHaveLength(2);
    expect(report.summary[1]).toMatchObject({
      state: 'withheld',
      value: null,
      numerator: null,
      denominator: null,
    });
    expect(report.timeSeries[0]).toMatchObject({
      state: 'withheld',
      value: null,
    });
    expect(JSON.stringify(report)).not.toContain('UNRELEASED_FIXTURE');
    const contradictory = presentReport(
      selection,
      {
        ...unavailable,
        availability: 'available',
        value: 31943,
      },
      discovery,
    );
    expect(
      contradictory.summary.every(
        (row) => row.state === 'withheld' && row.value === null,
      ),
    ).toBe(true);
    expect(contradictory.timeSeries[0].value).toBeNull();
    const csv = makeCsv(report, 'fil').toString('utf8');
    expect(csv).toContain('"milliseconds",,"withheld",,,');
    expect(csv).not.toContain('31943');
    const html = (await printableReport(report, 'fil')).toString('utf8');
    expect(html).toContain('Hindi inilalabas para sa pagkapribado');
    expect(html).toContain('Tagal ng konsultasyon');
    expect(html).toContain('@page {size:A4;');
    expect(html.split('<main>')[1]).not.toContain('31943');
  });

  it('bounds generation and fails closed for invalid released values', () => {
    const report = presentReport(selection, unavailable, discovery);
    expect(() =>
      makeCsv({ ...report, summary: Array(401).fill(report.summary[0]) }),
    ).toThrow('REPORTING_EXPORT_LIMIT');
    expect(() =>
      presentReport(
        selection,
        { ...unavailable, availability: 'available', reason: undefined },
        discovery,
      ),
    ).toThrow('Invalid report value');
  });
});
