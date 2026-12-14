import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { patientAdminWrite } from '../auth/login-api.js';
import { useHealthData } from './HealthRecords.jsx';
const AppointmentPages = lazy(
  () => import('./appointments/AppointmentPages.jsx'),
);

const childRoot = '/patient/child-appointments';
const relations = ['mother', 'father', 'legalGuardian'];

export function ChildAppointments({ route }) {
  const { t, i18n } = useTranslation();
  const copy = (key, options) => t('guardianAccess.' + key, options);
  const navigate = useNavigate();
  const { state } = useLocation();
  const [chosen, setChosen] = useState(state?.childProfileId ?? '');
  const [revision, setRevision] = useState(0);
  const { data: view, error: loadError } = useHealthData(childRoot, revision, {
    retainData: true,
  });
  const profile = view?.profiles.find(({ id }) => id === chosen);
  const accessChanged = chosen && (loadError || (view && !profile));
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const submission = useRef();
  const flight = useRef();
  useEffect(() => () => flight.current?.abort(), []);
  if (accessChanged) {
    setChosen('');
    setError('accessChanged');
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const { firstName, lastName, dateOfBirth, relationshipType } =
      Object.fromEntries(values);
    if (flight.current) return;
    const controller = new AbortController();
    flight.current = controller;
    setBusy(true);
    setError('');
    try {
      const payload = {
        firstName,
        lastName,
        dateOfBirth,
        relationshipType,
        authorityConfirmed: true,
      };
      const content = JSON.stringify(payload);
      if (submission.current?.content !== content)
        submission.current = { content, id: crypto.randomUUID() };
      await patientAdminWrite(
        childRoot,
        {
          ...payload,
          submissionId: submission.current.id,
        },
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      submission.current = undefined;
      setShowForm(false);
      setNotice('submitted');
      refresh();
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(
        {
          DEPENDENT_AGE_INVALID: 'ageInvalid',
          GUARDIAN_UNAVAILABLE: 'disabled',
        }[failure.code] ?? 'requestFailed',
      );
    } finally {
      flight.current = undefined;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const dates = new Intl.DateTimeFormat(
    i18n.resolvedLanguage === 'fil' ? 'fil-PH' : 'en-PH',
    { dateStyle: 'medium', timeZone: 'Asia/Manila' },
  );
  return (
    <>
      <SectionCard
        title={copy('childTitle')}
        description={copy('childHelp')}
        actions={
          view?.requestAvailable &&
          !showForm && (
            <Button variant="primary" onClick={() => setShowForm(true)}>
              {copy('add')}
            </Button>
          )
        }
      >
        <div className="mh-stack">
          {!view && !loadError && <p role="status">{t('ui.loading')}</p>}
          {loadError && (
            <div role="alert">
              <p>{copy('loadFailed')}</p>
              <Button onClick={refresh}>{t('enrollment.retry')}</Button>
            </div>
          )}
          {Boolean(view?.profiles.length) && (
            <label className="patient-filter">
              <span id="child-appointment-recipient">
                {copy('chooseChild')}
              </span>
              <select
                className="mh-control mh-select"
                aria-labelledby="child-appointment-recipient"
                disabled={busy}
                value={profile?.id ?? ''}
                onChange={(event) => {
                  setChosen(event.target.value);
                  setError('');
                  setShowForm(false);
                  navigate(childRoot, { replace: true });
                }}
              >
                <option value="">{copy('chooseChild')}</option>
                {view.profiles.map(({ id, displayName }) => (
                  <option key={id} value={id}>
                    {displayName}
                  </option>
                ))}
              </select>
            </label>
          )}
          {view?.profiles.length === 0 && <p>{copy('noChildren')}</p>}
          {view && !view.requestAvailable && <p>{copy('disabled')}</p>}
          {showForm && (
            <form className="mh-form-section" onSubmit={submit}>
              <div className="mh-grid">
                {['firstName', 'lastName', 'dateOfBirth'].map((field) => (
                  <label key={field} className="mh-field">
                    {copy(field)}
                    <input
                      className="mh-control mh-select"
                      name={field}
                      type={field === 'dateOfBirth' ? 'date' : 'text'}
                      maxLength={100}
                      required
                    />
                  </label>
                ))}
                <label className="mh-field">
                  {copy('relationship')}
                  <select
                    className="mh-control mh-select"
                    name="relationshipType"
                  >
                    {relations.map((type) => (
                      <option value={type} key={type}>
                        {copy('relation.' + type)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex gap-2">
                <input type="checkbox" required />
                {copy('authority')}
              </label>
              <div className="mh-inline">
                <Button type="submit" variant="primary" loading={busy}>
                  {copy('send')}
                </Button>
                <Button onClick={() => setShowForm(false)} disabled={busy}>
                  {t('staffAuth.cancel')}
                </Button>
              </div>
            </form>
          )}
          {notice && <p role="status">{copy(notice)}</p>}
          {error && <p role="alert">{copy(error)}</p>}
          {view?.rows.length > 0 && (
            <ul className="divide-y divide-border">
              {view.rows.map((row) => (
                <li key={row.id} className="space-y-1 py-3">
                  <strong>
                    {row.profile?.displayName ?? copy('relationship')}
                  </strong>
                  <p>
                    {copy('relation.' + row.relationshipType)} ·{' '}
                    {copy('status.' + row.status)} ·{' '}
                    {dates.format(new Date(row.requestedAt))}
                  </p>
                  {row.reviewRequired && <p>{copy('adultReview')}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>
      {profile && (
        <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
          <AppointmentPages
            key={[profile.id, profile.approvedScopes.join(','), route].join(
              ':',
            )}
            context={{ refresh }}
            profile={profile}
            route={route.replace(/^child-appointments/, 'appointments')}
            pageRoot={childRoot}
          />
        </Suspense>
      )}
    </>
  );
}
