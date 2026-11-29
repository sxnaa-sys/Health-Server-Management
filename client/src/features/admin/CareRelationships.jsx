import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { formatOperationalDate } from '../../utils/date-time.js';
import { patientAdminRead, patientAdminWrite } from '../auth/login-api.js';

export function CareRelationships({ patient, passwordOnly }) {
  const { t, i18n } = useTranslation();
  const copy = (key) => t('doctorRecords.' + key);
  const url = '/admin/patients/' + (patient.patientId ?? patient.id) + '/care';
  const [page, setPage] = useState(1);
  const [doctorPage, setDoctorPage] = useState(1);
  const [rows, setRows] = useState();
  const [doctors, setDoctors] = useState();
  const [action, setAction] = useState();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    patientAdminRead(url + '?page=' + page).then(
      (data) => {
        if (active) setRows(data);
      },
      (failure) => {
        if (active) setError(failure.code);
      },
    );
    return () => {
      active = false;
    };
  }, [url, page, revision]);
  useEffect(() => {
    if (action?.type !== 'grant') return;
    let active = true;
    patientAdminRead('/admin/care-doctors?page=' + doctorPage).then(
      (data) => {
        if (active) setDoctors(data);
      },
      (failure) => {
        if (active) setError(failure.code);
      },
    );
    return () => {
      active = false;
    };
  }, [action, doctorPage]);
  function open(type, id) {
    setError('');
    setNotice('');
    setDoctors(undefined);
    setDoctorPage(1);
    setAction({ type, id });
  }
  const date = (value) =>
    formatOperationalDate(new Date(value), i18n.resolvedLanguage);
  const failureText =
    error === 'MFA_REQUIRED'
      ? t('staffAuth.reauthenticate')
      : error === 'REAUTHENTICATION_FAILED'
        ? t('staffAuth.live.passwordFailed')
        : copy(
            error === 'CARE_PILOT_UNAVAILABLE' ? 'pilotUnavailable' : 'failed',
          );
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const password = form.elements.currentPassword;
    if (password) password.value = '';
    const send = {
      reason: values.get('reason'),
      ...(passwordOnly && { currentPassword: values.get('currentPassword') }),
    };
    if (action.type === 'grant') {
      send.accountId = values.get('doctor');
      send.scopes = [
        'READ_CLINICAL',
        ...(values.has('write') || values.has('release')
          ? ['WRITE_CLINICAL']
          : []),
        ...(values.has('release') ? ['RELEASE_SUMMARY'] : []),
      ];
      const ends = values.get('expiresAt');
      if (ends) send.expiresAt = new Date(ends + '+08:00').toISOString();
    }
    setBusy(true);
    try {
      await patientAdminWrite(
        action.type === 'grant' ? url : url + '/' + action.id + '/revoke',
        send,
      );
      setAction(undefined);
      setError('');
      setNotice('saved');
      setPage(1);
      refresh(revision + 1);
    } catch (failure) {
      setError(failure.code);
    } finally {
      setBusy(false);
    }
  }
  return (
    <SectionCard title={copy('care')} description={copy('carePilot')}>
      {notice && <p role="status">{copy(notice)}</p>}
      {error && !action && <p role="alert">{failureText}</p>}
      {!rows && !error && <p role="status">{t('ui.loading')}</p>}
      {rows && (
        <>
          {!rows.rows.length && <p>{copy('emptyCare')}</p>}
          <ul className="divide-y divide-border">
            {rows.rows.map((row) => (
              <li key={row._id} className="py-3">
                <strong>{row.doctor ?? copy('unknown')}</strong>
                <p>{row.scopes.map((item) => copy(item)).join(' · ')}</p>
                <p>
                  {copy(
                    row.revokedAt
                      ? 'revoked'
                      : row.expiresAt && Date.parse(row.expiresAt) <= Date.now()
                        ? 'expired'
                        : 'active',
                  )}{' '}
                  · {date(row.effectiveAt)}
                </p>
                {row.expiresAt && (
                  <p>
                    {copy('expiration')} · {date(row.expiresAt)}
                  </p>
                )}
                <p>
                  {t('patientDirectory.' + row.grantReason, {
                    defaultValue: copy('careReason'),
                  })}
                </p>
                {!row.revokedAt && (
                  <Button
                    variant="secondary"
                    onClick={() => open('revoke', row._id)}
                  >
                    {copy('revoke')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {patient.status === 'ACTIVE' && (
            <Button onClick={() => open('grant')}>{copy('grant')}</Button>
          )}
          <div className="mh-inline">
            {page > 1 && (
              <Button variant="secondary" onClick={() => setPage(page - 1)}>
                {t('patientDirectory.previous')}
              </Button>
            )}
            {rows.hasNext && (
              <Button variant="secondary" onClick={() => setPage(page + 1)}>
                {t('patientDirectory.next')}
              </Button>
            )}
          </div>
        </>
      )}
      <Dialog
        title={copy(action?.type ?? 'care')}
        description={copy(
          action?.type === 'revoke' ? 'revokeHelp' : 'carePilot',
        )}
        open={Boolean(action)}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setAction(undefined);
            setError('');
          }
        }}
      >
        {action && (
          <form onSubmit={submit} className="mh-stack">
            {action.type === 'grant' && (
              <>
                <label className="mh-field">
                  {copy('doctor')}
                  <select
                    name="doctor"
                    key={doctorPage}
                    className="mh-control mh-select"
                    required
                    defaultValue=""
                  >
                    <option value="">{copy('selectDoctor')}</option>
                    {(doctors?.rows ?? []).map(({ id, name }) => (
                      <option value={id} key={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="mh-inline">
                  {doctorPage > 1 && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setDoctors(undefined);
                        setDoctorPage(doctorPage - 1);
                      }}
                    >
                      {t('patientDirectory.previous')}
                    </Button>
                  )}
                  {doctors?.hasNext && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setDoctors(undefined);
                        setDoctorPage(doctorPage + 1);
                      }}
                    >
                      {t('patientDirectory.next')}
                    </Button>
                  )}
                </div>
                <label>
                  <input type="checkbox" name="write" />{' '}
                  {copy('WRITE_CLINICAL')}
                </label>
                <label>
                  <input type="checkbox" name="release" />{' '}
                  {copy('RELEASE_SUMMARY')}
                </label>
                <label className="mh-field">
                  {copy('expiration')}
                  <input
                    className="mh-control mh-select"
                    type="datetime-local"
                    name="expiresAt"
                  />
                </label>
              </>
            )}
            <label className="mh-field">
              {copy('reason')}
              <select
                name="reason"
                required
                defaultValue=""
                className="mh-control mh-select"
              >
                <option value="">{copy('selectReason')}</option>
                <option value="CARE_ASSIGNMENT">{copy('careReason')}</option>
                <option value="ADMINISTRATIVE_CORRECTION">
                  {t('patientDirectory.ADMINISTRATIVE_CORRECTION')}
                </option>
                <option value="OTHER">{t('patientDirectory.OTHER')}</option>
              </select>
            </label>
            {passwordOnly && (
              <label className="mh-field">
                {t('patientDirectory.password')}
                <input
                  className="mh-control mh-select"
                  type="password"
                  name="currentPassword"
                  autoComplete="current-password"
                  required
                />
              </label>
            )}
            {error && <p role="alert">{failureText}</p>}
            <Button type="submit" disabled={busy}>
              {busy ? t('ui.loading') : copy(action.type)}
            </Button>
          </form>
        )}
      </Dialog>
    </SectionCard>
  );
}
