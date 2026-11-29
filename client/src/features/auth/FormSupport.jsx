import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PasswordInput,
  PasswordRequirements,
  TextInput,
} from '../../components/forms/Fields.jsx';
import { passwordLength, passwordPolicy } from './validation.js';

export function useFieldFeedback(errors) {
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const { t } = useTranslation();

  function errorFor(key) {
    return errors[key] && (submitted || touched[key])
      ? t(`auth.error.${errors[key]}`, passwordPolicy)
      : undefined;
  }
  function attrs(key) {
    return {
      id: `auth-${key}`,
      error: errorFor(key),
      onBlur: () => setTouched((current) => ({ ...current, [key]: true })),
    };
  }
  function validate() {
    setSubmitted(true);
    const first = Object.keys(errors)[0];
    if (first) document.getElementById(`auth-${first}`)?.focus();
    return !first;
  }
  function clear() {
    setTouched({});
    setSubmitted(false);
  }
  return { attrs, validate, clear };
}

export function LoginIdentifierInput({ allowUsername = false, ...props }) {
  const { t } = useTranslation();
  return (
    <TextInput
      {...props}
      label={t(allowUsername ? 'auth.loginIdentifier' : 'auth.identifier')}
      helper={t(
        allowUsername ? 'auth.loginIdentifierHelp' : 'auth.identifierHelp',
      )}
      autoComplete="username"
      autoCapitalize="none"
      required
    />
  );
}

export function AccountSecurityForm({ values, change, feedback }) {
  const { t } = useTranslation();
  return (
    <>
      <PasswordInput
        {...feedback.attrs('password')}
        label={t('auth.newPassword')}
        required
        autoComplete="new-password"
        value={values.password}
        onChange={(event) => change('password', event.target.value)}
      />
      <PasswordRequirements
        requirements={[
          {
            id: 'length',
            label: t('auth.passwordRule', passwordPolicy),
            met: values.password
              ? passwordLength(values.password) >= passwordPolicy.min &&
                passwordLength(values.password) <= passwordPolicy.max
              : undefined,
          },
          { id: 'phrase', label: t('auth.passphrase') },
        ]}
      />
      <PasswordInput
        {...feedback.attrs('confirmation')}
        label={t('auth.confirmPassword')}
        required
        autoComplete="new-password"
        value={values.confirmation}
        onChange={(event) => change('confirmation', event.target.value)}
      />
    </>
  );
}
