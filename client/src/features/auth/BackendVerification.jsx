import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { Alert } from '../../components/feedback/Feedback.jsx';
import { useAuthPreview } from './AuthLayout.jsx';
import { OtpInput } from './Verification.jsx';
import { RegistrationStepper } from './Registration.jsx';

export function BackendVerification() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { backend, refreshRegistration, changeRegistration } = useAuthPreview();
  const [value, setValue] = useState('');
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const heading = useRef(null);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const challengeId = backend?.challengeId;
  useEffect(() => {
    setValue('');
  }, [challengeId]);
  useEffect(() => {
    if (backend?.status === 'ACTIVE') heading.current?.focus();
  }, [backend?.status]);
  const serverNow = now + (backend?.clockOffset ?? 0);
  const expiresAt = Date.parse(backend?.expiresAt);
  const resendAt = Date.parse(backend?.resendAvailableAt);
  const seconds = Math.max(0, Math.ceil((expiresAt - serverNow) / 1000)) || 0;
  const cooldown = Math.max(0, Math.ceil((resendAt - serverNow) / 1000)) || 0;
  const canCheck =
    backend?.challengeStatus === 'PENDING' &&
    seconds > 0 &&
    backend?.attemptsRemaining > 0;

  async function run(operation, body) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      const data = await changeRegistration(operation, body);
      if (data.status === 'ACTIVE') setValue('');
      if (operation === '/registration/restart') navigate('/register');
      return data;
    } catch (failure) {
      setError(failure.message);
      await refreshRegistration().catch(() => {});
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  if (!backend)
    return (
      <>
        <h1>{t('auth.verification')}</h1>
        <p role="status">{t('ui.loading')}</p>
      </>
    );
  if (backend.status === 'ACTIVE')
    return (
      <>
        <h1 ref={heading} tabIndex={-1}>
          {t('enrollment.completed')}
        </h1>
        <Alert
          announce
          variant="success"
          description={t(
            import.meta.env.DEV && backend.simulated
              ? 'authDevelopment.registrationSimulated'
              : 'enrollment.verified',
          )}
        />
        {backend.guardian && <p>{t('enrollment.guardianPending')}</p>}
        <p>{t('enrollment.loginPending')}</p>
        <Link className="preview-link" to="/login">
          {t('auth.backLogin')}
        </Link>
        <Button
          onClick={() => run('/registration/restart', {})}
          disabled={busy}
        >
          {t('enrollment.startAnother')}
        </Button>
        {error && (
          <Alert
            announce
            variant="error"
            description={t(`enrollment.errors.${error}`, {
              defaultValue: t('enrollment.errors.SERVICE_UNAVAILABLE'),
            })}
          />
        )}
      </>
    );
  if (backend.status === 'UNAVAILABLE')
    return (
      <>
        <h1>{t('auth.verification')}</h1>
        <p role="alert">{t('enrollment.errors.SERVICE_UNAVAILABLE')}</p>
        <Button onClick={() => void refreshRegistration().catch(() => {})}>
          {t('enrollment.retry')}
        </Button>
        <Link className="preview-link" to="/register">
          {t('auth.register')}
        </Link>
      </>
    );
  if (backend.status !== 'PENDING')
    return (
      <>
        <h1>{t('auth.verification')}</h1>
        <p>{t('auth.noCode')}</p>
        <Link to="/register" className="preview-link">
          {t('auth.register')}
        </Link>
      </>
    );
  return (
    <>
      <h1>{t('auth.verification')}</h1>
      <RegistrationStepper step={4} />
      <p>{t('auth.smsDestination', { contact: backend.maskedMobile })}</p>
      <p>{t('enrollment.instructions')}</p>
      {import.meta.env.DEV &&
        backend.simulated &&
        canCheck &&
        backend.simulationPanel && (
          <backend.simulationPanel
            challengeId={challengeId}
            token={backend.csrfToken}
          />
        )}
      <p>
        {canCheck
          ? t('enrollment.expiresIn', { seconds })
          : t('enrollment.requestAgain')}
      </p>
      {error && (
        <Alert
          announce
          variant="error"
          description={t(`enrollment.errors.${error}`, {
            defaultValue: t('enrollment.errors.SERVICE_UNAVAILABLE'),
          })}
        />
      )}
      <form
        className="mh-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (canCheck && /^[0-9]{6}$/.test(value))
            void run('/verification/check', { challengeId, code: value });
        }}
      >
        <OtpInput
          value={value}
          onChange={(next) => {
            setValue(next);
            setError('');
          }}
          disabled={!canCheck || busy}
        />
        <div className="mh-inline">
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={!canCheck || value.length !== 6}
          >
            {t('auth.verify')}
          </Button>
          <Button
            onClick={() => run('/verification/resend', {})}
            disabled={busy || cooldown > 0}
          >
            {cooldown
              ? t('auth.resendIn', { seconds: cooldown })
              : t('auth.resend')}
          </Button>
        </div>
      </form>
      <Button
        disabled={busy}
        onClick={() => {
          if (window.confirm(t('enrollment.restartConfirm')))
            void run('/registration/restart', {});
        }}
      >
        {t('enrollment.restart')}
      </Button>
    </>
  );
}
