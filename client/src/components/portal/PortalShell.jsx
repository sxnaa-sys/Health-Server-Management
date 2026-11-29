import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '../BrandLogo.jsx';
import { Button, IconButton } from '../Button.jsx';
import { LanguageSelector } from '../LanguageSelector.jsx';
import { Avatar } from '../data-display/Identity.jsx';
import {
  Dialog,
  Drawer,
  DropdownMenu,
  Tooltip,
} from '../overlays/Overlays.jsx';
import { SearchInput } from '../forms/Fields.jsx';

function PortalNavigationItem({ item, base, collapsed, onNavigate }) {
  const link = (
    <NavLink
      end={!item.nested}
      to={`${base}/${item.id}`}
      onClick={onNavigate}
      className="portal-nav-item"
      aria-label={collapsed ? item.label : undefined}
    >
      <item.Icon size={19} aria-hidden="true" />
      {!collapsed && <span>{item.label}</span>}
    </NavLink>
  );
  return (
    <li>{collapsed ? <Tooltip trigger={link}>{item.label}</Tooltip> : link}</li>
  );
}

function PortalSidebar({
  base,
  groups,
  collapsed = false,
  onNavigate,
  subtitle,
  labels,
}) {
  return (
    <>
      <Link
        className="portal-brand"
        to={`${base}/dashboard`}
        onClick={onNavigate}
      >
        <BrandLogo
          variant={collapsed ? 'compact' : 'horizontal'}
          size={36}
          subtitle={false}
        />
        {!collapsed && <span>{subtitle}</span>}
      </Link>
      <nav className="portal-navigation" aria-label={labels.navigation}>
        {groups.map(({ id, label, items }) => (
          <div key={id} className="portal-nav-group">
            <p className={collapsed ? 'sr-only' : 'portal-group-label'}>
              {label}
            </p>
            <ul>
              {items.map((item) => (
                <PortalNavigationItem
                  key={item.id}
                  {...{ item, base, collapsed, onNavigate }}
                />
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}

function PortalMobileDrawer(props) {
  const { labels, navigation } = props;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia?.('(min-width: 64rem)');
    function close({ matches }) {
      if (matches) setOpen(false);
    }
    desktop?.addEventListener('change', close);
    return () => desktop?.removeEventListener('change', close);
  }, []);
  return (
    <Drawer
      open={open}
      onOpenChange={setOpen}
      title={labels.navigation}
      trigger={
        <IconButton label={labels.open} className="portal-mobile-toggle">
          <Menu size={20} aria-hidden="true" />
        </IconButton>
      }
    >
      <PortalSidebar {...navigation} onNavigate={() => setOpen(false)} />
    </Drawer>
  );
}

function SearchContent({ entries, labels, onSelect }) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLocaleLowerCase();
  const results = (
    term
      ? entries.filter(({ label }) => label.toLocaleLowerCase().includes(term))
      : entries.filter(({ kind }) => kind === 'module')
  ).slice(0, 12);
  return (
    <div className="mh-stack mt-3">
      <SearchInput
        autoFocus
        label={labels.search}
        value={query}
        onChange={setQuery}
      />
      {!results.length && (
        <p role="status" className="text-muted">
          {labels.noResults}
        </p>
      )}
      {['module', 'record'].map((kind) => {
        const group = results.filter((item) => item.kind === kind);
        return (
          group.length > 0 && (
            <section key={kind}>
              <h3 className="text-small font-bold">{labels[kind]}</h3>
              <ul className="portal-search-results">
                {group.map(({ path, label }) => (
                  <li key={path}>
                    <Link
                      to={path}
                      onClick={onSelect}
                      className="portal-nav-item"
                    >
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
    </div>
  );
}

export function PortalSearch({ entries, labels }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      title={labels.search}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          variant="outline"
          className="portal-search-trigger"
          leadingIcon={<Search size={18} aria-hidden="true" />}
          aria-label={labels.search}
        >
          <span>{labels.search}</span>
        </Button>
      }
    >
      {open && (
        <SearchContent
          entries={entries}
          labels={labels}
          onSelect={() => setOpen(false)}
        />
      )}
    </Dialog>
  );
}

export function PortalNotificationTrigger({ count, label, ...props }) {
  return (
    <IconButton
      {...props}
      className="portal-notification-trigger"
      label={label}
    >
      <Bell size={19} aria-hidden="true" />
      {count > 0 && <span aria-hidden="true">{count}</span>}
    </IconButton>
  );
}

function PortalAccountMenu({
  labels,
  identity,
  base,
  onExit,
  accountSettingsPath,
}) {
  const navigate = useNavigate();
  return (
    <DropdownMenu
      portalled={false}
      trigger={
        <Button
          variant="ghost"
          className="portal-account"
          aria-label={`${labels.account} · ${identity}`}
        >
          <Avatar size="small" decorative />
          <span>{identity}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </Button>
      }
      items={[
        { id: 'role', label: labels.role, disabled: true },
        {
          id: 'profile',
          label: labels.profile,
          onSelect: () => navigate(`${base}/profile`),
        },
        {
          id: 'settings',
          label: labels.settings,
          onSelect: () => navigate(accountSettingsPath ?? `${base}/settings`),
        },
        { id: 'exit', label: labels.exit, onSelect: onExit },
      ]}
    />
  );
}

export function PortalLayout({
  preferenceKey,
  base,
  groups,
  subtitle,
  entries,
  title,
  labels,
  identity,
  notifications,
  children,
  onExit,
  accountSettingsPath,
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const main = useRef(null);
  const lastPath = useRef(pathname);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(preferenceKey) === 'collapsed';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    main.current?.focus({ preventScroll: true });
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }, [pathname]);
  function toggle() {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(preferenceKey, collapsed ? 'expanded' : 'collapsed');
    } catch {
      /* preference is optional */
    }
  }
  const navigation = { base, groups, subtitle, labels };
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <div className="portal" data-collapsed={collapsed}>
      <a className="skip-link" href="#portal-main">
        {t('skip')}
      </a>
      <aside className="portal-sidebar">
        <PortalSidebar {...navigation} collapsed={collapsed} />
      </aside>
      <div className="portal-workspace">
        <header className="portal-header">
          <div className="portal-breadcrumb">
            <PortalMobileDrawer labels={labels} navigation={navigation} />
            <IconButton
              className="portal-desktop-toggle"
              onClick={toggle}
              label={collapsed ? labels.expand : labels.collapse}
              aria-expanded={!collapsed}
            >
              <Toggle size={19} aria-hidden="true" />
            </IconButton>
            <span aria-current="page">{title}</span>
          </div>
          <div className="portal-header-actions">
            <PortalSearch entries={entries} labels={labels} />
            {notifications}
            <LanguageSelector />
            <PortalAccountMenu
              {...{ labels, identity, base, onExit, accountSettingsPath }}
            />
          </div>
        </header>
        <main
          id="portal-main"
          ref={main}
          tabIndex={-1}
          className="portal-content"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
