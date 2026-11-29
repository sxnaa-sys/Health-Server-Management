import {
  CalendarDays,
  Check,
  ChevronDown,
  HeartHandshake,
  MapPin,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert } from '../../components/feedback/Feedback.jsx';
import { Surface } from '../../components/Card.jsx';
import { PublicAction } from './PublicNavigation.jsx';
import { appointmentMessages, facility, faqEntries } from './content.js';
import reminderArt from '../../assets/public/reminder.svg';

function CheckList({ items }) {
  return (
    <ul className="public-checklist">
      {items.map(([id, label]) => (
        <li key={id}>
          <Check size={19} aria-hidden="true" />
          {label}
        </li>
      ))}
    </ul>
  );
}

export function SmsReminderSection() {
  const { t } = useTranslation();
  return (
    <section
      className="public-section public-white"
      aria-labelledby="public-sms-title"
    >
      <div className="shell public-sms-grid">
        <div className="public-reminder-visual">
          <img
            src={reminderArt}
            width="420"
            height="300"
            loading="lazy"
            alt=""
          />
        </div>
        <div className="public-section-heading">
          <h2 id="public-sms-title">{t('public.sms.title')}</h2>
          <p>{t('public.sms.intro')}</p>
          <CheckList
            items={appointmentMessages.map((id) => [id, t(`public.sms.${id}`)])}
          />
          <figure className="public-example-message">
            <figcaption>{t('public.sms.exampleLabel')}</figcaption>
            <blockquote>{t('public.sms.example')}</blockquote>
          </figure>
        </div>
      </div>
    </section>
  );
}

export function AboutSection() {
  const { t } = useTranslation();
  return (
    <section
      id="about"
      tabIndex={-1}
      className="public-section"
      aria-labelledby="public-about-title"
    >
      <div className="shell public-about-grid">
        <div className="public-section-heading">
          <HeartHandshake
            className="text-interactive"
            size={28}
            aria-hidden="true"
          />
          <h2 id="public-about-title">{t('public.about.title')}</h2>
          <p>{t('public.about.intro')}</p>
        </div>
        <CheckList
          items={['access', 'records', 'updates'].map((id) => [
            id,
            t(`public.about.${id}`),
          ])}
        />
      </div>
    </section>
  );
}

export function ContactSection({ details = facility }) {
  const { t } = useTranslation();
  const fields = ['address', 'phone', 'email', 'hours'];
  return (
    <section
      id="contact"
      tabIndex={-1}
      className="public-section public-white"
      aria-labelledby="public-contact-title"
    >
      <div className="shell public-contact-grid">
        <div className="public-section-heading">
          <h2 id="public-contact-title">{t('public.contact.title')}</h2>
          {(!details.hours || !(details.phone || details.email)) && (
            <p>{t('public.contact.pending')}</p>
          )}
        </div>
        <Surface className="public-contact-card">
          <MapPin size={24} className="text-interactive" aria-hidden="true" />
          <div>
            <h3>{t(details.nameKey)}</h3>
            <p>{t(details.locationKey)}</p>
            {fields.some((key) => details[key]) && (
              <dl>
                {fields
                  .filter((key) => details[key])
                  .map((key) => (
                    <div key={key}>
                      <dt>{t(`public.contact.${key}`)}</dt>
                      <dd>{details[key]}</dd>
                    </div>
                  ))}
              </dl>
            )}
            {details.directionsUrl && (
              <a className="preview-link" href={details.directionsUrl}>
                {t('public.contact.directions')}
              </a>
            )}
          </div>
        </Surface>
      </div>
    </section>
  );
}

export function EmergencyNotice() {
  const { t } = useTranslation();
  return (
    <aside
      className="shell public-emergency"
      aria-label={t('public.emergency.title')}
    >
      <Alert
        variant="warning"
        title={t('public.emergency.title')}
        description={t('public.emergency.description')}
      />
    </aside>
  );
}

export function FAQSection() {
  const { t } = useTranslation();
  return (
    <section className="public-section" aria-labelledby="public-faq-title">
      <div className="shell public-faq-grid">
        <div className="public-section-heading">
          <h2 id="public-faq-title">{t('public.faq.title')}</h2>
        </div>
        <div className="public-faq">
          {faqEntries.map((id) => (
            <details key={id}>
              <summary>
                {t(`public.faq.${id}.question`)}
                <ChevronDown size={20} aria-hidden="true" />
              </summary>
              <p>{t(`public.faq.${id}.answer`)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function CallToActionSection() {
  const { t } = useTranslation();
  return (
    <section
      className="public-section public-closing"
      aria-labelledby="public-closing-title"
    >
      <div className="shell public-closing-inner">
        <div className="public-section-heading">
          <h2 id="public-closing-title">{t('public.closing.title')}</h2>
          <p>{t('public.closing.description')}</p>
        </div>
        <PublicAction
          action="appointment"
          variant="primary"
          size="large"
          leadingIcon={<CalendarDays size={19} aria-hidden="true" />}
        />
      </div>
    </section>
  );
}
