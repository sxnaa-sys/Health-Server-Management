import { ConsultationMetrics } from '../doctor/Consultations.jsx';
import { lazy, Suspense, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  ClipboardList,
  FolderHeart,
  Stethoscope,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { SectionCard } from '../../components/Card.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { PortalNotificationTrigger } from '../../components/portal/PortalShell.jsx';
import { Button } from '../../components/Button.jsx';
import { useRead } from '../admin/useManagementRead.js';
import { useAppointmentCopy } from '../admin/appointments/shared.js';
import { SecurityNotifications } from './SecurityNotifications.jsx';

const DoctorAppointmentMetrics = lazy(async () => ({
  default: (await import('../doctor/appointments/Workspace.jsx'))
    .DoctorAppointmentMetrics,
}));

const adminQuick = [
  ['patients', 'viewPatients', FolderHeart],
  ['guardian-requests', 'reviewGuardians', ClipboardList],
  ['patients/duplicates', 'reviewDuplicates', FolderHeart],
  ['doctors/invitations?action=add', 'addDoctor', Stethoscope],
  ['appointments', 'reviewAppointments', CalendarDays],
  ['users', 'reviewAccounts', ClipboardList],
  ['audit-logs', 'reviewAudit', FolderHeart],
];
const doctorQuick = [
  ['appointments', 'appointments', CalendarDays],
  ['patients', 'patients', FolderHeart],
  ['consultations/new', 'newConsultation', ClipboardList],
  ['consultations', 'consultationHistory', ClipboardList],
  ['schedule', 'schedule', ClipboardList],
];

export function StaffNotificationCenter() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={t('ui.notifications')}
      open={open}
      onOpenChange={setOpen}
      trigger={<PortalNotificationTrigger label={t('ui.notifications')} />}
    >
      {open && <SecurityNotifications />}
    </Dialog>
  );
}

export function LiveStaffDashboard({ admin, name, base, management }) {
  const { t } = useTranslation();
  const { c, date, error } = useAppointmentCopy();
  const [revision, setRevision] = useState(0);
  const read = { abortable: true };
  const patients = useRead(base + '/patients/statistics', revision, read);
  const doctors = useRead(admin ? '/staff/overview' : null, revision, read);
  const appointments = useRead(
    admin && management ? '/admin/appointments/stats' : null,
    revision,
    read,
  );
  const copy = (key) => t('staffAuth.live.' + key);
  const quick = admin
    ? adminQuick.filter(
        ([path]) =>
          management ||
          !['appointments', 'doctors/invitations?action=add'].includes(path),
      )
    : doctorQuick;
  const count = (state, field) =>
    state.error
      ? copy('unavailable')
      : (state.data?.[field] ?? t('ui.loading'));
  return (
    <div className="admin-stack">
      <section className="staff-overview">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-card font-bold break-words">
              {t('staffAuth.portal.welcome')} {name}
            </h2>
            <p className="text-small text-muted">
              {copy(admin ? 'adminIntro' : 'doctorIntro')}
            </p>
          </div>
          <Button onClick={() => setRevision((v) => v + 1)}>
            {c('refresh')}
          </Button>
        </div>
        <dl className="staff-totals">
          <div>
            <dt>
              {admin ? copy('metrics.patients') : t('doctorRecords.total')}
            </dt>
            <dd>{count(patients, 'total')}</dd>
          </div>
          {admin && (
            <div>
              <dt>{copy('metrics.doctors')}</dt>
              <dd>{count(doctors, 'activeDoctors')}</dd>
            </div>
          )}
        </dl>
      </section>
      {admin && management && (
        <SectionCard
          title={c('overview')}
          description={
            appointments.data &&
            c('todayScope', { date: date(appointments.data.date) })
          }
        >
          {appointments.error ? (
            <p role="alert">{error(appointments.error)}</p>
          ) : !appointments.data ? (
            <p role="status">{t('ui.loading')}</p>
          ) : (
            <div className="staff-queues">
              {['pending', 'review', 'today'].map((key) => (
                <Link
                  key={key}
                  to={
                    base +
                    '/appointments/' +
                    (key === 'today'
                      ? 'calendar?view=daily&date=' + appointments.data.date
                      : key)
                  }
                >
                  <span>{c('counts.' + key)}</span>
                  <strong>{appointments.data[key]}</strong>
                  <ArrowRight size={17} aria-hidden="true" />
                </Link>
              ))}
            </div>
          )}
        </SectionCard>
      )}
      {!admin && (
        <>
          <ConsultationMetrics key={'consultations' + revision} />
          <Suspense fallback={<p role="status">{t('ui.loading')}</p>}>
            <DoctorAppointmentMetrics key={'appointments' + revision} />
          </Suspense>
        </>
      )}
      <section className="admin-quick">
        <h2>{copy('quick')}</h2>
        <div className="admin-quick-grid">
          {quick.map(([path, label, Icon]) => (
            <Link
              className="admin-panel admin-quick-link"
              key={path}
              to={base + '/' + path}
            >
              <Icon size={19} aria-hidden="true" />
              <span>
                {['newConsultation', 'consultationHistory'].includes(label)
                  ? t('consultations.' + label)
                  : t('patientDirectory.' + label, {
                      defaultValue: copy('actions.' + label),
                    })}
              </span>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
