import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { Drawer } from '../../components/overlays/Overlays.jsx';
import { DataTable, Pagination } from '../../components/data-display/Table.jsx';
import { StatusBadge } from '../../components/data-display/Identity.jsx';
import { Alert } from '../../components/feedback/Feedback.jsx';
import { Select } from '../../components/forms/Selection.jsx';
import { Textarea, TextInput } from '../../components/forms/Fields.jsx';
import {
  formatOperationalDate,
  formatClockTime,
} from '../../utils/date-time.js';
import { manilaTimestamp, shiftDate, validRange } from './reporting.js';
import { reviewTimes } from './preview-service.js';

function ReviewContent({ row, today, onReview, close }) {
  const { t, i18n } = useTranslation();
  const [action, setAction] = useState('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(shiftDate(today, 1));
  const [time, setTime] = useState('');
  const [attempted, setAttempted] = useState(false);
  const pending = row.status === 'pending';
  const language = i18n.resolvedLanguage;
  const details = [
    ['patient', row.patient.id],
    ['visitType', t(`admin.${row.type}`)],
    [
      'scheduled',
      formatOperationalDate(
        new Date(manilaTimestamp(row.date, row.time)),
        language,
      ),
    ],
    ['assignedDoctor', row.doctor?.name ?? t('admin.unassigned')],
    ['submitted', formatOperationalDate(new Date(row.submitted), language)],
  ];
  function submit(event) {
    event.preventDefault();
    setAttempted(true);
    if (
      !pending ||
      !action ||
      (action === 'declined' && !reason.trim()) ||
      (action === 'reschedule' &&
        (!reviewTimes.includes(time) ||
          !validRange({ start: today, end: date }) ||
          date > shiftDate(today, 14)))
    )
      return;
    const decision =
      action === 'reschedule'
        ? { status: 'pending', date, time }
        : {
            status: action,
            ...(action === 'declined' && { reason: reason.trim() }),
          };
    onReview(row.id, decision);
    close();
  }
  return (
    <div className="mh-stack mt-4">
      <StatusBadge status={row.status} />
      <dl className="admin-detail-list">
        {details.map(([key, value]) => (
          <div key={key}>
            <dt>{t(`admin.${key}`)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Alert description={t('admin.reviewHelp')} />
      {pending && (
        <div className="mh-inline">
          {['approved', 'reschedule', 'declined'].map((key) => (
            <Button
              key={key}
              aria-pressed={action === key}
              variant={action === key ? 'secondary' : 'outline'}
              onClick={() => {
                setAction(key);
                setAttempted(false);
              }}
            >
              {t(`admin.reviewActions.${key}`)}
            </Button>
          ))}
        </div>
      )}
      {pending && action && (
        <form className="mh-stack" onSubmit={submit} noValidate>
          {action === 'approved' && <p>{t('admin.confirmApproval')}</p>}
          {action === 'reschedule' && (
            <>
              <TextInput
                type="date"
                label={t('admin.proposedDate')}
                min={today}
                max={shiftDate(today, 14)}
                value={date}
                required
                error={
                  attempted &&
                  (!validRange({ start: today, end: date }) ||
                    date > shiftDate(today, 14))
                    ? t('admin.proposedError')
                    : undefined
                }
                onChange={(event) => setDate(event.target.value)}
              />
              <Select
                label={t('admin.proposedTime')}
                options={reviewTimes.map((value) => ({
                  value,
                  label: formatClockTime(value, language),
                }))}
                value={time}
                required
                error={
                  attempted && !time ? t('auth.error.required') : undefined
                }
                onChange={(event) => setTime(event.target.value)}
              />
            </>
          )}
          {action === 'declined' && (
            <Textarea
              label={t('admin.reason')}
              required
              value={reason}
              maxLength={240}
              error={
                attempted && !reason.trim()
                  ? t('admin.reasonRequired')
                  : undefined
              }
              onChange={(event) => setReason(event.target.value)}
            />
          )}
          <div className="mh-inline">
            <Button
              type="submit"
              variant={action === 'declined' ? 'destructive' : 'primary'}
            >
              {t('ui.confirm')}
            </Button>
            <Button onClick={() => setAction('')}>{t('ui.cancel')}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function AppointmentReviewDrawer({ row, today, onReview }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      title={t('admin.reviewTitle', { id: row.id })}
      trigger={
        <Button
          size="small"
          aria-label={t('admin.reviewTitle', { id: row.id })}
        >
          {t('admin.review')}
        </Button>
      }
    >
      {open && (
        <ReviewContent
          {...{ row, today, onReview }}
          close={() => setOpen(false)}
        />
      )}
    </Drawer>
  );
}

export function AppointmentsTable({
  rows,
  loading,
  error,
  today,
  onReview,
  paginate = false,
}) {
  const { t, i18n } = useTranslation();
  const [sort, setSort] = useState({
    column: 'submitted',
    direction: 'descending',
  });
  const [page, setPage] = useState(1);
  const activePage = Math.min(page, Math.max(1, Math.ceil(rows.length / 10)));
  const columns = [
    { id: 'id', header: t('admin.reference'), sortable: true },
    {
      id: 'patient',
      header: t('admin.patient'),
      cell: (row) => row.patient.name,
    },
    {
      id: 'type',
      header: t('admin.visitType'),
      cell: (row) => t(`admin.${row.type}`),
    },
    {
      id: 'date',
      header: t('admin.scheduled'),
      sortable: true,
      cell: (row) =>
        formatOperationalDate(
          new Date(manilaTimestamp(row.date, row.time)),
          i18n.resolvedLanguage,
        ),
    },
    {
      id: 'doctor',
      header: t('admin.assignedDoctor'),
      cell: (row) => row.doctor?.name ?? t('admin.unassigned'),
    },
    {
      id: 'submitted',
      header: t('admin.submitted'),
      sortable: true,
      cell: (row) =>
        formatOperationalDate(new Date(row.submitted), i18n.resolvedLanguage),
    },
    {
      id: 'status',
      header: t('admin.status'),
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];
  const ordered = rows.toSorted(
    (a, b) =>
      String(a[sort.column]).localeCompare(String(b[sort.column])) *
      (sort.direction === 'ascending' ? 1 : -1),
  );
  return (
    <div className="mh-stack">
      <DataTable
        caption={t('admin.modules.appointments')}
        columns={columns}
        rows={
          paginate
            ? ordered.slice((activePage - 1) * 10, activePage * 10)
            : ordered
        }
        sort={sort}
        onSort={(next) => {
          setPage(1);
          setSort(next);
        }}
        getRowId={(row) => row.id}
        rowActions={(row) => (
          <AppointmentReviewDrawer
            row={row}
            today={today}
            onReview={onReview}
          />
        )}
        {...{ loading, error }}
      />
      {paginate && !loading && !error && (
        <Pagination
          page={activePage}
          pageSize={10}
          total={rows.length}
          onPageChange={setPage}
          edges={false}
        />
      )}
    </div>
  );
}
