import { NavLink } from 'react-router';
import { useTranslation } from 'react-i18next';
import { FoundationLayout } from './FoundationLayout.jsx';

const links = [
  { to: '/dev', id: 'status' },
  { to: '/dev/brand', id: 'brand' },
  { to: '/dev/components', id: 'components' },
  { to: '/dev/auth', id: 'auth' },
  { to: '/dev/admin', id: 'admin' },
  { to: '/dev/doctor', id: 'doctor' },
  { to: '/dev/patient', id: 'patient' },
  { to: '/', id: 'public' },
];

export default function DevelopmentLayout() {
  const { t } = useTranslation();
  return (
    <FoundationLayout
      navigation={
        <nav
          aria-label={t('developmentNavigation.label')}
          className="mh-inline gap-4"
        >
          {links.map((link) => (
            <NavLink key={link.to} className="preview-link" end to={link.to}>
              {t(`developmentNavigation.${link.id}`)}
            </NavLink>
          ))}
        </nav>
      }
    />
  );
}
