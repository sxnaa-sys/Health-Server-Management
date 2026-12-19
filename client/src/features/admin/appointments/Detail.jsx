import { useState } from 'react';
import { Button } from '../../../components/Button.jsx';
import { SectionCard } from '../../../components/Card.jsx';
import { useRead } from '../useManagementRead.js';
import { Result, Status } from './Management.jsx';
import { DecisionDialog } from './DecisionDialog.jsx';
import { allowedActions, root, useAppointmentCopy } from './shared.js';

export function Interval({ range }) {
  const { instant, time } = useAppointmentCopy();
  if (!range) return null;
  return (
    <>
      {instant(range.start)} – {time(range.end)}
    </>
  );
}
export function AppointmentDetail({ reference }) {
  const { c, error } = useAppointmentCopy();
  const [revision, update] = useState(0);
  const [notice, setNotice] = useState(false);
  const refresh = () => update((value) => value + 1);
  const path = root + '/' + reference;
  const state = useRead(path, revision);
  return (
    <>
      {notice && <p role="status">{c('done')}</p>}
      <Result state={state} retry={refresh}>
        {(row) => (
          <>
            <SectionCard
              title={row.appointmentId}
              description={c('manila')}
              actions={<Button onClick={refresh}>{c('refresh')}</Button>}
            >
              <Status row={row} />
              <dl className="grid gap-4 sm:grid-cols-2 mt-4 break-words">
                <div>
                  <dt className="font-semibold">{c('patient')}</dt>
                  <dd>
                    {row.patient?.name ?? c('historicalPatient')}{' '}
                    {row.patient?.id}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('requester')}</dt>
                  <dd>
                    {c(row.requesterKind === 'GUARDIAN' ? 'guardian' : 'self')}{' '}
                    {row.requester && '· ' + row.requester}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('service')}</dt>
                  <dd>
                    {row.service.name} ·{' '}
                    {c('duration', { count: row.service.duration })}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('preferred')}</dt>
                  <dd>
                    {row.preferredName ??
                      c(row.preferred ? 'historicalDoctor' : 'anyDoctor')}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('requested')}</dt>
                  <dd>
                    <Interval range={row.requested} />
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold">{c('reserved')}</dt>
                  <dd>
                    {row.scheduled ? (
                      <>
                        <Interval range={row.scheduled} /> ·{' '}
                        {row.assignedName ?? c('historicalDoctor')}
                      </>
                    ) : (
                      c('noReservation')
                    )}
                  </dd>
                </div>
                {row.notes && (
                  <div>
                    <dt className="font-semibold">{c('notes')}</dt>
                    <dd>{row.notes}</dd>
                  </div>
                )}
              </dl>
              {row.approvalIssue && (
                <p className="mt-4" role="status">
                  {error({ code: row.approvalIssue })}
                </p>
              )}
              {row.review && (
                <section className="mt-4 rounded-lg border border-border p-3">
                  <h3 className="font-semibold">{c('review')}</h3>
                  <p>{c('reviewReasons.' + row.review.reason)}</p>
                  {row.review.sources?.length > 0 && (
                    <ul className="list-disc ps-5">
                      {row.review.sources.map((value) => (
                        <li key={value}>{c('reviewSources.' + value)}</li>
                      ))}
                    </ul>
                  )}
                  <p>{c('reviewHelp')}</p>
                </section>
              )}
              <div className="mh-inline mt-4">
                {allowedActions(row).map((action) => (
                  <DecisionDialog
                    key={row.version + ':' + action}
                    {...{ action, row, path, refresh }}
                    done={() => {
                      setNotice(true);
                      refresh();
                    }}
                  />
                ))}
              </div>
            </SectionCard>
            <Activity key={row.version} path={path} />
          </>
        )}
      </Result>
    </>
  );
}

function Activity({ path }) {
  const { c, status, instant, reason } = useAppointmentCopy();
  const [page, setPage] = useState(1);
  const state = useRead(path + '/activity?page=' + page);
  return (
    <SectionCard title={c('activity')}>
      <Result state={state}>
        {(data) => (
          <>
            {data.rows.length ? (
              <ol className="mh-stack">
                {data.rows.map((item) => {
                  const change = item.change;
                  const reassign =
                    change?.previous?.doctorId &&
                    change?.current?.doctorId &&
                    change.previous.doctorId !== change.current.doctorId;
                  return (
                    <li key={item.id} className="border-b border-border pb-3">
                      <p className="font-semibold">
                        {c(
                          'events.' +
                            (reassign ? 'REASSIGNMENT' : item.eventType),
                        )}
                      </p>
                      <p>
                        {instant(item.occurredAt)}
                        {item.actor ? ' · ' + item.actor : ''}
                      </p>
                      {change?.to && (
                        <p>
                          {change.from ? status(change.from) + ' → ' : ''}
                          {status(change.to)}
                        </p>
                      )}
                      {change?.previous && (
                        <p>
                          {c('previousPlacement')}:{' '}
                          <Interval range={change.previous} />
                          {change.previousDoctor &&
                            ' · ' + change.previousDoctor}
                        </p>
                      )}
                      {change?.current && (
                        <p>
                          {c('currentPlacement')}:{' '}
                          <Interval range={change.current} />
                          {change.currentDoctor && ' · ' + change.currentDoctor}
                        </p>
                      )}
                      {change?.reason && <p>{reason(change.reason)}</p>}
                      {change?.publicReason && (
                        <p>
                          {c('publicReason')}: {reason(change.publicReason)}
                        </p>
                      )}
                      {change?.alternativeReason && (
                        <p>
                          {c('alternativeReason')}:{' '}
                          {reason(change.alternativeReason)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p>{c('empty')}</p>
            )}
            {(page > 1 || data.hasNext) && (
              <div className="mh-inline mt-3">
                <Button disabled={page === 1} onClick={() => setPage(page - 1)}>
                  {c('previous')}
                </Button>
                <Button
                  disabled={!data.hasNext}
                  onClick={() => setPage(page + 1)}
                >
                  {c('next')}
                </Button>
              </div>
            )}
          </>
        )}
      </Result>
    </SectionCard>
  );
}
