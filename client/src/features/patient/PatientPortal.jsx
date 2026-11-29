import {
  HealthRecords,
  HealthNotifications,
  RecentHealthRecords,
  useRecordsProfile,
} from './HealthRecords.jsx';
import { useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { SectionCard } from '../../components/Card.jsx';
import { SecurityNotifications } from '../auth/SecurityNotifications.jsx';
import { AccountSecurity } from '../auth/AccountSecurity.jsx';
import { useSession } from '../auth/SessionProvider.jsx';
import {
  GuardianFamily,
  PatientContextSelector,
  usePatientContext,
} from './GuardianAccess.jsx';
import { PatientDashboard } from './PatientDashboard.jsx';
import { PatientHeader, PatientNavigation } from './PatientChrome.jsx';
import './patient.css';

const base = '/patient';
const sections = new Set([
  'dashboard',
  'appointments',
  'appointments/new',
  'records',
  'family',
  'notifications',
  'profile',
  'settings',
  'settings/reminders',
  'settings/security',
  'help',
]);
export default function PatientPortal() {
  const { t } = useTranslation();
  const p = (key, options) => t(`patientLive.${key}`, options);
  const { user, logout, busy } = useSession();
  const { '*': route } = useParams();
  const { pathname, hash, search } = useLocation();
  const main = useRef(null);
  const context = usePatientContext(pathname);
  const recordSelection = useRecordsProfile(context.active?.id);
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [pathname]);
  if (!route) return <Navigate replace to={base + '/dashboard'} />;
  const exit = () => void logout().catch(() => {});
  const recordRoute = route === 'records' || route.startsWith('records/');
  const title = recordRoute
    ? t('healthRecords.title')
    : sections.has(route)
      ? p(`nav.${route}`)
      : t('ui.feedback.accessDenied.title');
  const dashboard = route === 'dashboard';
  const contactLink =
    route === 'settings' && new URLSearchParams(hash.slice(1)).has('token');
  return (
    <div className="patient-layout">
      <a href="#patient-main" className="skip-link">
        {t('skip')}
      </a>
      <PatientHeader
        {...{ base, p, exit }}
        unread={0}
        guard={() => true}
        identity={user.displayName}
        exitLabel={t('session.signOut')}
        authenticated
        exitDisabled={busy}
      />
      <main
        id="patient-main"
        className="patient-main patient-live-content"
        tabIndex={-1}
        ref={main}
      >
        <PatientContextSelector context={context} />
        {!dashboard && <h1 className="text-page font-bold">{title}</h1>}
        {recordRoute ? (
          <HealthRecords
            route={route}
            selection={recordSelection}
            summaryQuery={new URLSearchParams(search).get('summary')}
          />
        ) : !sections.has(route) ? (
          <>
            <p>{t('session.denied')}</p>
            <Link
              className="action"
              data-variant="outline"
              to={base + '/dashboard'}
            >
              {t('session.dashboard')}
            </Link>
          </>
        ) : dashboard ? (
          <>
            <PatientDashboard name={user.displayName} {...{ base, p }} />
            <RecentHealthRecords
              key={recordSelection.profile?.id}
              profileId={recordSelection.profile?.id}
            />
          </>
        ) : route === 'family' ? (
          <GuardianFamily
            key={context.active?.id ?? 'account'}
            choose={context.choose}
            refresh={context.refresh}
          />
        ) : route === 'notifications' ? (
          <>
            <SecurityNotifications />
            <HealthNotifications
              key={recordSelection.profile?.id}
              profileId={recordSelection.profile?.id}
            />
          </>
        ) : route === 'profile' ? (
          <SectionCard title={user.displayName}>
            <p>{p('roleLabel')}</p>
            {user.maskedMobile && (
              <p>{p('mobileLabel', { mobile: user.maskedMobile })}</p>
            )}
            <p>{p(user.emailVerified ? 'emailVerified' : 'emailUnverified')}</p>
          </SectionCard>
        ) : route === 'settings/security' ? (
          <AccountSecurity heading={false} />
        ) : route === 'settings' ? (
          <div className="patient-dashboard-section">
            {['settings/security', 'settings/reminders'].map((id) => (
              <Link
                className="action"
                data-variant="outline"
                key={id}
                to={base + '/' + id}
              >
                {p('nav.' + id)}
              </Link>
            ))}
            {contactLink && <AccountSecurity />}
          </div>
        ) : (
          <SectionCard
            title={p('stateTitle.' + route)}
            description={p('state.' + route)}
          />
        )}
      </main>
      <PatientNavigation small {...{ base, p }} />
    </div>
  );
}
