import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ROLES } from '@manito/shared';
import { Button } from '../../components/Button.jsx';
import { Alert } from '../../components/feedback/Feedback.jsx';
import {
  demo,
  createChallenge,
  checkChallenge,
  otpSettings,
} from './demo-service.js';

export default function AuthShowcase() {
  const { t } = useTranslation();
  const [result, setResult] = useState('');
  const [status, setStatus] = useState('');
  const contact = { value: 'preview@example.invalid', channel: 'email' };

  function scenario(key) {
    const challenge = createChallenge(contact);
    const outcomes = {
      expired: () =>
        checkChallenge(challenge, challenge.code, challenge.expires).status,
      locked: () =>
        checkChallenge({ ...challenge, attempts: 1 }, '', challenge.expires - 1)
          .status,
      incorrect: () =>
        checkChallenge(challenge, '', challenge.expires - 1).status,
      cooldown: () => 'cooldown',
      network: () => 'network',
    };
    setStatus(outcomes[key]());
  }

  return (
    <>
      <h1 className="text-page font-bold">{t('authDevelopment.devTitle')}</h1>
      <Alert description={t('auth.demoNotice')} />
      <nav className="mh-inline" aria-label={t('auth.links')}>
        <Link className="preview-link" to="/login?preview=1">
          {t('auth.login')}
        </Link>
        <Link className="preview-link" to="/register?preview=1">
          {t('auth.register')}
        </Link>
        <Link className="preview-link" to="/forgot-password?preview=1">
          {t('auth.recovery')}
        </Link>
        <Link className="preview-link" to="/reset-password">
          {t('auth.reset')}
        </Link>
      </nav>
      <div className="mh-inline">
        <Link
          className="preview-link"
          to="/login?preview=1"
          state={{ simulateFailure: true }}
        >
          {t('authDevelopment.loginFailure')}
        </Link>
        <Link
          className="preview-link"
          to="/forgot-password?preview=1"
          state={{ simulateFailure: true }}
        >
          {t('authDevelopment.recoveryFailure')}
        </Link>
        <Link
          className="preview-link"
          to="/forgot-password?preview=1"
          state={{ resetFailure: true }}
        >
          {t('authDevelopment.resetFailure')}
        </Link>
      </div>
      <h2 className="text-card font-bold">{t('authDevelopment.devRoles')}</h2>
      <div className="mh-inline">
        {Object.values(ROLES).map((role) => (
          <Button key={role} onClick={() => setResult(demo.roleResult(role))}>
            {role}
          </Button>
        ))}
      </div>
      {result && (
        <p role="status">
          {t('authDevelopment.devDestination', { path: result })}
        </p>
      )}
      <h2 className="text-card font-bold">
        {t('authDevelopment.devScenarios')}
      </h2>
      <div className="mh-inline">
        {['expired', 'locked', 'incorrect', 'cooldown', 'network'].map(
          (key) => (
            <Button key={key} onClick={() => scenario(key)}>
              {t(`authDevelopment.scenarios.${key}`)}
            </Button>
          ),
        )}
      </div>
      {status && (
        <Alert
          announce
          description={t(
            status === 'cooldown'
              ? 'authDevelopment.cooldown'
              : `auth.${status}`,
            { seconds: otpSettings.cooldown / 1000 },
          )}
        />
      )}
    </>
  );
}
