import { useEffect, useState } from 'react';
import {
  findReportDefinition,
  presentReport,
  reportingSelections,
} from '@manito/shared';
import { useTranslation } from 'react-i18next';
import {
  ReportSeries,
  displayReportDate as formatDate,
  formatReportNumber as number,
  formattedMeasure,
  reportStatus,
} from './ReportSeries.jsx';
import { Button } from '../../../components/Button.jsx';
import { Card } from '../../../components/Card.jsx';
import {
  Alert,
  LoadingIndicator,
} from '../../../components/feedback/Feedback.jsx';
import { Tabs } from '../../../components/navigation/Navigation.jsx';
import { patientAdminRead } from '../../auth/login-api.js';
import { useSession } from '../../auth/SessionProvider.jsx';
import { reportRead, reportingRoot } from './api.js';
import ReportActions from './ReportActions.jsx';

const zones = 'Asia/Manila';
const dayLength = 86_400_000;
const areas = ['overview', 'patients', 'appointments', 'services', 'doctors'];
const canonical = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;

function manilaDay(value) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zones,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}
const shift = (value, amount) =>
  new Date(+new Date(value + 'T00:00:00Z') + amount * dayLength)
    .toISOString()
    .slice(0, 10);
export function reportPreset(preset, today) {
  const first = today.slice(0, 7) + '-01';
  if (preset === 'previous') {
    const last = shift(first, -1);
    return {
      startDate: last.slice(0, 7) + '-01',
      endDate: last,
      granularity: 'month',
    };
  }
  return {
    startDate: preset === 'month' ? first : shift(today, -29),
    endDate: today,
    granularity: 'day',
  };
}

export function validReportPeriod(input, today, selection) {
  const { startDate, endDate, granularity } = input;
  return (
    canonical(startDate) &&
    canonical(endDate) &&
    startDate >= '1900-01-01' &&
    endDate < '9999-01-01' &&
    startDate <= endDate &&
    (selection.future || endDate <= today) &&
    (Date.parse(endDate) - Date.parse(startDate)) / dayLength < 366 &&
    (selection.monthly
      ? granularity === 'month' &&
        startDate.endsWith('-01') &&
        shift(endDate, 1).endsWith('-01') &&
        startDate.slice(0, 7) === endDate.slice(0, 7) &&
        endDate < today.slice(0, 7) + '-01'
      : ['day', 'week', 'month'].includes(granularity))
  );
}

const initial = (selection, today) =>
  selection.dated
    ? reportPreset(selection.monthly ? 'previous' : 'recent', today)
    : {};
