import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { APP_TIMEZONE, ROLES } from '@manito/shared';
import { Button } from '../../components/Button.jsx';
import {
  Alert,
  EmptyState,
  LoadingIndicator,
} from '../../components/feedback/Feedback.jsx';
import {
  Avatar,
  Badge,
  StatusBadge,
} from '../../components/data-display/Identity.jsx';
import {
  DataTable,
  Pagination,
  TableSearch,
  TableToolbar,
} from '../../components/data-display/Table.jsx';
import { Select } from '../../components/forms/Selection.jsx';
import {
  ConfirmationDialog,
  Dialog,
} from '../../components/overlays/Overlays.jsx';
import {
  formatCalendarDate,
  formatOperationalDate,
} from '../../utils/date-time.js';
import { AdminPageHeader, PreviewStates } from './Dashboard.jsx';
import { DashboardDateFilter } from './DateFilter.jsx';
import { AppointmentsTable } from './Appointments.jsx';
import { AppointmentOverviewChart, AppointmentStatusChart } from './Charts.jsx';
import { inRange, reminderStatuses, statuses } from './reporting.js';
import { demoAdmin } from './preview-service.js';

const accountStatus = ['active', 'inactive'];
const categories = [
  'accounts',
  'appointments',
  'patients',
  'reminders',
  'configuration',
];
const safeId = (value) =>
  /^(?:APT|P|D)-[0-9]{3,4}$/.test(value ?? '') ? value : '';

