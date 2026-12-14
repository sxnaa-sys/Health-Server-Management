import {
  DoctorProfile,
  DoctorSchedule,
  DoctorServices,
} from './DoctorAccess.jsx';
import { AvailabilityRequests } from './Requests.jsx';

export default function StaffAccess({ admin, view }) {
  if (view === 'profile') return <DoctorProfile />;
  if (view === 'schedule') return <DoctorSchedule />;
  if (view === 'services') return <DoctorServices />;
  return <AvailabilityRequests admin={admin} id={view.split('/')[1]} />;
}
