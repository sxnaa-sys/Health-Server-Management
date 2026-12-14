import { useState } from 'react';
import { SectionCard } from '../../components/Card.jsx';
import { Button } from '../../components/Button.jsx';
import { operationalCalendarDate, shiftDate } from '../../utils/date-time.js';
import { patientAdminWrite } from '../auth/login-api.js';
import {
  DateNavigation,
  Intervals,
  monday,
  Pager,
} from '../admin/DoctorSchedules.jsx';
import { paths, Result, url, useAccessCopy, useRead } from './Shared.jsx';

export function DoctorProfile() {
  const [revision, setRevision] = useState(0);
  const state = useRead(paths.profile, revision);
  return (
    <Result state={state}>
      {(profile) => (
        <ProfileEditor
          key={profile.version}
          profile={profile}
          reload={() => setRevision(revision + 1)}
        />
      )}
    </Result>
  );
}

function ProfileEditor({ profile, reload }) {
  const { c, s, errorCopy } = useAccessCopy();
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  return (
    <SectionCard title={profile.displayName ?? c('profile')}>
      {(!profile.complete || profile.archived) && (
        <p role="status">{c('incomplete')}</p>
      )}
      <dl className="grid gap-3 sm:grid-cols-2">
        {Object.entries({
          doctorId: profile.doctorId,
          title: profile.professionalTitle,
          specialty: profile.primarySpecialty,
          additionalSpecialties: profile.additionalSpecialties?.join(', '),
          license: profile.maskedLicense,
          verification:
            profile.verificationStatus &&
            s(profile.verificationStatus, {
              defaultValue: c(profile.verificationStatus),
            }),
          operational:
            profile.operationalStatus && s(profile.operationalStatus),
          publication:
            profile.displayName &&
            c(profile.published ? 'published' : 'private'),
        })
          .filter(([, value]) => value)
          .map(([field, value]) => (
            <div key={field}>
              <dt className="font-semibold">{c(field)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      {profile.scheduleReviewRequired && <p>{s('reviewRequired')}</p>}
      <div className="mh-stack">
        {!edit ? (
          <>
            <h3 className="font-semibold">{c('biography')}</h3>
            <p className="whitespace-pre-wrap break-words">
              {profile.biography || c('emptyBiography')}
            </p>
            <Button
              disabled={!profile.complete || profile.archived}
              onClick={() => setEdit(true)}
            >
              {c('editBiography')}
            </Button>
          </>
        ) : (
          <form
            className="mh-stack"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              setError(undefined);
              const biography =
                new FormData(event.currentTarget).get('biography').trim() ||
                null;
              try {
                await patientAdminWrite(paths.profile, {
                  biography,
                  version: profile.version,
                });
                setEdit(false);
                reload();
              } catch (failure) {
                setError(failure);
              } finally {
                setBusy(false);
              }
            }}
          >
            <p>{c('biographyReview')}</p>
            <label className="mh-field">
              {c('biography')}
              <textarea
                name="biography"
                className="mh-control"
                rows="5"
                maxLength="2000"
                defaultValue={profile.biography ?? ''}
              />
            </label>
            {error && <p role="alert">{errorCopy(error)}</p>}
            <div className="mh-inline">
              <Button type="submit" disabled={busy}>
                {c('save')}
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  setEdit(false);
                  setError(undefined);
                }}
              >
                {c('cancel')}
              </Button>
              {error?.code === 'CONFLICT' && (
                <Button onClick={reload}>{c('refresh')}</Button>
              )}
            </div>
          </form>
        )}
      </div>
    </SectionCard>
  );
}

export function Agenda({ dates, eligibility }) {
  const { local } = useAccessCopy();
  return (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {dates.map((day) => (
        <li
          key={day.date}
          className="mh-stack min-w-0 rounded-lg border border-border p-3"
        >
          <h3 className="font-semibold">
            <time dateTime={day.date}>{local(day.date)}</time>
          </h3>
          <Intervals item={day} eligibility={eligibility} />
        </li>
      ))}
    </ol>
  );
}
export function DoctorSchedule() {
  const { c, s } = useAccessCopy();
  const [date, setDate] = useState(operationalCalendarDate);
  const from = monday(date);
  const state = useRead(
    url(paths.schedule, { from, until: shiftDate(from, 6) }),
  );
  return (
    <SectionCard title={c('approvedSchedule')} description={s('timezone')}>
      <DateNavigation date={date} step={7} change={setDate} />
      <Result state={state}>
        {({ dates, eligibility }) => (
          <Agenda dates={dates} eligibility={eligibility} />
        )}
      </Result>
    </SectionCard>
  );
}
export function DoctorServices() {
  const { c, s, instant } = useAccessCopy();
  const [page, setPage] = useState(1);
  const state = useRead(url(paths.ownServices, { page }));
  return (
    <SectionCard
      title={c('assignedServices')}
      description={c('assignmentHelp')}
    >
      <Result state={state}>
        {(data) => (
          <>
            {!data.rows.length && <p>{c('empty')}</p>}
            <ul className="grid gap-3 sm:grid-cols-2">
              {data.rows.map((row) => (
                <li
                  key={row._id}
                  className="mh-stack min-w-0 rounded-lg border border-border p-3"
                >
                  <h3 className="font-semibold">{row.name ?? c('missing')}</h3>
                  <p>
                    {row.category} · {s(row.status)} · {instant(row.createdAt)}
                  </p>
                  <p>
                    {[
                      'ASSIGNMENT_INACTIVE',
                      'SERVICE_INACTIVE',
                      'CATEGORY_INACTIVE',
                    ].includes(row.eligibility)
                      ? c(row.eligibility)
                      : s(row.eligibility)}
                  </p>
                  {row.deactivatedAt && (
                    <p>{c('endedOn', { date: instant(row.deactivatedAt) })}</p>
                  )}
                  {row.durationMinutes && (
                    <p>{c('duration', { count: row.durationMinutes })}</p>
                  )}
                  {row.description && (
                    <p className="whitespace-pre-wrap break-words">
                      {row.description}
                    </p>
                  )}
                  {row.preparation && (
                    <p className="whitespace-pre-wrap break-words">
                      {c('preparation')} · {row.preparation}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            <Pager data={data} go={setPage} />
          </>
        )}
      </Result>
    </SectionCard>
  );
}
