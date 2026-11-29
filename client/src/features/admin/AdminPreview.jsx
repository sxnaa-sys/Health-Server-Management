import { useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PortalLayout } from '../../components/portal/PortalShell.jsx';
import {
  ToastViewport,
  useToasts,
} from '../../components/feedback/Feedback.jsx';
import { NotFoundPage } from '../../pages/NotFoundPage.jsx';
import { operationalCalendarDate } from '../../utils/date-time.js';
import { Dashboard } from './Dashboard.jsx';
import { ModulePage } from './Modules.jsx';
import {
  AdminNotificationCenter,
  base,
  modules,
  navigationGroups,
  searchEntries,
} from './Navigation.jsx';
import {
  demoAdmin,
  getNotifications,
  makePreviewData,
  reviewAppointment,
} from './preview-service.js';
import {
  getDashboardOverview,
  manilaTimestamp,
  reportingRange,
} from './reporting.js';

const emptyData = {
  appointments: [],
  patients: [],
  doctors: [],
  reminders: [],
  users: [],
  audit: [],
};

export default function AdminPreview() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { '*': kind } = useParams();
  const { search } = useLocation();
  const [today] = useState(operationalCalendarDate);
  const [data, setData] = useState(() => makePreviewData(today));
  const [read, setRead] = useState([]);
  const [mode, changeMode] = useState('populated');
  const [period, setPeriod] = useState(() => ({
    preset: 'month',
    range: reportingRange('month', today),
  }));
  const { toasts, addToast, dismissToast } = useToasts();
  const visible = mode === 'populated' ? data : emptyData;
  const overview = useMemo(
    () => getDashboardOverview(visible, period.range, today),
    [visible, period.range, today],
  );

  function onReview(id, decision) {
    const instant = new Date();
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Manila',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(instant);
    const at = manilaTimestamp(operationalCalendarDate(instant), time);
    setData((current) => reviewAppointment(current, id, decision, at));
    addToast({ variant: 'success', title: t('admin.reviewSaved') });
  }
  function toggleAccount(id) {
    setData((current) => ({
      ...current,
      users: current.users.map((row) =>
        row.id === id
          ? { ...row, status: row.status === 'active' ? 'inactive' : 'active' }
          : row,
      ),
    }));
    addToast({ variant: 'success', title: t('admin.accountSaved') });
  }
  const labels = Object.fromEntries(
    [
      'navigation',
      'open',
      'expand',
      'collapse',
      'search',
      'noResults',
      'module',
      'record',
      'account',
      'role',
      'profile',
      'settings',
      'exit',
    ].map((key) => [key, t(`admin.shell.${key}`)]),
  );
  const content = {
    base,
    overview,
    period,
    setPeriod,
    today,
    mode,
    changeMode,
    onReview,
  };
  if (!kind) return <Navigate to={`${base}/dashboard`} replace />;
  if (!modules.some(([id]) => id === kind)) return <NotFoundPage />;

  return (
    <PortalLayout
      base={base}
      preferenceKey="manito-admin-sidebar"
      groups={navigationGroups(t)}
      subtitle={t('admin.role')}
      title={t(`admin.modules.${kind}`)}
      entries={searchEntries(t, visible)}
      identity={demoAdmin}
      labels={labels}
      onExit={() => navigate('/login', { replace: true })}
      notifications={
        <AdminNotificationCenter
          items={mode === 'populated' ? getNotifications(data, today) : []}
          {...{ read, setRead }}
          loading={mode === 'loading'}
        />
      }
    >
      {kind === 'dashboard' ? (
        <Dashboard {...content} />
      ) : (
        <ModulePage
          key={kind + search}
          {...content}
          kind={kind}
          data={visible}
          toggleAccount={toggleAccount}
        />
      )}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </PortalLayout>
  );
}
