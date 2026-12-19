import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CircleCheck,
  CircleX,
  Info,
  LoaderCircle,
  SearchX,
  ShieldAlert,
  TriangleAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '../Button.jsx';

const icons = {
  information: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  error: CircleX,
};
export function Alert({
  variant = 'information',
  title,
  description,
  icon,
  action,
  onDismiss,
  announce = false,
}) {
  const { t } = useTranslation();
  const Icon = icons[variant];
  return (
    <div
      className="mh-alert"
      data-tone={variant}
      role={announce ? (variant === 'error' ? 'alert' : 'status') : undefined}
    >
      {icon === false ? null : (icon ?? <Icon size={20} aria-hidden="true" />)}
      <div className="min-w-0 break-words">
        {title && <p className="font-bold">{title}</p>}
        {description && <p className="text-small">{description}</p>}
        {action && <div className="mt-2">{action}</div>}
      </div>
      {onDismiss && (
        <IconButton label={t('ui.dismiss')} variant="ghost" onClick={onDismiss}>
          <X size={18} aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}

export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const sequence = useRef(0);
  function addToast({
    variant = 'information',
    title,
    description,
    duration = 7000,
  }) {
    const id = ++sequence.current;
    setToasts((current) =>
      current.some(
        (toast) =>
          toast.title === title &&
          toast.description === description &&
          toast.variant === variant,
      )
        ? current
        : [...current, { id, variant, title, description, duration }],
    );
  }
  const dismissToast = useCallback(
    (id) => setToasts((current) => current.filter((toast) => toast.id !== id)),
    [],
  );
  return { toasts, addToast, dismissToast };
}
function Toast({ toast, onDismiss }) {
  const { id, duration } = toast;
  useEffect(() => {
    if (duration <= 0) return;
    const timer = setTimeout(() => onDismiss(id), duration);
    return () => clearTimeout(timer);
  }, [id, duration, onDismiss]);
  return <Alert {...toast} announce onDismiss={() => onDismiss(id)} />;
}
export function ToastViewport({ toasts, onDismiss }) {
  const { t } = useTranslation();
  return (
    <aside className="mh-toasts" aria-label={t('ui.notifications')}>
      {toasts.map((toast) => (
        <Toast toast={toast} onDismiss={onDismiss} key={toast.id} />
      ))}
    </aside>
  );
}

export function Spinner({ size = 20 }) {
  return (
    <LoaderCircle
      size={size}
      className="motion-safe:animate-spin"
      aria-hidden="true"
    />
  );
}
export function LoadingIndicator({ label }) {
  const { t } = useTranslation();
  return (
    <p role="status" className="mh-inline text-muted">
      <Spinner />
      {label ?? t('ui.loading')}
    </p>
  );
}
export function Skeleton({ className = '' }) {
  return <div className={`mh-skeleton ${className}`} aria-hidden="true" />;
}
export function SkeletonCard() {
  return (
    <div className="panel mh-stack" aria-hidden="true">
      <Skeleton className="w-1/2" />
      <Skeleton />
      <Skeleton className="w-2/3" />
    </div>
  );
}
export function SkeletonTable({ rows = 3 }) {
  return (
    <div className="mh-stack" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-9" />
      ))}
    </div>
  );
}
export function ProgressBar({ label, value, max = 100 }) {
  return (
    <label className="mh-stack mh-label">
      {label}
      <progress className="mh-progress" value={value} max={max} />
    </label>
  );
}

const stateIcons = {
  empty: SearchX,
  noMatches: SearchX,
  error: CircleX,
  offline: WifiOff,
  unavailable: TriangleAlert,
  databaseUnavailable: TriangleAlert,
  accessDenied: ShieldAlert,
  notFound: SearchX,
};
export function FeedbackState({
  kind = 'empty',
  icon: IconOverride,
  title,
  description,
  primaryAction,
  secondaryAction,
  heading: Heading = 'h3',
}) {
  const { t } = useTranslation();
  const Icon = IconOverride ?? stateIcons[kind];
  return (
    <div className="mh-state" role={kind === 'error' ? 'alert' : undefined}>
      <Icon size={28} aria-hidden="true" />
      <Heading className="text-card font-bold">
        {title ?? t(`ui.feedback.${kind}.title`)}
      </Heading>
      <p className="text-muted text-small">
        {description ?? t(`ui.feedback.${kind}.description`)}
      </p>
      {(primaryAction || secondaryAction) && (
        <div className="mh-inline justify-center">
          {primaryAction}
          {secondaryAction}
        </div>
      )}
    </div>
  );
}
export function EmptyState(props) {
  return <FeedbackState {...props} kind={props.kind ?? 'empty'} />;
}
export function ErrorState(props) {
  return <FeedbackState {...props} kind="error" />;
}
export function OfflineState(props) {
  return <FeedbackState {...props} kind="offline" />;
}
export function ServiceUnavailableState({ database = false, ...props }) {
  return (
    <FeedbackState
      {...props}
      kind={database ? 'databaseUnavailable' : 'unavailable'}
    />
  );
}
export function AccessDeniedState(props) {
  return <FeedbackState {...props} kind="accessDenied" />;
}
export function NotFoundState(props) {
  return <FeedbackState {...props} kind="notFound" />;
}