function EnumFilter({ label, values, value, onChange, text }) {
  const { t } = useTranslation();
  return (
    <Select
      {...{ label, value }}
      placeholder={t('admin.all')}
      options={values.map((value) => ({ value, label: text(value) }))}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function ModuleDetails({ row, columns, confirm }) {
  const { t } = useTranslation();
  return (
    <Dialog
      title={`${t('admin.details')} · ${row.id}`}
      trigger={
        <Button size="small" aria-label={`${t('admin.details')} · ${row.id}`}>
          {t('admin.details')}
        </Button>
      }
    >
      <dl className="admin-detail-list mt-3">
        {columns.map(({ id, header, cell }) => (
          <div key={id}>
            <dt>{header}</dt>
            <dd>{cell ? cell(row) : row[id]}</dd>
          </div>
        ))}
      </dl>
      <p className="my-3 text-small text-muted">{t('admin.preview')}</p>
      {confirm && (
        <ConfirmationDialog
          trigger={
            <Button>
              {t(
                row.status === 'active' ? 'admin.deactivate' : 'admin.activate',
              )}
            </Button>
          }
          title={t(
            row.status === 'active' ? 'admin.deactivate' : 'admin.activate',
          )}
          description={t('admin.reviewHelp')}
          onConfirm={confirm}
        />
      )}
    </Dialog>
  );
}

function PreviewAction({ action }) {
  const { t } = useTranslation();
  return (
    <Dialog
      title={t(`admin.moduleActions.${action}`)}
      description={t(`admin.actionHelp.${action}`)}
      trigger={
        <Button variant="primary">{t(`admin.moduleActions.${action}`)}</Button>
      }
    />
  );
}

function StaticOverview({ kind, base, mode }) {
  const { t, i18n } = useTranslation();
  if (mode === 'loading')
    return (
      <div className="admin-panel">
        <LoadingIndicator />
      </div>
    );
  if (mode === 'empty')
    return (
      <div className="admin-panel">
        <EmptyState />
      </div>
    );
  const preferredLanguage =
    i18n.resolvedLanguage === 'fil' ? 'Filipino' : 'English';
  const sections =
    kind === 'profile'
      ? [
          ['name', demoAdmin],
          ['role', t('admin.role')],
          ['status', t('ui.status.active')],
          ['language', preferredLanguage],
          ['security', t('admin.securityPreview')],
        ]
      : [
          ['general', `Manito Health · ${t('facility')}`],
          ['language', preferredLanguage],
          ['timezone', APP_TIMEZONE],
          ['appearance', t('admin.lightOnly')],
          ['appointmentConfig', t('admin.appointmentPreview')],
          ['smsConfig', t('admin.smsPreview')],
          ['security', t('admin.securityPreview')],
        ];
  return (
    <section className="admin-panel">
      {kind === 'profile' && <Avatar name={demoAdmin} />}
      <dl className="admin-detail-list">
        {sections.map(([key, value]) => (
          <div key={key}>
            <dt>{t(`admin.${key}`)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {kind === 'profile' && (
        <Link to={`${base}/settings`} className="preview-link">
          {t('admin.accountSettings')}
        </Link>
      )}
    </section>
  );
}

function Directory({ kind, data, mode, toggleAccount }) {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const [query, setQuery] = useState(() => safeId(params.get('q')));
  const statusValues =
    kind === 'sms'
      ? reminderStatuses
      : kind === 'audit-logs'
        ? categories
        : accountStatus;
  const [filter, setFilter] = useState(() =>
    statusValues.includes(params.get('status')) ? params.get('status') : '',
  );
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const date = (value) => formatCalendarDate(value, i18n.resolvedLanguage);
  const timestamp = (value) =>
    formatOperationalDate(new Date(value), i18n.resolvedLanguage);
  const col = (id, label = id, cell) => ({
    id,
    header: t(`admin.${label}`),
    cell,
  });
  const badge = col('status', 'status', (row) => (
    <StatusBadge status={row.status} />
  ));
  const config = {
    patients: {
      rows: data.patients,
      columns: [
        col('id', 'patientId'),
        col('name'),
        col('registered', 'registrationDate', (row) => date(row.registered)),
        badge,
      ],
      detail: [
        col('guardian', 'guardian', (row) =>
          t(row.guardian ? 'admin.guardianLinked' : 'admin.guardianNone'),
        ),
      ],
      actions: [],
    },
    doctors: {
      rows: data.doctors,
      columns: [
        col('id', 'reference'),
        col('name'),
        badge,
        col('availability', 'availability', (row) =>
          t(
            row.status === 'active'
              ? 'admin.sampleSchedule'
              : 'admin.scheduleUnavailable',
          ),
        ),
      ],
      actions: ['add', 'schedule'],
    },
    services: { rows: [], columns: [col('name'), badge], actions: ['service'] },
    sms: {
      rows: data.reminders,
      columns: [
        col('id', 'reference'),
        col('appointment', 'appointmentRef'),
        col('recipient'),
        col('scheduled', 'scheduled', (row) => timestamp(row.scheduled)),
        badge,
        col('failure', 'failure', (row) =>
          row.status === 'failed' ? t('admin.failureCategory') : '—',
        ),
      ],
      actions: [],
    },
    users: {
      rows: data.users,
      columns: [
        col('id', 'reference'),
        col('name'),
        col('role', 'role', (row) => t(`admin.roles.${row.role}`)),
        badge,
      ],
      actions: [],
    },
    'audit-logs': {
      rows: data.audit,
      columns: [
        col('at', 'timestamp', (row) => timestamp(row.at)),
        col('actor'),
        col('action', 'event', (row) => t(`admin.events.${row.action}`)),
        col('category', 'category', (row) =>
          t(`admin.categories.${row.category}`),
        ),
        col('result', 'result', (row) => t(`admin.events.${row.result}`)),
      ],
      actions: [],
    },
  }[kind];
  const filtered = config.rows.filter(
    (row) =>
      (!filter ||
        (kind === 'audit-logs' ? row.category : row.status) === filter) &&
      (!role || row.role === role) &&
      [row.id, row.name, row.appointment, row.actor]
        .filter(Boolean)
        .some((value) =>
          value.toLowerCase().includes(query.trim().toLowerCase()),
        ),
  );
  const activePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / 10)),
  );
  const highlighted = params.get('action');
  const orderedActions = config.actions.toSorted(
    (a, b) => Number(b === highlighted) - Number(a === highlighted),
  );
  return (
    <div className="admin-stack">
      {kind === 'patients' && (
        <Alert description={t('admin.clinicalBoundary')} />
      )}
      {kind === 'sms' && (
        <div className="mh-inline">
          {reminderStatuses.map((status) => (
            <StatusBadge status={status} key={status}>
              {t(`ui.status.${status}`)} ·{' '}
              {data.reminders.filter((entry) => entry.status === status).length}
            </StatusBadge>
          ))}
        </div>
      )}
      <section className="admin-panel mh-stack">
        {highlighted && config.actions.includes(highlighted) && (
          <Alert description={t(`admin.actionHelp.${highlighted}`)} />
        )}
        <TableToolbar>
          <TableSearch
            label={t('admin.filterRecords')}
            value={query}
            onChange={(next) => {
              setQuery(next);
              setPage(1);
            }}
          />
          {kind !== 'services' && (
            <EnumFilter
              label={t(
                kind === 'audit-logs' ? 'admin.category' : 'admin.status',
              )}
              values={statusValues}
              value={filter}
              onChange={(next) => {
                setFilter(next);
                setPage(1);
              }}
              text={(status) =>
                t(
                  kind === 'audit-logs'
                    ? `admin.categories.${status}`
                    : `ui.status.${status}`,
                )
              }
            />
          )}
          {kind === 'users' && (
            <EnumFilter
              label={t('admin.roleField')}
              values={Object.values(ROLES)}
              value={role}
              onChange={(next) => {
                setRole(next);
                setPage(1);
              }}
              text={(value) => t(`admin.roles.${value}`)}
            />
          )}
          {orderedActions.map((action) => (
            <PreviewAction key={action} action={action} />
          ))}
        </TableToolbar>
        <DataTable
          caption={t(`admin.modules.${kind}`)}
          columns={config.columns}
          rows={filtered.slice((activePage - 1) * 10, activePage * 10)}
          getRowId={(row) => row.id}
          loading={mode === 'loading'}
          emptyKind={query || filter || role ? 'noMatches' : 'empty'}
          rowActions={
            kind === 'audit-logs'
              ? undefined
              : (row) => (
                  <ModuleDetails
                    row={row}
                    columns={[...config.columns, ...(config.detail ?? [])]}
                    confirm={
                      kind === 'users' ? () => toggleAccount(row.id) : undefined
                    }
                  />
                )
          }
        />
        {filtered.length > 10 && mode !== 'loading' && (
          <Pagination
            page={activePage}
            total={filtered.length}
            pageSize={10}
            onPageChange={setPage}
            edges={false}
          />
        )}
      </section>
    </div>
  );
}

function AppointmentModule({
  overview,
  today,
  period,
  setPeriod,
  onReview,
  mode,
}) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const [filter, setFilter] = useState(() =>
    statuses.includes(params.get('status')) ? params.get('status') : '',
  );
  const [query, setQuery] = useState(() => safeId(params.get('q')));
  const rows = overview.appointments.filter(
    (row) =>
      (!filter || row.status === filter) &&
      (!query ||
        `${row.id} ${row.patient.id} ${row.patient.name}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())),
  );
  return (
    <section className="admin-panel mh-stack">
      <DashboardDateFilter {...{ period, today }} onChange={setPeriod} />
      <TableToolbar>
        <TableSearch
          label={t('admin.filterRecords')}
          value={query}
          onChange={setQuery}
        />
        <EnumFilter
          label={t('admin.status')}
          values={statuses}
          value={filter}
          onChange={setFilter}
          text={(key) => t(`ui.status.${key}`)}
        />
      </TableToolbar>
      <AppointmentsTable
        {...{ rows, today, onReview }}
        paginate
        loading={mode === 'loading'}
      />
    </section>
  );
}

function Reports({ overview, data, today, period, setPeriod, mode }) {
  const { t } = useTranslation();
  const registered = data.patients.filter(({ registered }) =>
    inRange(registered, period.range),
  ).length;
  return (
    <>
      <DashboardDateFilter {...{ today, period }} onChange={setPeriod} />
      {mode === 'loading' ? (
        <LoadingIndicator />
      ) : (
        <div className="admin-report-totals">
          {[
            ['appointmentReport', overview.appointments.length],
            ['registrationReport', registered],
            ['smsReport', overview.metrics[5]],
          ].map(([key, count]) => (
            <section className="admin-panel" key={key}>
              <h2>{t(`admin.${key}`)}</h2>
              <strong className="admin-stat-value">{count}</strong>
            </section>
          ))}
        </div>
      )}
      <div className="admin-charts-grid">
        <AppointmentOverviewChart
          rows={overview.appointments}
          range={period.range}
          loading={mode === 'loading'}
        />
        <AppointmentStatusChart
          rows={overview.appointments}
          loading={mode === 'loading'}
        />
      </div>
    </>
  );
}

export function ModulePage({ kind, mode, changeMode, ...context }) {
  const { t } = useTranslation();
  let content;
  if (kind === 'appointments')
    content = <AppointmentModule {...context} mode={mode} />;
  else if (kind === 'reports') content = <Reports {...context} mode={mode} />;
  else if (kind === 'settings' || kind === 'profile')
    content = <StaticOverview {...context} kind={kind} mode={mode} />;
  else content = <Directory {...context} kind={kind} mode={mode} />;
  return (
    <div className="admin-stack">
      <AdminPageHeader
        title={t(`admin.modules.${kind}`)}
        description={t(`admin.descriptions.${kind}`)}
      >
        <Badge variant="information">{t('admin.preview')}</Badge>
      </AdminPageHeader>
      <PreviewStates {...{ mode, changeMode }} />
      {mode === 'error' ? (
        <Alert
          announce
          variant="error"
          title={t('admin.loadError')}
          action={
            <Button onClick={() => changeMode('populated')}>
              {t('admin.retry')}
            </Button>
          }
        />
      ) : (
        content
      )}
    </div>
  );
}
