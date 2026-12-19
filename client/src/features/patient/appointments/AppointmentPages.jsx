import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { Button } from '../../../components/Button.jsx';
import { Card, SectionCard } from '../../../components/Card.jsx';
import { EmptyState } from '../../../components/feedback/Feedback.jsx';
import { Dialog } from '../../../components/overlays/Overlays.jsx';
import { url } from '../../service-access/Shared.jsx';
import { appointmentWrite } from '../../auth/login-api.js';
import { useSession } from '../../auth/SessionProvider.jsx';
import {
  AppointmentLink,
  AppointmentSummary,
  can,
  DataState,
  errorKey,
  root,
  statuses,
  useBookingCopy,
  useBookingRead as useRead,
  useContextError,
} from './Shared.jsx';
import { BookingFlow } from './BookingFlow.jsx';
import './booking.css';

export default function AppointmentPages({
  route,
  context,
  profile,
  pageRoot = root,
}) {
  const { copy } = useBookingCopy();
  const { state } = useLocation();
  const [settingsRevision, refreshSettings] = useState(0);
  const configuration = useRead(
    route === 'appointments/new' ? root + '/booking-options' : null,
    settingsRevision,
  );
  if (route === 'appointments/new')
    return can(profile, 'REQUEST_APPOINTMENT') ? (
      <DataState
        state={configuration}
        reload={() => refreshSettings((value) => value + 1)}
      >
        {({ maxDays }) => (
          <BookingFlow
            profile={profile}
            context={context}
            maxDays={maxDays}
            pageRoot={pageRoot}
            initialRef={state?.serviceRef}
          />
        )}
      </DataState>
    ) : (
      <p role="status">{copy('chooseBookingProfile')}</p>
    );
  if (route === 'appointments')
    return <AppointmentList {...{ profile, context, pageRoot }} />;
  const [, reference] = route.split('/');
  return can(profile, 'VIEW_APPOINTMENTS') ? (
    <AppointmentDetail
      profile={profile}
      context={context}
      reference={reference}
      pageRoot={pageRoot}
    />
  ) : (
    <p role="status">{copy('chooseViewProfile')}</p>
  );
}

