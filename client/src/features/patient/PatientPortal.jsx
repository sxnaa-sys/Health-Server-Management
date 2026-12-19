import {
  patientRoot,
  preferencesRoot,
  queryPath,
  useNotificationRead,
} from '../notifications/shared.jsx';
import {
  AppointmentInbox,
  NotificationPreferences,
} from '../notifications/PatientNotifications.jsx';
import {
  HealthRecords,
  HealthNotifications,
  useHealthData,
  RecentHealthRecords,
  useRecordsProfile,
} from './HealthRecords.jsx';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { SecurityNotifications } from '../auth/SecurityNotifications.jsx';
import { AccountSecurity } from '../auth/AccountSecurity.jsx';
import { useSession } from '../auth/SessionProvider.jsx';
import { patientAdminWrite } from '../auth/login-api.js';
import { ChildAppointments } from './ChildAppointments.jsx';
import { PatientDashboard } from './PatientDashboard.jsx';
import { PatientHeader, PatientNavigation } from './PatientChrome.jsx';
import './patient.css';

const PatientDirectory = lazy(async () => ({
  default: (await import('../service-access/PatientDirectory.jsx'))
    .PatientDirectory,
}));
const AppointmentPages = lazy(
  () => import('./appointments/AppointmentPages.jsx'),
);
const base = '/patient';
const sections = new Set([
  'dashboard',
  'appointments',
  'appointments/new',
  'records',
  'child-appointments',
  'notifications',
  'profile',
  'settings',
  'settings/reminders',
  'settings/security',
  'help',
]);
export default function PatientPortal() {
  const { t, i18n } = useTranslation();
  const p = (key, options) => t(`patientLive.${key}`, options);
  const { user, logout, busy } = useSession();
  const { '*': route } = useParams();
  const { pathname, hash, search, state } = useLocation();
  const main = useRef(null);
  const [profileRevision, setProfileRevision] = useState(0);
  const refresh = useCallback(
    () => setProfileRevision((value) => value + 1),
    [],
  );
  const own = useHealthData('/patient/profiles', profileRevision, {
    retainData: true,
  });
  const profile = own.data?.[0];
  const context = { refresh };
  const [countRevision, setCountRevision] = useState(0);
  const countChanged = () => setCountRevision((value) => value + 1);
  const noticeCount = useNotificationRead(
    profile
      ? queryPath(patientRoot + '/unread', { patientId: profile.id })
      : null,
    countRevision,
    60_000,
  );
  const [preferencesRevision, setPreferencesRevision] = useState(0);
  const noticeSettings = useNotificationRead(
    preferencesRoot,
    preferencesRevision,
  );
  const reloadPreferences = useCallback(
    () => setPreferencesRevision((value) => value + 1),
    [],
  );
  const supportedLanguage = i18n.resolvedLanguage === 'fil' ? 'fil' : 'en';

  useEffect(() => {
    if (!noticeSettings.data) return;
    const prior = noticeSettings.data.applicationLanguage;
    if (!prior || prior === supportedLanguage) return;
    const controller = new AbortController();
    patientAdminWrite(
      preferencesRoot + '/display-language',
      { language: supportedLanguage },
      'PATCH',
      controller.signal,
    )
      .then(() => {
        if (!controller.signal.aborted) reloadPreferences();
      })
      .catch(() => {});
    return () => controller.abort();
  }, [noticeSettings.data, supportedLanguage, reloadPreferences]);
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [pathname]);
  if (!route) return <Navigate replace to={base + '/dashboard'} />;
  const exit = () => void logout().catch(() => {});
  const recordRoute = route === 'records' || route.startsWith('records/');
  const appointmentRoute = /^appointments(?:\/(?:new|MH-A-\d{6,16}))?$/.test(
    route,
  );
  const childRoute = /^child-appointments(?:\/(?:new|MH-A-\d{6,16}))?$/.test(
    route,
  );
  const appointmentKey = [route, profile?.id].join(':');
  const directoryRoute =
    /^services(?:\/(?:services|doctors)(?:\/[^/]+)?)?$/.test(route);
  const title = childRoute
    ? p('nav.child-appointments')
    : appointmentRoute
      ? t(
          'patientBooking.' +
            (route === 'appointments/new'
              ? 'book'
              : route === 'appointments'
                ? 'title'
                : 'detailTitle'),
        )
      : directoryRoute
        ? t('serviceAccess.directory')
        : recordRoute
          ? t('healthRecords.title')
          : sections.has(route)
            ? p(`nav.${route}`)
            : t('ui.feedback.accessDenied.title');
  const dashboard = route === 'dashboard';
  const contactLink =
    route === 'settings' && new URLSearchParams(hash.slice(1)).has('token');
  const profileStatus = own.error ? (
    <div role="alert" className="mh-stack">
      <p>{p('profileFailure')}</p>
      <Button onClick={refresh}>{t('patientBooking.retry')}</Button>
    </div>
  ) : !own.data ? (
    <p role="status">{t('ui.loading')}</p>
  ) : !profile ? (
    <p role="status">{p('noPersonalProfile')}</p>
  ) : null;
  return (
    <div className="patient-layout">
      <a href="#patient-main" className="skip-link">
        {t('skip')}
      </a>
      <PatientHeader
        {...{ base, p, exit }}
        unread={noticeCount.data?.unread ?? 0}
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
        {!dashboard && <h1 className="text-page font-bold">{title}</h1>}
        {appointmentRoute ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            {profileStatus ?? (
              <AppointmentPages
                key={appointmentKey}
                {...{ context, route, profile }}
              />
            )}
          </Suspense>
        ) : directoryRoute ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <PatientDirectory route={route} />
          </Suspense>
        ) : recordRoute ? (
          <RecordsRoute
            route={route}
            initialProfileId={state?.recordsProfileId}
            summaryQuery={new URLSearchParams(search).get('summary')}
          />
        ) : childRoute ? (
          <ChildAppointments route={route} />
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
            <PatientDashboard
              name={user.displayName}
              {...{ base, p, profile, profileStatus }}
            />
            <RecentHealthRecords key={profile?.id} profileId={profile?.id} />
          </>
        ) : route === 'notifications' ? (
          <AccountUpdates
            {...{ profile, profileStatus }}
            onCountChange={countChanged}
          />
        ) : route === 'profile' ? (
          <SectionCard title={user.displayName}>
            <p>{p('roleLabel')}</p>
            {profileStatus}
            {user.maskedMobile && (
              <p>{p('mobileLabel', { mobile: user.maskedMobile })}</p>
            )}
            <p>{p(user.emailVerified ? 'emailVerified' : 'emailUnverified')}</p>
          </SectionCard>
        ) : route === 'settings/reminders' ? (
          <NotificationPreferences
            state={noticeSettings}
            refresh={reloadPreferences}
          />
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
      <PatientNavigation small authenticated {...{ base, p }} />
    </div>
  );
}

