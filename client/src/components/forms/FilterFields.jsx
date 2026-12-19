export function Select({
  name,
  label,
  options,
  defaultValue,
  value,
  empty,
  required,
  disabled,
  onChange,
}) {
  return (
    <label className="mh-field">
      {label}
      <select
        className="mh-control"
        name={name}
        value={value}
        defaultValue={value === undefined ? (defaultValue ?? '') : undefined}
        required={required}
        disabled={disabled}
        onChange={onChange}
      >
        {empty && <option value="">{empty}</option>}
        {options.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Input({ name, label, type = 'text', ...props }) {
  return (
    <label className="mh-field">
      {label}
      <input className="mh-control" name={name} type={type} {...props} />
    </label>
  );
}
