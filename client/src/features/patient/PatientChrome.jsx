import { useTranslation } from 'react-i18next';
import {
  Stethoscope,
  CalendarDays,
  FolderHeart,
  House,
  UsersRound,
} from 'lucide-react';
import { Link, NavLink, useNavigate } from 'react-router';
import { BrandLogo } from '../../components/BrandLogo.jsx';
import { Button } from '../../components/Button.jsx';
import { LanguageSelector } from '../../components/LanguageSelector.jsx';
import { Avatar } from '../../components/data-display/Identity.jsx';
import { DropdownMenu } from '../../components/overlays/Overlays.jsx';
import { PortalNotificationTrigger } from '../../components/portal/PortalShell.jsx';
const desktop = [
  ['dashboard', House],
  ['appointments', CalendarDays],
  ['records', FolderHeart],
  ['child-appointments', UsersRound],
];
const mobile = desktop;

export function PatientNavigation({ small, base, p, authenticated }) {
  const { t } = useTranslation();
  const items = [
    ...(small ? mobile : desktop),
    ...(authenticated ? [['services', Stethoscope]] : []),
  ];
  return (
    <nav
      className={small ? 'patient-bottom' : 'patient-desktop'}
      data-directory={small && authenticated ? 'true' : undefined}
      aria-label={p(small ? 'mobileNav' : 'desktopNav')}
    >
      {items.map(([id, Icon]) => (
        <NavLink key={id} to={`${base}/${id}`}>
          <Icon size={20} aria-hidden="true" />
          <span>
            {id === 'services'
              ? t(small ? 'serviceAccess.services' : 'serviceAccess.directory')
              : p(small ? `tab.${id}` : `nav.${id}`)}
          </span>
        </NavLink>
      ))}
    </nav>
  );
}

export function PatientHeader({
  unread,
  exit,
  guard,
  base,
  p,
  identity,
  exitLabel,
  exitDisabled,
  authenticated = false,
}) {
  const navigate = useNavigate();
  return (
    <header className="patient-header">
      <div className="patient-header-inner">
        <Link to={`${base}/dashboard`} aria-label={p('homeBrand')}>
          <BrandLogo variant="horizontal" size={32} subtitle={false} />
        </Link>
        <PatientNavigation {...{ base, p, authenticated }} />
        <div className="patient-header-actions">
          <PortalNotificationTrigger
            label={p('notificationCount', { count: unread })}
            count={unread}
            onClick={() => {
              if (guard()) navigate(`${base}/notifications`);
            }}
          />
          <LanguageSelector />
          <DropdownMenu
            portalled={false}
            trigger={
              <Button
                variant="ghost"
                className="patient-account"
                aria-label={`${p('accountMenu')} · ${identity}`}
              >
                <Avatar size="small" decorative />
                <span>{identity}</span>
              </Button>
            }
            items={[
              { id: 'identity', label: identity, disabled: true },
              ...(authenticated
                ? ['profile', 'settings/security', 'settings']
                : ['profile', 'settings', 'settings/reminders', 'help']
              ).map((id) => ({
                id,
                label: p(`nav.${id}`),
                onSelect: () => {
                  if (guard()) navigate(`${base}/${id}`);
                },
              })),
              {
                id: 'exit',
                label: exitLabel,
                onSelect: exit,
                disabled: exitDisabled,
              },
            ]}
          />
        </div>
      </div>
    </header>
  );
}
