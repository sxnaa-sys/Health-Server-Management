import { Navigate, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/Button.jsx';
import {
  AccessDeniedState,
  ErrorState,
  LoadingIndicator,
} from '../components/feedback/Feedback.jsx';
import { Link } from 'react-router';
import { useSession } from '../features/auth/SessionProvider.jsx';

export function PublicOnly({ children }) {
  const { status, user } = useSession();
  const { search, state } = useLocation();
  if (import.meta.env.DEV && new URLSearchParams(search).get('preview') === '1')
    return children;
  if (status === 'INITIALIZING') return <LoadingIndicator />;
  return status === 'AUTHENTICATED' ? (
    <Navigate
      replace
      to={
        user.role !== 'PATIENT'
          ? staffDestination(user.role)
          : patientDestination(state?.requested)
      }
    />
  ) : (
    children
  );
}

export function Protected({ role, children }) {
  const { status, user, refresh } = useSession();
  const { pathname } = useLocation();
  const { t } = useTranslation();
  if (status === 'INITIALIZING' || status === 'SIGNING_OUT')
    return (
      <main className="shell py-8">
        <LoadingIndicator />
      </main>
    );
  if (status === 'SERVICE_UNAVAILABLE')
    return (
      <main className="shell py-8">
        <ErrorState
          heading="h1"
          title={t('session.unavailable')}
          primaryAction={
            <Button onClick={() => refresh(true)}>
              {t('enrollment.retry')}
            </Button>
          }
        />
      </main>
    );
  if (status !== 'AUTHENTICATED')
    return <Navigate replace to="/login" state={{ requested: pathname }} />;
  if (user.role !== role)
    return (
      <main className="shell py-8">
        <AccessDeniedState
          heading="h1"
          title={t('ui.feedback.accessDenied.title')}
          description={t('session.denied')}
          primaryAction={
            <Link
              className="action"
              data-variant="outline"
              to={
                user.role !== 'PATIENT'
                  ? staffDestination(user.role)
                  : '/patient/dashboard'
              }
            >
              {t('session.dashboard')}
            </Link>
          }
        />
      </main>
    );
  return children;
}
const patientPaths = new Set([
  '/patient/dashboard',
  '/patient/appointments',
  '/patient/appointments/new',
  '/patient/records',
  '/patient/child-appointments',
  '/patient/notifications',
  '/patient/profile',
  '/patient/settings',
  '/patient/settings/reminders',
  '/patient/settings/security',
  '/patient/help',
]);
export function patientDestination(value) {
  return patientPaths.has(value) ||
    /^\/patient\/appointments\/MH-A-\d{6,16}$/.test(value)
    ? value
    : '/patient/dashboard';
}

export const staffDestination = (role) =>
  role === 'DOCTOR' ? '/doctor/dashboard' : '/admin/dashboard';
