import { BackendVerification } from './BackendVerification.jsx';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { TextInput } from '../../components/forms/Fields.jsx';
import { Alert } from '../../components/feedback/Feedback.jsx';
import { useAuthPreview } from './AuthLayout.jsx';
import { RegistrationStepper } from './Registration.jsx';
import { maskContact } from './validation.js';

export function OtpInput({ onChange, ...props }) {
  const { t } = useTranslation();
  return (
    <div className="auth-otp">
      <TextInput
        {...props}
        label={t('auth.code')}
        required
        inputMode="numeric"
        maxLength={6}
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        onChange={(event) => {
          if (/^[0-9]{0,6}$/.test(event.target.value))
            onChange(event.target.value);
        }}
      />
    </div>
  );
}

export function Verification() {
  const { verification } = useAuthPreview();
  if (
    import.meta.env.DEV &&
    (verification?.challenge || verification?.completed)
  )
    return <PreviewVerification />;
  return <BackendVerification />;
}

function PreviewVerification() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { demo, verification, setVerification, setResetUntil } =
    useAuthPreview();
  const [value, setValue] = useState('');
  const [outcome, setOutcome] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState(false);
  const challenge = verification?.challenge;
  const recovery = verification?.purpose === 'recovery';
  const done = outcome === 'registered';

  useEffect(() => {
    if (!challenge) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [challenge]);

  const remaining = challenge
    ? Math.max(0, Math.ceil((challenge.resendAt - now) / 1000))
    : 0;
  const expired = Boolean(challenge && now >= challenge.expires);
  async function verify(event) {
    event.preventDefault();
    if (!demo || !challenge || pending || !/^[0-9]{6}$/.test(value)) return;
    setPending(true);
    try {
      const result = await demo.checkChallenge(challenge, value);
      if (result.status !== 'accepted') {
        setOutcome(result.status);
        setVerification({ ...verification, challenge: result.challenge });
        return;
      }
      setValue('');
      setVerification(
        recovery ? null : { purpose: 'registration', completed: true },
      );
      if (recovery) {
        setResetUntil(Date.now() + 300_000);
        navigate('/reset-password', {
          state: {
            simulateFailure: verification.resetFailure,
            recoveryPreview: true,
          },
        });
      } else setOutcome('registered');
    } catch {
      setOutcome('network');
    } finally {
      setPending(false);
    }
  }
  function resend() {
    const next = demo.resendChallenge(challenge);
    if (next === challenge) return;
    setVerification({ ...verification, challenge: next });
    setNow(Date.now());
    setValue('');
    setOutcome('');
  }

  return (
    <>
      <h1>{t(recovery ? 'auth.verifyRecovery' : 'auth.verification')}</h1>
      {!recovery && challenge && <RegistrationStepper step={4} />}
      {done && (
        <Alert variant="success" announce description={t('auth.registered')} />
      )}
      {!done && !challenge && <p className="text-muted">{t('auth.noCode')}</p>}
      {demo && challenge && (
        <>
          {recovery && (
            <p className="text-muted">{t('auth.genericRecovery')}</p>
          )}
          <p>
            {t(
              challenge.contact.channel === 'sms'
                ? 'auth.smsDestination'
                : 'auth.emailDestination',
              { contact: maskContact(challenge.contact) },
            )}
          </p>
          <Alert
            variant="information"
            description={t('authDevelopment.simulatedCode', {
              code: challenge.code,
            })}
          />
          {(expired || outcome) && (
            <Alert
              variant="error"
              announce
              description={t(`auth.${expired ? 'expired' : outcome}`)}
            />
          )}
          <form className="mh-stack" onSubmit={verify}>
            <OtpInput
              value={value}
              onChange={(next) => {
                setValue(next);
                setOutcome('');
              }}
              disabled={expired || challenge.attempts === 0}
            />
            <div className="mh-inline">
              <Button
                variant="primary"
                type="submit"
                loading={pending}
                disabled={
                  expired || value.length !== 6 || challenge.attempts === 0
                }
              >
                {t('auth.verify')}
              </Button>
              <Button onClick={resend} disabled={remaining > 0}>
                {t(remaining ? 'auth.resendIn' : 'auth.resend', {
                  seconds: remaining,
                })}
              </Button>
            </div>
          </form>
        </>
      )}
      <Link className="preview-link" to="/login">
        {t('auth.backLogin')}
      </Link>
    </>
  );
}
