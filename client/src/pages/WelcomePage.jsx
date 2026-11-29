import {
  Activity,
  CircleCheck,
  CircleHelp,
  Database,
  LoaderCircle,
  RefreshCw,
  Server,
  TriangleAlert,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.jsx';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/Button.jsx';
import { Card } from '../components/Card.jsx';
import { useServiceStatus } from '../hooks/useServiceStatus.js';
import { formatOperationalDate } from '../utils/date-time.js';

const stateIcons = {
  checking: LoaderCircle,
  connected: CircleCheck,
  ready: CircleCheck,
  unavailable: TriangleAlert,
  notReady: TriangleAlert,
  unknown: CircleHelp,
};

function StatusRow({ icon: Icon, label, state }) {
  const { t } = useTranslation();
  const StateIcon = stateIcons[state];
  return (
    <li className="status-row">
      <span className="status-label">
        <Icon size={20} aria-hidden="true" />
        {label}
      </span>
      <span className="state" data-state={state}>
        <StateIcon size={16} aria-hidden="true" />
        {t(`states.${state}`)}
      </span>
    </li>
  );
}

export function WelcomePage() {
  const { t, i18n } = useTranslation();
  const { api, database, checkedAt, refresh } = useServiceStatus();
  const loading = api === 'checking';

  return (
    <>
      <section className="welcome">
        <div>
          <p className="phase">{t('phase')}</p>
          <h1>{t('welcome')}</h1>
          <p className="tagline">{t('tagline')}</p>
          <p className="intro">{t('intro')}</p>
          <p className="environment">
            <Activity size={16} aria-hidden="true" />
            {t('foundation')}
          </p>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <BrandLogo variant="symbol" tone="white" size={128} decorative />
        </div>
      </section>
      <Card aria-labelledby="system-status">
        <div className="status-heading">
          <div>
            <h2 id="system-status">{t('statusTitle')}</h2>
            <p>{t('statusIntro')}</p>
          </div>
          <Button onClick={refresh} disabled={loading}>
            <RefreshCw size={16} aria-hidden="true" />
            {t('checkAgain')}
          </Button>
        </div>
        <div role="status" aria-live="polite" aria-atomic="true">
          <ul className="status-list">
            <StatusRow icon={Server} label={t('api')} state={api} />
            <StatusRow icon={Database} label={t('database')} state={database} />
          </ul>
        </div>
        {checkedAt && (
          <p className="last-checked">
            <time dateTime={checkedAt.toISOString()}>
              {t('lastChecked', {
                time: formatOperationalDate(checkedAt, i18n.resolvedLanguage),
              })}
            </time>
          </p>
        )}
      </Card>
    </>
  );
}
