import { ChevronDown, Globe2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { languages } from '../app/i18n.js';

export function LanguageSelector() {
  const { i18n, t } = useTranslation();
  return (
    <label className="language">
      <Globe2 aria-hidden="true" size={16} />
      <span className="sr-only">{t('language')}</span>
      <select
        value={i18n.resolvedLanguage ?? 'en'}
        onChange={(event) => void i18n.changeLanguage(event.target.value)}
      >
        {Object.entries(languages).map(([value, label]) => (
          <option key={value} value={value} lang={value}>
            {label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3"
        aria-hidden="true"
        size={14}
      />
    </label>
  );
}
