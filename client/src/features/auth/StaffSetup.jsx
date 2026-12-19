import { adminRoot, useNotificationRead } from '../notifications/shared.jsx';
import { Consultations } from '../doctor/Consultations.jsx';
import { PatientClinicalRecords } from '../doctor/PatientClinicalRecords.jsx';
import { PatientRecords } from '../admin/PatientRecords.jsx';
import {
  AdminRecordCorrections,
  DoctorRecordCorrections,
} from '../patient/RecordCorrections.jsx';
import {
  Bell,
  CalendarDays,
  ClipboardList,
  FolderHeart,
  LayoutDashboard,
  Settings,
  UsersRound,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router';
import { useTranslation } from 'react-i18next';
import { PortalLayout } from '../../components/portal/PortalShell.jsx';
import { Card, SectionCard } from '../../components/Card.jsx';
import { PasswordInput } from '../../components/forms/Fields.jsx';
import { Alert } from '../../components/feedback/Feedback.jsx';
import {
  credentialSchemas,
  fieldErrors,
  passwordPolicy,
} from './validation.js';
import { NewPasswordRequirements } from './FormSupport.jsx';
import { Button } from '../../components/Button.jsx';
import {
  invitationWrite,
  startStaffEnrollment,
  staffStatus,
} from './login-api.js';
import { staffDestination } from '../../routes/SessionRoutes.jsx';
import {
  StaffAudit,
  StaffManagement,
  StaffSecurity,
} from './StaffManagement.jsx';
import { GuardianReview } from '../admin/GuardianReview.jsx';
import { navigationGroups } from '../admin/Navigation.jsx';
import { DoctorInvitations } from './DoctorInvitations.jsx';
import {
  LiveStaffDashboard,
  StaffNotificationCenter,
} from './LiveStaffDashboard.jsx';
import { AccountSecurity } from './AccountSecurity.jsx';
import { useSession } from './SessionProvider.jsx';

const DoctorAppointmentWorkspace = lazy(
  () => import('../doctor/appointments/Workspace.jsx'),
);
const Analytics = lazy(() => import('../admin/reporting/Analytics.jsx'));
const AdminNotifications = lazy(
  () => import('../notifications/AdminNotifications.jsx'),
);
const AppointmentManagement = lazy(
  () => import('../admin/appointments/Management.jsx'),
);
const DoctorManagement = lazy(async () => ({
  default: (await import('../admin/DoctorManagement.jsx')).DoctorManagement,
}));

const ServiceManagement = lazy(async () => ({
  default: (await import('../admin/ServiceManagement.jsx')).ServiceManagement,
}));

const DoctorSchedules = lazy(async () => ({
  default: (await import('../admin/DoctorSchedules.jsx')).DoctorSchedules,
}));

const DoctorAccess = lazy(() => import('../service-access/StaffAccess.jsx'));

export default function StaffSetup() {
  const { t } = useTranslation();
  const { verifyStaff, busy } = useSession();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [invitation, setInvitation] = useState(() =>
    new URLSearchParams(hash.slice(1)).get('invite'),
  );
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [role, setRole] = useState();
  const [doctorComplete, setDoctorComplete] = useState(false);
  const [invitationError, setInvitationError] = useState('');
  const [state, setState] = useState('loading');
  const [setup, setSetup] = useState();
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState();
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [ack, setAck] = useState(false);

  useEffect(() => {
    if (invitation) {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname,
      );
      return;
    }
    let mounted = true;
    staffStatus().then(
      ({ authenticationState }) => {
        if (mounted) setState(authenticationState);
      },
      (failure) => {
        if (mounted)
          setState(failure.status === 401 ? 'expired' : 'unavailable');
      },
    );
    return () => {
      mounted = false;
    };
  }, [invitation]);

  const enrolling = state === 'MFA_ENROLLMENT_REQUIRED';
  async function start() {
    setStarting(true);
    setError('');
    try {
      setSetup(await startStaffEnrollment());
    } catch (failure) {
      setError(
        t(
          failure.status === 401
            ? 'staffAuth.expired'
            : failure.status === 429
              ? 'staffAuth.rate'
              : 'staffAuth.invitation.setupUnavailable',
        ),
      );
    } finally {
      setStarting(false);
    }
  }
  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      const path = enrolling
        ? '/mfa/enrollment/confirm'
        : recovery
          ? '/mfa/recovery'
          : '/mfa/verify';
      const data = await verifyStaff(path, code.trim().toLowerCase());
      setCode('');
      setSetup(undefined);
      if (data?.recoveryCodes) {
        setDoctorComplete(data.authenticationState === 'DOCTOR_SETUP_COMPLETE');
        setRole(data.user?.role);
        setCodes(data.recoveryCodes);
      } else if (data)
        navigate(staffDestination(data.user.role), { replace: true });
    } catch (failure) {
      setError(
        t(
          failure.code === 'STAFF_SETUP_EXPIRED'
            ? 'staffAuth.expired'
            : failure.status === 429
              ? 'staffAuth.rate'
              : failure.status >= 500 || !failure.status
                ? 'staffAuth.invitation.setupUnavailable'
                : 'staffAuth.error',
        ),
      );
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([codes.join('\n')], { type: 'text/plain' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'manito-health-recovery-codes.txt';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function accept(event) {
    event.preventDefault();
    if (starting) return;
    const errors = fieldErrors(credentialSchemas.reset, {
      password,
      confirmation,
    });
    if (errors.password) {
      setInvitationError('INVITATION_PASSWORD_INVALID');
      return;
    }
    if (errors.confirmation) {
      setInvitationError('passwordMismatch');
      return;
    }
    setStarting(true);
    setInvitationError('');
    try {
      const response = await invitationWrite('/accept', {
        token: invitation,
        password,
      });
      setInvitation(null);
      setPassword('');
      setConfirmation('');
      setState(response.authenticationState);
    } catch (failure) {
      setInvitationError(
        failure.status === 404 && failure.code !== 'INVITATION_INVALID'
          ? 'setupUnavailable'
          : failure.code || 'SERVICE_UNAVAILABLE',
      );
    } finally {
      setStarting(false);
    }
  }

  if (invitation) {
    const prefix = 'staffAuth.invitation.';
    const passwordError =
      invitationError === 'INVITATION_PASSWORD_INVALID' &&
      fieldErrors(credentialSchemas.reset, { password, confirmation }).password;
    const unavailable = [
      'INVITATION_USED',
      'INVITATION_INVALID',
      'INVITATION_EXPIRED',
      'INVITATION_SETUP_UNAVAILABLE',
      'setupUnavailable',
    ].includes(invitationError);
    const recoveryAction = [
      'INVITATION_USED',
      'INVITATION_SETUP_UNAVAILABLE',
    ].includes(invitationError);
    return (
      <section className="space-y-4">
        <h1>{t('staffAuth.accept')}</h1>
        <p className="text-muted">{t(prefix + 'intro')}</p>
        <Alert description={t('staffAuth.simulation')} />
        {invitationError &&
          !['INVITATION_PASSWORD_INVALID', 'passwordMismatch'].includes(
            invitationError,
          ) && (
            <Alert
              variant="error"
              announce
              description={t(prefix + invitationError, {
                defaultValue: t(prefix + 'SERVICE_UNAVAILABLE'),
                ...passwordPolicy,
              })}
            />
          )}
        {recoveryAction && (
          <Link className="action" data-variant="outline" to="/login">
            {t(prefix + 'continueLogin')}
          </Link>
        )}
        {!unavailable && (
          <form className="space-y-4" noValidate onSubmit={accept}>
            <PasswordInput
              id="staff-password"
              label={t('auth.newPassword')}
              autoComplete="new-password"
              required
              value={password}
              disabled={starting}
              onChange={(event) => setPassword(event.target.value)}
              error={
                invitationError === 'INVITATION_PASSWORD_INVALID'
                  ? t(
                      passwordError
                        ? 'auth.error.' + passwordError
                        : prefix + invitationError,
                      passwordPolicy,
                    )
                  : undefined
              }
            />
            <NewPasswordRequirements value={password} />
            <PasswordInput
              id="staff-confirmation"
              label={t('auth.confirmPassword')}
              autoComplete="new-password"
              required
              value={confirmation}
              disabled={starting}
              onChange={(event) => setConfirmation(event.target.value)}
              error={
                invitationError === 'passwordMismatch'
                  ? t('staffAuth.passwordMismatch')
                  : undefined
              }
            />
            <Button
              type="submit"
              variant="primary"
              loading={starting}
              fullWidth
            >
              {t(starting ? prefix + 'submitting' : 'staffAuth.accept')}
            </Button>
          </form>
        )}
      </section>
    );
  }
  if (codes)
    return (
      <section className="space-y-4">
        <h1>
          {t(
            doctorComplete
              ? 'staffAuth.invitation.completed'
              : 'staffAuth.recoveryTitle',
          )}
        </h1>
        {doctorComplete && (
          <Alert
            variant="success"
            announce
            description={t('staffAuth.invitation.completedHelp')}
          />
        )}
        {(!doctorComplete || !ack) && (
          <>
            {' '}
            <p>{t('staffAuth.recoveryHelp')}</p>
            <ul className="grid gap-1 font-mono">
              {codes.map((item) => (
                <li className="break-all" key={item}>
                  {item}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  void navigator.clipboard
                    .writeText(codes.join('\n'))
                    .catch(() => setError(t('staffAuth.error')))
                }
              >
                {t('staffAuth.copy')}
              </Button>
              <Button onClick={download}>{t('staffAuth.download')}</Button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={ack}
            onChange={(event) => setAck(event.target.checked)}
          />
          {t('staffAuth.ack')}
        </label>
        <Button
          disabled={!ack}
          variant="primary"
          onClick={() =>
            navigate(doctorComplete ? '/login' : staffDestination(role), {
              replace: true,
            })
          }
        >
          {t(
            doctorComplete
              ? 'staffAuth.invitation.continueLogin'
              : 'staffAuth.goDashboard',
          )}
        </Button>
      </section>
    );
  return (
    <section className="space-y-4">
      <h1>{t(enrolling ? 'staffAuth.enroll' : 'staffAuth.verify')}</h1>
      {state === 'loading' && <p role="status">{t('ui.loading')}</p>}
      {state === 'expired' && (
        <Alert variant="error" announce description={t('staffAuth.expired')} />
      )}
      {state === 'unavailable' && (
        <Alert
          variant="error"
          announce
          description={t('staffAuth.invitation.setupUnavailable')}
        />
      )}
      {enrolling && !setup && (
        <Button variant="primary" loading={starting} onClick={start}>
          {t('staffAuth.start')}
        </Button>
      )}
      {setup && (
        <>
          <p>{t('staffAuth.scan')}</p>
          <img
            src={setup.qrImage}
            width="210"
            height="210"
            alt={t('staffAuth.qr')}
          />
          <p className="break-all font-mono">{setup.secret}</p>
        </>
      )}
      {(setup || state === 'MFA_VERIFICATION_REQUIRED') && (
        <form className="grid gap-3" onSubmit={submit}>
          <label htmlFor="staff-code">
            {t(recovery ? 'staffAuth.recoveryTitle' : 'staffAuth.code')}
          </label>
          <input
            id="staff-code"
            className="rounded-md border p-2"
            required
            value={code}
            onChange={(event) => setCode(event.target.value)}
            maxLength={recovery ? 32 : 6}
            minLength={recovery ? 32 : 6}
            inputMode={recovery ? 'text' : 'numeric'}
            autoComplete="one-time-code"
          />
          <Button type="submit" disabled={busy}>
            {t('staffAuth.verifyAction')}
          </Button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {state === 'MFA_VERIFICATION_REQUIRED' && (
          <Button
            onClick={() => {
              setRecovery(!recovery);
              setCode('');
              setError('');
            }}
          >
            {t(
              recovery ? 'staffAuth.useAuthenticator' : 'staffAuth.useRecovery',
            )}
          </Button>
        )}
        <Link className="underline" to="/login">
          {t('staffAuth.back')}
        </Link>
      </div>
    </section>
  );
}

export function StaffHome() {
  const { t } = useTranslation();
  const { user, logout } = useSession();
  const { '*': route = 'dashboard' } = useParams();
  const location = useLocation();
  const admin = user.role === 'ADMIN';
  const base = admin ? '/admin' : '/doctor';
  const notificationAccess = useNotificationRead(
    admin && !user.localPasswordOnly ? adminRoot + '/capability' : null,
  );
  const copy = (key) => t('staffAuth.portal.' + key);
  const live = (key) => t('staffAuth.live.' + key);
  const dashboardTitle = t(admin ? 'staffAuth.admin' : 'staffAuth.doctor');
  const groups = admin
    ? navigationGroups(t, 'staffAuth.live').map((group) => ({
        ...group,
        items: group.items
          .filter(
            ({ id }) =>
              id !== 'sms' &&
              (!user.localPasswordOnly ||
                !['appointments', 'services'].includes(id)),
          )
          .map((item) =>
            item.id === 'dashboard' ? { ...item, label: dashboardTitle } : item,
          ),
      }))
    : [
        {
          id: 'workspace',
          label: live('workspace'),
          items: [
            { id: 'dashboard', label: dashboardTitle, Icon: LayoutDashboard },
            ...[
              ['appointments', CalendarDays],
              ['patients', FolderHeart],
              ['consultations', ClipboardList],
              ['record-corrections', ClipboardList],
              ['profile', UsersRound],
              ['schedule', CalendarDays],
              ['availability-requests', ClipboardList],
              ['services', ClipboardList],
              ['settings', Settings],
            ].map(([id, Icon]) => ({
              id,
              Icon,
              label:
                id === 'consultations'
                  ? t('consultations.consultationHistory')
                  : id === 'record-corrections'
                    ? t('healthRecords.corrections')
                    : [
                          'profile',
                          'schedule',
                          'availability-requests',
                          'services',
                        ].includes(id)
                      ? t(
                          'serviceAccess.' +
                            {
                              profile: 'profile',
                              schedule: 'schedule',
                              'availability-requests': 'requests',
                              services: 'myServices',
                            }[id],
                        )
                      : live('modules.' + id),
            })),
          ],
        },
      ];
  if (admin)
    groups
      .find(({ id }) => id === 'administration')
      .items.splice(1, 0, {
        id: 'guardian-requests',
        label: t('guardianAccess.reviewTitle'),
        Icon: UsersRound,
      });
  if (admin)
    groups
      .find(({ id }) => id === 'administration')
      .items.splice(2, 0, {
        id: 'record-corrections',
        label: t('healthRecords.corrections'),
        Icon: ClipboardList,
      });
  if (admin && !user.localPasswordOnly)
    groups[0].items.splice(4, 0, {
      id: 'specialties',
      label: t('doctorManagement.specialties'),
      Icon: ClipboardList,
    });
  if (admin && !user.localPasswordOnly) {
    const items = groups[0].items;
    const serviceItem = items.findIndex(({ id }) => id === 'services');
    items[serviceItem] = {
      ...items[serviceItem],
      nested: true,
      label: t('serviceManagement.title'),
    };
    items.splice(serviceItem + 1, 0, {
      id: 'service-categories',
      label: t('serviceManagement.categoriesTitle'),
      Icon: ClipboardList,
    });
  }
  if (admin && !user.localPasswordOnly) {
    groups[0].items.push(
      {
        id: 'schedules',
        nested: true,
        label: t('schedules.title'),
        Icon: CalendarDays,
      },
      {
        id: 'availability-requests',
        nested: true,
        label: t('serviceAccess.requests'),
        Icon: ClipboardList,
      },
    );
  }
  if (notificationAccess.data?.available) {
    const items = groups[0].items;
    items.push({
      id: 'notifications',
      label: t('notificationManagement.title'),
      Icon: Bell,
    });
  }
  const navItems = groups.flatMap(({ items }) => items);
  const view = route || 'dashboard';
  const notificationView = Boolean(
    notificationAccess.data?.available &&
    /^notifications(?:\/(?:reminders|MH-N-\d{6,16}))?$/.test(view),
  );
  const patientView =
    admin && (view === 'patients' || view.startsWith('patients/'));
  const doctorPatientView =
    !admin && (view === 'patients' || view.startsWith('patients/'));
  const consultationView =
    !admin && (view === 'consultations' || view.startsWith('consultations/'));
  const correctionView = view === 'record-corrections';
  const invitationsView =
    admin &&
    (view === 'doctors/invitations' ||
      (view === 'doctors' &&
        new URLSearchParams(location.search).get('action') === 'add'));
  const managementView =
    admin &&
    !user.localPasswordOnly &&
    !invitationsView &&
    (view === 'doctors' ||
      /^doctors\/[^/]+$/.test(view) ||
      view === 'specialties');
  const serviceView =
    admin &&
    !user.localPasswordOnly &&
    (view === 'service-categories' ||
      view === 'services' ||
      /^services\/[^/]+$/.test(view));
  const doctorAppointmentView =
    !admin &&
    !user.localPasswordOnly &&
    /^appointments(?:\/(?:daily|weekly|unfinished|MH-A-\d{6,16}))?$/.test(view);
  const appointmentView =
    admin &&
    !user.localPasswordOnly &&
    /^appointments(?:\/(?:pending|review|calendar|MH-A-\d{6,16}))?$/.test(view);
  const scheduleView =
    admin &&
    !user.localPasswordOnly &&
    (view === 'schedules' || /^schedules\/[^/]+$/.test(view));
  const requestView =
    view === 'availability-requests' ||
    /^availability-requests\/[^/]+$/.test(view);
  const selfView = !admin && ['profile', 'schedule', 'services'].includes(view);
  const accessView = !user.localPasswordOnly && (requestView || selfView);
  const title = notificationView
    ? t('notificationManagement.title')
    : doctorAppointmentView
      ? t('doctorAppointments.title')
      : appointmentView
        ? t('adminAppointments.title')
        : accessView
          ? t(
              'serviceAccess.' +
                (requestView
                  ? 'requests'
                  : view === 'services'
                    ? 'myServices'
                    : view),
            )
          : scheduleView
            ? t('schedules.title')
            : serviceView
              ? t(
                  'serviceManagement.' +
                    (view === 'service-categories'
                      ? 'categoriesTitle'
                      : view === 'services'
                        ? 'title'
                        : 'detailTitle'),
                )
              : managementView
                ? t(
                    'doctorManagement.' +
                      (view === 'specialties'
                        ? 'specialties'
                        : view === 'doctors'
                          ? 'title'
                          : 'profile'),
                  )
                : invitationsView
                  ? t('doctorManagement.invite')
                  : consultationView
                    ? t(
                        view === 'consultations/new'
                          ? 'consultations.new'
                          : 'consultations.consultationHistory',
                      )
                    : correctionView
                      ? t('healthRecords.corrections')
                      : doctorPatientView
                        ? t(
                            'doctorRecords.' +
                              (view === 'patients' ? 'title' : 'recordTitle'),
                          )
                        : patientView
                          ? t(
                              'patientDirectory.' +
                                (view === 'patients/duplicates'
                                  ? 'duplicates'
                                  : view.endsWith('/edit')
                                    ? 'edit'
                                    : view === 'patients'
                                      ? 'title'
                                      : 'profile'),
                            )
                          : view === 'profile'
                            ? copy('profile')
                            : view === 'settings/security'
                              ? t('recoveryLive.accountSecurity')
                              : (navItems.find(({ id }) => id === view)
                                  ?.label ?? copy('unavailable'));
  const labels = {
    navigation: copy('navigation'),
    open: copy('open'),
    expand: copy('expand'),
    collapse: copy('collapse'),
    search: copy('search'),
    noResults: copy('noResults'),
    module: copy('pages'),
    account: copy('account'),
    role: t(admin ? 'staffAuth.ADMIN' : 'staffAuth.DOCTOR'),
    profile: copy('profile'),
    settings: t('recoveryLive.accountSecurity'),
    exit: t('session.signOut'),
  };
  const localPasswordOnly = Boolean(user.localPasswordOnly);
  let content;
  switch (view) {
    case 'dashboard':
      content = (
        <LiveStaffDashboard
          admin={admin}
          base={base}
          name={user.displayName}
          management={!localPasswordOnly}
        />
      );
      break;
    case 'reports':
      if (admin)
        content = (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <Analytics passwordOnly={localPasswordOnly} />
          </Suspense>
        );
      break;
    case 'profile':
      content = (
        <SectionCard title={user.displayName} description={labels.role} />
      );
      break;
    case 'settings':
    case 'settings/security':
      content = (
        <div className="mh-grid items-start">
          {!localPasswordOnly && (
            <Card>
              <StaffSecurity />
            </Card>
          )}
          <Card>
            <AccountSecurity heading={view !== 'settings/security'} />
          </Card>
        </div>
      );
      break;
    case 'doctors/invitations':
    case 'doctors':
      if (admin && (localPasswordOnly || invitationsView))
        content = (
          <>
            {invitationsView && (
              <Link className="underline" to="/admin/doctors">
                {t('doctorManagement.back')}
              </Link>
            )}
            {view === 'doctors' && invitationsView ? (
              <Navigate replace to="/admin/doctors/invitations?action=add" />
            ) : (
              <DoctorInvitations {...{ localPasswordOnly }} />
            )}
            {localPasswordOnly && (
              <Card>
                <StaffManagement doctorOnly {...{ localPasswordOnly }} />
              </Card>
            )}
          </>
        );
      break;
    case 'users':
      if (admin)
        content = (
          <Card>
            <StaffManagement {...{ localPasswordOnly }} />
          </Card>
        );
      break;
    case 'guardian-requests':
      if (admin) content = <GuardianReview passwordOnly={localPasswordOnly} />;
      break;
    case 'record-corrections':
      content = admin ? (
        <AdminRecordCorrections passwordOnly={localPasswordOnly} />
      ) : (
        <DoctorRecordCorrections />
      );
      break;
    case 'audit-logs':
      if (admin)
        content = (
          <Card>
            <StaffAudit />
          </Card>
        );
      break;
  }
  return (
    <PortalLayout
      base={base}
      title={title}
      subtitle={labels.role}
      identity={user.displayName}
      preferenceKey={base + '-authenticated-sidebar'}
      labels={labels}
      groups={groups}
      accountSettingsPath={base + '/settings/security'}
      entries={navItems.map(({ id, label }) => ({
        label,
        kind: 'module',
        path: base + '/' + id,
      }))}
      notifications={<StaffNotificationCenter />}
      onExit={() => void logout().catch(() => {})}
    >
      <div className="mx-auto flex max-w-[80rem] min-w-0 flex-col gap-5">
        <h1 className="text-page font-bold break-words">{title}</h1>
        {notificationView ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <AdminNotifications view={view} />
          </Suspense>
        ) : doctorAppointmentView ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <DoctorAppointmentWorkspace view={view} />
          </Suspense>
        ) : appointmentView ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <AppointmentManagement view={view} />
          </Suspense>
        ) : accessView ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <DoctorAccess {...{ admin, view }} />
          </Suspense>
        ) : scheduleView ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <DoctorSchedules view={view} />
          </Suspense>
        ) : serviceView ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <ServiceManagement view={view} back={location.state?.back} />
          </Suspense>
        ) : managementView ? (
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <DoctorManagement view={view} back={location.state?.back} />
          </Suspense>
        ) : consultationView ? (
          <Consultations view={view} />
        ) : doctorPatientView ? (
          <PatientClinicalRecords view={view} />
        ) : patientView ? (
          <PatientRecords view={view} passwordOnly={localPasswordOnly} />
        ) : (
          (content ?? (
            <SectionCard
              title={copy('unavailable')}
              description={live('moduleUnavailable')}
            />
          ))
        )}
      </div>
    </PortalLayout>
  );
}
