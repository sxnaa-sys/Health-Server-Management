import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Badge } from '../../components/data-display/Identity.jsx';
import { Select } from '../../components/forms/Selection.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { patientAdminWrite } from '../auth/login-api.js';
import {
  Pagination,
  ReadFeedback,
  patientRoot,
  preferencesRoot,
  queryPath,
  useNotificationCopy,
  useNotificationRead,
} from './shared.jsx';

export function AppointmentInbox({ profile, onCountChange, onDenied }) {
  const { n, instant, failure } = useNotificationCopy();
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [active, setActive] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const controller = useRef(null);
  const detailTrigger = useRef(null);
  const patientId = profile?.id;
  const canView = Boolean(
    patientId &&
    (profile.kind === 'own' ||
      profile.approvedScopes?.includes('VIEW_APPOINTMENTS')),
  );
  const list = useNotificationRead(
    canView ? queryPath(patientRoot, { patientId, filter, page }) : null,
    revision,
    60_000,
  );
  const detail = useNotificationRead(
    canView && active
      ? queryPath(patientRoot + '/' + active, { patientId })
      : null,
  );
  const denied =
    list.error?.status === 403 ||
    (canView && list.error?.code === 'NOTIFICATION_NOT_FOUND') ||
    detail.error?.status === 403 ||
    detail.error?.code === 'NOTIFICATION_NOT_FOUND';
  useEffect(() => {
    if (denied) onDenied?.();
  }, [denied, onDenied]);
  useEffect(() => () => controller.current?.abort(), []);
  async function update(path, body, method, done) {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setMessage('');
    try {
      const result = await patientAdminWrite(
        path,
        { patientId, ...body },
        method,
        request.signal,
      );
      if (request.signal.aborted) return;
      setRevision((value) => value + 1);
      onCountChange();
      done?.(result);
    } catch (error) {
      if (!request.signal.aborted) {
        if (error.status === 403 || error.code === 'NOTIFICATION_NOT_FOUND') {
          setActive(null);
          setRevision((value) => value + 1);
          onDenied?.();
        }
        setMessage(failure(error));
      }
    } finally {
      if (!request.signal.aborted) setBusy(false);
      controller.current = null;
    }
  }
  const mark = (id, read, done) =>
    update(patientRoot + '/' + id + '/read', { read }, 'PATCH', done);
  const loaded = detail.data;
  useEffect(() => {
    if (!loaded || loaded.readAt || controller.current) return;
    // Opening the dialog obtains authorization with GET, then writes read state.
    void mark(loaded.id, true);
    // The detail is the read boundary, so a refresh or unrelated state change cannot mark it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);
  if (
    list.error?.status === 404 &&
    list.error?.code !== 'NOTIFICATION_NOT_FOUND'
  )
    return null;
  return (
    <SectionCard
      title={
        profile?.kind === 'dependent'
          ? n('childInbox', { name: profile.displayName })
          : n('inbox')
      }
    >
      {!canView || denied ? (
        <p role="status">{n('profileUnavailable')}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <Select
              label={n('filter')}
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
                setPage(1);
                setActive(null);
              }}
              options={['all', 'unread'].map((key) => ({
                value: key,
                label: n(key),
              }))}
            />
            <Button
              variant="outline"
              onClick={() => {
                setRevision((value) => value + 1);
                onCountChange();
              }}
            >
              {n('refresh')}
            </Button>
            <Button
              variant="outline"
              disabled={busy || !list.data?.rows.length}
              onClick={() =>
                update(patientRoot + '/read-all', {}, 'POST', (result) =>
                  setMessage(n(result.remaining ? 'moreUnread' : 'markedAll')),
                )
              }
            >
              {n('markAll')}
            </Button>
          </div>
          {message && <p role="status">{message}</p>}
          <ReadFeedback state={list}>
            <ul className="grid gap-3">
              {list.data?.rows.map((row) => (
                <li
                  key={row.id}
                  className="rounded-lg border border-border p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{n('type.' + row.type)}</strong>
                    <Badge variant={row.readAt ? 'neutral' : 'information'}>
                      {n(row.readAt ? 'read' : 'unread')}
                    </Badge>
                  </div>
                  <p>
                    {row.appointmentReference} · {instant(row.occurredAt)}
                  </p>
                  {row.historical && <p>{n('historical')}</p>}
                  <Button
                    variant="ghost"
                    aria-haspopup="dialog"
                    disabled={busy}
                    onClick={(event) => {
                      detailTrigger.current = event.currentTarget;
                      setActive(row.id);
                    }}
                  >
                    {n('open')}
                  </Button>
                </li>
              ))}
            </ul>
          </ReadFeedback>
          {list.data && (page > 1 || list.data.hasMore) && (
            <Pagination
              {...{ page }}
              hasMore={list.data.hasMore}
              onPage={setPage}
            />
          )}
        </div>
      )}
      <Dialog
        title={n(loaded ? 'type.' + loaded.type : 'notice')}
        open={Boolean(active && !denied)}
        onCloseAutoFocus={(event) => {
          if (!detailTrigger.current?.isConnected) return;
          event.preventDefault();
          detailTrigger.current.focus();
        }}
        onOpenChange={(open) => {
          if (!open) setActive(null);
        }}
      >
        <ReadFeedback state={detail}>
          {loaded && (
            <div className="grid gap-2">
              <p>
                {loaded.appointmentReference} · {instant(loaded.occurredAt)}
              </p>
              {loaded.start && (
                <p>{n('scheduledFor', { date: instant(loaded.start) })}</p>
              )}
              {loaded.historical && <p>{n('historicalHelp')}</p>}
              {loaded.canViewAppointment && (
                <Link
                  className="action"
                  data-variant="outline"
                  to={
                    (profile.kind === 'dependent'
                      ? '/patient/child-appointments/'
                      : '/patient/appointments/') + loaded.appointmentReference
                  }
                  state={
                    profile.kind === 'dependent'
                      ? { childProfileId: profile.id }
                      : undefined
                  }
                >
                  {n('viewAppointment')}
                </Link>
              )}
              <Button
                disabled={busy}
                onClick={() => mark(loaded.id, false, () => setActive(null))}
              >
                {n('markUnread')}
              </Button>
            </div>
          )}
        </ReadFeedback>
      </Dialog>
    </SectionCard>
  );
}

