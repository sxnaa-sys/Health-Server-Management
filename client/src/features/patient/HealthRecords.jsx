import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import {
  formatOperationalDate,
  formatCalendarDate,
  operationalCalendarDate,
} from '../../utils/date-time.js';
import { patientAdminRead, patientAdminWrite } from '../auth/login-api.js';
import { useSession } from '../auth/SessionProvider.jsx';

export const healthRoot = '/patient/records';
const clinical = ['SUMMARY', 'HISTORY', 'VITALS'];
const tabs = [
  'personal',
  'consultations',
  'history',
  'vitals',
  'follow-up',
  'corrections',
];
const field = 'mh-control mh-select';
export function useHealthCopy() {
  const { t, i18n } = useTranslation();
  return {
    t,
    copy: (key, options) => t('healthRecords.' + key, options),
    date: (value) =>
      value
        ? formatOperationalDate(new Date(value), i18n.resolvedLanguage)
        : t('healthRecords.unknown'),
    day: (value) =>
      value
        ? formatCalendarDate(value, i18n.resolvedLanguage)
        : t('healthRecords.unknown'),
  };
}
export function errorKey(error) {
  if (error?.code === 'MFA_REQUIRED') return 'staffAuth.reauthenticate';
  if (error?.code === 'REAUTHENTICATION_FAILED')
    return 'staffAuth.live.passwordFailed';
  return (
    'healthRecords.' +
    (error?.status === 409
      ? 'conflict'
      : error?.status === 400
        ? 'invalid'
        : error?.status === 401
          ? 'session'
          : [403, 404].includes(error?.status)
            ? 'access'
            : 'failed')
  );
}
export function useHealthData(url, revision = 0, { retainData = false } = {}) {
  const { refresh } = useSession() ?? {};
  const [state, setState] = useState({ url, revision });
  if (state.url !== url || state.revision !== revision)
    setState({
      url,
      revision,
      data: retainData && state.url === url ? state.data : undefined,
    });
  useEffect(() => {
    if (!url) return;
    let active = true;
    let controller;
    let timer;
    async function load() {
      if (controller || !active) return;
      clearTimeout(timer);
      controller = new AbortController();
      try {
        const data = await patientAdminRead(url, controller.signal);
        if (active) setState({ url, revision, data });
      } catch (error) {
        if (active) {
          setState({ url, revision, error });
          if (error.status === 401) void refresh?.(true);
        }
      } finally {
        controller = undefined;
        if (active && !document.hidden) timer = setTimeout(load, 15000);
      }
    }
    void load();
    const focus = () => {
      clearTimeout(timer);
      if (!document.hidden) void load();
    };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      active = false;
      controller?.abort();
      clearTimeout(timer);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [url, revision, refresh]);
  return url && state.url === url && state.revision === revision ? state : {};
}
export function HealthResult({ state, children }) {
  const { t } = useHealthCopy();
  if (state.error) return <p role="alert">{t(errorKey(state.error))}</p>;
  if (state.data === undefined) return <p role="status">{t('ui.loading')}</p>;
  return children(state.data);
}
export function HealthPager({ page, setPage, hasNext }) {
  const { t } = useHealthCopy();
  if (page <= 1 && !hasNext) return null;
  return (
    <nav className="mh-inline" aria-label={t('patientDirectory.pagination')}>
      <Button
        variant="secondary"
        disabled={page <= 1}
        onClick={() => setPage(page - 1)}
      >
        {t('patientDirectory.previous')}
      </Button>
      <span>{t('patientDirectory.page', { page })}</span>
      <Button
        variant="secondary"
        disabled={!hasNext || page >= 1000}
        onClick={() => setPage(page + 1)}
      >
        {t('patientDirectory.next')}
      </Button>
    </nav>
  );
}
const measurements = {
  systolic: 'mmHg',
  diastolic: 'mmHg',
  temperature: '°C',
  pulse: 'beats/min',
  respiration: 'breaths/min',
  oxygenSaturation: '%',
  height: 'cm',
  weight: 'kg',
};
export function PublicSummary({ row, section = 'consultations' }) {
  const { copy, date, day, t } = useHealthCopy();
  return (
    <div className="mh-stack">
      <div>
        <h3 className="font-semibold">{row.title || copy('consultation')}</h3>
        <p>
          {copy('encounter')} · {date(row.encounterDate)}
        </p>
        {row.doctorName && (
          <p>
            {copy('doctor')} · {row.doctorName}
          </p>
        )}
        {row.releasedAt && (
          <p>
            {copy('releasedAt')} · {date(row.releasedAt)}
          </p>
        )}
      </div>
      {section === 'consultations' && row.summary && (
        <p className="whitespace-pre-wrap break-words">{row.summary}</p>
      )}
      {['consultations', 'history'].includes(section) && row.history && (
        <dl className="mh-stack">
          {['allergies', 'conditions', 'medications']
            .filter((key) => row.history[key])
            .map((key) => (
              <div key={key}>
                <dt className="font-bold">{copy(key)}</dt>
                <dd className="whitespace-pre-wrap break-words">
                  {row.history[key]}
                </dd>
              </div>
            ))}
        </dl>
      )}
      {['consultations', 'vitals'].includes(section) &&
        Boolean(row.vitals?.length) && (
          <section>
            <h4 className="font-bold">{copy('vitals')}</h4>
            <ul className="mh-stack">
              {row.vitals.map((value, index) => (
                <li className="rounded-lg border border-border p-3" key={index}>
                  <p>{date(value.measuredAt)}</p>
                  <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {Object.entries({ ...value, ...value.bloodPressure })
                      .filter(([key]) => key in measurements)
                      .map(([key, number]) => (
                        <div key={key}>
                          <dt>{t('doctorRecords.' + key)}</dt>
                          <dd>
                            {number}{' '}
                            {['pulse', 'respiration'].includes(key)
                              ? t('doctorRecords.' + key + 'Unit')
                              : measurements[key]}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </li>
              ))}
            </ul>
          </section>
        )}
      {['consultations', 'follow-up'].includes(section) &&
        (row.followUp || row.followUpDate) && (
          <section>
            <h4 className="font-bold">{copy('follow-up')}</h4>
            {row.followUpDate && <p>{day(row.followUpDate)}</p>}
            <p className="whitespace-pre-wrap break-words">{row.followUp}</p>
          </section>
        )}
    </div>
  );
}
function Personal({ url }) {
  const { copy, date, day } = useHealthCopy();
  const state = useHealthData(url + '/personal');
  return (
    <HealthResult state={state}>
      {(row) => (
        <SectionCard title={copy('personal')}>
          <p>{copy('profileContact')}</p>
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              'firstName',
              'middleName',
              'lastName',
              'suffix',
              'dateOfBirth',
              'age',
              'sex',
              'mobileNumber',
              'email',
              'address',
              'registered',
            ].map((key) => {
              let value = row[key];
              if (key === 'age' && row.dateOfBirth) {
                const now = operationalCalendarDate();
                value =
                  Number(now.slice(0, 4)) -
                  Number(row.dateOfBirth.slice(0, 4)) -
                  Number(now.slice(5) < row.dateOfBirth.slice(5));
              }
              if (key === 'dateOfBirth') value = day(value);
              if (key === 'sex' && value)
                return (
                  <div key={key}>
                    <dt className="font-bold">{copy(key)}</dt>
                    <dd>{copy(value)}</dd>
                  </div>
                );
              if (key === 'registered') value = date(row.createdAt);
              if (key === 'address' && row.address)
                value = [
                  row.address.details,
                  row.addressLabels?.barangay ?? row.address.barangay,
                  row.addressLabels?.municipality ?? row.address.municipality,
                  row.addressLabels?.province ?? row.address.province,
                  row.addressLabels?.region ?? row.address.region,
                ]
                  .filter(Boolean)
                  .join(', ');
              return (
                <div className="break-words" key={key}>
                  <dt className="font-bold">{copy(key)}</dt>
                  <dd>{value ?? copy('unknown')}</dd>
                </div>
              );
            })}
          </dl>
          {!row.archived && (
            <Link className="underline" to={healthRoot + '/corrections'}>
              {copy('requestCorrection')}
            </Link>
          )}
        </SectionCard>
      )}
    </HealthResult>
  );
}
function SummaryList({ url, section, id }) {
  const { copy, date } = useHealthCopy();
  const [page, setPage] = useState(1);
  const api = section === 'consultations' ? 'summaries' : section;
  const state = useHealthData(
    url + '/' + api + (id ? '/' + id : '?page=' + page),
  );
  return (
    <HealthResult state={state}>
      {(data) => (
        <SectionCard title={copy(section)}>
          {id ? (
            <>
              <PublicSummary row={data} />
              <Link
                className="underline"
                to={healthRoot + '/corrections?summary=' + id}
              >
                {copy('requestCorrection')}
              </Link>
            </>
          ) : (
            <>
              {!data.rows.length && (
                <p>
                  {copy(
                    section === 'consultations'
                      ? 'noReleased'
                      : 'noInformation',
                  )}
                </p>
              )}
              <ul className="divide-y divide-border">
                {data.rows.map((row) => (
                  <li key={row.id} className="py-3 break-words">
                    {section === 'consultations' ? (
                      <>
                        <Link
                          className="underline"
                          to={healthRoot + '/consultations/' + row.id}
                        >
                          {row.title || copy('consultation')}
                        </Link>
                        <p>
                          {date(row.encounterDate)} · {row.doctorName} ·{' '}
                          {copy('releasedAt')} {date(row.releasedAt)}
                        </p>
                        {row.followUp && <p>{copy('hasFollowUp')}</p>}
                      </>
                    ) : (
                      <PublicSummary row={row} section={section} />
                    )}
                  </li>
                ))}
              </ul>
              <HealthPager {...{ page, setPage }} hasNext={data.hasNext} />
            </>
          )}
        </SectionCard>
      )}
    </HealthResult>
  );
}
function Corrections({ url, overview, summary }) {
  const { copy, t, date } = useHealthCopy();
  const [page, setPage] = useState(1);
  const [apiPage, setApiPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [category, setCategory] = useState(
    summary && overview.released
      ? 'SUMMARY'
      : overview.personal
        ? 'PERSONAL'
        : 'SUMMARY',
  );
  const [selected, setSelected] = useState(summary ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  const [notice, setNotice] = useState(false);
  const { refresh: refreshSession } = useSession() ?? {};
  const submission = useRef(crypto.randomUUID());
  const queue = useHealthData(url + '/corrections?page=' + page, revision);
  const isClinical = clinical.includes(category);
  const proof = useHealthData(
    isClinical && overview.released ? url + '/summaries?page=' + apiPage : null,
  );
  const choices = [
    ...(overview.personal ? ['PERSONAL', 'CONTACT', 'ADDRESS'] : []),
    ...(overview.released ? clinical : []),
  ];
  async function send(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true);
    setError(undefined);
    setNotice(false);
    try {
      await patientAdminWrite(url + '/corrections', {
        category,
        summaryId: isClinical ? selected : undefined,
        description: values.get('description'),
        clarification: values.get('clarification') || undefined,
        submissionId: submission.current,
      });
      form.reset();
      submission.current = crypto.randomUUID();
      setNotice(true);
      setPage(1);
      refresh(revision + 1);
    } catch (failure) {
      onFailure(failure);
    } finally {
      setBusy(false);
    }
  }
  async function withdraw(row) {
    if (busy || !window.confirm(copy('confirmWithdrawRequest'))) return;
    setBusy(true);
    setError(undefined);
    try {
      await patientAdminWrite(url + '/corrections/' + row.id + '/withdraw', {
        version: row.version,
      });
      refresh(revision + 1);
    } catch (failure) {
      onFailure(failure);
    } finally {
      setBusy(false);
    }
  }
  function onFailure(failure) {
    setError(failure);
    if (failure.status === 401) refreshSession?.(true);
    if ([401, 403, 404].includes(failure.status)) refresh(revision + 1);
  }
  const accessFailure = [queue.error, error].find((failure) =>
    [401, 403, 404].includes(failure?.status),
  );
  if (accessFailure) return <p role="alert">{t(errorKey(accessFailure))}</p>;
  return (
    <SectionCard title={copy('corrections')}>
      {notice && <p role="status">{copy('requestSent')}</p>}
      {error && <p role="alert">{t(errorKey(error))}</p>}
      {!overview.profile.archived && (
        <form className="mh-stack" onSubmit={send}>
          <p>{copy('requestHelp')}</p>
          <label className="mh-field">
            {copy('category')}
            <select
              className={field}
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                submission.current = crypto.randomUUID();
              }}
            >
              {choices.map((key) => (
                <option key={key} value={key}>
                  {copy(key)}
                </option>
              ))}
            </select>
          </label>
          {isClinical && (
            <HealthResult state={proof}>
              {({ rows, hasNext }) => (
                <>
                  <label className="mh-field">
                    {copy('consultation')}
                    <select
                      className={field}
                      required
                      value={selected}
                      onChange={(e) => {
                        setSelected(e.target.value);
                        submission.current = crypto.randomUUID();
                      }}
                    >
                      <option value="">{copy('choose')}</option>
                      {rows
                        .filter((row) =>
                          category === 'HISTORY'
                            ? row.history
                            : category === 'VITALS'
                              ? row.vitals?.length
                              : true,
                        )
                        .map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.title || copy('consultation')} ·{' '}
                            {date(row.releasedAt)}
                          </option>
                        ))}
                    </select>
                  </label>
                  <HealthPager
                    page={apiPage}
                    setPage={setApiPage}
                    hasNext={hasNext}
                  />
                </>
              )}
            </HealthResult>
          )}
          {!isClinical && <p>{copy('adminPrivacy')}</p>}
          <label className="mh-field">
            {copy('description')}
            <textarea
              name="description"
              className={field}
              rows={3}
              required
              maxLength={2000}
            />
          </label>
          <label className="mh-field">
            {copy('clarification')}
            <textarea
              name="clarification"
              className={field}
              rows={2}
              maxLength={1000}
            />
          </label>
          <Button disabled={busy || (isClinical && !selected)} type="submit">
            {busy ? t('ui.loading') : copy('send')}
          </Button>
        </form>
      )}
      <HealthResult state={queue}>
        {({ rows, hasNext }) => (
          <>
            {!rows.length && <p>{copy('noCorrections')}</p>}
            <ul className="divide-y divide-border">
              {rows.map((row) => (
                <li key={row.id} className="py-3 break-words">
                  <strong>
                    {copy(row.category)} · {copy(row.status)}
                  </strong>
                  <p>{date(row.updatedAt)}</p>
                  <p className="whitespace-pre-wrap">{row.description}</p>
                  {!overview.profile.archived &&
                    ['PENDING', 'UNDER_REVIEW'].includes(row.status) && (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => void withdraw(row)}
                      >
                        {copy('withdrawRequest')}
                      </Button>
                    )}
                </li>
              ))}
            </ul>
            <HealthPager {...{ page, setPage, hasNext }} />
          </>
        )}
      </HealthResult>
    </SectionCard>
  );
}
export function HealthNotifications({ profileId, name, showGuardianUpdates }) {
  const { copy, date } = useHealthCopy();
  const records = useHealthData(
    profileId ? healthRoot + '/' + profileId + '/notifications' : null,
  );
  const updates = useHealthData(
    showGuardianUpdates ? healthRoot + '/guardian-updates' : null,
  );
  function render(rows) {
    return (
      <ul className="divide-y divide-border">
        {rows.map(({ id, kind, at, summaryId }) => (
          <li key={id} className="py-2">
            {summaryId ? (
              <Link
                className="underline"
                to={healthRoot + '/consultations/' + summaryId}
                state={{ recordsProfileId: profileId }}
              >
                {copy(kind)}
              </Link>
            ) : kind === 'CORRECTION_UPDATED' ? (
              <Link
                className="underline"
                to={healthRoot + '/corrections'}
                state={{ recordsProfileId: profileId }}
              >
                {copy(kind)}
              </Link>
            ) : (
              <Link className="underline" to="/patient/child-appointments">
                {copy(kind)}
              </Link>
            )}
            <p>{date(at)}</p>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <SectionCard
      title={name ? copy('profileUpdates', { name }) : copy('healthUpdates')}
    >
      {profileId && (
        <HealthResult state={records}>
          {(rows) =>
            rows.filter((row) => row.kind !== 'GUARDIAN_UPDATED').length ? (
              render(rows.filter((row) => row.kind !== 'GUARDIAN_UPDATED'))
            ) : (
              <p>{copy('noUpdates')}</p>
            )
          }
        </HealthResult>
      )}
      {showGuardianUpdates && (
        <HealthResult state={updates}>{render}</HealthResult>
      )}
    </SectionCard>
  );
}
function Dashboard({ overview }) {
  const { copy, date } = useHealthCopy();
  return (
    <SectionCard title={copy('releasedRecords')}>
      {overview.released ? (
        <>
          <p>{copy('available', { count: overview.total })}</p>
          {overview.recent.length ? (
            <ul className="mh-stack">
              {overview.recent.map((row) => (
                <li key={row.id}>
                  <Link
                    className="underline"
                    to={healthRoot + '/consultations/' + row.id}
                  >
                    {row.title || copy('consultation')}
                  </Link>{' '}
                  · {date(row.releasedAt)}
                </li>
              ))}
            </ul>
          ) : (
            <p>{copy('noReleased')}</p>
          )}
        </>
      ) : (
        <p>{copy('scopeLimited')}</p>
      )}
    </SectionCard>
  );
}
export function useRecordsProfile(initialId) {
  const state = useHealthData(healthRoot + '/profiles');
  const [chosen, select] = useState(initialId);
  const profile =
    state.data?.find((row) => row.id === chosen) ??
    (chosen === undefined
      ? state.data?.find((row) => row.kind === 'own')
      : undefined);
  if (chosen && (state.error || (state.data && !profile))) select('');
  return { state, profile, select };
}
export function HealthRecords({ route, selection, summaryQuery }) {
  const { copy, t } = useHealthCopy();
  const navigate = useNavigate();
  const { state, profile, select } = selection;
  const [, section, id, extra] = route.split('/');
  const url = profile ? healthRoot + '/' + profile.id : null;
  const overview = useHealthData(url ? url + '/overview' : null);
  const valid =
    extra === undefined &&
    (!section || tabs.includes(section)) &&
    (!id || (section === 'consultations' && /^[a-f0-9]{24}$/i.test(id)));
  function choose(value) {
    select(value);
    navigate(healthRoot);
  }
  return (
    <>
      <HealthResult state={state}>
        {(profiles) => (
          <>
            {profiles.length > 0 && (
              <label className="mh-field">
                {copy('chooseProfile')}
                <select
                  className={field}
                  value={profile?.id ?? ''}
                  onChange={(e) => choose(e.target.value)}
                >
                  <option value="">{copy('choose')}</option>
                  {profiles.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} · {row.patientId ?? copy('unknown')}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!profile && (
              <p>{copy(profiles.length ? 'chooseProfile' : 'noProfiles')}</p>
            )}
          </>
        )}
      </HealthResult>
      {profile && (
        <HealthResult state={overview}>
          {(data) => (
            <div className="mh-stack" key={profile.id + ':' + route}>
              <SectionCard
                title={data.profile.name}
                description={[
                  data.profile.patientId,
                  copy(data.profile.kind),
                  data.profile.relationship &&
                    t('guardianAccess.relation.' + data.profile.relationship),
                  data.profile.archived && copy('archived'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />
              <nav className="patient-record-tabs" aria-label={copy('title')}>
                <Link
                  className="underline"
                  to={healthRoot}
                  aria-current={!section ? 'page' : undefined}
                >
                  {copy('overview')}
                </Link>
                {tabs
                  .filter(
                    (key) =>
                      key === 'corrections' ||
                      (key === 'personal' ? data.personal : data.released),
                  )
                  .map((key) => (
                    <Link
                      key={key}
                      className="underline"
                      aria-current={section === key ? 'page' : undefined}
                      to={healthRoot + '/' + key}
                    >
                      {copy(key)}
                    </Link>
                  ))}
              </nav>
              {!valid ? (
                <p role="alert">{copy('access')}</p>
              ) : !section ? (
                <Dashboard overview={data} />
              ) : section === 'personal' ? (
                data.personal ? (
                  <Personal url={url} />
                ) : (
                  <p>{copy('scopeLimited')}</p>
                )
              ) : section === 'corrections' ? (
                <Corrections url={url} overview={data} summary={summaryQuery} />
              ) : data.released ? (
                <SummaryList {...{ url, section, id }} />
              ) : (
                <p>{copy('scopeLimited')}</p>
              )}
            </div>
          )}
        </HealthResult>
      )}
    </>
  );
}
export function RecentHealthRecords({ profileId }) {
  const state = useHealthData(
    profileId ? healthRoot + '/' + profileId + '/overview' : null,
  );
  if (!profileId) return null;
  return (
    <HealthResult state={state}>
      {(overview) => <Dashboard overview={overview} />}
    </HealthResult>
  );
}
