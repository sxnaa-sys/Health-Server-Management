import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { PasswordInput } from '../../components/forms/Fields.jsx';
import {
  LoginIdentifierInput,
  NewPasswordRequirements,
} from './FormSupport.jsx';
import { OtpInput } from './Verification.jsx';
import { recoveryRead, recoveryWrite } from './login-api.js';
import { credentialSchemas, parseIdentifier } from './validation.js';

export function Recovery({ reset }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [token, setToken] = useState(() =>
    new URLSearchParams(hash.slice(1)).get('token'),
  );
  const [delivery, setDelivery] = useState();
  const [context, setContext] = useState(null);
  const [revision, reload] = useState(0);
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [now, setNow] = useState(Date.now);
  const [retryAt, setRetryAt] = useState(0);
  useEffect(() => {
    if (token)
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname,
      );
  }, [token]);
  useEffect(() => {
    let active = true;
    recoveryRead().then(
      (view) => {
        if (active) setContext(view);
      },
      (failure) => {
        if (active)
          setContext({ unavailable: true, disabled: failure.status === 404 });
      },
    );
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const verified =
    context?.verified &&
    (!context.verifiedUntil || context.verifiedUntil > now);
  const remaining = Math.max(
    0,
    Math.ceil((Math.max(retryAt, context?.nextAt ?? 0) - now) / 1000),
  );

  async function action(event, operation) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await operation();
    } catch (error) {
      if (error.retryAfter) setRetryAt(Date.now() + error.retryAfter * 1000);
      setMessage(
        error.status === 429
          ? 'recoveryLive.rate'
          : error.status === 401
            ? 'recoveryLive.invalid'
            : 'recoveryLive.unavailable',
      );
    } finally {
      setBusy(false);
    }
  }
  const request = (event) =>
    action(event, async () => {
      const value = parseIdentifier(identifier);
      if (!value) {
        setMessage('recoveryLive.invalidIdentifier');
        return;
      }
      await recoveryWrite('/request', { identifier });
      setContext(await recoveryRead());
      setCode('');
      setDelivery(undefined);
    });
  const verify = (event) =>
    action(event, async () => {
      await recoveryWrite('/check', { code });
      setCode('');
      navigate('/reset-password', { replace: true });
    });
  const change = (event) =>
    action(event, async () => {
      if (
        !credentialSchemas.reset.safeParse({ password, confirmation }).success
      ) {
        setMessage('recoveryLive.password');
        return;
      }
      await recoveryWrite('/reset', { password });
      setPassword('');
      setConfirmation('');
      navigate('/login', { replace: true, state: { passwordReset: true } });
    });

  return (
    <section className="space-y-4">
      <h1>{t(reset ? 'auth.reset' : 'auth.recovery')}</h1>
      {!context?.unavailable && (
        <p>{t(reset ? 'auth.resetHelp' : 'recoveryLive.requestHelp')}</p>
      )}
      {reset && token && context && !context.unavailable && !verified && (
        <form
          onSubmit={(event) =>
            void action(event, async () => {
              await recoveryWrite('/email-check', { token });
              setToken(null);
              setContext(await recoveryRead());
            })
          }
        >
          <Button type="submit" disabled={busy}>
            {t('recoveryLive.confirmEmail')}
          </Button>
        </form>
      )}
      {!context && <p role="status">{t('ui.loading')}</p>}
      {context?.unavailable && (
        <div role="alert" className="mh-stack">
          <p>
            {t(
              context.disabled
                ? 'recoveryLive.disabled'
                : 'recoveryLive.unavailable',
            )}
          </p>
          {!context.disabled && (
            <Button
              onClick={() => {
                setContext(null);
                reload((v) => v + 1);
              }}
            >
              {t('enrollment.retry')}
            </Button>
          )}
        </div>
      )}
      {reset ? (
        <>
          {context && !context.unavailable && !verified && !token && (
            <div className="mh-stack">
              <p role="alert">{t('auth.challenge')}</p>
              <Link className="preview-link" to="/forgot-password">
                {t('auth.recovery')}
              </Link>
            </div>
          )}
          {verified && (
            <form className="grid gap-3" onSubmit={change}>
              <PasswordInput
                id="recovery-password"
                label={t('auth.newPassword')}
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <PasswordInput
                id="recovery-confirmation"
                label={t('auth.confirmPassword')}
                autoComplete="new-password"
                required
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
              <NewPasswordRequirements value={password} />
              <Button
                type="submit"
                disabled={!verified || busy || retryAt > now}
              >
                {t('auth.reset')}
              </Button>
            </form>
          )}
        </>
      ) : (
        context &&
        !context.unavailable &&
        (verified ? (
          <Link to="/reset-password">{t('auth.reset')}</Link>
        ) : (
          <>
            {context.active && <p role="status">{t('recoveryLive.generic')}</p>}
            {import.meta.env.DEV && context.active && (
              <div className="space-y-2">
                <Button
                  disabled={busy}
                  onClick={(event) =>
                    void action(event, async () =>
                      setDelivery(await recoveryRead('/simulation')),
                    )
                  }
                >
                  {t('recoveryLive.viewSimulation')}
                </Button>
                {delivery?.code && (
                  <p>
                    {t('recoveryLive.simulatedCode', { code: delivery.code })}
                  </p>
                )}
                {delivery?.href && (
                  <a className="underline" href={delivery.href}>
                    {t('recoveryLive.openLink')}
                  </a>
                )}
              </div>
            )}
            {context.active && context.expiresAt > now && (
              <form className="grid gap-3" onSubmit={verify}>
                <OtpInput id="recovery-code" value={code} onChange={setCode} />
                <Button
                  type="submit"
                  disabled={busy || code.length !== 6 || retryAt > now}
                >
                  {t('staffAuth.verifyAction')}
                </Button>
              </form>
            )}
            {context.active && context.expiresAt <= now && (
              <p role="status">{t('recoveryLive.expired')}</p>
            )}
            <form className="grid gap-3" onSubmit={request}>
              <LoginIdentifierInput
                id="auth-identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
              />
              <Button type="submit" disabled={busy || remaining > 0}>
                {t(
                  context.active ? 'recoveryLive.resend' : 'recoveryLive.send',
                )}
              </Button>
              {remaining > 0 && (
                <p>{t('recoveryLive.wait', { seconds: remaining })}</p>
              )}
            </form>
          </>
        ))
      )}
      {message && <p role="alert">{t(message)}</p>}
      <Link className="underline" to="/login">
        {t('staffAuth.back')}
      </Link>
    </section>
  );
}
