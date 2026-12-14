import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

export const exportLimits = Object.freeze({
  rows: 400,
  bytes: 2_097_152,
  pages: 32,
});
const resolve = createRequire(import.meta.url).resolve;
const utf8 = (value) => Buffer.from(value, 'utf8');
const date = (value, lang) =>
  new Intl.DateTimeFormat(lang === 'fil' ? 'fil-PH' : 'en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    ...(value.length > 10 && { timeStyle: 'short' }),
  }).format(new Date(value.length === 10 ? value + 'T12:00:00Z' : value));
const copy = {
  en: {
    banner: 'Synthetic report',
    date: 'Reporting period',
    generated: 'Generated',
    version: 'Definition version',
    current: 'Current snapshot',
    zone: 'Reporting timezone',
    measure: 'Measure',
    value: 'Value',
    state: 'Status',
    unit: 'Unit',
    breakdown: 'Time series',
    available: 'Available',
    unavailable: 'Unavailable',
    withheld: 'Withheld for privacy',
    suppressed: 'Suppressed',
    not_applicable: 'Not applicable',
    empty: 'Empty',
    note: 'Only values permitted by the reporting release rules are shown.',
    count: 'Count',
    milliseconds: 'Milliseconds',
    percent: 'Percent',
    page: 'Page',
  },
  fil: {
    banner: 'Sintetikong ulat',
    date: 'Panahon ng ulat',
    generated: 'Binuo noong',
    version: 'Bersiyon ng kahulugan',
    current: 'Kasalukuyang datos',
    zone: 'Sona ng oras ng ulat',
    measure: 'Sukatan',
    value: 'Halaga',
    state: 'Katayuan',
    unit: 'Yunit',
    breakdown: 'Datos ayon sa panahon',
    available: 'Magagamit',
    unavailable: 'Hindi magagamit',
    withheld: 'Hindi inilalabas para sa pagkapribado',
    suppressed: 'Itinago',
    not_applicable: 'Hindi naaangkop',
    empty: 'Walang laman',
    note: 'Ipinapakita lamang ang mga halagang pinahihintulutang ilabas.',
    count: 'Bilang',
    milliseconds: 'Milisegundo',
    percent: 'Porsiyento',
    page: 'Pahina',
  },
};
const plain = (value, locale) =>
  typeof value === 'number'
    ? new Intl.NumberFormat(locale === 'fil' ? 'fil-PH' : 'en-PH', {
        maximumFractionDigits: 2,
      }).format(value)
    : '—';
const html = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (symbol) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        symbol
      ],
  );

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('REPORTING_EXPORT_GENERATION');
    return String(value);
  }
  const raw = String(value);
  const initial = raw.match(/^[\p{White_Space}\p{Cc}\p{Cf}]*/u)[0];
  const text =
    /[\t\r\n]/.test(initial) ||
    /^[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/u.test(raw.slice(initial.length))
      ? "'" + raw
      : raw;
  return '"' + text.replaceAll('"', '""') + '"';
}

function rows(report) {
  return [
    ...report.summary.map((row) => ({ ...row, period: report.period })),
    ...report.timeSeries.map((point) => ({
      key: report.id,
      label: report.title,
      unit: 'count',
      state: point.state,
      value: point.value,
      period: { startDate: point.startDate, endDate: point.endDate },
      definitionVersion: report.definitionVersion,
    })),
  ];
}
function limit(body) {
  if (body.byteLength > exportLimits.bytes)
    throw new Error('REPORTING_EXPORT_LIMIT');
  return body;
}

export function makeCsv(report, locale = 'en') {
  const t = copy[locale];
  const header = [
    'report_id',
    'report_version',
    'metric_id',
    'metric_version',
    'metric_label',
    'period_start',
    'period_end',
    'timezone',
    'unit',
    'value',
    'availability',
    'numerator',
    'denominator',
    'generated_at',
    'note',
  ];
  const body = rows(report);
  if (body.length > exportLimits.rows)
    throw new Error('REPORTING_EXPORT_LIMIT');
  return limit(
    utf8(
      [
        header.join(','),
        ...body.map((row) =>
          [
            report.id,
            report.definitionVersion,
            row.key,
            row.definitionVersion,
            row.label[locale],
            row.period?.startDate,
            row.period?.endDate,
            report.timezone,
            row.unit,
            row.state === 'available' ? row.value : null,
            row.state,
            row.state === 'available' ? row.numerator : null,
            row.state === 'available' ? row.denominator : null,
            report.generatedAt,
            t.note,
          ]
            .map(csvCell)
            .join(','),
        ),
      ].join('\r\n') + '\r\n',
    ),
  );
}

let assets;
async function branding() {
  assets ??= Promise.all([
    readFile(
      new URL(
        '../../../client/src/assets/brand/logos/manito-health-horizontal.svg',
        import.meta.url,
      ),
    ),
    readFile(
      resolve(
        '@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
      ),
    ),
  ]).catch((error) => {
    assets = undefined;
    throw error;
  });
  const [logo, font] = await assets;
  return { logo: logo.toString('base64'), font: font.toString('base64') };
}

const policy =
  "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

