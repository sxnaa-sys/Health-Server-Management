import * as TabsPrimitive from '@radix-ui/react-tabs';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

export function NavigationItem({ to, current, children }) {
  return (
    <Link
      className="mh-nav-item"
      to={to}
      aria-current={current ? 'page' : undefined}
    >
      {children}
    </Link>
  );
}
export function Breadcrumbs({ items, label }) {
  const { t } = useTranslation();
  return (
    <nav aria-label={label ?? t('ui.breadcrumbs')}>
      <ol className="mh-inline">
        {items.map(({ id, label: text, to }, index) => (
          <li key={id} className="mh-inline">
            {index > 0 && <span aria-hidden="true">/</span>}
            {index === items.length - 1 ? (
              <span aria-current="page">{text}</span>
            ) : (
              <NavigationItem to={to}>{text}</NavigationItem>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
export function Tabs({ items, label, ...props }) {
  return (
    <TabsPrimitive.Root {...props}>
      <TabsPrimitive.List className="mh-inline" aria-label={label}>
        {items.map(({ value, label: text, disabled }) => (
          <TabsPrimitive.Trigger
            key={value}
            className="action mh-tab"
            value={value}
            disabled={disabled}
          >
            {text}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {items.map(({ value, content }) => (
        <TabsPrimitive.Content className="mt-3" value={value} key={value}>
          {content}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  );
}
