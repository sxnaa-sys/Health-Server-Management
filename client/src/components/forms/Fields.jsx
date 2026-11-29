import { useId, useState } from 'react';
import { Eye, EyeOff, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '../Button.jsx';

export function RequiredIndicator() {
  return (
    <span aria-hidden="true" className="text-danger-text">
      {' '}
      *
    </span>
  );
}
export function FormLabel({ htmlFor, required, children }) {
  return (
    <label className="mh-label" htmlFor={htmlFor}>
      {children}
      {required && <RequiredIndicator />}
    </label>
  );
}
export function FormDescription(props) {
  return <p className="text-small text-muted" {...props} />;
}
export function FormMessage(props) {
  return <p className="text-small text-danger-text" {...props} />;
}
export function FormSection({ title, children, ...props }) {
  return (
    <fieldset className="mh-form-section" {...props}>
      <legend className="text-card font-bold">{title}</legend>
      {children}
    </fieldset>
  );
}
export function FormActions(props) {
  return <div className="mh-inline" {...props} />;
}

export function FormField({
  id,
  label,
  description,
  helper,
  error,
  required,
  children,
}) {
  const generated = useId();
  const fieldId = id ?? generated;
  const describedBy = [
    description && `${fieldId}-description`,
    helper && `${fieldId}-help`,
    error && `${fieldId}-error`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="mh-field">
      <FormLabel htmlFor={fieldId} required={required}>
        {label}
      </FormLabel>
      {description && (
        <FormDescription id={`${fieldId}-description`}>
          {description}
        </FormDescription>
      )}
      {children({
        id: fieldId,
        required,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy || undefined,
      })}
      {helper && (
        <FormDescription id={`${fieldId}-help`}>{helper}</FormDescription>
      )}
      {error && (
        <FormMessage id={`${fieldId}-error`} role="alert">
          {error}
        </FormMessage>
      )}
    </div>
  );
}

export function TextInput({
  as: Control = 'input',
  id,
  label,
  description,
  helper,
  error,
  required,
  leadingIcon,
  trailingIcon,
  className = '',
  ...props
}) {
  return (
    <FormField {...{ id, label, description, helper, error, required }}>
      {(attributes) => (
        <div className="mh-input-wrap">
          {leadingIcon && (
            <span className="mh-input-icon" aria-hidden="true">
              {leadingIcon}
            </span>
          )}
          <Control
            {...props}
            {...attributes}
            className={`mh-control ${className}`}
          />
          {trailingIcon}
        </div>
      )}
    </FormField>
  );
}
export function Textarea(props) {
  return <TextInput as="textarea" rows={3} {...props} />;
}

export function PasswordInput({
  disabled,
  autoComplete = 'current-password',
  ...props
}) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <TextInput
      {...props}
      type={visible ? 'text' : 'password'}
      autoComplete={autoComplete}
      disabled={disabled}
      trailingIcon={
        <IconButton
          variant="ghost"
          label={t(visible ? 'ui.hidePassword' : 'ui.showPassword')}
          aria-pressed={visible}
          disabled={disabled}
          onClick={() => setVisible(!visible)}
        >
          <Icon size={18} aria-hidden="true" />
        </IconButton>
      }
    />
  );
}
export function PasswordRequirements({ title, requirements }) {
  const { t } = useTranslation();
  return (
    <div>
      <p className="mh-label">{title ?? t('ui.passwordRequirements')}</p>
      <ul className="list-disc ps-5 text-small">
        {requirements.map(({ id, label, met }) => (
          <li key={id}>
            {label}{' '}
            {typeof met === 'boolean' && (
              <span className="text-muted">
                ({t(met ? 'ui.met' : 'ui.unmet')})
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
export function PhilippinePhoneInput({ helper, ...props }) {
  const { t } = useTranslation();
  return (
    <TextInput
      {...props}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      helper={helper ?? t('ui.phoneHint')}
    />
  );
}
export function SearchInput({
  label,
  value,
  onChange,
  loading,
  disabled,
  ...props
}) {
  const { t } = useTranslation();
  const input = useId();
  return (
    <TextInput
      {...props}
      id={input}
      label={label ?? t('ui.search')}
      type="search"
      value={value}
      disabled={disabled}
      aria-busy={loading || undefined}
      onChange={(event) => onChange(event.target.value)}
      leadingIcon={<Search size={18} />}
      trailingIcon={
        value && (
          <IconButton
            label={t('ui.clearSearch')}
            variant="ghost"
            disabled={disabled}
            onClick={(event) => {
              event.currentTarget.ownerDocument.getElementById(input)?.focus();
              onChange('');
            }}
          >
            <X size={18} aria-hidden="true" />
          </IconButton>
        )
      }
    />
  );
}
