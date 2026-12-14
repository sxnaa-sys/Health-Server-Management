import { Button } from '../../components/Button.jsx';
import { PatientHeader, PatientNavigation } from './PatientChrome.jsx';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router';
import {
  ErrorState,
  SkeletonCard,
} from '../../components/feedback/Feedback.jsx';
import {
  AppointmentDetails,
  Appointments,
  Dashboard,
} from './Appointments.jsx';
import {
  ChildRegistration,
  Help,
  Notifications,
  Profile,
  Records,
  Settings,
} from './Account.jsx';
import { Booking } from './Booking.jsx';
import { base, Heading, Restricted, usePatientCopy } from './ui.jsx';
import { account, createPatientWorkspace } from './workspace.js';
import './patient.css';

const closedEntries = new Set();

export default function PatientPreview() {
  const { p } = usePatientCopy();
  const navigate = useNavigate();
  const location = useLocation();
  const { '*': path = '' } = useParams();
  const [section, id, extra] = path.split('/');
  const [populated] = useState(() => createPatientWorkspace());
  const [empty] = useState(() => createPatientWorkspace(undefined, true));
  const [mode, setMode] = useState('populated');
  const [now, setNow] = useState(() => new Date());
  const [message, setMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const [version, update] = useState(0);
  const visited = useRef(new Set());
  const main = useRef(null);
  const lastPath = useRef(location.pathname);
  useEffect(() => {
    if (lastPath.current === location.pathname) return;
    lastPath.current = location.pathname;
    main.current?.focus({ preventScroll: true });
    main.current?.parentElement?.scrollIntoView?.({ block: 'start' });
  }, [location.pathname]);
  const workspace = mode === 'empty' ? empty : populated;
  const isClosed = closedEntries.has(location.key);
  useEffect(() => {
    if (!isClosed) visited.current.add(location.key);
  }, [location.key, isClosed]);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function guard() {
    return !dirty || window.confirm(p('discard'));
  }
  function exit() {
    if (!guard()) return;
    for (const key of visited.current)
      if (key !== 'default') closedEntries.add(key);
    setDirty(false);
    navigate('/', { replace: true });
  }
  function run(method, ...args) {
    return runFor(workspace, method, ...args);
  }
  function runFor(scope, method, ...args) {
    const result = scope[method](...args);
    setNow(new Date());
    if (
      !result?.error &&
      [
        'change',
        'respond',
        'requestDependent',
        'requestContact',
        'requestCorrection',
      ].includes(method)
    )
      setMessage(`success.${method}`);
    if (result?.error && ['change', 'respond'].includes(method))
      setMessage(result.error);
    return result;
  }
  if (isClosed) return <Navigate replace to="/" />;
  if (!section) return <Navigate replace to={`${base}/dashboard`} />;
  const known = [
    'dashboard',
    'appointments',
    'records',
    'child-appointments',
    'notifications',
    'profile',
    'settings',
    'help',
  ];
  const valid =
    known.includes(section) &&
    !extra &&
    (!id ||
      ['appointments', 'records', 'child-appointments'].includes(section) ||
      (section === 'settings' && id === 'reminders'));
  const props = { workspace, now, run, id, exit };
  const booking = section === 'appointments' && id === 'new';
  const pages = {
    dashboard: <Dashboard {...props} />,
    appointments: booking ? (
      <Booking {...props} setDirty={setDirty} />
    ) : id ? (
      <AppointmentDetails {...props} />
    ) : (
      <Appointments {...props} />
    ),
    records: <Records {...props} />,
    'child-appointments': (
      <PreviewChildAppointments
        key={mode}
        {...{ workspace, now, id, guard, navigate, run, runFor, setDirty }}
      />
    ),
    notifications: (
      <>
        <Notifications {...props} />
        {workspace.eligibleChildren().map(({ id }) => {
          const child = workspace.forChild(id);
          return (
            <Notifications
              key={id}
              child
              workspace={child}
              run={(...args) => runFor(child, ...args)}
            />
          );
        })}
      </>
    ),
    profile: <Profile {...props} />,
    settings: <Settings {...props} reminders={id === 'reminders'} />,
    help: <Help />,
  };
  const unread =
    mode === 'loading' || mode === 'error'
      ? 0
      : workspace.notifications().filter(({ read }) => !read).length;
  return (
    <div
      className="patient-layout"
      onClickCapture={(event) => {
        const link = event.target.closest('a[href]');
        if (link && link.pathname !== location.pathname && !guard()) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <a href="#patient-main" className="skip-link">
        {p('skip')}
      </a>
      <PatientHeader
        {...{ unread, guard, exit, base, p }}
        identity={account.name}
        exitLabel={p('exit')}
      />
      <main
        ref={main}
        className="patient-main mh-stack"
        id="patient-main"
        tabIndex={-1}
      >
        <aside className="patient-context" aria-label={p('preview')}>
          <div>
            <p className="font-bold">{p('preview')}</p>
            <p className="text-muted">{p('previewHelp')}</p>
          </div>
          <label className="patient-filter">
            {p('scenario')}
            <select
              className="mh-control"
              value={mode}
              onChange={(event) => {
                if (!guard()) return;
                setMessage('');
                setMode(event.target.value);
                update((value) => value + 1);
              }}
            >
              {['populated', 'empty', 'loading', 'error'].map((value) => (
                <option key={value} value={value}>
                  {p(`mode.${value}`)}
                </option>
              ))}
            </select>
          </label>
        </aside>
        {message && (
          <p
            role={message.startsWith('success.') ? 'status' : 'alert'}
            className="patient-note"
          >
            {p(message)}
          </p>
        )}
        {!valid ? (
          <Restricted />
        ) : mode === 'loading' ? (
          <div role="status" aria-busy="true" className="mh-stack">
            <Heading>{p('loading')}</Heading>
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : mode === 'error' ? (
          <ErrorState
            heading="h1"
            title={p('error')}
            description={p('retryHelp')}
            primaryAction={
              <Button onClick={() => setMode('populated')}>{p('retry')}</Button>
            }
          />
        ) : (
          <div
            key={`${section === 'child-appointments' ? section : location.pathname}-${version}`}
            className="mh-stack min-w-0"
          >
            {pages[section]}
          </div>
        )}
      </main>
      <PatientNavigation small {...{ base, p }} />
    </div>
  );
}

function PreviewChildAppointments({
  workspace,
  now,
  id,
  guard,
  navigate,
  run,
  runFor,
  setDirty,
}) {
  const { p } = usePatientCopy();
  const { state } = useLocation();
  const [selected, choose] = useState(state?.childProfileId ?? '');
  const child = workspace.forChild(selected);
  const appointmentSection = 'child-appointments';
  const props = {
    workspace: child,
    now,
    id,
    appointmentSection,
    run: (...args) => runFor(child, ...args),
  };
  return (
    <>
      <Heading description={p('guardianHelp')}>
        {p('nav.child-appointments')}
      </Heading>
      <ChildRegistration run={run} />
      <label className="patient-filter">
        {p('chooseChild')}
        <select
          className="mh-control"
          value={selected}
          onChange={(event) => {
            if (!guard()) return;
            choose(event.target.value);
            setDirty(false);
            navigate(base + '/child-appointments', { replace: true });
          }}
        >
          <option value="">{p('chooseChild')}</option>
          {workspace.eligibleChildren().map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {child && (
        <div key={selected + ':' + id} className="mh-stack">
          {id === 'new' ? (
            <Booking {...props} setDirty={setDirty} />
          ) : id ? (
            <AppointmentDetails {...props} />
          ) : (
            <Appointments {...props} />
          )}
        </div>
      )}
    </>
  );
}
