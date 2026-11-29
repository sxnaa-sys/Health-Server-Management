import { useState } from 'react';
import { useNavigate } from 'react-router';
import { appointmentStatuses } from '@manito/shared';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { SearchInput, TextInput } from '../../components/forms/Fields.jsx';
import { ConfirmationDialog } from '../../components/overlays/Overlays.jsx';
import { operationalCalendarDate } from '../../utils/date-time.js';
import {
  base,
  DoctorLink,
  Empty,
  Facts,
  Filter,
  match,
  PageHeading,
  Restricted,
  Status,
  useDoctorCopy,
} from './common.jsx';

export function AppointmentActions({ entry, workspace, act }) {
  const { d } = useDoctorCopy();
  const navigate = useNavigate();
  const { id, consultationId } = entry;
  return (
    <div className="mh-inline">
      {workspace.eligible(id, 'start') && (
        <ConfirmationDialog
          title={d('start')}
          description={d('confirmStart', { id })}
          confirmLabel={d('patientPresent')}
          trigger={<Button variant="primary">{d('start')}</Button>}
          onConfirm={() => {
            const result = act('start', id, true);
            if (!result.error) navigate(`${base}/consultations/${result.id}`);
          }}
        />
      )}
      {workspace.eligible(id, 'noShow') && (
        <ConfirmationDialog
          title={d('noShow')}
          description={d('confirmNoShow', { id })}
          confirmLabel={d('noShow')}
          trigger={<Button>{d('noShow')}</Button>}
          onConfirm={() => act('noShow', id, true)}
        />
      )}
      {consultationId && (
        <DoctorLink
          to={`consultations/${consultationId}`}
          primary={entry.status === 'inProgress'}
        >
          {d(entry.status === 'inProgress' ? 'resume' : 'viewNotes')}
        </DoctorLink>
      )}
    </div>
  );
}

export function Appointments({ workspace, now, act }) {
  const { d, date, clock } = useDoctorCopy();
  const [day, setDay] = useState(() => operationalCalendarDate(now));
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const entries = workspace
    .appointments()
    .filter(
      (entry) =>
        (!day || entry.date === day) &&
        (!status || entry.status === status) &&
        match(query, entry.id, entry.name, entry.patientId),
    );
  const columns = [
    'reference',
    'patient',
    'visitType',
    'date',
    'time',
    'statusLabel',
    'actions',
  ];
  return (
    <>
      <PageHeading
        title={d('nav.appointments')}
        description={d('assignedAppointments')}
      />
      <SectionCard title={day ? date(day, 'full') : d('allDates')}>
        <div className="doctor-filters">
          <SearchInput
            label={d('searchAppointments')}
            value={query}
            onChange={setQuery}
          />
          <TextInput
            label={d('date')}
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
          <Filter
            label={d('statusLabel')}
            value={status}
            onChange={setStatus}
            any={d('allStatuses')}
            options={appointmentStatuses.map((value) => [
              value,
              d(`status.${value}`),
            ])}
          />
        </div>
        {entries.length ? (
          <div
            className="doctor-table-wrap"
            tabIndex={0}
            role="region"
            aria-label={d('nav.appointments')}
          >
            <table className="doctor-table">
              <thead>
                <tr>
                  {columns.map((key) => (
                    <th scope="col" key={key}>
                      {d(key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">{entry.id}</th>
                    <td>{entry.name}</td>
                    <td>{d(`visit.${entry.type}`)}</td>
                    <td>{date(entry.date)}</td>
                    <td>
                      {clock(entry.start)} – {clock(entry.end)}
                    </td>
                    <td>
                      <Status {...{ entry, now }} />
                    </td>
                    <td>
                      <div className="mh-stack">
                        <DoctorLink
                          to={`appointments/${entry.id}`}
                          aria-label={`${d('viewAppointment')} ${entry.id}`}
                        >
                          {d('viewAppointment')}
                        </DoctorLink>
                        <AppointmentActions {...{ entry, workspace, act }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty label="emptyAppointments" />
        )}
      </SectionCard>
    </>
  );
}

export function AppointmentDetails({ id, workspace, now, act, identity }) {
  const { d, date, clock } = useDoctorCopy();
  const entry = workspace.getAppointment(id);
  if (!entry) return <Restricted />;
  return (
    <>
      <PageHeading title={d('appointmentDetails')} description={id} />
      <SectionCard title={entry.name}>
        <Facts
          rows={[
            [d('patientId'), entry.patientId],
            [d('date'), date(entry.date)],
            [d('time'), `${clock(entry.start)} – ${clock(entry.end)}`],
            [d('assignedDoctor'), identity.name],
            [d('visitType'), d(`visit.${entry.type}`)],
            [d('statusLabel'), <Status {...{ entry, now }} />],
          ]}
        />
        <div className="mh-inline mt-4">
          <AppointmentActions {...{ entry, workspace, act }} />
          {workspace.patient(entry.patientId) && (
            <DoctorLink to={`patients/${entry.patientId}`}>
              {d('viewPatient')}
            </DoctorLink>
          )}
          <DoctorLink to="appointments">{d('allAppointments')}</DoctorLink>
        </div>
      </SectionCard>
    </>
  );
}
