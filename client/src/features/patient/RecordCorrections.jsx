import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { useRead } from '../admin/useManagementRead.js';
import { errorKey } from './HealthRecords.jsx';
import { patientAdminWrite } from '../auth/login-api.js';

const decisions = {
  PENDING: ['UNDER_REVIEW', 'REJECTED'],
  UNDER_REVIEW: ['RESOLVED', 'REJECTED'],
};

function Queue({ role, passwordOnly = false }) {
  const { t, i18n } = useTranslation();
  const [revision, setRevision] = useState(0);
  const [actionError, setActionError] = useState();
  const state = useRead('/' + role + '/record-corrections', revision, {
    abortable: true,
  });
  const [reason, setReason] = useState({});
  const [password, setPassword] = useState({});
  const [busy, setBusy] = useState();
  const copy = (key, options) => t('healthRecords.' + key, options);
  function reload() {
    setActionError(undefined);
    setRevision((value) => value + 1);
  }
  async function review(row, status) {
    const key = row.id + ':' + status;
    if (busy || !reason[row.id]?.trim()) return;
    setBusy(key);
    try {
      await patientAdminWrite(
        '/' + role + '/record-corrections/' + row.id + '/review',
        {
          status,
          version: row.version,
          reason: reason[row.id],
          ...(role === 'admin' && passwordOnly
            ? { currentPassword: password[row.id] }
            : {}),
        },
      );
      setReason((previous) => ({ ...previous, [row.id]: '' }));
      reload();
    } catch (error) {
      setActionError(error);
    } finally {
      setPassword({});
      setBusy();
    }
  }
  const feedback = (error) => (
    <div role="alert" className="mh-inline">
      <p>{t(errorKey(error))}</p>
      <Button onClick={reload}>{t('consultations.refresh')}</Button>
    </div>
  );
  if (state.error) return feedback(state.error);
  if (!state.data) return <p role="status">{t('ui.loading')}</p>;
  return (
    <SectionCard title={copy('corrections')}>
      <p>
        {copy(
          role === 'admin' ? 'adminCorrectionHelp' : 'doctorCorrectionHelp',
        )}
      </p>
      {actionError && feedback(actionError)}
      {!state.data.rows.length ? (
        <p>{copy('noCorrections')}</p>
      ) : (
        <div className="mh-stack">
          {state.data.rows.map((row) => (
            <section className="rounded border border-border p-3" key={row.id}>
              <p>
                <strong>{copy(row.category)}</strong> · {copy(row.status)}
              </p>
              <p className="whitespace-pre-wrap break-words">
                {row.description}
              </p>
              {row.clarification && <p>{row.clarification}</p>}
              {row.consultationId && role === 'doctor' && (
                <Link
                  className="underline"
                  to={'/doctor/consultations/' + row.consultationId}
                >
                  {copy('openConsultation')}
                </Link>
              )}
              <p>
                {new Intl.DateTimeFormat(i18n.resolvedLanguage, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: 'Asia/Manila',
                }).format(new Date(row.createdAt))}
              </p>
              <label className="mh-field">
                {t('consultations.reason')}
                <textarea
                  className="mh-control"
                  rows="2"
                  maxLength="500"
                  value={reason[row.id] ?? ''}
                  onChange={(event) =>
                    setReason({ ...reason, [row.id]: event.target.value })
                  }
                />
              </label>
              {role === 'admin' && passwordOnly && (
                <label className="mh-field">
                  {t('staffAuth.live.currentPassword')}
                  <input
                    className="mh-control"
                    type="password"
                    name="currentPassword"
                    autoComplete="current-password"
                    value={password[row.id] ?? ''}
                    onChange={(event) =>
                      setPassword({ ...password, [row.id]: event.target.value })
                    }
                  />
                </label>
              )}
              <div className="mh-inline">
                {(decisions[row.status] ?? []).map((status) => (
                  <Button
                    key={status}
                    variant={status === 'REJECTED' ? 'secondary' : undefined}
                    disabled={Boolean(busy) || !reason[row.id]?.trim()}
                    onClick={() => review(row, status)}
                  >
                    {copy(status)}
                  </Button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
export function AdminRecordCorrections({ passwordOnly }) {
  return <Queue role="admin" {...{ passwordOnly }} />;
}
export function DoctorRecordCorrections() {
  return <Queue role="doctor" />;
}
