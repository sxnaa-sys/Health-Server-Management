import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import {
  PublicFooter,
  PublicHeader,
} from '../features/public/PublicNavigation.jsx';
import { publicSections } from '../features/public/content.js';

function currentSection() {
  const id = window.location.hash.slice(1);
  return publicSections.includes(id) ? id : 'home';
}

export function PublicLayout() {
  const { t } = useTranslation();
  const [active, setActive] = useState(currentSection);
  const brandRef = useRef(null);

  useEffect(() => {
    const updateSection = () => setActive(currentSection());
    window.addEventListener('hashchange', updateSection);
    if (window.location.hash)
      document
        .getElementById(window.location.hash.slice(1))
        ?.scrollIntoView?.();
    return () => window.removeEventListener('hashchange', updateSection);
  }, []);

  return (
    <>
      <a className="skip-link" href="#main">
        {t('skip')}
      </a>
      <PublicHeader active={active} brandRef={brandRef} />
      <main className="public-main" id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <PublicFooter />
    </>
  );
}
