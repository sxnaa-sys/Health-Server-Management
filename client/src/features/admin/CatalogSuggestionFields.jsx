import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function CatalogSuggestionFields({ c, suggestions }) {
  const { i18n } = useTranslation();
  const [selection, setSelection] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [codeEdited, setCodeEdited] = useState(false);
  const language = i18n.resolvedLanguage === 'fil' ? 'fil' : 'en';

  function selectSuggestion(value) {
    setSelection(value);
    const suggestion = suggestions.find((item) => item.code === value);
    setName(suggestion?.[language] ?? '');
    setCode(suggestion?.code ?? '');
    setCodeEdited(false);
  }

  function updateName(value) {
    setName(value);
    if (selection !== 'custom') setSelection('custom');
    if (!codeEdited) {
      const normalized = value
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40);
      setCode(normalized.length === 1 ? `X_${normalized}` : normalized);
    }
  }

  return (
    <>
      <label className="mh-field">
        {c('suggestion')}
        <select
          className="mh-control"
          value={selection}
          required
          onChange={(event) => selectSuggestion(event.target.value)}
        >
          <option value="">{c('chooseSuggestion')}</option>
          <option value="custom">{c('customEntry')}</option>
          {suggestions.map((item) => (
            <option key={item.code} value={item.code}>
              {item[language]}
            </option>
          ))}
        </select>
      </label>
      <label className="mh-field">
        {c('name')} *
        <input
          className="mh-control"
          name="name"
          value={name}
          required
          maxLength={120}
          onChange={(event) => updateName(event.target.value)}
        />
      </label>
      <label className="mh-field">
        {c('code')} *
        <input
          className="mh-control"
          name="code"
          value={code}
          required
          maxLength={40}
          onChange={(event) => {
            setCodeEdited(true);
            setCode(event.target.value.toUpperCase());
          }}
        />
      </label>
      <p className="text-small text-muted">{c('suggestedCode')}</p>
    </>
  );
}
