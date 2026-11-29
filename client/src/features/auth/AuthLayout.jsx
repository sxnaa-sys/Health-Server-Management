import { useSession } from './SessionProvider.jsx';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, useLocation, useOutletContext } from 'react-router';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import { LanguageSelector } from '../../components/LanguageSelector.jsx';
import { Alert } from '../../components/feedback/Feedback.jsx';
import {
  registrationBootstrap,
  registrationRequest,
} from './registration-api.js';
import { HeroFacilityPhoto } from '../public/HeroFacilityPhoto.jsx';
import './auth.css';

export function useAuthPreview() {
  return useOutletContext();
}

export default function AuthLayout() {
  const { t } = useTranslation();
  const session = useSession();
  const { pathname, search } = useLocation();
  const preview =
    import.meta.env.DEV && new URLSearchParams(search).get('preview') === '1';
  const enrollment =
    (pathname === '/register' && !preview) || pathname === '/verify-account';
  const [verification, setVerification] = useState(null);
  const [backend, setBackend] = useState(null);

  async function refreshRegistration() {
    try {
      const data = await registrationBootstrap();
      let simulationPanel;
      if (import.meta.env.DEV && data.simulated)
        simulationPanel = (await import('./RegistrationSimulation.jsx'))
          .default;
      setBackend({
        ...data,
        simulationPanel,
        clockOffset: data.serverTime ? data.serverTime - Date.now() : 0,
      });
      return data;
    } catch (error) {
      setBackend((current) => current ?? { status: 'UNAVAILABLE' });
      throw error;
    }
  }
  useEffect(() => {
    if (
      !enrollment ||
      verification ||
      (pathname === '/register' &&
        ['AUTHENTICATED', 'INITIALIZING'].includes(session.status))
    )
      return;
    void refreshRegistration().catch(() => {});
  }, [enrollment, pathname, verification, session.status]);

  async function changeRegistration(path, body) {
    const current = backend?.csrfToken ? backend : await refreshRegistration();
    const data = await registrationRequest(path, {
      token: current.csrfToken,
      body,
    });
    if (path === '/registration/restart') {
      await refreshRegistration();
      return data;
    }
    let simulationPanel = backend?.simulationPanel;
    if (import.meta.env.DEV && data.simulated && !simulationPanel)
      simulationPanel = (await import('./RegistrationSimulation.jsx')).default;
    setBackend({
      csrfToken: current.csrfToken,
      catalog: current.catalog,
      ...data,
      simulationPanel,
      clockOffset: data.serverTime ? data.serverTime - Date.now() : 0,
    });
    return data;
  }
  const [demo, setDemo] = useState(null);
  const [demoError, setDemoError] = useState(false);
  const [resetUntil, setResetUntil] = useState(0);
  const leaveGuard = useRef(null);
  const main = useRef(null);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let alive = true;
    void import('./demo-service.js')
      .then((module) => {
        if (alive) setDemo(module.demo);
      })
      .catch(() => {
        if (alive) setDemoError(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
    main.current?.scrollIntoView?.({ block: 'start' });
    if (pathname !== '/verify-account') setVerification(null);
    if (pathname !== '/reset-password') setResetUntil(0);
  }, [pathname]);

  const context = {
    demo,
    verification,
    setVerification,
    resetUntil,
    setResetUntil,
    leaveGuard,
    preview,
    backend,
    refreshRegistration,
    changeRegistration,
  };
  const legal = pathname === '/privacy' || pathname === '/terms';
  return (
    <div className="auth-layout">
      <aside className="auth-photo-panel">
        <HeroFacilityPhoto />
        <div className="auth-photo-caption">
          <p>
            {t('public.hero.headline')} {t('public.hero.accent')}
          </p>
          <span>
            {t('tagline')} · {t('place')}
          </span>
        </div>
      </aside>
      <main className="auth-main" tabIndex={-1} ref={main}>
        <header className="auth-header">
          <Link
            className="preview-link"
            to="/"
            onClick={(event) => {
              if (leaveGuard.current && !leaveGuard.current())
                event.preventDefault();
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            {t('auth.home')}
          </Link>
          <LanguageSelector />
        </header>
        <div className="auth-form-card">
          <BrandLogo />
          {!legal &&
            !(pathname === '/login' && !preview) &&
            pathname !== '/staff/setup' &&
            !(
              !preview &&
              ['/forgot-password', '/reset-password'].includes(pathname)
            ) &&
            !(
              pathname === '/verify-account' && backend?.status === 'ACTIVE'
            ) && (
              <Alert
                variant="information"
                description={t(
                  enrollment && !verification
                    ? backend?.status === 'UNAVAILABLE'
                      ? 'enrollment.errors.SERVICE_UNAVAILABLE'
                      : 'enrollment.notice'
                    : demoError
                      ? 'auth.network'
                      : demo
                        ? 'auth.demoNotice'
                        : 'auth.unavailable',
                )}
              />
            )}
          <Outlet context={context} />
        </div>
      </main>
    </div>
  );
}
