import { useEffect, useState } from 'react';
import {
  CalendarDays,
  CalendarRange,
  ClipboardList,
  FolderHeart,
  LayoutDashboard,
  NotebookPen,
  Settings,
  UserRound,
} from 'lucide-react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import {
  ErrorState,
  SkeletonCard,
} from '../../components/feedback/Feedback.jsx';
import { Drawer } from '../../components/overlays/Overlays.jsx';
import {
  PortalLayout,
  PortalNotificationTrigger,
} from '../../components/portal/PortalShell.jsx';
import { LanguageSelector } from '../../components/LanguageSelector.jsx';
import { AppointmentDetails, Appointments } from './Appointments.jsx';
import {
  base,
  Empty,
  Facts,
  Filter,
  PageHeading,
  Restricted,
  useDoctorCopy,
} from './common.jsx';
import { Dashboard } from './Dashboard.jsx';
import { doctor } from './fixtures.js';
import { Consultation, History, PatientRecord, Records } from './Records.jsx';
import { Schedule } from './Schedule.jsx';
import { createWorkspace } from './workspace.js';

const clinical = [
  ['dashboard', LayoutDashboard],
  ['appointments', CalendarDays],
  ['schedule', CalendarRange],
  ['patients', FolderHeart],
  ['consultations', ClipboardList],
];
const account = [
  ['profile', UserRound],
  ['settings', Settings],
];
const categoryIcons = {
  assignment: CalendarDays,
  scheduleChange: CalendarRange,
  documentation: NotebookPen,
};
const viewKey = 'manito-doctor-calendar-view';

