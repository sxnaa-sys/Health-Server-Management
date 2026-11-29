import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  Clock,
  FolderHeart,
  NotebookPen,
} from 'lucide-react';
import { SectionCard } from '../../components/Card.jsx';
import {
  DoctorLink,
  Empty,
  PageHeading,
  Status,
  useDoctorCopy,
} from './common.jsx';

const metricIcons = [CalendarDays, CalendarClock, CalendarCheck, NotebookPen];

export function Timeline({ entries, now, today }) {
  const { d, timeNow } = useDoctorCopy();
  if (!entries.length) return <Empty label="emptyToday" />;
  const currentIndex = entries.findIndex(
    ({ start }) => new Date(`${today}T${start}:00+08:00`) > now,
  );
  const marker = (
    <li key="now" className="doctor-now">
      <Clock size={16} aria-hidden="true" />
      {d('now', { time: timeNow(now) })}
    </li>
  );
  return (
    <ol className="doctor-list">
      {entries.map((entry, index) => (
        <TimelineRow
          key={entry.id}
          {...{ entry, now }}
          marker={currentIndex === index ? marker : null}
        />
      ))}
      {currentIndex < 0 && marker}
    </ol>
  );
}

function TimelineRow({ entry, now, marker }) {
  const { d, clock } = useDoctorCopy();
  return (
    <>
      {marker}
      <li className="doctor-row doctor-timeline-row">
        <div className="doctor-time">
          {clock(entry.start)} – {clock(entry.end)}
        </div>
        <div>
          <p className="font-bold">{entry.name}</p>
          <p className="text-small text-muted">
            {entry.id} · {d(`visit.${entry.type}`)}
          </p>
        </div>
        <div className="mh-inline">
          <Status {...{ entry, now }} />
          <DoctorLink to={`appointments/${entry.id}`}>
            {d('viewAppointment')}
          </DoctorLink>
        </div>
      </li>
    </>
  );
}

function AppointmentSummary({ entry, now, title, resume }) {
  const { d, date, clock } = useDoctorCopy();
  return (
    <SectionCard title={d(title)}>
      {entry ? (
        <div className="mh-stack">
          <div>
            <p className="font-bold">{entry.name}</p>
            <p className="text-small text-muted">
              {entry.id} · {d(`visit.${entry.type}`)}
            </p>
          </div>
          <p>
            {date(entry.date)} · {clock(entry.start)} – {clock(entry.end)}
          </p>
          <div className="mh-inline">
            <Status {...{ entry, now }} />
          </div>
          <DoctorLink
            primary={resume}
            to={
              resume
                ? `consultations/${entry.consultationId}`
                : `appointments/${entry.id}`
            }
          >
            {d(resume ? 'resume' : 'viewAppointment')}
          </DoctorLink>
        </div>
      ) : (
        <Empty label="emptyNext" />
      )}
    </SectionCard>
  );
}

export function Dashboard({ workspace, now }) {
  const { d, date, stamp } = useDoctorCopy();
  const { today, counts, timeline, active, next, overdue, pending } =
    workspace.dashboard();
  const actions = [
    ['schedule', 'schedule', CalendarDays],
    ['findPatient', 'patients', FolderHeart],
    ['reviewNotes', 'consultations?documentation=pending', ClipboardList],
  ];
  return (
    <>
      <PageHeading title={d('greeting')} description={d('dashboardIntro')} />
      <p className="doctor-date">{date(today, 'full')}</p>
      <div className="doctor-metrics">
        {counts.map((value, index) => {
          const Icon = metricIcons[index];
          return (
            <SectionCard
              key={index}
              title={d(`metrics.${index}.title`)}
              className="doctor-metric"
              actions={
                <Icon size={20} aria-hidden="true" className="doctor-icon" />
              }
            >
              <p className="doctor-metric-value" aria-live="polite">
                {value}
              </p>
              <p className="text-small text-muted">
                {d(`metrics.${index}.description`)}
              </p>
            </SectionCard>
          );
        })}
      </div>
      <div className="doctor-main-grid">
        <SectionCard
          title={d('timeline')}
          actions={
            <DoctorLink to="appointments">{d('allAppointments')}</DoctorLink>
          }
        >
          <Timeline entries={timeline} {...{ now, today }} />
        </SectionCard>
        <div className="mh-stack">
          {active?.consultationId && (
            <AppointmentSummary
              entry={active}
              now={now}
              title="activeConsultation"
              resume
            />
          )}
          <AppointmentSummary entry={next} now={now} title="next" />
          {overdue && (
            <AppointmentSummary entry={overdue} now={now} title="awaiting" />
          )}
        </div>
      </div>
      <SectionCard title={d('quickActions')}>
        <ul className="doctor-quick">
          {actions.map(([key, to, Icon]) => (
            <li key={key}>
              <DoctorLink to={to}>
                <Icon size={17} aria-hidden="true" />
                {d(`quick.${key}.title`)}
              </DoctorLink>
              <p className="text-small text-muted mt-2">
                {d(`quick.${key}.description`)}
              </p>
            </li>
          ))}
        </ul>
      </SectionCard>
      <SectionCard title={d('documentationPending')}>
        {pending.length ? (
          <ul className="doctor-list">
            {pending.map((record) => (
              <li className="doctor-row" key={record.id}>
                <div>
                  <p className="font-bold">{record.name}</p>
                  <p className="text-small text-muted">
                    {record.id} · {stamp(record.startedAt)}
                  </p>
                </div>
                <p>{d(`documentation.${record.status}`)}</p>
                <DoctorLink to={`consultations/${record.id}`}>
                  {d('resumeDraft')}
                </DoctorLink>
              </li>
            ))}
          </ul>
        ) : (
          <Empty label="emptyDocumentation" />
        )}
      </SectionCard>
    </>
  );
}
