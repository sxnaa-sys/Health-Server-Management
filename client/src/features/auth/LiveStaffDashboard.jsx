import { ConsultationMetrics } from '../doctor/Consultations.jsx';
import { useEffect, useState } from 'react';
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
import { StatGrid } from '../admin/Dashboard.jsx';
import { SecurityNotifications } from './SecurityNotifications.jsx';
import { patientAdminRead, staffOverview } from './login-api.js';

const adminQuick = [
  ['patients', 'viewPatients', FolderHeart],
  ['guardian-requests', 'reviewGuardians', ClipboardList],
  ['patients/duplicates', 'reviewDuplicates', FolderHeart],
  ['doctors?action=add', 'addDoctor', Stethoscope],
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
  const [doctorCount, setDoctorCount] = useState();
  const [patientCount, setPatientCount] = useState();
  const [authorizedPatients, setAuthorizedPatients] = useState();
  useEffect(() => {
    if (!admin || !management) return;
    let active = true;
    patientAdminRead('/admin/patients/statistics').then(
      (value) => {
        if (active) setPatientCount(value.total);
      },
      () => {},
    );
    staffOverview().then(
      (value) => {
        if (active) setDoctorCount(value.activeDoctors);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [admin, management]);
  useEffect(() => {
    if (admin) return;
    let active = true;
    patientAdminRead('/doctor/patients/statistics').then(
      (value) => {
        if (active) setAuthorizedPatients(value.total);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [admin]);
  const copy = (key) => t('staffAuth.live.' + key);
  const quick = admin ? adminQuick : doctorQuick;
  return (
    <div className="admin-stack">
      <section className="rounded-lg border border-border bg-light-teal p-5 text-dark-teal sm:p-7">
        <h2 className="text-card font-bold break-words">
          {t('staffAuth.portal.welcome')} {name}
        </h2>
        <p className="mt-2">{copy(admin ? 'adminIntro' : 'doctorIntro')}</p>
      </section>
      {admin ? (
        <>
          <StatGrid
            live
            metrics={[patientCount, null, null, doctorCount, null, null]}
          />
          <div className="admin-charts-grid">
            <SectionCard
              title={copy('overview')}
              description={copy('appointmentData')}
            />
            <SectionCard
              title={copy('breakdown')}
              description={copy('appointmentData')}
            />
          </div>
          <SectionCard
            title={copy('requests')}
            description={copy('appointmentData')}
          />
        </>
      ) : (
        <>
          <SectionCard
            title={t('doctorRecords.total')}
            description={
              authorizedPatients === undefined
                ? copy('unavailable')
                : String(authorizedPatients)
            }
          />
          <ConsultationMetrics />
          <div className="doctor-metrics">
            {['today', 'pending', 'completed', 'next'].map((id) => (
              <SectionCard
                key={id}
                title={copy('metrics.' + id)}
                description={copy('unavailable')}
              />
            ))}
          </div>
          <div className="doctor-main-grid">
            <SectionCard
              title={copy('timeline')}
              description={copy('appointmentData')}
            />
            <SectionCard
              title={copy('nextVisit')}
              description={copy('appointmentData')}
            />
          </div>
          <SectionCard
            title={copy('notes')}
            description={copy('clinicalData')}
          />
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
