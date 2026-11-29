import {
  Bell,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardList,
  FolderHeart,
  LayoutDashboard,
  MessageSquare,
  Settings,
  ShieldCheck,
  Stethoscope,
  UserRound,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { Badge } from '../../components/data-display/Identity.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import {
  EmptyState,
  LoadingIndicator,
} from '../../components/feedback/Feedback.jsx';
import { Select } from '../../components/forms/Selection.jsx';
import { PortalNotificationTrigger } from '../../components/portal/PortalShell.jsx';
import { formatOperationalDate } from '../../utils/date-time.js';

export const base = '/dev/admin';
export const modules = [
  ['dashboard', LayoutDashboard],
  ['patients', FolderHeart],
  ['appointments', CalendarDays],
  ['doctors', Stethoscope],
  ['services', ClipboardList],
  ['sms', MessageSquare],
  ['reports', ChartNoAxesCombined],
  ['users', Users],
  ['audit-logs', ShieldCheck],
  ['settings', Settings],
  ['profile', UserRound],
];

export function navigationGroups(t, scope = 'admin') {
  const items = modules.map(([id, Icon]) => ({
    id,
    Icon,
    label: t(`${scope}.modules.${id}`),
  }));
  return [
    {
      id: 'workspace',
      label: t(scope + '.workspace'),
      items: items.slice(0, 7),
    },
    {
      id: 'administration',
      label: t(scope + '.administration'),
      items: items.slice(7, 10),
    },
  ];
}
export function searchEntries(t, data) {
  return [
    ...modules.map(([id]) => ({
      kind: 'module',
      label: t(`admin.modules.${id}`),
      path: `${base}/${id}`,
    })),
    ...[...data.patients, ...data.doctors].map(({ id, name }) => ({
      kind: 'record',
      label: `${id} · ${name}`,
      path: `${base}/${id.startsWith('P-') ? 'patients' : 'doctors'}?q=${encodeURIComponent(id)}`,
    })),
    ...data.appointments.map(({ id }) => ({
      kind: 'record',
      label: id,
      path: `${base}/appointments?q=${encodeURIComponent(id)}`,
    })),
  ];
}

const icons = { pending: CalendarDays, failed: MessageSquare, system: Bell };
export function AdminNotificationCenter({ items, read, setRead, loading }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState('');
  const unread = items.filter(({ id }) => !read.includes(id)).length;
  const filtered = items.filter(({ kind }) => !category || kind === category);
  function mark(id) {
    setRead((previous) =>
      previous.includes(id) ? previous : [...previous, id],
    );
  }
  return (
    <Dialog
      title={t('ui.notifications')}
      open={open}
      onOpenChange={setOpen}
      description={t('admin.notificationHelp')}
      trigger={
        <PortalNotificationTrigger
          label={t('admin.notificationCount', { count: unread })}
          count={unread}
        />
      }
    >
      <div className="mh-stack mt-3">
        <div className="admin-notification-toolbar">
          <Select
            label={t('admin.category')}
            value={category}
            placeholder={t('admin.all')}
            options={Object.keys(icons).map((value) => ({
              value,
              label: t(`admin.notifications.${value}.title`),
            }))}
            onChange={(event) => setCategory(event.target.value)}
          />
          <Button
            disabled={!unread}
            onClick={() =>
              setRead((previous) => [
                ...new Set([...previous, ...items.map(({ id }) => id)]),
              ])
            }
          >
            {t('admin.markAll')}
          </Button>
        </div>
        {loading ? (
          <LoadingIndicator />
        ) : !filtered.length ? (
          <EmptyState />
        ) : (
          <ul className="admin-notification-list">
            {filtered.map(({ id, kind, at, path }) => {
              const Icon = icons[kind];
              const seen = read.includes(id);
              return (
                <li key={id}>
                  <span className="admin-stat-icon">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>{t(`admin.notifications.${kind}.title`)}</strong>
                    <p>{t(`admin.notifications.${kind}.description`)}</p>
                    <time dateTime={at}>
                      {formatOperationalDate(
                        new Date(at),
                        i18n.resolvedLanguage,
                      )}
                    </time>
                    <div className="mh-inline mt-1">
                      <Badge variant={seen ? 'neutral' : 'information'}>
                        {t(seen ? 'ui.read' : 'ui.unread')}
                      </Badge>
                      <Link
                        className="preview-link"
                        to={`${base}/${path}`}
                        onClick={() => {
                          mark(id);
                          setOpen(false);
                        }}
                      >
                        {t('admin.openModule')}
                      </Link>
                      {!seen && (
                        <Button
                          size="small"
                          variant="ghost"
                          onClick={() => mark(id)}
                        >
                          {t('admin.markRead')}
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
