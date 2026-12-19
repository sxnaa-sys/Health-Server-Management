import { ShieldCheck } from 'lucide-react';
import { SecuritySection } from './SecuritySection.jsx';
import { useSession } from './SessionProvider.jsx';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PasswordInput } from '../../components/forms/Fields.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { useRead } from '../admin/useManagementRead.js';
import { Button } from '../../components/Button.jsx';
import {
  authenticatorReplacement,
  changeStaffStatus,
  regenerateStaffRecovery,
  staffAudit,
} from './login-api.js';

const reasons = ['ACCESS_REVIEW', 'EMPLOYMENT_CHANGE', 'SECURITY_REVIEW'];

export function StaffManagement({
  doctorOnly = false,
  localPasswordOnly = false,
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState({});
  const [details, setDetails] = useState();
  const [selection, setSelection] = useState();
  const [reason, setReason] = useState(reasons[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [cursors, setCursors] = useState([]);
  const [revision, refresh] = useState(0);
  const query = new URLSearchParams({
    ...filter,
    ...(doctorOnly && { role: 'DOCTOR' }),
    ...(cursors.length > 0 && { after: cursors.at(-1) }),
  });
  const { data: rows, error: readError } = useRead(
    '/staff/accounts?' + query,
    revision,
    { abortable: true },
  );
  function changePage(next) {
    setCursors(next);
    setError('');
    setMessage('');
    setSelection(undefined);
    setDetails(undefined);
    refresh((v) => v + 1);
  }

  async function run(operation) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await operation();
    } catch (failure) {
      setError(
        failure.code === 'MFA_REQUIRED'
          ? 'staffAuth.reauthenticate'
          : failure.code === 'REAUTHENTICATION_FAILED'
            ? 'staffAuth.live.passwordFailed'
            : 'staffAuth.error',
      );
    } finally {
      setBusy(false);
    }
  }
  function search(event) {
    event.preventDefault();
    if (busy) return;
    setFilter(
      Object.fromEntries(
        [...new FormData(event.currentTarget)]
          .map(([key, value]) => [key, value.trim()])
          .filter(([, value]) => value),
      ),
    );
    changePage([]);
  }
  return (
    <section className="space-y-4">
      <h2 className="text-card font-bold">
        {t(doctorOnly ? 'staffAuth.live.directory' : 'staffAuth.accounts')}
      </h2>
      <form
        className="grid gap-3 items-end sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_auto]"
        onSubmit={search}
      >
        <label className="grid gap-1">
          {t('staffAuth.search')}
          <input className="mh-control" maxLength={100} name="search" />
        </label>
        {!doctorOnly && (
          <label className="grid gap-1">
            {t('staffAuth.role')}
            <select className="mh-control" name="role">
              <option value="">{t('staffAuth.all')}</option>
              {['ADMIN', 'DOCTOR', 'PATIENT'].map((role) => (
                <option value={role} key={role}>
                  {t('staffAuth.' + role)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="grid gap-1">
          {t('staffAuth.accountStatus')}
          <select className="mh-control" name="status">
            <option value="">{t('staffAuth.all')}</option>
            {[
              'PENDING_VERIFICATION',
              'PENDING_SETUP',
              'ACTIVE',
              'SUSPENDED',
            ].map((status) => (
              <option value={status} key={status}>
                {t('staffAuth.status.' + status)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={busy}>
          {t('staffAuth.search')}
        </Button>
      </form>
      {readError ? (
        <div className="mh-stack" role="alert">
          <p>{t('staffAuth.live.managementUnavailable')}</p>
          <Button onClick={() => refresh((v) => v + 1)}>
            {t('enrollment.retry')}
          </Button>
        </div>
      ) : (
        !rows && <p role="status">{t('ui.loading')}</p>
      )}
      {rows && (
        <ul className="divide-y divide-border border-y border-border">
          {rows.map((row) => (
            <li
              className="grid min-w-0 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center"
              key={row._id}
            >
              <strong className="break-words">
                {[row.firstName, row.lastName].filter(Boolean).join(' ') ||
                  row.username}
              </strong>
              <span>
                {t('staffAuth.' + row.role)} ·{' '}
                {t('staffAuth.status.' + row.status)}
              </span>
              <div className="mh-inline">
                <Button onClick={() => setDetails(row)}>
                  {t('staffAuth.live.details')}
                </Button>
                {row.role === 'DOCTOR' &&
                  ['ACTIVE', 'SUSPENDED'].includes(row.status) && (
                    <Button
                      disabled={busy}
                      onClick={() => {
                        setReason(reasons[0]);
                        setError('');
                        setSelection(row);
                      }}
                    >
                      {t(
                        row.status === 'ACTIVE'
                          ? 'staffAuth.suspend'
                          : 'staffAuth.reactivate',
                      )}
                    </Button>
                  )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {rows?.length === 0 && <p role="status">{t('staffAuth.noResults')}</p>}
      {rows && (rows.length === 25 || cursors.length > 0) && (
        <nav
          className="mh-inline"
          aria-label={t('patientDirectory.pagination')}
        >
          <Button
            disabled={busy || !cursors.length}
            onClick={() => changePage(cursors.slice(0, -1))}
          >
            {t('patientDirectory.previous')}
          </Button>
          <span>
            {t('patientDirectory.page', { page: cursors.length + 1 })}
          </span>
          <Button
            disabled={busy || rows.length < 25}
            onClick={() => changePage([...cursors, rows.at(-1)._id])}
          >
            {t('staffAuth.nextPage')}
          </Button>
        </nav>
      )}
      <Dialog
        title={t('staffAuth.live.details')}
        open={Boolean(details)}
        onOpenChange={(open) => !open && setDetails(undefined)}
      >
        {details && (
          <div className="mh-form-section">
            <strong>
              {[details.firstName, details.lastName]
                .filter(Boolean)
                .join(' ') || details.username}
            </strong>
            {details.username && (
              <p>
                {t('staffAuth.live.username')} · {details.username}
              </p>
            )}
            <p>
              {t('staffAuth.' + details.role)} ·{' '}
              {t('staffAuth.status.' + details.status)}
            </p>
            <div>
              <Button onClick={() => setDetails(undefined)}>
                {t('staffAuth.cancel')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog
        title={t(
          selection?.status === 'ACTIVE'
            ? 'staffAuth.suspend'
            : 'staffAuth.reactivate',
        )}
        open={Boolean(selection)}
        dismissible={!busy}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setSelection(undefined);
            setError('');
          }
        }}
      >
        {selection && (
          <form
            className="grid max-w-md gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const currentPassword = new FormData(form).get('currentPassword');
              if (localPasswordOnly)
                form.elements.namedItem('currentPassword').value = '';
              void run(async () => {
                await changeStaffStatus(
                  selection.status === 'ACTIVE' ? 'suspend' : 'reactivate',
                  {
                    id: selection._id,
                    reason,
                    confirmed: true,
                    ...(localPasswordOnly && { currentPassword }),
                  },
                );
                setSelection(undefined);
                refresh((value) => value + 1);
                setDetails(undefined);
                setMessage('staffAuth.updated');
              });
            }}
          >
            <p>
              {[selection.firstName, selection.lastName]
                .filter(Boolean)
                .join(' ') || selection.username}
            </p>
            <label>
              {t('staffAuth.reason')}{' '}
              <select
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              >
                {reasons.map((item) => (
                  <option key={item} value={item}>
                    {t('staffAuth.' + item)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex gap-2">
              <input required type="checkbox" />
              {t('staffAuth.confirmChange')}
            </label>
            {localPasswordOnly && (
              <PasswordInput
                name="currentPassword"
                label={t('staffAuth.live.currentPassword')}
                required
              />
            )}
            <Button disabled={busy} type="submit">
              {t('staffAuth.save')}
            </Button>
            {error && <p role="alert">{t(error)}</p>}
            <Button
              disabled={busy}
              onClick={() => {
                setSelection(undefined);
                setError('');
              }}
            >
              {t('staffAuth.cancel')}
            </Button>
          </form>
        )}
      </Dialog>
      {message && <p role="status">{t(message)}</p>}
    </section>
  );
}

export function StaffAudit() {
  const { t, i18n } = useTranslation();
  const [events, setEvents] = useState();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    staffAudit().then(
      (result) => {
        if (active) setEvents(result);
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  const formatDate = new Intl.DateTimeFormat(
    i18n.language === 'fil' ? 'fil-PH' : 'en-PH',
    { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' },
  );
  return (
    <section className="mh-stack">
      {error ? (
        <p role="alert">{t('staffAuth.live.managementUnavailable')}</p>
      ) : !events ? (
        <p role="status">{t('ui.loading')}</p>
      ) : events.length === 0 ? (
        <p>{t('staffAuth.noResults')}</p>
      ) : (
        <ul className="divide-y divide-border">
          {events.map((item) => (
            <li className="py-2" key={item.requestId + item.eventType}>
              <strong>{t('staffAuth.event.' + item.eventType)}</strong> ·{' '}
              {formatDate.format(new Date(item.occurredAt))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function StaffSecurity() {
  const { t } = useTranslation();
  const { endRevokedSession } = useSession();
  const [open, setOpen] = useState('');
  const [setup, setSetup] = useState();
  const [replacementDone, setReplacementDone] = useState(false);
  const [codes, setCodes] = useState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(false);
    try {
      const body = {
        password: data.get('password'),
        code: data.get('code'),
        confirmed: true,
      };
      if (open === 'authenticator')
        setSetup(await authenticatorReplacement('start', body));
      else setCodes(await regenerateStaffRecovery(body));
      setOpen('');
    } catch {
      form.reset();
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  async function confirm(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = new FormData(form).get('code');
    form.reset();
    setBusy(true);
    setError(false);
    try {
      const result = await authenticatorReplacement('confirm', { code });
      setSetup(undefined);
      setReplacementDone(true);
      setCodes(result.recoveryCodes);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <SecuritySection
      icon={ShieldCheck}
      title={t('staffAuth.security')}
      description={t('staffAuth.securityHelp')}
    >
      {!open && !codes && !setup && (
        <div className="security-actions">
          <Button onClick={() => setOpen('codes')}>
            {t('staffAuth.replaceCodes')}
          </Button>
          <Button onClick={() => setOpen('authenticator')}>
            {t('recoveryLive.replaceAuthenticator')}
          </Button>
        </div>
      )}
      {setup && (
        <form className="mh-stack" onSubmit={confirm}>
          <p>{t('staffAuth.scan')}</p>
          <img
            src={setup.qrImage}
            width="210"
            height="210"
            alt={t('staffAuth.qr')}
          />
          <p className="break-all font-mono">{setup.secret}</p>
          <label className="mh-field">
            {t('staffAuth.code')}
            <input
              name="code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              autoComplete="one-time-code"
              required
            />
          </label>
          <Button type="submit" disabled={busy}>
            {t('staffAuth.verifyAction')}
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              setSetup(undefined);
              setError(false);
            }}
          >
            {t('staffAuth.cancel')}
          </Button>
        </form>
      )}
      {open && (
        <form className="mh-stack" onSubmit={submit}>
          <label className="mh-field">
            {t('staffAuth.password')}
            <input
              className="mh-control"
              name="password"
              autoComplete="current-password"
              type="password"
              required
            />
          </label>
          <label className="mh-field">
            {t('staffAuth.code')}
            <input
              className="mh-control"
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              required
            />
          </label>
          <label className="mh-choice">
            <input type="checkbox" required />
            {t(
              open === 'authenticator'
                ? 'recoveryLive.confirmAuthenticator'
                : 'staffAuth.replaceConfirmation',
            )}
          </label>
          <Button type="submit" disabled={busy}>
            {t(
              open === 'authenticator'
                ? 'recoveryLive.replaceAuthenticator'
                : 'staffAuth.replaceCodes',
            )}
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              setOpen('');
              setError(false);
            }}
          >
            {t('staffAuth.cancel')}
          </Button>
        </form>
      )}
      {codes && (
        <>
          <p>{t('staffAuth.recoveryHelp')}</p>
          <ul className="font-mono">
            {codes.map((code) => (
              <li className="break-all" key={code}>
                {code}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                void navigator.clipboard
                  .writeText(codes.join('\n'))
                  .catch(() => setError(true))
              }
            >
              {t('staffAuth.copy')}
            </Button>
            <Button
              onClick={() => {
                setCodes(undefined);
                if (replacementDone) endRevokedSession();
                setError(false);
              }}
            >
              {t('staffAuth.ack')}
            </Button>
          </div>
        </>
      )}
      {error && <p role="alert">{t('staffAuth.error')}</p>}
    </SecuritySection>
  );
}