function NotificationCenter({ workspace, act, mode }) {
  const { d, stamp } = useDoctorCopy();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const rows = ['loading', 'error'].includes(mode)
    ? []
    : workspace.notifications();
  const unread = rows.filter((notice) => !notice.read).length;
  const visible = rows.filter(({ category }) => !filter || category === filter);
  return (
    <Drawer
      title={d('notifications')}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <PortalNotificationTrigger
          label={d('notificationsCount', { count: unread })}
          count={unread}
        />
      }
    >
      <div className="mh-stack mt-3">
        <Filter
          label={d('category')}
          value={filter}
          onChange={setFilter}
          any={d('allCategories')}
          options={Object.keys(categoryIcons).map((id) => [
            id,
            d(`notice.${id}.title`),
          ])}
        />
        <Button disabled={!unread} onClick={() => act('markAllRead')}>
          {d('markAll')}
        </Button>
        {mode === 'loading' ? (
          <p role="status">{d('loading')}</p>
        ) : mode === 'error' ? (
          <ErrorState title={d('error')} />
        ) : visible.length ? (
          <ul className="doctor-list">
            {visible.map((item) => {
              const Icon = categoryIcons[item.category];
              return (
                <li key={item.id} className="doctor-notification">
                  <Icon size={19} aria-hidden="true" className="doctor-icon" />
                  <div className="mh-stack gap-1">
                    <Link
                      className="font-bold underline"
                      to={`${base}/${item.path}`}
                      onClick={() => {
                        act('markRead', item.id);
                        setOpen(false);
                      }}
                    >
                      {d(`notice.${item.category}.title`)}
                    </Link>
                    <p className="text-small">
                      {d(`notice.${item.category}.description`)}
                    </p>
                    <p className="text-caption text-muted">
                      {stamp(item.at)} · {d(item.read ? 'read' : 'unread')}
                    </p>
                    {!item.read && (
                      <Button onClick={() => act('markRead', item.id)}>
                        {d('markRead')}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty label="emptyNotifications" />
        )}
      </div>
    </Drawer>
  );
}

function AccountPage({ profile, view, setView }) {
  const { d } = useDoctorCopy();
  return (
    <>
      <PageHeading
        title={d(`nav.${profile ? 'profile' : 'settings'}`)}
        description={d('accountIntro')}
      />
      <SectionCard title={profile ? doctor.name : d('preferences')}>
        {profile && (
          <Facts
            rows={[
              [d('reference'), doctor.id],
              [d('roleLabel'), d('role')],
              [d('statusLabel'), d('activeAccount')],
            ]}
          />
        )}
        <div className="doctor-filters mt-3">
          <LanguageSelector />
          {!profile && (
            <Filter
              label={d('calendarView')}
              value={view}
              onChange={setView}
              options={['day', 'week'].map((id) => [id, d(id)])}
            />
          )}
        </div>
        {!profile && (
          <p className="text-small text-muted mt-3">{d('preferencesHelp')}</p>
        )}
      </SectionCard>
      <SectionCard title={d('security')} description={d('securityHelp')} />
    </>
  );
}

export default function DoctorPreview() {
  const { d } = useDoctorCopy();
  const navigate = useNavigate();
  const { '*': path = '' } = useParams();
  const { pathname } = useLocation();
  const [section, id, extra] = path.split('/');
  const [populated] = useState(() => createWorkspace());
  const [empty] = useState(() => createWorkspace(undefined, true));
  const [mode, setMode] = useState('populated');
  const [now, setNow] = useState(() => new Date());
  const [edits, setEdits] = useState({});
  const [message, setMessage] = useState(null);
  const [view, changeView] = useState(() => {
    try {
      return localStorage.getItem(viewKey) === 'week' ? 'week' : 'day';
    } catch {
      return 'day';
    }
  });
  const dirty = Object.keys(edits).length > 0;
  useEffect(() => {
    if (!dirty) return;
    function warn(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  function setView(value) {
    changeView(value);
    try {
      localStorage.setItem(viewKey, value);
    } catch {
      /* preference is optional */
    }
  }
  function act(method, ...args) {
    const result = workspace[method](...args);
    setNow(new Date());
    if (
      result?.error ||
      ['start', 'save', 'complete', 'noShow', 'request'].includes(method)
    )
      setMessage({
        key: result?.error ?? `success.${method}`,
        error: Boolean(result?.error),
      });
    return result;
  }
  function exit() {
    if (dirty && !window.confirm(d('confirmDiscard'))) return;
    setEdits({});
    navigate('/', { replace: true });
  }
  const workspace = mode === 'empty' ? empty : populated;
  const known = [...clinical, ...account].map(([key]) => key);
  if (!section) return <Navigate replace to={`${base}/dashboard`} />;
  const valid =
    known.includes(section) &&
    extra === undefined &&
    (!id || ['appointments', 'patients', 'consultations'].includes(section));
  const groups = [
    ['clinical', clinical],
    ['accountGroup', account],
  ].map(([group, items]) => ({
    id: group,
    label: d(group),
    items: items.map(([key, Icon]) => ({
      id: key,
      label: d(`nav.${key}`),
      Icon,
      nested: true,
    })),
  }));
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
      'exit',
    ].map((key) => [key, d(key)]),
  );
  labels.profile = d('nav.profile');
  labels.settings = d('nav.settings');
  const entries = groups.flatMap(({ items }) =>
    items.map((item) => ({
      path: `${base}/${item.id}`,
      label: item.label,
      kind: 'module',
    })),
  );
  if (mode === 'populated') {
    for (const [kind, records] of [
      ['patients', workspace.patients()],
      ['appointments', workspace.appointments()],
      ['consultations', workspace.consultations()],
    ])
      entries.push(
        ...records.map(({ id, name }) => ({
          path: `${base}/${kind}/${id}`,
          label: `${id} · ${name}`,
          kind: 'record',
        })),
      );
  }
  const props = { workspace, now, act, id, identity: doctor };
  const pages = {
    dashboard: <Dashboard {...props} />,
    appointments: id ? (
      <AppointmentDetails {...props} />
    ) : (
      <Appointments {...props} />
    ),
    schedule: <Schedule {...props} {...{ view, setView }} />,
    patients: id ? <PatientRecord {...props} /> : <Records {...props} />,
    consultations: id ? (
      <Consultation key={id} {...props} {...{ edits, setEdits }} />
    ) : (
      <History {...props} />
    ),
    profile: <AccountPage profile />,
    settings: <AccountPage {...{ view, setView }} />,
  };
  return (
    <PortalLayout
      base={base}
      groups={groups}
      entries={entries}
      labels={labels}
      subtitle={d('rhu')}
      title={d(valid ? `nav.${section}` : 'restricted')}
      identity={doctor.name}
      notifications={<NotificationCenter {...{ workspace, act, mode }} />}
      onExit={exit}
      preferenceKey="manito-doctor-sidebar"
    >
      <div className="doctor-workspace mh-stack">
        <aside className="doctor-preview-bar" aria-label={d('preview')}>
          <div>
            <p className="font-bold">{d('preview')}</p>
            <p className="text-small text-muted">{d('previewHelp')}</p>
          </div>
          <Filter
            label={d('scenario')}
            value={mode}
            onChange={(next) => {
              setMessage(null);
              setMode(next);
            }}
            options={['populated', 'empty', 'loading', 'error'].map((value) => [
              value,
              d(`scenarioName.${value}`),
            ])}
          />
        </aside>
        {dirty && !id && (
          <p className="doctor-notice" role="status">
            {d('unsavedElsewhere')}
          </p>
        )}
        {message && (
          <p
            className="doctor-notice"
            role={message.error ? 'alert' : 'status'}
          >
            {d(message.key)}
          </p>
        )}
        {!valid ? (
          <Restricted />
        ) : mode === 'loading' ? (
          <div role="status" aria-busy="true">
            <PageHeading
              title={d(`nav.${section}`)}
              description={d('loading')}
            />
            <div className="doctor-metrics mt-4">
              {Array.from(
                { length: section === 'dashboard' ? 4 : 2 },
                (_, index) => (
                  <SkeletonCard key={index} />
                ),
              )}
            </div>
          </div>
        ) : mode === 'error' ? (
          <ErrorState
            heading="h1"
            title={d('error')}
            description={d('retryHelp')}
            primaryAction={
              <Button onClick={() => setMode('populated')}>{d('retry')}</Button>
            }
          />
        ) : (
          <div key={pathname} className="mh-stack min-w-0">
            {pages[section]}
          </div>
        )}
      </div>
    </PortalLayout>
  );
}
