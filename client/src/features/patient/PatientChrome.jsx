import {
  CalendarDays,
  FolderHeart,
  House,
  UserRound,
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
  ['family', UsersRound],
];
const mobile = [...desktop.slice(0, 3), ['profile', UserRound]];

export function PatientNavigation({ small, base, p }) {
  return (
    <nav
      className={small ? 'patient-bottom' : 'patient-desktop'}
      aria-label={p(small ? 'mobileNav' : 'desktopNav')}
    >
      {(small ? mobile : desktop).map(([id, Icon]) => (
        <NavLink key={id} to={`${base}/${id}`}>
          <Icon size={20} aria-hidden="true" />
          <span>{p(small ? `tab.${id}` : `nav.${id}`)}</span>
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
        <PatientNavigation {...{ base, p }} />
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
                : [
                    'profile',
                    'family',
                    'settings',
                    'settings/reminders',
                    'help',
                  ]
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
