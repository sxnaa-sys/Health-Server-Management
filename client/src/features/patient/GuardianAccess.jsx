import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { guardianRead, guardianWrite } from '../auth/login-api.js';

export const scopes = [
  'ADMINISTRATIVE_PROFILE',
  'REQUEST_APPOINTMENT',
  'VIEW_APPOINTMENTS',
  'REMINDER_PREFERENCES',
  'RELEASED_SUMMARIES',
];
const relations = ['mother', 'father', 'legalGuardian', 'other'];
const profilePath = '/patient/profiles';
const familyPath = '/patient/guardian-relationships';

export function usePatientContext(pathname) {
  const [profiles, setProfiles] = useState([]);
  const [active, setActive] = useState();
  const [message, setMessage] = useState('');
  const selected = useRef();
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const run = ++sequence.current;
    try {
      const list = await guardianRead(profilePath);
      if (run !== sequence.current) return;
      const id = selected.current;
      const profile = list.find((item) => item.id === id);
      const details = profile && (await guardianRead(profilePath + '/' + id));
      if (run !== sequence.current) return;
      setProfiles(list);
      if (id && !details) {
        selected.current = undefined;
        setMessage('accessChanged');
      }
      setActive(details);
    } catch {
      if (run !== sequence.current) return;
      if (selected.current) setMessage('accessChanged');
      selected.current = undefined;
      setActive(undefined);
      setProfiles([]);
    }
  }, []);

  const invalidate = useCallback(() => {
    sequence.current++;
  }, []);
  useEffect(() => {
    void refresh();
    const focus = () => {
      if (!document.hidden) void refresh();
    };
    const timer = setInterval(focus, 15_000);
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      invalidate();
      clearInterval(timer);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [refresh, pathname, invalidate]);

  async function choose(id) {
    const run = ++sequence.current;
    selected.current = undefined;
    setActive(undefined);
    setMessage('');
    if (!id) return;
    try {
      const result = await guardianWrite(
        profilePath + '/' + id + '/select',
        {},
      );
      if (run !== sequence.current) return;
      selected.current = id;
      setActive(result);
    } catch {
      if (run === sequence.current) {
        setMessage('accessChanged');
        void refresh();
      }
    }
  }
  return { profiles, active, message, choose, refresh };
}

export function PatientContextSelector({ context }) {
  const { t } = useTranslation();
  const { profiles, active, choose, message } = context;
  if (!profiles.length && !message) return null;
  return (
    <aside className="patient-context">
      {profiles.length > 0 && (
        <label className="patient-filter">
          {t('guardianAccess.activeProfile')}
          <select
            className="mh-control mh-select"
            value={active?.id ?? ''}
            onChange={(event) => void choose(event.target.value)}
          >
            <option value="">{t('guardianAccess.accountContext')}</option>
            {profiles.map((item) => (
              <option key={item.id} value={item.id}>
                {item.displayName}
                {item.kind === 'own' ? ' · ' + t('guardianAccess.self') : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {active && (
        <p>{t('guardianAccess.viewing', { name: active.displayName })}</p>
      )}
      {message && <p role="alert">{t('guardianAccess.' + message)}</p>}
    </aside>
  );
}

export function GuardianFamily({ choose, refresh }) {
  const { t, i18n } = useTranslation();
  const copy = (key, options) => t('guardianAccess.' + key, options);
  const [view, setView] = useState();
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const submission = useRef();
  const load = useCallback(async () => {
    try {
      setView(await guardianRead(familyPath));
    } catch {
      setView(undefined);
      setError('loadFailed');
    }
  }, []);
  useEffect(() => {
    void load();
    const reload = () => {
      if (!document.hidden) void load();
    };
    const timer = setInterval(reload, 15_000);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener('focus', reload);
      clearInterval(timer);
    };
  }, [load]);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const { firstName, lastName, dateOfBirth, relationshipType } =
      Object.fromEntries(values);
    setBusy(true);
    setError('');
    try {
      const payload = {
        firstName,
        lastName,
        dateOfBirth,
        relationshipType,
        requestedScopes: values.getAll('scopes'),
        authorityConfirmed: true,
      };
      const content = JSON.stringify(payload);
      if (submission.current?.content !== content)
        submission.current = { content, id: crypto.randomUUID() };
      await guardianWrite(familyPath, {
        ...payload,
        submissionId: submission.current.id,
      });
      submission.current = undefined;
      setShowForm(false);
      setNotice('submitted');
      await load();
      await refresh();
    } catch (failure) {
      setError(
        {
          DEPENDENT_AGE_INVALID: 'ageInvalid',
          GUARDIAN_DUPLICATE: 'duplicate',
          GUARDIAN_UNAVAILABLE: 'disabled',
        }[failure.code] ?? 'requestFailed',
      );
    } finally {
      setBusy(false);
    }
  }
  const dates = new Intl.DateTimeFormat(
    i18n.resolvedLanguage === 'fil' ? 'fil-PH' : 'en-PH',
    { dateStyle: 'medium', timeZone: 'Asia/Manila' },
  );
  return (
    <SectionCard
      title={copy('familyTitle')}
      description={copy('familyHelp')}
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
        {!view && !error && <p role="status">{t('ui.loading')}</p>}
        {view?.rows.length === 0 && <p>{copy('empty')}</p>}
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
            <fieldset className="mh-form-section">
              <legend>{copy('requested')}</legend>
              {scopes.map((scope, index) => (
                <label className="flex gap-2" key={scope}>
                  <input
                    type="checkbox"
                    name="scopes"
                    value={scope}
                    defaultChecked={index === 0}
                  />
                  {copy('scope.' + scope)}
                </label>
              ))}
            </fieldset>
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
                {row.profile && (
                  <Button onClick={() => void choose(row.profile.id)}>
                    {copy('switch')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </SectionCard>
  );
}
