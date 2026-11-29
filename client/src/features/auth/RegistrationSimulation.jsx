import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { registrationRequest } from './registration-api.js';

export default function RegistrationSimulation({ challengeId, token }) {
  const { t } = useTranslation();
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let alive = true;
    setCopied(false);
    registrationRequest('/registration/simulation', {
      token,
      body: { challengeId },
    })
      .then(({ code }) => {
        if (alive && /^[0-9]{6}$/.test(code)) setResult({ challengeId, code });
      })
      .catch(() => {
        if (alive) setResult({ challengeId });
      });
    return () => {
      alive = false;
    };
  }, [challengeId, token]);
  if (result?.challengeId !== challengeId) return null;
  return (
    <div className="mh-stack rounded-lg border border-border bg-light-teal p-3 text-dark-teal">
      <p>
        {result.code
          ? t('authDevelopment.simulatedCode', { code: result.code })
          : t('authDevelopment.backendCodeUnavailable')}
      </p>
      {result.code && (
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(result.code);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {t('authDevelopment.copyCode')}
        </Button>
      )}
      <p>{t('authDevelopment.registrationNoSms')}</p>
      {copied && <p role="status">{t('authDevelopment.codeCopied')}</p>}
    </div>
  );
}
