import { useId, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import {
  SearchInput,
  Textarea,
  TextInput,
} from '../../components/forms/Fields.jsx';
import { ConfirmationDialog } from '../../components/overlays/Overlays.jsx';
import {
  operationalCalendarDate,
  parseCalendarDate,
} from '../../utils/date-time.js';
import {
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
import { noteFields } from './workspace.js';

export function Records({ workspace, now }) {
  const { d, date, stamp } = useDoctorCopy();
  const [query, setQuery] = useState('');
  const [relationship, setRelationship] = useState('');
  const today = operationalCalendarDate(now);
  const patients = workspace
    .patients()
    .filter(
      (patient) =>
        match(query, patient.id, patient.name) &&
        (!relationship ||
          patient.appointments.some(({ date }) => date === today)),
    );
  return (
    <>
      <PageHeading
        title={d('nav.patients')}
        description={d('directoryIntro')}
      />
      <SectionCard title={d('assignedPatients')}>
        <div className="doctor-filters">
          <SearchInput
            label={d('searchPatients')}
            value={query}
            onChange={setQuery}
          />
          <Filter
            label={d('relationship')}
            value={relationship}
            onChange={setRelationship}
            any={d('allAssigned')}
            options={[['today', d('todayAssigned')]]}
          />
        </div>
        {patients.length ? (
          <ul className="doctor-list">
            {patients.map((patient) => (
              <li className="doctor-row" key={patient.id}>
                <div>
                  <p className="font-bold">{patient.name}</p>
                  <p className="text-small text-muted">{patient.id}</p>
                  <p className="text-small text-muted">
                    {patient.appointments.at(-1).id} ·{' '}
                    {date(patient.appointments.at(-1).date)}
                  </p>
                  {patient.history[0] && (
                    <p className="text-small text-muted">
                      {d('lastEncounter', {
                        time: stamp(patient.history[0].startedAt),
                      })}
                    </p>
                  )}
                </div>
                <p className="text-small">
                  {d(
                    patient.clinical ? 'authorizedClinical' : 'assignmentOnly',
                  )}
                </p>
                <DoctorLink to={`patients/${patient.id}`}>
                  {d('viewPatient')}
                </DoctorLink>
              </li>
            ))}
          </ul>
        ) : (
          <Empty label="emptyPatients" />
        )}
      </SectionCard>
    </>
  );
}

export function PatientRecord({ id, workspace, now }) {
  const { d, date } = useDoctorCopy();
  const patient = workspace.patient(id);
  if (!patient) return <Restricted />;
  const current = patient.appointments.find(
    (entry) =>
      entry.date === operationalCalendarDate(now) &&
      ['approved', 'inProgress'].includes(entry.status),
  );
  return (
    <>
      <PageHeading title={patient.name} description={patient.id} />
      <SectionCard title={d('patientOverview')}>
        <Facts
          rows={[
            [
              d('access'),
              d(patient.clinical ? 'authorizedClinical' : 'assignmentOnly'),
            ],
            ...(patient.guardian ? [[d('guardian'), d(patient.guardian)]] : []),
          ]}
        />
      </SectionCard>
      <SectionCard title={d('currentAppointment')}>
        {current ? (
          <div className="mh-inline">
            <span>
              {current.id} · {date(current.date)}
            </span>
            <Status entry={current} now={now} />
            <DoctorLink to={`appointments/${current.id}`}>
              {d('viewAppointment')}
            </DoctorLink>
          </div>
        ) : (
          <Empty label="emptyAppointments" />
        )}
      </SectionCard>
      <SectionCard title={d('authorizedHistory')}>
        {patient.history.length ? (
          <ConsultationList records={patient.history} />
        ) : (
          <Empty
            label={patient.clinical ? 'emptyConsultations' : 'restricted'}
          />
        )}
      </SectionCard>
    </>
  );
}

function ConsultationList({ records }) {
  const { d, stamp } = useDoctorCopy();
  return (
    <ul className="doctor-list">
      {records.map((record) => (
        <li className="doctor-row" key={record.id}>
          <div>
            <p className="font-bold">
              {record.id} · {record.name}
            </p>
            <p className="text-small text-muted">
              {record.patientId} · {record.appointmentId} ·{' '}
              {stamp(record.startedAt)}
            </p>
          </div>
          <p>{d(`documentation.${record.status}`)}</p>
          <DoctorLink to={`consultations/${record.id}`}>
            {d(record.status === 'finalized' ? 'viewNotes' : 'resumeDraft')}
          </DoctorLink>
        </li>
      ))}
    </ul>
  );
}

export function History({ workspace }) {
  const { d } = useDoctorCopy();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const status = params.get('documentation') ?? '';
  const invalid =
    (start && !parseCalendarDate(start)) ||
    (end && !parseCalendarDate(end)) ||
    (start && end && start > end);
  const records = invalid
    ? []
    : workspace.consultations().filter((entry) => {
        const day = operationalCalendarDate(new Date(entry.startedAt));
        return (
          (!start || day >= start) &&
          (!end || day <= end) &&
          (!status ||
            status === entry.status ||
            (status === 'pending' && entry.status !== 'finalized')) &&
          match(query, entry.name, entry.id, entry.patientId)
        );
      });
  return (
    <>
      <PageHeading
        title={d('nav.consultations')}
        description={d('historyIntro')}
      />
      <SectionCard title={d('authorizedHistory')}>
        <div className="doctor-filters">
          <SearchInput
            label={d('searchPatients')}
            value={query}
            onChange={setQuery}
          />
          <TextInput
            type="date"
            label={d('from')}
            value={start}
            onChange={(event) => setStart(event.target.value)}
          />
          <TextInput
            type="date"
            label={d('through')}
            value={end}
            onChange={(event) => setEnd(event.target.value)}
            error={invalid ? d('invalidRange') : undefined}
          />
          <Filter
            label={d('documentationLabel')}
            value={status}
            onChange={(value) =>
              setParams(value ? { documentation: value } : {})
            }
            any={d('allStatuses')}
            options={['pending', 'notStarted', 'draft', 'finalized'].map(
              (value) => [value, d(`documentation.${value}`)],
            )}
          />
        </div>
        {records.length ? (
          <ConsultationList records={records} />
        ) : (
          <Empty label="emptyConsultations" />
        )}
      </SectionCard>
    </>
  );
}

export function Consultation({
  id,
  workspace,
  identity,
  act,
  edits,
  setEdits,
}) {
  const { d, stamp } = useDoctorCopy();
  const record = workspace.getConsultation(id);
  const [missingSummary, setMissingSummary] = useState(false);
  const dirty = Boolean(edits[id]);
  const summaryId = useId();
  if (!record) return <Restricted />;
  const values = edits[id] ?? record.notes;
  const finalized = record.status === 'finalized';
  const update = (value) =>
    setEdits((previous) => {
      if (value) return { ...previous, [id]: value };
      const next = { ...previous };
      delete next[id];
      return next;
    });
  const save = (complete) => {
    const result = act(complete ? 'complete' : 'save', id, values, true);
    if (!result.error) update(null);
  };
  return (
    <>
      <PageHeading title={d('consultationWorkspace')} description={record.id} />
      <SectionCard title={record.name} description={d('encounterContext')}>
        <Facts
          rows={[
            [d('patientId'), record.patientId],
            [d('appointmentDetails'), record.appointmentId],
            [d('assignedDoctor'), identity.name],
            [d('startedAt'), stamp(record.startedAt)],
            [d('documentationLabel'), d(`documentation.${record.status}`)],
          ]}
        />
        <div className="mh-inline mt-4">
          <DoctorLink to={`patients/${record.patientId}`}>
            {d('viewPatient')}
          </DoctorLink>
          <DoctorLink to={`appointments/${record.appointmentId}`}>
            {d('returnAppointment')}
          </DoctorLink>
        </div>
      </SectionCard>
      <SectionCard
        title={d('notes')}
        description={d(finalized ? 'finalizedHelp' : 'notesHelp')}
      >
        <p role="status" className="text-small font-semibold mb-3">
          {dirty
            ? d('unsaved')
            : record.savedAt
              ? d(finalized ? 'completedAt' : 'savedAt', {
                  time: stamp(record.savedAt),
                })
              : null}
        </p>
        <form
          className="mh-stack"
          onSubmit={(event) => event.preventDefault()}
          autoComplete="off"
        >
          {noteFields.map((field) => (
            <Textarea
              key={field}
              id={field === 'summary' ? summaryId : undefined}
              label={d(`fields.${field}`)}
              value={values[field] ?? ''}
              spellCheck={false}
              readOnly={finalized}
              maxLength={2000}
              error={
                field === 'summary' && missingSummary && !values.summary?.trim()
                  ? d('requiredSummary')
                  : undefined
              }
              helper={
                field === 'summary' && !finalized ? d('summaryHelp') : undefined
              }
              onChange={({ target }) =>
                update({ ...values, [field]: target.value })
              }
            />
          ))}
          {!finalized && (
            <div className="mh-inline">
              <Button onClick={() => save(false)}>{d('saveDraft')}</Button>
              {values.summary?.trim() ? (
                <ConfirmationDialog
                  title={d('completeVisit')}
                  description={d('confirmComplete')}
                  trigger={
                    <Button variant="primary">{d('completeVisit')}</Button>
                  }
                  confirmLabel={d('completeVisit')}
                  onConfirm={() => save(true)}
                />
              ) : (
                <Button
                  variant="primary"
                  onClick={() => {
                    setMissingSummary(true);
                    document.getElementById(summaryId)?.focus();
                  }}
                >
                  {d('completeVisit')}
                </Button>
              )}
              {dirty && (
                <ConfirmationDialog
                  title={d('discard')}
                  description={d('confirmDiscard')}
                  trigger={<Button variant="ghost">{d('discard')}</Button>}
                  confirmLabel={d('discard')}
                  onConfirm={() => update(null)}
                />
              )}
            </div>
          )}
        </form>
      </SectionCard>
    </>
  );
}
