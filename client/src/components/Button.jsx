import { LoaderCircle } from 'lucide-react';

export function Button({
  children,
  type = 'button',
  variant = 'outline',
  size = 'medium',
  leadingIcon,
  trailingIcon,
  loading = false,
  disabled = false,
  fullWidth = false,
  className = '',
  ...props
}) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant}
      data-size={size}
      data-full-width={fullWidth || undefined}
      className={`action ${className}`}
    >
      {loading ? (
        <LoaderCircle
          size={16}
          className="motion-safe:animate-spin"
          aria-hidden="true"
        />
      ) : (
        leadingIcon
      )}
      {children}
      {trailingIcon}
    </button>
  );
}

export function IconButton({ label, children, ...props }) {
  return (
    <Button {...props} size="icon" aria-label={label}>
      {children}
    </Button>
  );
}
