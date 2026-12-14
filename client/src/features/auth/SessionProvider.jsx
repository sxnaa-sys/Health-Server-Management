import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { Button } from '../../components/Button.jsx';
import { authWrite, currentAccount } from './login-api.js';

const Context = createContext(null);
const initial = { status: 'INITIALIZING' };
const signedOut = { status: 'UNAUTHENTICATED' };
export function useSession() {
  return useContext(Context);
}
function matched(path) {
  return /^\/(?:patient|admin|doctor|login|register)(?:\/|$)/.test(path);
}
export function SessionProvider({ children }) {
  const { pathname, search } = useLocation();
  const { t } = useTranslation();
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const current = useRef(initial);
  const sequence = useRef(0);
  const operation = useRef(false);
  const channel = useRef(null);
  const refreshWork = useRef(null);
  const needed =
    matched(pathname) &&
    !(
      import.meta.env.DEV && new URLSearchParams(search).get('preview') === '1'
    );
  const update = useCallback((next) => {
    current.current = next;
    setView(next);
  }, []);
  const establish = useCallback(
    (data) => {
      const at = Date.now();
      setNow(at);
      update({
        status: 'AUTHENTICATED',
        user: data.user,
        session: data.session,
        clockOffset: data.session.serverTime - at,
      });
    },
    [update],
  );
  const clear = useCallback(
    (status, broadcast) => {
      sequence.current++;
      update({ status });
      if (broadcast) channel.current?.postMessage(broadcast);
    },
    [update],
  );

  const endRevokedSession = useCallback(
    () => clear('UNAUTHENTICATED', 'signed-out'),
    [clear],
  );

  const refresh = useCallback(
    (block = false) => {
      if (
        operation.current ||
        ['LOGOUT_UNCONFIRMED', 'SESSION_EXPIRED'].includes(
          current.current.status,
        )
      )
        return;
      const epoch = sequence.current;
      if (refreshWork.current === epoch) return;
      refreshWork.current = epoch;
      if (block) update(initial);
      void currentAccount()
        .then(
          (data) => {
            if (epoch === sequence.current) establish(data);
          },
          (error) => {
            if (epoch !== sequence.current) return;
            if (error.code === 'SESSION_EXPIRED')
              clear('SESSION_EXPIRED', 'expired');
            else if (
              error.status === 401 ||
              error.status === 404 ||
              error.status === 403
            )
              update(signedOut);
            else update({ status: 'SERVICE_UNAVAILABLE' });
          },
        )
        .finally(() => {
          if (refreshWork.current === epoch) refreshWork.current = null;
        });
    },
    [clear, establish, update],
  );

  useEffect(() => {
    if (needed) refresh();
  }, [needed, refresh]);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const connection = new BroadcastChannel('manito-session-events');
    channel.current = connection;
    connection.onmessage = ({ data }) => {
      if (data === 'signed-out') clear('UNAUTHENTICATED');
      if (data === 'expired') {
        clear('INITIALIZING');
        refresh();
      }
      if (data === 'changed') {
        clear('INITIALIZING');
        refresh();
      }
    };
    return () => {
      channel.current = null;
      connection.close();
    };
  }, [clear, refresh]);
  useEffect(() => {
    if (!needed) return;
    const recheck = () => {
      if (!document.hidden) refresh(true);
    };
    const hide = (event) => {
      if (event.persisted && current.current.status === 'AUTHENTICATED')
        flushSync(() => clear('INITIALIZING'));
    };
    const show = (event) => {
      if (event.persisted) recheck();
    };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('pageshow', show);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('pageshow', show);
      window.removeEventListener('pagehide', hide);
    };
  }, [clear, needed, refresh]);

  const deadline =
    view.session &&
    Math.min(view.session.idleExpiresAt, view.session.absoluteExpiresAt);
  const remaining =
    deadline === undefined
      ? Infinity
      : deadline - (now + (view.clockOffset ?? 0));
  useEffect(() => {
    if (!deadline) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  useEffect(() => {
    if (deadline && remaining <= 0) clear('SESSION_EXPIRED', 'expired');
  }, [clear, deadline, remaining]);

  async function run(path, body) {
    if (operation.current) return;
    operation.current = true;
    const epoch = ++sequence.current;
    setBusy(true);
    if (path === '/logout') update({ status: 'SIGNING_OUT' });
    try {
      const data = await authWrite(path, body);
      if (epoch !== sequence.current) return;
      if (path === '/logout') clear('UNAUTHENTICATED', 'signed-out');
      else if (data.authenticationState === 'AUTHENTICATED') {
        establish(data);
        channel.current?.postMessage('changed');
      }
      return data;
    } catch (error) {
      if (epoch !== sequence.current) return;
      if (path === '/logout') clear('LOGOUT_UNCONFIRMED');
      if (path === '/session/continue') {
        if (error.status === 401 || error.status === 403)
          clear('SESSION_EXPIRED', 'expired');
        else setView((item) => ({ ...item, continuationError: true }));
      }
      throw error;
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  const state = {
    ...view,
    busy,
    refresh,
    login: (body) => run('/login', body),
    logout: () => run('/logout'),
    endRevokedSession,
    verifyStaff: (path, code) => run(path, { code }),
  };
  const warning =
    needed &&
    view.status === 'AUTHENTICATED' &&
    remaining > 0 &&
    remaining <= (view.user.role === 'PATIENT' ? 300000 : 120000);
  return (
    <Context.Provider value={state}>
      {children}
      {warning && (
        <Dialog
          open
          dismissible={false}
          title={t('session.warning')}
          description={t('session.warningHelp')}
        >
          <p className="mt-3">
            {t('session.remaining', { seconds: Math.ceil(remaining / 1000) })}
          </p>
          {view.continuationError && (
            <p role="alert">{t('session.unavailable')}</p>
          )}
          <div className="mh-inline mt-4">
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => void run('/session/continue').catch(() => {})}
            >
              {t('session.continue')}
            </Button>
            <Button
              disabled={busy}
              onClick={() => void run('/logout').catch(() => {})}
            >
              {t('session.signOut')}
            </Button>
          </div>
        </Dialog>
      )}
    </Context.Provider>
  );
}
