import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SectionCard } from '../../components/Card.jsx';
import { securityRead } from './login-api.js';

export function SecurityNotifications() {
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState();
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    securityRead('/activity').then(
      (result) => {
        if (active) setItems(result);
      },
      () => {
        if (active) setUnavailable(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  const date = new Intl.DateTimeFormat(
    i18n.language === 'fil' ? 'fil-PH' : 'en-PH',
    {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Manila',
    },
  );
  return (
    <SectionCard title={t('recoveryLive.activity')}>
      {unavailable ? (
        <p role="alert">{t('recoveryLive.securityError')}</p>
      ) : !items ? (
        <p role="status">{t('ui.loading')}</p>
      ) : items.length === 0 ? (
        <p>{t('recoveryLive.none')}</p>
      ) : (
        <ul>
          {items.map(({ eventType, occurredAt }, index) => (
            <li key={eventType + occurredAt + index}>
              {t('recoveryLive.events.' + eventType)} ·{' '}
              {date.format(new Date(occurredAt))}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
