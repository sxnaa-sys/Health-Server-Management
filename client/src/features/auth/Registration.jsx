import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { RadioGroup } from '../../components/forms/Selection.jsx';
import { normalizePhilippineMobile } from '../../utils/phone.js';
import { useAuthPreview } from './AuthLayout.jsx';
import { AccountSecurityForm, useFieldFeedback } from './FormSupport.jsx';
import {
  ContactInformationForm,
  PersonalInformationForm,
  RegistrationReview,
} from './RegistrationFields.jsx';
import { registrationPayload } from './registration-api.js';
import { Alert } from '../../components/feedback/Feedback.jsx';
import { registrationErrors, updateAddress } from './validation.js';

const steps = ['personal', 'contact', 'security', 'review', 'verification'];
function initialValues() {
  return {
    ...Object.fromEntries(
      ['patient', 'guardian'].flatMap((prefix) =>
        ['first', 'middle', 'last', 'suffix', 'birth'].map((key) => [
          prefix + key,
          '',
        ]),
      ),
    ),
    ...Object.fromEntries(
      ['home', 'child'].flatMap((prefix) =>
        ['province', 'municipality', 'barangay', 'detail'].map((key) => [
          prefix + key,
          '',
        ]),
      ),
    ),
    relationship: '',
    phone: '',
    email: '',
    password: '',
    confirmation: '',
    shared: true,
    privacy: false,
    terms: false,
    authority: false,
  };
}
export function RegistrationStepper({ step }) {
  const { t } = useTranslation();
  const text = t('auth.stepOf', { current: step + 1, total: steps.length });
  return (
    <div className="auth-step">
      <p aria-live="polite">
        <strong>{text}</strong> · {t(`auth.${steps[step]}`)}
      </p>
      <progress aria-label={text} value={step + 1} max={steps.length} />
    </div>
  );
}
export function Registration() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    demo,
    setVerification,
    leaveGuard,
    preview,
    backend,
    changeRegistration,
    refreshRegistration,
  } = useAuthPreview();
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');
  const running = useRef(false);
  const submission = useRef(null);
  const [path, setPath] = useState('');
  const [step, setStep] = useState(-1);
  const [values, setValues] = useState(initialValues);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(false);
  const stepHeading = useRef(null);
  const guardian = path === 'guardian';
  const places = (preview ? demo?.places : backend?.catalog) ?? [];
  const enabled = preview
    ? Boolean(demo)
    : Boolean(
        backend?.csrfToken && places.length && backend.status === 'EMPTY',
      );
  const errors =
    step >= 0 ? registrationErrors(step, values, guardian, places) : {};
  const feedback = useFieldFeedback(errors);

  useEffect(() => {
    if (!dirty) return;
    function warn(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    leaveGuard.current = () => window.confirm(t('auth.discard'));
    window.addEventListener('beforeunload', warn);
    return () => {
      leaveGuard.current = null;
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, leaveGuard, t]);

  useLayoutEffect(() => {
    if (step >= 0) stepHeading.current?.focus();
  }, [step]);

  function go(next) {
    feedback.clear();
    setStep(next);
  }
  function change(key, value) {
    setDirty(true);
    setValues((current) => {
      const next = { ...current, [key]: value };
      if (key === 'shared' && value)
        for (const part of ['province', 'municipality', 'barangay', 'detail'])
          next['child' + part] = '';
      return next;
    });
  }
  function changeAddress(prefix, key, value) {
    setDirty(true);
    setValues((current) => updateAddress(current, prefix, key, value));
  }
  function chooseAgain() {
    if (dirty && !window.confirm(t('auth.discard'))) return;
    setDirty(false);
    setValues(initialValues());
    setEditing(false);
    go(-1);
  }
  async function next(event) {
    event.preventDefault();
    if (!enabled || running.current) return;
    if (step === -1) {
      if (path) go(0);
      return;
    }
    if (!feedback.validate()) return;
    if (editing) {
      setEditing(false);
      go(3);
      return;
    }
    if (step < 3) {
      go(step + 1);
      return;
    }
    const invalid = [0, 1, 2].find(
      (index) =>
        Object.keys(registrationErrors(index, values, guardian, places)).length,
    );
    if (invalid !== undefined) {
      go(invalid);
      return;
    }
    if (!preview) {
      running.current = true;
      setBusy(true);
      setServerError('');
      submission.current ??= crypto.randomUUID();
      try {
        await changeRegistration(
          '/register',
          registrationPayload(values, guardian, submission.current),
        );
        setValues(initialValues());
        setDirty(false);
        navigate('/verify-account');
      } catch (error) {
        const resumed = await refreshRegistration().catch(() => null);
        if (resumed?.status === 'PENDING') {
          setValues(initialValues());
          setDirty(false);
          navigate('/verify-account');
        } else setServerError(error.message);
      } finally {
        running.current = false;
        setBusy(false);
      }
      return;
    }
    setVerification({
      purpose: 'registration',
      challenge: demo.createChallenge({
        channel: 'sms',
        value: normalizePhilippineMobile(values.phone),
      }),
    });
    setValues(initialValues());
    setDirty(false);
    navigate('/verify-account');
  }

  return (
    <>
      <h1>{t('auth.register')}</h1>
      <p className="text-muted">{t('auth.registerHelp')}</p>
      {step >= 0 && (
        <>
          <RegistrationStepper step={step} />
          <h2 className="text-card font-bold" ref={stepHeading} tabIndex={-1}>
            {t(`auth.${steps[step]}`)}
          </h2>
        </>
      )}
      {!preview &&
        backend &&
        ['PENDING', 'ACTIVE'].includes(backend.status) && (
          <Button variant="primary" onClick={() => navigate('/verify-account')}>
            {t('enrollment.resume')}
          </Button>
        )}
      {!preview && backend?.status === 'UNAVAILABLE' && (
        <Button onClick={() => void refreshRegistration().catch(() => {})}>
          {t('enrollment.retry')}
        </Button>
      )}
      {serverError && (
        <Alert
          variant="error"
          announce
          description={t(`enrollment.errors.${serverError}`, {
            defaultValue: t('enrollment.errors.SERVICE_UNAVAILABLE'),
          })}
        />
      )}
      <form noValidate onSubmit={next}>
        <fieldset disabled={!enabled || busy} className="auth-fields">
          {step === -1 && (
            <RadioGroup
              label={t('auth.path')}
              required
              value={path}
              onChange={setPath}
              options={[
                { value: 'self', label: t('auth.selfPath') },
                { value: 'guardian', label: t('auth.guardianPath') },
              ]}
            />
          )}
          {step === 0 && (
            <PersonalInformationForm
              {...{ guardian, values, change, feedback }}
            />
          )}
          {step === 1 && (
            <ContactInformationForm
              {...{ guardian, values, change, feedback, changeAddress, places }}
            />
          )}
          {step === 2 && (
            <AccountSecurityForm {...{ values, change, feedback }} />
          )}
          {step === 3 && (
            <RegistrationReview
              {...{ values, guardian, places, change, feedback }}
              edit={(index) => {
                setEditing(true);
                go(index);
              }}
            />
          )}
          <div className="mh-inline">
            {step >= 0 && (
              <Button
                onClick={() => {
                  if (editing) {
                    setEditing(false);
                    go(3);
                  } else if (step === 0) chooseAgain();
                  else go(step - 1);
                }}
              >
                {t('auth.back')}
              </Button>
            )}
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              disabled={step === -1 && !path}
            >
              {t(
                step === 3
                  ? 'auth.requestCode'
                  : editing
                    ? 'auth.saveReview'
                    : 'auth.next',
              )}
            </Button>
          </div>
        </fieldset>
      </form>
    </>
  );
}
