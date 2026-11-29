import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FormDescription,
  FormField,
  FormMessage,
  RequiredIndicator,
  SearchInput,
} from './Fields.jsx';

export function Select({
  id,
  label,
  description,
  helper,
  error,
  required,
  options = [],
  placeholder,
  ...props
}) {
  const { t } = useTranslation();
  return (
    <FormField {...{ id, label, description, helper, error, required }}>
      {(attributes) => (
        <select
          defaultValue={props.value === undefined ? '' : undefined}
          {...props}
          {...attributes}
          className="mh-control mh-select"
        >
          <option value="" disabled={required}>
            {options.length
              ? (placeholder ?? t('ui.choose'))
              : t('ui.noOptions')}
          </option>
          {options.map(({ value, label: text, disabled }) => (
            <option key={value} value={value} disabled={disabled}>
              {text}
            </option>
          ))}
        </select>
      )}
    </FormField>
  );
}
export function SearchableSelect({ options, value, label, ...props }) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState('');
  const locale = i18n.resolvedLanguage === 'fil' ? 'fil-PH' : 'en-PH';
  const filtered = options.filter((option) =>
    option.label
      .toLocaleLowerCase(locale)
      .includes(query.trim().toLocaleLowerCase(locale)),
  );
  const selected = options.find(
    (option) => option.value === value && !filtered.includes(option),
  );
  return (
    <div className="mh-stack">
      <SearchInput
        label={t('ui.filterOptions', { label })}
        value={query}
        onChange={setQuery}
        disabled={props.disabled}
      />
      <Select
        {...props}
        label={label}
        value={value}
        options={selected ? [selected, ...filtered] : filtered}
      />
      <p className="text-small text-muted" role="status">
        {t('ui.optionCount', { count: filtered.length })}
      </p>
    </div>
  );
}

export function Checkbox({
  id,
  label,
  helper,
  error,
  required,
  role,
  ...props
}) {
  const unique = useId();
  const field = id ?? unique;
  const describedBy = [helper && `${field}-help`, error && `${field}-error`]
    .filter(Boolean)
    .join(' ');
  return (
    <div>
      <label className="mh-choice" htmlFor={field}>
        <input
          {...props}
          id={field}
          type="checkbox"
          role={role}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
        />
        <span>
          {label}
          {required && <RequiredIndicator />}
        </span>
      </label>
      {helper && (
        <FormDescription id={`${field}-help`}>{helper}</FormDescription>
      )}
      {error && (
        <FormMessage id={`${field}-error`} role="alert">
          {error}
        </FormMessage>
      )}
    </div>
  );
}
export function Switch(props) {
  return <Checkbox {...props} role="switch" />;
}

function Choices({
  label,
  description,
  error,
  required,
  options,
  value,
  onChange,
  disabled,
  name,
  multiple,
}) {
  const id = useId();
  const { t } = useTranslation();
  const describedBy = [
    description && `${id}-description`,
    error && `${id}-error`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <fieldset
      className="mh-form-section"
      disabled={disabled}
      aria-describedby={describedBy || undefined}
      aria-invalid={error ? true : undefined}
    >
      <legend className="mh-label">
        {label}
        {required && <RequiredIndicator />}
      </legend>
      {description && (
        <FormDescription id={`${id}-description`}>
          {description}
        </FormDescription>
      )}
      {!options.length && (
        <FormDescription>{t('ui.noOptions')}</FormDescription>
      )}
      {options.map((option) => (
        <label className="mh-choice" key={option.value}>
          <input
            type={multiple ? 'checkbox' : 'radio'}
            name={name ?? id}
            value={option.value}
            disabled={option.disabled}
            required={!multiple && required}
            checked={
              multiple ? value.includes(option.value) : value === option.value
            }
            onChange={(event) =>
              onChange(
                multiple
                  ? event.target.checked
                    ? [...value, option.value]
                    : value.filter((item) => item !== option.value)
                  : option.value,
              )
            }
          />
          {option.label}
        </label>
      ))}
      {error && (
        <FormMessage id={`${id}-error`} role="alert">
          {error}
        </FormMessage>
      )}
    </fieldset>
  );
}
export function CheckboxGroup({ value = [], ...props }) {
  return <Choices {...props} multiple value={value} />;
}
export function RadioGroup(props) {
  return <Choices {...props} multiple={false} />;
}