function table(entries, t, locale, series = false) {
  return `<table><thead><tr><th scope="col">${html(series ? t.date : t.measure)}</th><th scope="col">${html(t.value)}</th><th scope="col">${html(t.state)}</th></tr></thead><tbody>${entries
    .map(
      (row) => `<tr>
      <th scope="row">${html(series ? date(row.startDate, locale) + ' – ' + date(row.endDate, locale) : row.label[locale])}
      ${!series && row.description ? `<small>${html(row.description[locale])}</small>` : ''}</th>
      <td>${row.state === 'available' ? html(plain(row.value, locale)) + ' ' + html(t[row.unit] ?? t.count) : '—'}</td>
      <td>${html(t[row.state])}</td>
    </tr>`,
    )
    .join('')}</tbody></table>`;
}

export async function printableReport(report, locale = 'en') {
  if (rows(report).length > exportLimits.rows)
    throw new Error('REPORTING_EXPORT_LIMIT');
  const t = copy[locale];
  const { logo, font } = await branding();
  const period = report.period
    ? date(report.period.startDate, locale) +
      ' – ' +
      date(report.period.endDate, locale)
    : t.current;
  return limit(
    utf8(`<!doctype html><html lang="${locale}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${policy}">
  <title>${html(report.title[locale])} · Manito Health</title><style>
  @font-face {font-family:Manito;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:200 800}
  @page {size:A4;margin:15mm 14mm 19mm}
  *{box-sizing:border-box}body{font:11pt Manito,Arial,sans-serif;color:#152b34;margin:auto;max-width:820px;padding:18px}
  @media print { body{max-width:none;padding:0} }header{padding-bottom:14px;border-bottom:3px solid #096c67}
  header img{width:160px;height:42px;object-fit:contain;object-position:left}header p{font-size:10pt;color:#346465;margin:9px 0 0}
  h1{font-size:22pt;margin:0 0 10px;color:#124c49}h2{font-size:14pt;color:#124c49;margin:18px 0 8px}
  dl{display:grid;grid-template-columns:max-content 1fr;gap:5px 13px;margin:14px 0}dt{font-weight:600}dd{margin:0}
  p{line-height:1.45}table{border-collapse:collapse;width:100%;table-layout:fixed;overflow-wrap:anywhere}
  th,td{padding:9px 7px;border-bottom:1px solid #c7d9d9;text-align:left;vertical-align:top}
  thead{display:table-header-group;background:#e7f4f2;color:#124c49}thead th:first-child{width:54%}tr{break-inside:avoid}
  th[scope=row]{font-weight:600}small{display:block;font-weight:400;color:#415a62;font-size:9pt;margin-top:3px}
  </style></head><body><header><img src="data:image/svg+xml;base64,${logo}" alt="Manito Health"><p>${html(t.banner)}</p></header>
  <main><h1>${html(report.title[locale])}</h1><dl><dt>${html(t.date)}</dt><dd>${html(period)}</dd><dt>${html(t.zone)}</dt>
  <dd>Asia/Manila</dd><dt>${html(t.generated)}</dt><dd>${html(date(report.generatedAt, locale))}</dd>
  <dt>${html(t.version)}</dt><dd>${html(report.definitionVersion)}</dd></dl>
  <p>${html(t.note)}</p>${table(report.summary, t, locale)}
  ${report.timeSeries.length ? `<h2>${html(t.breakdown)}</h2>${table(report.timeSeries, t, locale, true)}` : ''}
  </main></body></html>`),
  );
}

async function makePdf(report, locale, remaining, signal) {
  const { chromium } = await import('playwright');
  const document = await printableReport(report, locale);
  const browser = await chromium.launch({
    chromiumSandbox: true,
    timeout: remaining(),
    args: ['--disable-background-networking'],
  });
  let timeout;
  let abort;
  try {
    signal?.throwIfAborted();
    const pdf = await Promise.race([
      ...(signal
        ? [
            new Promise((_, reject) => {
              abort = () => reject(signal.reason);
              signal.addEventListener('abort', abort, { once: true });
            }),
          ]
        : []),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('REPORTING_TIMEOUT')),
          remaining(),
        );
      }),
      (async () => {
        const context = await browser.newContext({
          offline: true,
          javaScriptEnabled: false,
          serviceWorkers: 'block',
        });
        await context.route('**/*', (route) => route.abort());
        const page = await context.newPage();
        await page.setContent(document.toString('utf8'), {
          waitUntil: 'load',
          timeout: remaining(),
        });
        return page.pdf({
          format: 'A4',
          tagged: true,
          preferCSSPageSize: true,
          printBackground: true,
          displayHeaderFooter: true,
          margin: { top: '15mm', bottom: '19mm', left: '14mm', right: '14mm' },
          headerTemplate: '<span></span>',
          footerTemplate: `<div style="width:100%;text-align:center;font:9pt Arial;color:#415a62">${copy[locale].page} <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
        });
      })(),
    ]);
    const pages = (pdf.toString('latin1').match(/\/Type\s+\/Page\b/g) ?? [])
      .length;
    if (!pages || pages > exportLimits.pages)
      throw new Error('REPORTING_EXPORT_LIMIT');
    return limit(pdf);
  } finally {
    clearTimeout(timeout);
    if (abort) signal.removeEventListener('abort', abort);
    await browser.close();
  }
}

export async function generateReport(
  format,
  report,
  locale,
  remaining,
  signal,
) {
  signal?.throwIfAborted();
  if (format === 'csv') return makeCsv(report, locale);
  if (format === 'print') return printableReport(report, locale);
  if (format === 'pdf') return makePdf(report, locale, remaining, signal);
  throw new Error('REPORTING_EXPORT_GENERATION');
}
