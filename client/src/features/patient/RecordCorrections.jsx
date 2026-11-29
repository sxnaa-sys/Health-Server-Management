import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { patientAdminRead, patientAdminWrite } from '../auth/login-api.js';

function Queue({ role, passwordOnly = false }) {
  const { t, i18n } = useTranslation();
  const [state, setState] = useState({ loading: true });
  const [reason, setReason] = useState({});
  const [password, setPassword] = useState({});
  const [busy, setBusy] = useState();
  const copy = (key, options) => t('healthRecords.' + key, options);
  const load = () => {
    setState({ loading: true });
    patientAdminRead('/' + role + '/record-corrections').then(
      (data) => setState({ data }),
      (error) => setState({ error }),
    );
  };
  useEffect(load, [role]);
  async function review(row, status) {
    const key = row.id + ':' + status;
    if (!reason[row.id]?.trim()) return;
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
      load();
    } catch (error) {
      setState((previous) => ({ ...previous, actionError: error }));
    } finally {
      setBusy();
    }
  }
  if (state.loading) return <p role="status">{t('ui.loading')}</p>;
  if (state.error) return <p role="alert">{t('consultations.failed')}</p>;
  return (
    <SectionCard title={copy('corrections')}>
      <p>
        {copy(
          role === 'admin' ? 'adminCorrectionHelp' : 'doctorCorrectionHelp',
        )}
      </p>
      {state.actionError && <p role="alert">{t('consultations.failed')}</p>}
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
                  {t('staffAuth.currentPassword')}
                  <input
                    className="mh-control"
                    type="password"
                    value={password[row.id] ?? ''}
                    onChange={(event) =>
                      setPassword({ ...password, [row.id]: event.target.value })
                    }
                  />
                </label>
              )}
              <div className="mh-inline">
                {['UNDER_REVIEW', 'RESOLVED', 'REJECTED'].map((status) => (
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
