export function Select({
  name,
  label,
  options,
  defaultValue,
  empty,
  required,
  onChange,
}) {
  return (
    <label className="mh-field">
      {label}
      <select
        className="mh-control"
        name={name}
        defaultValue={defaultValue ?? ''}
        required={required}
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