export function NotificationPreferences() {
  const { n, t, failure } = useNotificationCopy();
  const [revision, setRevision] = useState(0);
  const [action, setAction] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const state = useNotificationRead(preferencesRoot, revision);
  const preference = state.data;
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  async function save(path, body, method = 'POST') {
    if (request.current) return;
    const current = new AbortController();
    request.current = current;
    setBusy(true);
    setMessage('');
    try {
      await patientAdminWrite(
        preferencesRoot + path,
        body,
        method,
        current.signal,
      );
      if (current.signal.aborted) return;
      setRevision((value) => value + 1);
      setAction('');
      setConfirmed(false);
      setMessage(n('saved'));
    } catch (error) {
      if (!current.signal.aborted) setMessage(failure(error));
    } finally {
      if (!current.signal.aborted) setBusy(false);
      request.current = null;
    }
  }
  return (
    <SectionCard title={n('preferences')}>
      <ReadFeedback state={state}>
        {preference && (
          <div className="grid gap-4">
            <p>{n('guardianPreference')}</p>
            <div>
              <strong>{n('disclosureTitle')}</strong>
              <p>{n('disclosureAllow')}</p>
              <p>{n('disclosureWithdraw')}</p>
              <p>{n('disclosureSimulation')}</p>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-3">
              <dt>{n('destination')}</dt>
              <dd>{preference.maskedDestination ?? n('noDestination')}</dd>
              <dt>{n('verification')}</dt>
              <dd>{n(preference.verified ? 'verified' : 'unverified')}</dd>
              <dt>{n('eligibility')}</dt>
              <dd>
                {n(preference.eligibleDestination ? 'eligible' : 'ineligible')}
              </dd>
              <dt>{n('permission')}</dt>
              <dd>
                {n(preference.permissionGranted ? 'granted' : 'notGranted')}
              </dd>
            </dl>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                disabled={
                  busy ||
                  (!preference.eligibleDestination &&
                    !preference.permissionGranted)
                }
                onClick={() => {
                  setConfirmed(false);
                  setAction(
                    preference.permissionGranted ? 'withdraw' : 'grant',
                  );
                }}
              >
                {n(preference.permissionGranted ? 'withdraw' : 'grant')}
              </Button>
              <Link
                className="action"
                data-variant="outline"
                to="/patient/settings/security"
              >
                {n('contactSettings')}
              </Link>
            </div>
            <div className="max-w-sm">
              <Select
                label={n('language')}
                value={preference.language ?? ''}
                placeholder={n('defaultLanguage', {
                  language: n('locale.' + preference.applicationLanguage),
                })}
                disabled={busy}
                onChange={(event) =>
                  save(
                    '/language',
                    { language: event.target.value || null },
                    'PATCH',
                  )
                }
                options={[
                  { value: 'en', label: n('locale.en') },
                  { value: 'fil', label: n('locale.fil') },
                ]}
              />
            </div>
          </div>
        )}
      </ReadFeedback>
      {message && <p role="status">{message}</p>}
      <Dialog
        title={n(action === 'withdraw' ? 'withdraw' : 'disclosureTitle')}
        open={Boolean(action)}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setAction('');
            setConfirmed(false);
          }
        }}
      >
        <div className="grid gap-3">
          <p>
            {n(
              action === 'withdraw' ? 'disclosureWithdraw' : 'disclosureAllow',
            )}
          </p>
          {action === 'grant' && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              {n('affirmPermission')}
            </label>
          )}
          {message && <p role="status">{message}</p>}
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={busy || (action === 'grant' && !confirmed)}
              onClick={() =>
                save(
                  '/' + action,
                  action === 'grant'
                    ? {
                        confirmed,
                        disclosureVersion: preference.disclosureVersion,
                      }
                    : {},
                )
              }
            >
              {n(action === 'withdraw' ? 'withdraw' : 'grant')}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setAction('')}
            >
              {t('ui.cancel')}
            </Button>
          </div>
        </div>
      </Dialog>
    </SectionCard>
  );
}
