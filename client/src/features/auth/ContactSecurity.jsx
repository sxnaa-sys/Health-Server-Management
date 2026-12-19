import { Contact } from 'lucide-react';
import { SecuritySection } from './SecuritySection.jsx';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { PasswordInput } from '../../components/forms/Fields.jsx';
import { OtpInput } from './Verification.jsx';
import { securityRead, securityWrite } from './login-api.js';
import { useSession } from './SessionProvider.jsx';

export function ContactSecurity() {
  const { t } = useTranslation();
  const { hash } = useLocation();
  const { endRevokedSession } = useSession();
  const [token] = useState(() =>
    new URLSearchParams(hash.slice(1)).get('token'),
  );
  const [code, setCode] = useState('');
  const [pending, setPending] = useState();
  const [delivery, setDelivery] = useState();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (token)
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname,
      );
  }, [token]);

  async function run(work) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      await work();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SecuritySection
      icon={Contact}
      title={t('recoveryLive.contactTitle')}
      description={t('recoveryLive.simulationHelp')}
    >
      {!open && !pending && !token && (
        <Button onClick={() => setOpen(true)}>
          {t('recoveryLive.changeContact')}
        </Button>
      )}
      {open && (
        <form
          className="grid max-w-md gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const formData = new FormData(form);
            form.reset();
            void run(async () => {
              setPending(
                await securityWrite('/contact/request', {
                  contact: formData.get('contact'),
                  currentPassword: formData.get('currentPassword'),
                }),
              );
              setOpen(false);
            });
          }}
        >
          <label className="grid gap-1">
            {t('recoveryLive.newContact')}
            <input name="contact" required className="rounded-md border p-2" />
          </label>
          <PasswordInput
            name="currentPassword"
            label={t('recoveryLive.currentPassword')}
            required
          />
          <Button type="submit" disabled={busy}>
            {t('recoveryLive.send')}
          </Button>
        </form>
      )}
      {pending && (
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () =>
              setDelivery(await securityRead('/contact/simulation')),
            )
          }
        >
          {t('recoveryLive.viewSimulation')}
        </Button>
      )}
      {delivery?.code && (
        <p>{t('recoveryLive.simulatedCode', { code: delivery.code })}</p>
      )}
      {delivery?.href && (
        <a className="underline" href={delivery.href}>
          {t('recoveryLive.openLink')}
        </a>
      )}
      {(token || pending?.method === 'sms') && (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await securityWrite('/contact/confirm', { code: token || code });
              endRevokedSession();
            });
          }}
        >
          {!token && <OtpInput value={code} onChange={setCode} />}
          <Button type="submit" disabled={busy}>
            {t('staffAuth.verifyAction')}
          </Button>
        </form>
      )}
      {error && <p role="alert">{t('recoveryLive.securityError')}</p>}
    </SecuritySection>
  );
}
