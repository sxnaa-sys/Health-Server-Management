import { BrandLogo } from '../components/BrandLogo.jsx';
import { Link, Outlet } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LanguageSelector } from '../components/LanguageSelector.jsx';

export function FoundationLayout({ navigation }) {
  const { t } = useTranslation();
  return (
    <>
      <a className="skip-link" href="#main">
        {t('skip')}
      </a>
      <header className="masthead">
        <div className="shell header-content">
          <Link to="/" className="brand-link">
            <BrandLogo />
          </Link>
          <LanguageSelector />
        </div>
      </header>
      <main id="main" tabIndex={-1} className="shell main-content">
        {navigation}
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="shell footer-content">
          <span>{t('brand')}</span>
          <span>{t('place')}</span>
        </div>
      </footer>
    </>
  );
}