function RecordsRoute({ route, initialProfileId, summaryQuery }) {
  const selection = useRecordsProfile(initialProfileId);
  return <HealthRecords {...{ route, selection, summaryQuery }} />;
}

function AccountUpdates({ profile, profileStatus, onCountChange }) {
  const { t } = useTranslation();
  const [revision, retry] = useState(0);
  const appointments = useHealthData('/patient/child-appointments', revision);
  const records = useHealthData('/patient/records/profiles', revision);
  const children =
    appointments.data?.profiles.filter((child) =>
      child.approvedScopes.includes('VIEW_APPOINTMENTS'),
    ) ?? [];
  const recordChildren =
    records.data?.filter((child) => child.kind !== 'own') ?? [];
  return (
    <>
      {profileStatus}
      {(appointments.error || records.error) && (
        <div role="alert" className="mh-stack">
          <p>{t('patientLive.inboxFailure')}</p>
          <Button onClick={() => retry((value) => value + 1)}>
            {t('patientBooking.retry')}
          </Button>
        </div>
      )}
      {[profile, ...children].filter(Boolean).map((recipient) => (
        <AppointmentInbox
          key={recipient.id}
          profile={recipient}
          onCountChange={onCountChange}
        />
      ))}
      <SecurityNotifications />
      <HealthNotifications
        key={profile?.id}
        profileId={profile?.id}
        showGuardianUpdates
      />
      {recordChildren.map((child) => (
        <HealthNotifications
          key={child.id}
          profileId={child.id}
          name={child.name}
        />
      ))}
    </>
  );
}
