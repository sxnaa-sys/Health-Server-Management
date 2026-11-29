import { useEffect, useRef, useState } from 'react';
import { CalendarDays, MapPin, Menu } from 'lucide-react';
import { Link } from 'react-router';
import { publicActionPaths } from '../auth/paths.js';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import { IconButton } from '../../components/Button.jsx';
import { LanguageSelector } from '../../components/LanguageSelector.jsx';
import { Drawer } from '../../components/overlays/Overlays.jsx';
import { publicSections } from './content.js';

export function PublicAction({
  action,
  onClick,
  children,
  leadingIcon,
  variant = 'outline',
  size = 'medium',
  fullWidth,
}) {
  const { t } = useTranslation();
  return (
    <Link
      className="action"
      data-variant={variant}
      data-size={size}
      data-full-width={fullWidth || undefined}
      to={publicActionPaths[action]}
      onClick={onClick}
    >
      {leadingIcon}
      {children ?? t(`public.actions.${action}.label`)}
    </Link>
  );
}

function SectionLinks({ active, onNavigate }) {
  const { t } = useTranslation();
  return (
    <ul className="public-section-links">
      {publicSections.map((id) => (
        <li key={id}>
          <a
            href={`#${id}`}
            aria-current={active === id ? 'location' : undefined}
            onClick={() => onNavigate?.(id)}
          >
            {t(`public.nav.${id}`)}
          </a>
        </li>
      ))}
    </ul>
  );
}

export function MobileNavigation({ active, brandRef }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const handoff = useRef(null);
  useEffect(() => {
    const desktop = window.matchMedia?.('(min-width: 64rem)');
    const closeAtDesktop = ({ matches }) => {
      if (matches && open) {
        handoff.current = 'desktop';
        setOpen(false);
      }
    };
    desktop?.addEventListener('change', closeAtDesktop);
    return () => desktop?.removeEventListener('change', closeAtDesktop);
  }, [open]);

  function navigate(id) {
    handoff.current = id;
    setOpen(false);
  }

  function openFeature() {
    handoff.current = 'feature';
    setOpen(false);
  }

  function restoreFocus(event) {
    const destination = handoff.current;
    handoff.current = null;
    if (!destination) return;
    event.preventDefault();
    if (destination === 'desktop') brandRef.current?.focus();
    else if (destination !== 'feature')
      document.getElementById(destination)?.focus({ preventScroll: true });
  }

  return (
    <div className="lg:hidden">
      <Drawer
        title={t('public.nav.menu')}
        open={open}
        onOpenChange={setOpen}
        onCloseAutoFocus={restoreFocus}
        trigger={
          <IconButton
            ref={triggerRef}
            className="public-menu-toggle"
            label={t('public.nav.open')}
          >
            <Menu size={21} aria-hidden="true" />
          </IconButton>
        }
      >
        <div className="public-mobile-menu">
          <BrandLogo compactMark size={32} />
          <nav aria-label={t('public.nav.label')}>
            <SectionLinks active={active} onNavigate={navigate} />
          </nav>
          <div className="public-mobile-actions">
            <PublicAction action="signIn" onClick={openFeature} fullWidth />
            <PublicAction
              action="appointment"
              onClick={openFeature}
              variant="primary"
              fullWidth
              leadingIcon={<CalendarDays size={18} aria-hidden="true" />}
            />
          </div>
        </div>
      </Drawer>
    </div>
  );
}

export function PublicHeader({ active, brandRef }) {
  const { t } = useTranslation();
  return (
    <header className="public-header" aria-label={t('brand')}>
      <div className="shell public-header-inner">
        <a
          href="#home"
          className="brand-link"
          ref={brandRef}
          aria-label={t('brand')}
        >
          <span className="hidden lg:block">
            <BrandLogo />
          </span>
          <span className="lg:hidden">
            <BrandLogo compactMark size={32} subtitle={false} />
          </span>
        </a>
        <nav className="hidden lg:block" aria-label={t('public.nav.label')}>
          <SectionLinks active={active} />
        </nav>
        <div className="public-header-actions">
          <LanguageSelector />
          <span className="hidden lg:block">
            <PublicAction action="signIn" />
          </span>
          <MobileNavigation {...{ active, brandRef }} />
        </div>
      </div>
    </header>
  );
}

export function PublicFooter() {
  const { t } = useTranslation();
  return (
    <footer className="public-footer">
      <div className="shell">
        <div className="public-footer-grid">
          <div>
            <a href="#home" className="brand-link">
              <BrandLogo tone="white" />
            </a>
            <p className="mt-3 max-w-sm">{t('public.footer.description')}</p>
          </div>
          <nav aria-label={t('public.nav.footer')}>
            <SectionLinks />
          </nav>
          <p className="mh-inline">
            <MapPin size={18} aria-hidden="true" />
            {t('place')}
          </p>
        </div>
        <div className="public-footer-bottom">
          <p>{t('public.footer.copyright')}</p>
          <div className="mh-inline">
            <PublicAction action="privacy" variant="link" />
            <PublicAction action="terms" variant="link" />
          </div>
        </div>
      </div>
    </footer>
  );
}
