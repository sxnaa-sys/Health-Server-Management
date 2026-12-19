import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { FormMessage, PasswordInput } from '../../components/forms/Fields.jsx';
import { Alert } from '../../components/feedback/Feedback.jsx';
import { useSession } from './SessionProvider.jsx';
import {
  patientDestination,
  staffDestination,
} from '../../routes/SessionRoutes.jsx';
import { useAuthPreview } from './AuthLayout.jsx';
import {
  AccountSecurityForm,
  LoginIdentifierInput,
  useFieldFeedback,
} from './FormSupport.jsx';
import {
  credentialSchemas,
  fieldErrors,
  parseIdentifier,
} from './validation.js';

export function CredentialPage({ mode }) {
  const { t } = useTranslation();
  const { demo, setVerification, resetUntil, setResetUntil } = useAuthPreview();
  const [search] = useSearchParams();
  const { state } = useLocation();
  const session = useSession();
  const [retryAt, setRetryAt] = useState(0);
  const navigate = useNavigate();
  const [values, setValues] = useState({
    identifier: '',
    password: '',
    confirmation: '',
  });
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const feedback = useFieldFeedback(
    fieldErrors(credentialSchemas[mode], values),
  );
  const reset = mode === 'reset';
  const login = mode === 'login';
  const previewLogin =
    import.meta.env.DEV &&
    (search.get('preview') === '1' || state?.simulateFailure === true);
  const actualLogin = login && !previewLogin;
  const active = actualLogin
    ? !['LOGOUT_UNCONFIRMED', 'SIGNING_OUT'].includes(session.status) &&
      Date.now() >= retryAt
    : Boolean(demo && (!reset || resetUntil > now) && outcome !== 'completed');
  useEffect(() => {
    if (!retryAt) return;
    const timer = setTimeout(
      () => setRetryAt(0),
      Math.max(0, retryAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [retryAt]);

  useEffect(() => {
    if (!reset || !resetUntil) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.max(0, resetUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [reset, resetUntil]);

  function change(key, value) {
    setValues((current) => ({ ...current, [key]: value }));
    setOutcome('');
  }
  async function submit(event) {
    event.preventDefault();
    if (!active || pending || !feedback.validate()) return;
    setOutcome('');
    setPending(true);
    try {
      if (import.meta.env.DEV && state?.simulateFailure === true)
        throw new Error('Preview failure');
      if (actualLogin) {
        const result = await session.login({
          identifier: values.identifier,
          password: values.password,
        });
        if (result)
          navigate(
            result.authenticationState === 'AUTHENTICATED'
              ? result.user.role === 'PATIENT'
                ? patientDestination(state?.requested)
                : staffDestination(result.user.role)
              : '/staff/setup',
            { replace: true },
          );
        setValues((current) => ({ ...current, password: '' }));
      } else if (login) {
        setOutcome(await demo.signIn());
        setValues((current) => ({ ...current, password: '' }));
      } else if (reset) {
        if (resetUntil <= Date.now()) {
          setOutcome('challenge');
          return;
        }
        setOutcome(await demo.resetPassword());
        setResetUntil(0);
        setValues({ identifier: '', password: '', confirmation: '' });
      } else {
        const contact = parseIdentifier(values.identifier);
        const challenge = await demo.requestRecovery(contact);
        setVerification({
          purpose: 'recovery',
          challenge,
          resetFailure: import.meta.env.DEV && state?.resetFailure === true,
        });
        navigate('/verify-account');
      }
    } catch (error) {
      setOutcome(
        actualLogin ? (error.code ?? 'SERVICE_UNAVAILABLE') : 'network',
      );
      if (actualLogin) {
        setValues((current) => ({ ...current, password: '' }));
        feedback.clear();
        if (error.retryAfter) setRetryAt(Date.now() + error.retryAfter * 1000);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h1>{t(`auth.${mode}`)}</h1>
      {login && state?.passwordReset && (
        <Alert variant="success" description={t('recoveryLive.completed')} />
      )}
      <p className="text-muted">{t(`auth.${mode}Help`)}</p>
      {reset && demo && resetUntil <= now && outcome !== 'completed' && (
        <Alert variant="warning" description={t('auth.challenge')} />
      )}
      {actualLogin && session.status === 'SESSION_EXPIRED' && (
        <Alert announce description={t('session.expired')} />
      )}
      {actualLogin && session.status === 'LOGOUT_UNCONFIRMED' && (
        <Alert
          announce
          variant="error"
          description={t('session.logoutUnconfirmed')}
        />
      )}
      {actualLogin && session.status === 'LOGOUT_UNCONFIRMED' && (
        <Button
          onClick={() => void session.logout().catch(() => {})}
          disabled={session.busy}
        >
          {t('session.signOut')}
        </Button>
      )}
      {outcome && !actualLogin && (
        <Alert
          announce
          variant={outcome === 'completed' ? 'success' : 'error'}
          description={t(`auth.${outcome}`)}
        />
      )}
      {outcome !== 'completed' && (
        <form noValidate onSubmit={submit}>
          <fieldset className="auth-fields" disabled={!active || pending}>
            {reset ? (
              <AccountSecurityForm {...{ values, change, feedback }} />
            ) : (
              <>
                <LoginIdentifierInput
                  allowUsername={actualLogin}
                  {...feedback.attrs('identifier')}
                  value={values.identifier}
                  onChange={(event) => change('identifier', event.target.value)}
                />
                {login && (
                  <PasswordInput
                    {...feedback.attrs('password')}
                    label={t('auth.password')}
                    required
                    value={values.password}
                    onChange={(event) => change('password', event.target.value)}
                  />
                )}
              </>
            )}
            <Button type="submit" variant="primary" fullWidth loading={pending}>
              {t(login ? 'auth.login' : reset ? 'auth.reset' : 'auth.next')}
            </Button>
            {actualLogin && outcome && (
              <FormMessage role="alert">
                {t(`session.errors.${outcome}`, {
                  defaultValue: t('session.errors.SERVICE_UNAVAILABLE'),
                })}
              </FormMessage>
            )}
          </fieldset>
        </form>
      )}
      <nav className="mh-inline" aria-label={t('auth.links')}>
        {login ? (
          <>
            <Link className="preview-link" to="/forgot-password">
              {t('auth.recovery')}
            </Link>
            <Link className="preview-link" to="/register">
              {t('auth.register')}
            </Link>
          </>
        ) : (
          <Link className="preview-link" to="/login">
            {t('auth.backLogin')}
          </Link>
        )}
      </nav>
    </>
  );
}
