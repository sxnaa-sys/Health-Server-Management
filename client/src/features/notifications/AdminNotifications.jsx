import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Badge } from '../../components/data-display/Identity.jsx';
import { DataTable } from '../../components/data-display/Table.jsx';
import { FormField } from '../../components/forms/Fields.jsx';
import { Select } from '../../components/forms/Selection.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { patientAdminWrite } from '../auth/login-api.js';
import {
  adminRoot,
  Pagination,
  queryPath,
  ReadFeedback,
  scheduleStates,
  states,
  types,
  useNotificationCopy,
  useNotificationRead,
} from './shared.jsx';

const reasonChoices = [
  'INTERRUPTED_PROCESSING',
  'AUTHORIZED_REVIEW',
  'DUE_WORK',
];
const field = (id, label, cell) => ({ id, header: label, cell });

function Filters({ schedules, dateRange, onApply }) {
  const { n, options } = useNotificationCopy();
  const statusOptions = options(schedules ? scheduleStates : states, 'state');
  function submit(event) {
    event.preventDefault();
    onApply(Object.fromEntries(new FormData(event.currentTarget)));
  }
  return (
    <form
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 items-end"
      onSubmit={submit}
    >
      {!schedules && (
        <FormField label={n('referenceSearch')}>
          {(attrs) => (
            <input
              {...attrs}
              name="search"
              className="mh-control"
              maxLength={22}
              autoComplete="off"
            />
          )}
        </FormField>
      )}
      <Select
        label={n('status')}
        name="status"
        options={statusOptions}
        placeholder={n('all')}
      />
      {!schedules && (
        <>
          <Select
            label={n('notificationType')}
            name="type"
            options={options(types, 'type')}
            placeholder={n('all')}
          />
          <Select
            label={n('recipient')}
            name="recipientKind"
            options={options(['PATIENT', 'GUARDIAN'], 'recipientKind')}
            placeholder={n('all')}
          />
          <Select
            label={n('language')}
            name="language"
            options={options(['en', 'fil'], 'locale')}
            placeholder={n('all')}
          />
        </>
      )}
      {schedules && (
        <FormField label={n('offset')}>
          {(attrs) => (
            <input
              {...attrs}
              name="offset"
              type="number"
              min={1}
              max={10080}
              className="mh-control"
            />
          )}
        </FormField>
      )}
      {['from', 'until'].map((name) => (
        <FormField label={n(name)} key={name}>
          {(attrs) => (
            <input
              {...attrs}
              type="date"
              name={name}
              className="mh-control"
              defaultValue={dateRange?.[name]}
            />
          )}
        </FormField>
      ))}
      <Select
        label={n('pageSize')}
        name="limit"
        defaultValue="25"
        options={[25, 50, 100].map((value) => ({
          value,
          label: String(value),
        }))}
      />
      <Button type="submit" variant="outline">
        {n('apply')}
      </Button>
    </form>
  );
}

