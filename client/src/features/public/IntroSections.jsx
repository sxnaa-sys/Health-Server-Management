import { CalendarDays } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PublicAction } from './PublicNavigation.jsx';
import { appointmentSteps } from './content.js';
import { HeroFacilityPhoto } from './HeroFacilityPhoto.jsx';

export function HeroSection() {
  const { t } = useTranslation();
  return (
    <section
      className="public-hero"
      id="home"
      tabIndex={-1}
      aria-labelledby="public-heading"
    >
      <div className="public-hero-grid">
        <div className="public-hero-copy">
          <p className="public-hero-label">{t('public.hero.label')}</p>
          <h1 id="public-heading">
            <span>{t('public.hero.headline')}</span>{' '}
            <span className="public-hero-accent">
              {t('public.hero.accent')}
            </span>
          </h1>
          <p className="public-hero-description">
            {t('public.hero.description')}
          </p>
          <div className="public-actions">
            <PublicAction
              action="appointment"
              variant="primary"
              size="large"
              leadingIcon={<CalendarDays size={19} aria-hidden="true" />}
            />
            <a className="action public-secondary-link" href="#how-it-works">
              {t('public.hero.learn')}
            </a>
          </div>
          <p className="public-booking-note">{t('public.hero.availability')}</p>
        </div>
        <HeroFacilityPhoto />
      </div>
    </section>
  );
}

export function HowItWorksSection() {
  const { t } = useTranslation();
  return (
    <section
      id="how-it-works"
      tabIndex={-1}
      className="shell public-workflow"
      aria-labelledby="public-process-title"
    >
      <div className="public-workflow-panel">
        <h2 id="public-process-title" className="text-card font-bold">
          {t('public.process.title')}
        </h2>
        <ol className="public-step-grid" role="list">
          {appointmentSteps.map((id, index) => (
            <li key={id}>
              <span className="public-step-mark" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <div>
                <h3>{t(`public.process.${id}.title`)}</h3>
                <p>{t(`public.process.${id}.description`)}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="public-workflow-meta">
          <p>{t('public.process.intro')}</p>
          <PublicAction action="account" variant="link" />
        </div>
      </div>
    </section>
  );
}
