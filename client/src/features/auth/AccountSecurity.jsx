import { Card } from '../../components/Card.jsx';
import { KeyRound } from 'lucide-react';
import { SecuritySection } from './SecuritySection.jsx';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { PasswordInput } from '../../components/forms/Fields.jsx';
import { securityRead, securityWrite } from './login-api.js';
import { useSession } from './SessionProvider.jsx';
import { passwordChangeSchema } from './validation.js';
import { NewPasswordRequirements } from './FormSupport.jsx';

const ContactSecurity = import.meta.env.DEV
  ? lazy(() =>
      import('./ContactSecurity.jsx').then(({ ContactSecurity }) => ({
        default: ContactSecurity,
      })),
    )
  : null;

export function AccountSecurity({ children }) {
  const { user } = useSession();
  const { t } = useTranslation();
  return (
    <Card as="div" className="security-settings">
      <PasswordAndSessions />
      {children}
      {import.meta.env.DEV && user.role === 'PATIENT' && (
        <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
          <ContactSecurity />
        </Suspense>
      )}
    </Card>
  );
}

function PasswordAndSessions() {
  const { t, i18n } = useTranslation();
  const { user, endRevokedSession } = useSession();
  const [action, setAction] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [records, setRecords] = useState();
  const [sessions, setSessions] = useState();
  const [selected, setSelected] = useState();
  const date = new Intl.DateTimeFormat(
    i18n.language === 'fil' ? 'fil-PH' : 'en-PH',
    {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Manila',
    },
  );
  async function run(work) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(
        failure.status === 429
          ? 'recoveryLive.rate'
          : 'recoveryLive.securityError',
      );
    } finally {
      setBusy(false);
    }
  }
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    form.reset();
    const password = data.get('newPassword');
    if (
      action === 'password' &&
      !passwordChangeSchema(user.role).safeParse({
        password,
        confirmation: data.get('confirmation'),
      }).success
    ) {
      setError('recoveryLive.password');
      return;
    }
    void run(async () => {
      await securityWrite('/' + action, {
        currentPassword: data.get('currentPassword'),
        confirmed: true,
        ...(action === 'password' && { newPassword: password }),
        ...(user.role !== 'PATIENT' &&
          !user.localPasswordOnly && { code: data.get('totp') }),
      });
      endRevokedSession();
    });
  }
  return (
    <SecuritySection
      icon={KeyRound}
      title={t('recoveryLive.passwordSessions')}
      description={t('recoveryLive.passwordSessionsHelp')}
    >
      <div className="security-actions">
        <Button disabled={busy} onClick={() => setAction('password')}>
          {t('recoveryLive.changePassword')}
        </Button>
        <Button disabled={busy} onClick={() => setAction('sign-out-all')}>
          {t('recoveryLive.signOutAll')}
        </Button>
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => setSessions(await securityRead('/sessions')))
          }
        >
          {t('recoveryLive.sessions')}
        </Button>
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => setRecords(await securityRead('/activity')))
          }
        >
          {t('recoveryLive.activity')}
        </Button>
      </div>
      {action && (
        <form
          key={action}
          className="mh-stack border-t border-border pt-4"
          onSubmit={submit}
        >
          <h3 className="font-bold">
            {t(
              action === 'password'
                ? 'recoveryLive.changePassword'
                : 'recoveryLive.signOutAll',
            )}
          </h3>
          <PasswordInput
            name="currentPassword"
            autoComplete="current-password"
            label={t('recoveryLive.currentPassword')}
            required
          />
          {action === 'password' && (
            <>
              <PasswordInput
                name="newPassword"
                autoComplete="new-password"
                label={t('auth.newPassword')}
                required
              />
              <PasswordInput
                name="confirmation"
                autoComplete="new-password"
                label={t('auth.confirmPassword')}
                required
              />
              <NewPasswordRequirements role={user.role} />
            </>
          )}
          {user.role !== 'PATIENT' && !user.localPasswordOnly && (
            <label className="mh-field">
              {t('staffAuth.code')}
              <input
                className="mh-control"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                name="totp"
                autoComplete="one-time-code"
                required
              />
            </label>
          )}
          <label className="mh-choice">
            <input required type="checkbox" />
            {t('recoveryLive.confirmAll')}
          </label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} type="submit">
              {t('staffAuth.save')}
            </Button>
            <Button disabled={busy} onClick={() => setAction('')}>
              {t('staffAuth.cancel')}
            </Button>
          </div>
        </form>
      )}
      {sessions && (
        <section className="space-y-2">
          <h3 className="font-bold">{t('recoveryLive.sessions')}</h3>
          {sessions.length === 0 && <p>{t('recoveryLive.none')}</p>}
          <ul className="grid gap-3">
            {sessions.map((item) => (
              <li key={item.reference}>
                <p>
                  {t(
                    item.current
                      ? 'recoveryLive.current'
                      : 'recoveryLive.other',
                  )}
                </p>
                <p>
                  {t('recoveryLive.created', {
                    date: date.format(item.createdAt),
                  })}
                </p>
                <p>
                  {t('recoveryLive.lastActive', {
                    date: date.format(item.lastActivityAt),
                  })}
                </p>
                <p>
                  {t('recoveryLive.expiresAt', {
                    date: date.format(item.expiresAt),
                  })}
                </p>
                {selected === item.reference ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const result = await securityWrite(
                            '/sessions/revoke',
                            { reference: selected, confirmed: true },
                          );
                          setSelected(undefined);
                          if (result.current) endRevokedSession();
                          else setSessions(await securityRead('/sessions'));
                        })
                      }
                    >
                      {t('recoveryLive.confirmRevoke')}
                    </Button>
                    <Button onClick={() => setSelected(undefined)}>
                      {t('staffAuth.cancel')}
                    </Button>
                  </div>
                ) : (
                  <Button
                    disabled={busy}
                    onClick={() => setSelected(item.reference)}
                  >
                    {t('staffAuth.revoke')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {records && (
        <section className="space-y-2">
          <h3 className="font-bold">{t('recoveryLive.activity')}</h3>
          {records.length === 0 && <p>{t('recoveryLive.none')}</p>}
          <ul>
            {records.map((item, index) => (
              <li key={item.occurredAt + item.eventType + index}>
                {t('recoveryLive.events.' + item.eventType)} ·{' '}
                {date.format(new Date(item.occurredAt))}
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && <p role="alert">{t(error)}</p>}
    </SecuritySection>
  );
}