function AppointmentList({ profile, context, pageRoot }) {
  const { copy } = useBookingCopy();
  const [group, setGroup] = useState('active');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const canView = can(profile, 'VIEW_APPOINTMENTS');
  const state = useRead(
    canView ? url(root, { patientId: profile.id, group, status, page }) : null,
    refresh,
  );
  useContextError(state.error, context.refresh);
  const reload = () => setRefresh((value) => value + 1);
  return (
    <div className="mh-stack patient-appointments-page">
      <header className="patient-appointments-header">
        <p className="text-small text-muted">
          {copy('appointmentsDescription')}
        </p>
        <div className="mh-inline patient-appointments-actions">
          {can(profile, 'REQUEST_APPOINTMENT') && (
            <AppointmentLink to={pageRoot + '/new'} primary>
              {copy('book')}
            </AppointmentLink>
          )}
          {canView && (
            <Button
              leadingIcon={<RefreshCw size={16} aria-hidden="true" />}
              onClick={reload}
            >
              {copy('refresh')}
            </Button>
          )}
        </div>
      </header>
      {profile && (
        <p className="patient-appointments-context" role="status">
          {copy('viewing', { name: profile.displayName })}
        </p>
      )}
      {!canView ? (
        <p role="status">{copy('chooseViewProfile')}</p>
      ) : (
        <>
          <SectionCard
            className="patient-appointments-section"
            title={copy('filtersTitle')}
            description={copy('filtersDescription')}
          >
            <div className="booking-filters patient-appointments-filters">
              <label className="patient-filter">
                {copy('group')}
                <select
                  className="mh-control mh-select"
                  value={group}
                  onChange={(event) => {
                    setGroup(event.target.value);
                    setStatus('');
                    setPage(1);
                  }}
                >
                  <option value="active">{copy('active')}</option>
                  <option value="history">{copy('history')}</option>
                </select>
              </label>
              <label className="patient-filter">
                {copy('filterStatus')}
                <select
                  className="mh-control mh-select"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">{copy('allStatuses')}</option>
                  {statuses[group].map((value) => (
                    <option key={value} value={value}>
                      {copy('status.' + value)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <DataState state={state} reload={reload}>
              {(data) => (
                <div className="patient-appointments-results">
                  <div className="patient-appointments-results-heading">
                    <h2 className="text-card font-bold">
                      {copy('resultsTitle')}
                    </h2>
                  </div>
                  {!data.rows.length ? (
                    <EmptyState
                      icon={CalendarDays}
                      title={copy(
                        status
                          ? 'emptyFilteredTitle'
                          : group === 'active'
                            ? 'emptyActiveTitle'
                            : 'emptyHistoryTitle',
                      )}
                      description={copy(
                        status
                          ? 'emptyFilteredDescription'
                          : group === 'active'
                            ? 'emptyActiveDescription'
                            : 'emptyHistoryDescription',
                      )}
                    />
                  ) : (
                    <ul className="patient-appointment-list">
                      {data.rows.map((row) => (
                        <li
                          key={row.appointmentId}
                          className="patient-appointment-card mh-stack"
                        >
                          <AppointmentSummary row={row} />
                          <div>
                            <AppointmentLink
                              to={pageRoot + '/' + row.appointmentId}
                            >
                              {copy('details')}{' '}
                              <span className="sr-only">
                                {row.appointmentId}
                              </span>
                            </AppointmentLink>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(data.page > 1 || data.hasNext) && (
                    <nav
                      className="patient-appointments-pagination"
                      aria-label={copy('paginationLabel')}
                    >
                      {data.page > 1 && (
                        <Button onClick={() => setPage(page - 1)}>
                          {copy('previous')}
                        </Button>
                      )}
                      <span aria-live="polite">
                        {copy('page', { page: data.page })}
                      </span>
                      {data.hasNext && (
                        <Button onClick={() => setPage(page + 1)}>
                          {copy('next')}
                        </Button>
                      )}
                    </nav>
                  )}
                  {data.capped && (
                    <p className="text-small text-muted">{copy('listLimit')}</p>
                  )}
                </div>
              )}
            </DataState>
          </SectionCard>
        </>
      )}
    </div>
  );
}

function AppointmentDetail({ profile, context, reference, pageRoot }) {
  const { copy } = useBookingCopy();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const reload = () => setRevision((value) => value + 1);
  const path = root + '/' + reference;
  const state = useRead(url(path, { patientId: profile.id }), revision);
  useContextError(state.error, context.refresh);
  return (
    <div className="mh-stack">
      <div className="mh-inline">
        <AppointmentLink to={pageRoot}>{copy('returnList')}</AppointmentLink>
        <Button onClick={reload}>{copy('refresh')}</Button>
      </div>
      {notice && <p role="status">{copy(notice)}</p>}
      <DataState state={state} reload={reload}>
        {(row) => (
          <Card className="p-4 sm:p-6">
            <AppointmentSummary row={row} profile={profile} details />
            {row.canWithdraw && (
              <Withdrawal
                {...{ path, row, profile, context, reload, setNotice }}
              />
            )}
          </Card>
        )}
      </DataState>
    </div>
  );
}

function Withdrawal({ path, row, profile, context, reload, setNotice }) {
  const { copy } = useBookingCopy();
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState();
  const [busy, setBusy] = useState(false);
  const flight = useRef(null);
  useEffect(() => () => flight.current?.abort(), []);
  async function withdraw(event) {
    event.preventDefault();
    if (flight.current || !reason.trim()) return;
    const controller = new AbortController();
    flight.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      await appointmentWrite(
        path + '/withdraw',
        {
          patientId: profile.id,
          confirmed: true,
          version: row.version,
          reason: reason.trim(),
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setOpen(false);
      setNotice('withdrawn');
      reload();
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure.status === 401) void session.refresh(true);
      if (failure.code === 'APPOINTMENT_NOT_FOUND') void context.refresh();
      if (
        ['APPOINTMENT_STALE', 'INVALID_APPOINTMENT_TRANSITION'].includes(
          failure.code,
        )
      ) {
        setOpen(false);
        setNotice('errors.stale');
        reload();
      } else setError(failure);
    } finally {
      if (!controller.signal.aborted) {
        flight.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="mt-4">
      <Dialog
        title={copy('withdraw')}
        description={copy('withdrawDescription')}
        open={open}
        onOpenChange={(value) => {
          if (!busy) {
            setOpen(value);
            if (!value) {
              setReason('');
              setError(undefined);
            }
          }
        }}
        trigger={<Button>{copy('withdraw')}</Button>}
      >
        <form className="mh-stack" onSubmit={withdraw}>
          <AppointmentSummary row={row} />
          <label htmlFor="withdraw-reason">{copy('withdrawReason')}</label>
          <textarea
            className="mh-control"
            id="withdraw-reason"
            value={reason}
            disabled={busy}
            required
            maxLength={500}
            rows={3}
            onChange={(event) => setReason(event.target.value)}
          />
          {error && <p role="alert">{copy(errorKey(error))}</p>}
          <div className="mh-inline">
            <Button onClick={() => setOpen(false)} disabled={busy}>
              {copy('keepRequest')}
            </Button>
            <Button
              variant="primary"
              type="submit"
              disabled={!reason.trim()}
              loading={busy}
            >
              {copy('confirmWithdrawal')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