function Directory({ schedules }) {
  const { n, instant } = useNotificationCopy();
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const root = adminRoot + (schedules ? '/reminders' : '');
  const state = useNotificationRead(
    queryPath(root, { ...filters, page }),
    revision,
    60_000,
  );
  const data = state.data;
  const title = n(schedules ? 'schedules' : 'delivery');
  const identity = (row) => (schedules ? row.id : row.reference);
  const openDetail = (row) => (
    <Link className="underline" to={adminRoot + '/' + row.reference}>
      {row.reference}
    </Link>
  );
  const stateCell = (row) => (
    <Badge variant={row.status === 'SIMULATED' ? 'success' : 'neutral'}>
      {n('state.' + row.status)}
    </Badge>
  );
  const scheduleColumns = [
    field('id', n('reference'), (row) => (
      <span className="break-all">{row.id}</span>
    )),
    field('appointmentReference', n('appointment')),
    field('sourceId', n('source'), (row) => (
      <span className="break-all">{row.sourceId}</span>
    )),
    field('offset', n('offset'), (row) => n('minutes', { count: row.offset })),
    field('policyVersion', n('policyVersion')),
    field('dueAt', n('due'), (row) => instant(row.dueAt)),
    field('expiresAt', n('expires'), (row) => instant(row.expiresAt)),
    field('status', n('status'), stateCell),
    field('notificationReference', n('notice'), (row) =>
      row.notificationReference
        ? openDetail({ reference: row.notificationReference })
        : '—',
    ),
  ];
  const columns = schedules
    ? scheduleColumns
    : [
        field('reference', n('reference'), openDetail),
        field('appointmentReference', n('appointment')),
        field('type', n('notificationType'), (row) => n('type.' + row.type)),
        field('recipientKind', n('recipient'), (row) =>
          n('recipientKind.' + row.recipientKind),
        ),
        field('channel', n('channel')),
        field('language', n('language'), (row) => n('locale.' + row.language)),
        field('status', n('status'), stateCell),
        field('attemptCount', n('attempts')),
        field('createdAt', n('created'), (row) => instant(row.createdAt)),
        field('latestAttemptAt', n('latestAttempt'), (row) =>
          instant(row.latestAttemptAt),
        ),
      ];
  return (
    <SectionCard title={title}>
      <div className="grid min-w-0 grid-cols-1 gap-5">
        <p>{n(data?.simulation ? 'simulation' : 'deliveryStatusHelp')}</p>
        <Filters
          schedules={schedules}
          dateRange={data}
          onApply={(value) => {
            setFilters(value);
            setPage(1);
          }}
        />
        <div>
          <Button
            variant="outline"
            onClick={() => setRevision((value) => value + 1)}
          >
            {n('refresh')}
          </Button>
        </div>
        {data && (
          <section aria-labelledby="notify-statistics">
            <h3 id="notify-statistics" className="font-semibold">
              {n(schedules ? 'scheduleMetrics' : 'deliveryMetrics')}
            </h3>
            <dl className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-4">
              {(schedules ? scheduleStates : ['total', ...states]).map(
                (status) => (
                  <div
                    className="rounded-lg border border-border p-3"
                    key={status}
                  >
                    <dt>
                      {n(status === 'total' ? 'total' : 'state.' + status)}
                    </dt>
                    <dd className="text-section font-bold">
                      {data.counts[status] ?? 0}
                    </dd>
                  </div>
                ),
              )}
            </dl>
          </section>
        )}
        <ReadFeedback state={state}>
          {data && (
            <>
              <div className="hidden min-w-0 xl:block">
                <DataTable
                  caption={title}
                  columns={columns}
                  rows={data.rows}
                  getRowId={identity}
                />
              </div>
              <ul className="grid gap-3 xl:hidden">
                {data.rows.map((row) => (
                  <li
                    key={identity(row)}
                    className="rounded-lg border border-border p-3"
                  >
                    <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                      {columns.map((column) => (
                        <div className="contents" key={column.id}>
                          <dt>{column.header}</dt>
                          <dd className="break-words">
                            {column.cell ? column.cell(row) : row[column.id]}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            </>
          )}
        </ReadFeedback>
        {data && (page > 1 || data.hasMore) && (
          <Pagination {...{ page }} hasMore={data.hasMore} onPage={setPage} />
        )}
      </div>
    </SectionCard>
  );
}

function Detail({ reference }) {
  const { n, instant, options, failure } = useNotificationCopy();
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState('');
  const [preview, setPreview] = useState();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  const focus = useRef(null);
  const path = adminRoot + '/' + reference;
  const state = useNotificationRead(path, revision, 60_000);
  const row = state.data;
  useEffect(() => () => request.current?.abort(), []);

  async function act(action, body) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    try {
      const result = await patientAdminWrite(
        path + '/' + action,
        body,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (action === 'preview') setPreview(result);
      else {
        setDialog('');
        setMessage(n('recovered', { state: n('state.' + result.status) }));
        setRevision((value) => value + 1);
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage(failure(error));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }
  function open(event, name) {
    focus.current = event.currentTarget;
    setDialog(name);
    setMessage('');
    setPreview(undefined);
    setReason('');
    setConfirmed(false);
    if (name === 'preview') void act('preview', {});
  }
  return (
    <SectionCard title={reference}>
      <div className="grid gap-4">
        <Link className="underline" to={adminRoot}>
          {n('delivery')}
        </Link>
        {message && !dialog && <p role="status">{message}</p>}
        <ReadFeedback state={state}>
          {row && (
            <>
              <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2 break-words">
                {[
                  ['appointment', row.appointmentReference],
                  ['notificationType', n('type.' + row.type)],
                  ['recipient', n('recipientKind.' + row.recipientKind)],
                  ['channel', row.channel],
                  ['source', row.sourceId],
                  ['status', n('state.' + row.status)],
                  ['template', row.template],
                  ['language', n('locale.' + row.language)],
                  ['created', instant(row.createdAt)],
                  ['finished', instant(row.finishedAt)],
                  ['retry', instant(row.nextAttemptAt)],
                  ['attempts', row.attemptCount],
                  ['reason', row.reason && n('outcome.' + row.reason)],
                ].map(([key, value]) => (
                  <div className="contents" key={key}>
                    <dt>{n(key)}</dt>
                    <dd>{value ?? '—'}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-3">
                {row.simulation && (
                  <Button
                    variant="outline"
                    onClick={(event) => open(event, 'preview')}
                  >
                    {n('preview')}
                  </Button>
                )}
                {row.canRecover && (
                  <Button
                    variant="outline"
                    onClick={(event) => open(event, 'recover')}
                  >
                    {n('recover')}
                  </Button>
                )}
              </div>
              <h3 className="font-semibold">{n('timeline')}</h3>
              {!row.attempts.length && <p>{n('noAttempts')}</p>}
              <ol className="grid gap-2">
                {row.attempts.map((attempt) => (
                  <li
                    key={attempt.number}
                    className="rounded-lg border border-border p-3"
                  >
                    <strong>
                      {n('attempt', { count: attempt.number })} ·{' '}
                      {n('state.' + attempt.status)}
                    </strong>
                    <p>
                      {instant(attempt.startedAt)} ·{' '}
                      {instant(attempt.finishedAt)}
                    </p>
                    {attempt.reason && <p>{n('outcome.' + attempt.reason)}</p>}
                    {attempt.simulatedReference && (
                      <p className="break-all">
                        {n('simulatedReference', {
                          reference: attempt.simulatedReference,
                        })}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </>
          )}
        </ReadFeedback>
      </div>
      <Dialog
        title={n(dialog === 'recover' ? 'recover' : 'preview')}
        open={Boolean(dialog)}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setDialog('');
            setPreview(undefined);
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          focus.current?.focus();
        }}
      >
        <div className="grid gap-3">
          {message && <p role="status">{message}</p>}
          {dialog === 'preview' ? (
            <>
              <p>{n('simulation')}</p>
              {busy && <p role="status">{n('loading')}</p>}
              {preview && (
                <>
                  <p lang={preview.language}>{preview.message}</p>
                  <p>{preview.maskedDestination}</p>
                </>
              )}
            </>
          ) : (
            <>
              <p>{n('recoverHelp')}</p>
              <Select
                label={n('reason')}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                options={options(reasonChoices, 'recoveryReason')}
              />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                {n('confirmRecovery')}
              </label>
              <Button
                disabled={busy || !reason || !confirmed}
                onClick={() =>
                  act('recover', { reason, confirmed, version: row.version })
                }
              >
                {n('recover')}
              </Button>
            </>
          )}
        </div>
      </Dialog>
    </SectionCard>
  );
}

export default function AdminNotifications({ view }) {
  const { n } = useNotificationCopy();
  const selection = view.split('/')[1];
  const detail = /^MH-N-\d{6,16}$/.test(selection ?? '');
  const schedules = selection === 'reminders';
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <nav className="flex flex-wrap gap-3" aria-label={n('title')}>
        <Link
          className="action"
          data-variant={schedules ? 'outline' : 'primary'}
          aria-current={!schedules ? 'page' : undefined}
          to={adminRoot}
        >
          {n('delivery')}
        </Link>
        <Link
          className="action"
          data-variant={schedules ? 'primary' : 'outline'}
          aria-current={schedules ? 'page' : undefined}
          to={adminRoot + '/reminders'}
        >
          {n('schedules')}
        </Link>
      </nav>
      {detail ? (
        <Detail key={selection} reference={selection} />
      ) : (
        <Directory key={selection ?? 'delivery'} schedules={schedules} />
      )}
    </div>
  );
}
