import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chromium } from 'playwright';
import {
  exportLimits,
  generateReport,
  makeCsv,
  printableReport,
} from './export-formats.js';

vi.mock('playwright', () => ({ chromium: { launch: vi.fn() } }));

const label = { en: 'Fictional & <sample>', fil: 'Kathang-isip na halimbawa' };
const row = {
  key: 'example',
  label,
  state: 'available',
  value: 0,
  unit: 'count',
  definitionVersion: 1,
};
const projection = {
  title: label,
  id: 'overview_current',
  definitionVersion: 1,
  timezone: 'Asia/Manila',
  generatedAt: '2026-12-13T00:00:00Z',
  period: null,
  summary: [row],
  timeSeries: [],
};

describe('report renderer bounds and isolation', () => {
  const page = { setContent: vi.fn(), pdf: vi.fn() };
  const context = { route: vi.fn(), newPage: vi.fn() };
  const browser = { newContext: vi.fn(), close: vi.fn() };
  beforeEach(() => {
    vi.resetAllMocks();
    chromium.launch.mockResolvedValue(browser);
    browser.newContext.mockResolvedValue(context);
    context.newPage.mockResolvedValue(page);
    page.pdf.mockResolvedValue(Buffer.from('%PDF-1.4\n/Type /Page'));
  });
  afterEach(() => vi.useRealTimers());

  it('requires a sandboxed renderer and an offline script-free context that rejects all routed resources', async () => {
    await generateReport('pdf', projection, 'en', () => 500);
    expect(chromium.launch).toHaveBeenCalledWith(
      expect.objectContaining({ chromiumSandbox: true, timeout: 500 }),
    );
    expect(browser.newContext).toHaveBeenCalledWith({
      offline: true,
      javaScriptEnabled: false,
      serviceWorkers: 'block',
    });
    const [pattern, deny] = context.route.mock.calls[0];
    expect(pattern).toBe('**/*');
    const abort = vi.fn();
    await deny({ abort });
    expect(abort).toHaveBeenCalledOnce();
    expect(page.setContent.mock.calls[0][0]).toContain(
      'Fictional &amp; &lt;sample&gt;',
    );
    expect(page.setContent.mock.calls[0][0]).toContain("default-src 'none'");
    expect(page.pdf).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'A4', tagged: true }),
    );
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it('closes the browser if rendering fails or the page limit is exceeded', async () => {
    page.pdf.mockRejectedValueOnce(new Error('Synthetic browser error'));
    await expect(
      generateReport('pdf', projection, 'en', () => 500),
    ).rejects.toThrow('Synthetic browser error');
    page.pdf.mockResolvedValueOnce(
      Buffer.from('/Type /Page\n'.repeat(exportLimits.pages + 1)),
    );
    await expect(
      generateReport('pdf', projection, 'en', () => 500),
    ).rejects.toThrow('REPORTING_EXPORT_LIMIT');
    expect(browser.close).toHaveBeenCalledTimes(2);
  });

  it('times out context initialization as well as PDF rendering and closes the browser', async () => {
    const never = new Promise(() => {});
    browser.newContext.mockReturnValueOnce(never);
    await expect(
      generateReport('pdf', projection, 'en', () => 40),
    ).rejects.toThrow('REPORTING_TIMEOUT');
    page.pdf.mockReturnValueOnce(never);
    await expect(
      generateReport('pdf', projection, 'en', () => 40),
    ).rejects.toThrow('REPORTING_TIMEOUT');
    expect(browser.close).toHaveBeenCalledTimes(2);
  });

  it('enforces the exact CSV row and UTF-8 byte limits and rejects oversized printable rows', async () => {
    expect(
      makeCsv({ ...projection, summary: Array(exportLimits.rows).fill(row) })
        .toString()
        .split('\r\n'),
    ).toHaveLength(exportLimits.rows + 2);
    const minimum = {
      ...projection,
      summary: [{ ...row, label: { en: '', fil: '' } }],
    };
    const padding = exportLimits.bytes - makeCsv(minimum).byteLength;
    const sized = (length) => ({
      ...minimum,
      summary: [{ ...row, label: { en: 'a'.repeat(length), fil: '' } }],
    });
    expect(makeCsv(sized(padding)).byteLength).toBe(exportLimits.bytes);
    expect(() => makeCsv(sized(padding + 1))).toThrow('REPORTING_EXPORT_LIMIT');
    await expect(
      printableReport({
        ...projection,
        summary: Array(exportLimits.rows + 1).fill(row),
      }),
    ).rejects.toThrow('REPORTING_EXPORT_LIMIT');
  });
});
