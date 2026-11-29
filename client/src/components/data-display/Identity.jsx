import { useState } from 'react';
import { UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const tones = {
  pending: 'warning',
  approved: 'success',
  inProgress: 'information',
  rescheduled: 'information',
  completed: 'success',
  cancelled: 'neutral',
  declined: 'error',
  noShow: 'warning',
  queued: 'warning',
  simulated: 'information',
  sent: 'information',
  delivered: 'success',
  failed: 'error',
  active: 'success',
  inactive: 'neutral',
};
export function Badge({ children, variant = 'neutral', icon }) {
  return (
    <span className="mh-badge" data-tone={variant}>
      {icon}
      {children}
    </span>
  );
}
export function StatusBadge({ status, variant, children, icon }) {
  const { t } = useTranslation();
  return (
    <Badge variant={variant ?? tones[status] ?? 'neutral'} icon={icon}>
      {children ??
        t(`ui.status.${status}`, { defaultValue: t('ui.unknownStatus') })}
    </Badge>
  );
}
function AvatarImage({ src, name, initials }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? (
    <img src={src} alt="" onError={() => setFailed(true)} />
  ) : (
    <span aria-hidden="true">
      {initials ??
        (name ? (
          name
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => Array.from(part)[0])
            .join('')
            .toUpperCase()
        ) : (
          <UserRound size={20} />
        ))}
    </span>
  );
}
export function Avatar({
  src,
  name,
  initials,
  size = 'medium',
  decorative = false,
}) {
  const { t } = useTranslation();
  return (
    <span
      className="mh-avatar"
      data-size={size}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : name || t('ui.profileImage')}
    >
      <AvatarImage key={src ?? ''} {...{ src, name, initials }} />
    </span>
  );
}
export function IdentitySummary({ name, description, src, initials, actions }) {
  return (
    <div className="mh-inline">
      <Avatar {...{ src, initials, name }} decorative />
      <div className="min-w-0 break-words">
        <p className="font-bold">{name}</p>
        {description && <p className="text-small text-muted">{description}</p>}
      </div>
      {actions}
    </div>
  );
}
