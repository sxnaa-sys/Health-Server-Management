import { useEffect } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { appI18n, languageKey } from './i18n.js';
import { ErrorBoundary } from '../components/ErrorBoundary.jsx';
import { SessionProvider } from '../features/auth/SessionProvider.jsx';
import { AppRoutes } from '../routes/AppRoutes.jsx';

function DocumentLanguage() {
  const { i18n, t } = useTranslation();
  const language = i18n.resolvedLanguage ?? 'en';
  const title = t('public.title');
  const description = t('public.description');
  useEffect(() => {
    document.documentElement.lang = language;
    document.title = title;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute('content', description);
    try {
      localStorage.setItem(languageKey, language);
    } catch {
      // Language switching also works when browser storage is unavailable.
    }
  }, [language, title, description]);
  return null;
}

export function App({ i18n = appI18n }) {
  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary>
        <DocumentLanguage />
        <SessionProvider>
          <AppRoutes />
        </SessionProvider>
      </ErrorBoundary>
    </I18nextProvider>
  );
}