export function ReportRows({ projection, locale, language, t }) {
  const tr = (key, options) => t('analytics.' + key, options);
  return (
    <div className="grid min-w-0 gap-4">
      <Card className="min-w-0">
        <h2 className="text-section font-bold">{tr('results')}</h2>
        <table className="mt-3 w-full table-fixed text-left text-sm">
          <caption className="sr-only">{projection.title[language]}</caption>
          <thead>
            <tr className="border-b border-border">
              <th className="w-6/12 py-2 pr-2" scope="col">
                {tr('measure')}
              </th>
              <th className="w-3/12 py-2 pr-2" scope="col">
                {tr('value')}
              </th>
              <th className="w-3/12 py-2" scope="col">
                {tr('status')}
              </th>
            </tr>
          </thead>
          <tbody>
            {projection.summary.map((row) => (
              <tr
                key={row.key}
                className="border-b border-border last:border-0 [&>*]:align-top"
              >
                <th scope="row" className="py-3 pr-2 break-words font-semibold">
                  {row.label[language]}
                  {row.description &&
                    row.description[language] !== row.label[language] && (
                      <span className="block font-normal text-muted">
                        {row.description[language]}
                      </span>
                    )}
                  {row.attribution && (
                    <span className="block font-normal text-muted">
                      {tr('attribution.' + row.attribution)}
                    </span>
                  )}
                </th>
                <td className="py-3 pr-2 break-words tabular-nums">
                  {row.state === 'available' && Number.isFinite(row.value)
                    ? formattedMeasure(row.value, row.unit, locale, tr)
                    : '—'}
                  {row.state === 'available' &&
                    row.unit === 'percent' &&
                    Number.isSafeInteger(row.numerator) &&
                    row.numerator >= 0 &&
                    Number.isSafeInteger(row.denominator) &&
                    row.denominator > 0 &&
                    row.denominator >= row.numerator && (
                      <span className="block text-muted">
                        {tr('countOverCount', {
                          numerator: number(row.numerator, locale),
                          denominator: number(row.denominator, locale),
                        })}
                      </span>
                    )}
                </td>
                <td className="py-3 break-words">{reportStatus(row, tr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <ReportSeries
        rows={projection.timeSeries}
        {...{ locale, language, tr }}
      />
    </div>
  );
}

function Section({
  area,
  discovery,
  today,
  locale,
  language,
  endRevokedSession,
}) {
  const { t } = useTranslation();
  const tr = (key) => t('analytics.' + key);
  const choices = reportingSelections.filter((item) => item.area === area);
  const [selection, choose] = useState(choices[0]);
  const [draft, edit] = useState(() => initial(choices[0], today));
  const [active, apply] = useState(() => initial(choices[0], today));
  const [preset, changePreset] = useState(
    choices[0].monthly ? 'previous' : 'recent',
  );
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  const [report, setReport] = useState(null);
  const queryKey = selection.id + JSON.stringify(active) + attempt;
  const invalid =
    selection.dated && !validReportPeriod(draft, today, selection);

  useEffect(() => {
    const abort = new AbortController();
    reportRead(selection, active, abort.signal)
      .then((data) => {
        if (!abort.signal.aborted)
          setReport({
            key: queryKey,
            value: presentReport(selection, data, discovery),
          });
      })
      .catch((failure) => {
        if (abort.signal.aborted) return;
        setReport({
          key: queryKey,
          failure: failure.code ?? 'REPORTING_UNAVAILABLE',
        });
        if (failure.status === 401 || failure.code === 'REPORTING_DENIED')
          endRevokedSession?.();
      });
    return () => abort.abort();
  }, [selection, active, discovery, queryKey, endRevokedSession]);
  const reportView = report?.key === queryKey ? report : undefined;
  const projection = reportView?.value;

  function select(next) {
    setAttempt((version) => version + 1);
    choose(next);
    const parameters = initial(next, today);
    edit(parameters);
    apply(parameters);
    changePreset(next.monthly ? 'previous' : 'recent');
    setError(false);
  }

  function submit(event) {
    event.preventDefault();
    if (invalid) return setError(true);
    setError(false);
    apply(draft);
    setAttempt((version) => version + 1);
  }
  const currentPeriod = projection?.period
    ? formatDate(projection.period.startDate, locale) +
      ' – ' +
      formatDate(projection.period.endDate, locale)
    : tr('current');
  return (
    <section className="grid min-w-0 gap-4">
      {(choices.length > 1 || selection.dated) && (
        <Card>
          <form className="grid min-w-0 gap-4" onSubmit={submit}>
            {choices.length > 1 && (
              <label className="grid gap-1 font-semibold">
                {tr('report')}
                <select
                  className="mh-input w-full"
                  aria-label={tr('report')}
                  value={selection.id}
                  onChange={(event) =>
                    select(choices.find(({ id }) => id === event.target.value))
                  }
                >
                  {choices.map(({ id }) => (
                    <option key={id} value={id}>
                      {findReportDefinition(discovery, id)?.label[language] ??
                        tr('states.unavailable')}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {selection.dated && (
              <>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <label className="grid gap-1 font-semibold">
                    {tr('preset')}
                    <select
                      className="mh-input w-full"
                      aria-label={tr('preset')}
                      value={preset}
                      onChange={(event) => {
                        const next = event.target.value;
                        changePreset(next);
                        if (next !== 'custom') edit(reportPreset(next, today));
                      }}
                    >
                      {!selection.monthly && (
                        <option value="recent">{tr('recent')}</option>
                      )}
                      {!selection.monthly && (
                        <option value="month">{tr('month')}</option>
                      )}
                      <option value="previous">{tr('previous')}</option>
                      <option value="custom">{tr('custom')}</option>
                    </select>
                  </label>
                  {['startDate', 'endDate'].map((key) => (
                    <label
                      key={key}
                      htmlFor={`report-${area}-${key}`}
                      className="grid min-w-0 gap-1 font-semibold"
                    >
                      {tr(key)}
                      <input
                        className="mh-input min-w-0 w-full"
                        type="date"
                        id={`report-${area}-${key}`}
                        value={draft[key]}
                        onChange={(event) => {
                          edit({ ...draft, [key]: event.target.value });
                          changePreset('custom');
                        }}
                      />
                    </label>
                  ))}
                  <label className="grid gap-1 font-semibold">
                    {tr('granularity')}
                    <select
                      className="mh-input w-full"
                      aria-label={tr('granularity')}
                      value={draft.granularity}
                      disabled={selection.monthly}
                      onChange={(event) =>
                        edit({ ...draft, granularity: event.target.value })
                      }
                    >
                      {['day', 'week', 'month'].map((unit) => (
                        <option key={unit} value={unit}>
                          {tr(unit === 'month' ? 'calendarMonth' : unit)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {error && (
                  <Alert
                    variant="error"
                    announce
                    description={tr('badPeriod')}
                  />
                )}
                <div>
                  <Button variant="primary" type="submit">
                    {tr('apply')}
                  </Button>
                </div>
              </>
            )}
          </form>
        </Card>
      )}
      {!reportView && <LoadingIndicator />}
      {reportView?.failure && (
        <Alert
          variant="error"
          announce
          title={tr('failed')}
          description={tr(
            reportView.failure === 'REPORTING_INDEXES_REQUIRED'
              ? 'readiness'
              : 'retry',
          )}
          action={
            <Button onClick={() => setAttempt((value) => value + 1)}>
              {tr('tryAgain')}
            </Button>
          }
        />
      )}
      {projection && (
        <>
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-section font-bold break-words">
                {projection.title[language]}
              </h2>
              <p className="text-sm text-muted">
                {currentPeriod} · {zones}
              </p>
              <p className="text-sm text-muted">
                {tr('generated')} {formatDate(projection.generatedAt, locale)} ·{' '}
                {tr('version')} {projection.definitionVersion}
              </p>
              {projection.cohort && (
                <p className="text-sm text-muted">
                  {tr('cohorts.' + projection.cohort)}
                </p>
              )}
              {projection.referenceDate && (
                <p className="text-sm text-muted">
                  {tr('reference')}{' '}
                  {formatDate(projection.referenceDate, locale)}
                </p>
              )}
              {projection.observationCutoff && (
                <p className="text-sm text-muted">
                  {tr('cutoff')}{' '}
                  {formatDate(projection.observationCutoff, locale)}
                </p>
              )}
            </div>
            <ReportActions
              key={queryKey + language}
              selected={selection}
              params={active}
              locale={language}
              title={projection.title[language]}
              period={currentPeriod}
            />
          </header>
          {projection.summary.some(({ state }) =>
            ['withheld', 'suppressed'].includes(state),
          ) && <Alert description={tr('privacy')} />}
          {area === 'overview' && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              {projection.summary.map((row) => (
                <Card key={row.key} className="min-w-0">
                  <p className="text-sm break-words text-muted">
                    {row.label[language]}
                  </p>
                  <p className="mt-2 text-section font-bold tabular-nums">
                    {row.value === null
                      ? tr('states.' + row.state)
                      : number(row.value, locale)}
                  </p>
                </Card>
              ))}
            </div>
          )}
          {projection.warnings.length > 0 && (
            <ul className="list-disc pl-5 text-sm text-muted">
              {projection.warnings.map((warning) => (
                <li key={warning}>{tr('warnings.' + warning)}</li>
              ))}
            </ul>
          )}
          <ReportRows {...{ projection, locale, language, t }} />
        </>
      )}
    </section>
  );
}

export default function Analytics({ passwordOnly = false }) {
  const endRevokedSession = useSession()?.endRevokedSession;
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage === 'fil' ? 'fil' : 'en';
  const locale = language === 'fil' ? 'fil-PH' : 'en-PH';
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (passwordOnly) return undefined;
    const abort = new AbortController();
    patientAdminRead(reportingRoot + '/metrics', abort.signal)
      .then((definition) => {
        if (!abort.signal.aborted) setState({ attempt, definition });
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        setState({ attempt, error });
        if (error.status === 401 || error.code === 'REPORTING_DENIED')
          endRevokedSession?.();
      });
    return () => abort.abort();
  }, [passwordOnly, attempt, endRevokedSession]);
  if (passwordOnly)
    return (
      <Alert
        title={t('analytics.disabled')}
        description={t('analytics.disabledDetail')}
        announce
      />
    );
  if (state.attempt !== attempt) return <LoadingIndicator />;
  if (!state.definition) {
    const disabled = state.error?.status === 404;
    return (
      <Alert
        title={t(disabled ? 'analytics.disabled' : 'analytics.failed')}
        description={t(
          disabled ? 'analytics.disabledDetail' : 'analytics.retry',
        )}
        announce
        action={
          !disabled && (
            <Button onClick={() => setAttempt((version) => version + 1)}>
              {t('analytics.tryAgain')}
            </Button>
          )
        }
      />
    );
  }
  const today = manilaDay(state.definition.generatedAt);
  return (
    <div className="grid min-w-0 gap-4">
      <p className="text-muted">{t('analytics.intro')}</p>
      <Tabs
        label={t('analytics.sections')}
        defaultValue="overview"
        activationMode="manual"
        items={areas.map((area) => ({
          value: area,
          label: t('analytics.areas.' + area),
          content: (
            <Section
              {...{ area, today, locale, language, endRevokedSession }}
              discovery={state.definition}
            />
          ),
        }))}
      />
    </div>
  );
}
