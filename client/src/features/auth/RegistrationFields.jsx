import { useTranslation } from 'react-i18next';
import {
  FormSection,
  PhilippinePhoneInput,
  TextInput,
} from '../../components/forms/Fields.jsx';
import { Checkbox, Select } from '../../components/forms/Selection.jsx';
import { Button } from '../../components/Button.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import {
  formatCalendarDate,
  operationalCalendarDate,
} from '../../utils/date-time.js';
import { normalizePhilippineMobile } from '../../utils/phone.js';
import {
  addressOptions,
  maskContact,
  relationships,
  suffixes,
} from './validation.js';
import { LegalContent } from './LegalPages.jsx';

export function PersonFields({ prefix, title, values, change, feedback }) {
  const { t } = useTranslation();
  const fields = [
    ['first', 'given-name'],
    ['middle', 'additional-name'],
    ['last', 'family-name'],
  ];
  return (
    <FormSection title={title}>
      <div className="auth-two">
        {fields.map(([key, autoComplete]) => (
          <TextInput
            key={key}
            {...feedback.attrs(prefix + key)}
            label={t(`auth.${key}`)}
            autoComplete={autoComplete}
            required={key !== 'middle'}
            value={values[prefix + key]}
            onChange={(event) => change(prefix + key, event.target.value)}
          />
        ))}
        <Select
          {...feedback.attrs(prefix + 'suffix')}
          label={t('auth.suffix')}
          options={suffixes.map((value) => ({
            value,
            label: value === 'other' ? t('auth.other') : value,
          }))}
          value={values[prefix + 'suffix']}
          onChange={(event) => change(prefix + 'suffix', event.target.value)}
        />
        <TextInput
          {...feedback.attrs(prefix + 'birth')}
          label={t('auth.birth')}
          type="date"
          max={operationalCalendarDate()}
          autoComplete="bday"
          required
          value={values[prefix + 'birth']}
          onChange={(event) => change(prefix + 'birth', event.target.value)}
        />
      </div>
    </FormSection>
  );
}

export function PersonalInformationForm({
  guardian,
  values,
  change,
  feedback,
}) {
  const { t } = useTranslation();
  const common = { values, change, feedback };
  return (
    <>
      {guardian && (
        <>
          <PersonFields
            {...common}
            prefix="guardian"
            title={t('auth.guardian')}
          />
          <Select
            {...feedback.attrs('relationship')}
            label={t('auth.relationship')}
            required
            options={relationships.map((value) => ({
              value,
              label: t(`auth.relationships.${value}`),
            }))}
            value={values.relationship}
            onChange={(event) => change('relationship', event.target.value)}
          />
        </>
      )}
      <PersonFields
        {...common}
        prefix="patient"
        title={t(guardian ? 'auth.dependent' : 'auth.patient')}
      />
    </>
  );
}

export function PhilippineAddressFields({
  prefix,
  title,
  values,
  changeAddress,
  feedback,
  places,
}) {
  const { t } = useTranslation();
  const { cities, barangays } = addressOptions(
    places,
    values[prefix + 'province'],
    values[prefix + 'municipality'],
  );
  const levels = [
    ['province', places],
    ['municipality', cities],
    ['barangay', barangays],
  ];
  return (
    <FormSection title={title}>
      <div className="auth-two">
        {levels.map(([key, entries]) => (
          <Select
            key={key}
            {...feedback.attrs(prefix + key)}
            label={t(`auth.${key}`)}
            required
            disabled={!entries.length}
            options={entries.map(({ id, label }) => ({
              value: id,
              label: t(`authDevelopment.${label}`, { defaultValue: label }),
            }))}
            value={values[prefix + key]}
            onChange={(event) => changeAddress(prefix, key, event.target.value)}
          />
        ))}
        <TextInput
          label={t('auth.detail')}
          value={values[prefix + 'detail']}
          onChange={(event) =>
            changeAddress(prefix, 'detail', event.target.value)
          }
        />
      </div>
    </FormSection>
  );
}

export function ContactInformationForm({
  guardian,
  values,
  change,
  feedback,
  changeAddress,
  places,
}) {
  const { t } = useTranslation();
  const addressProps = { values, changeAddress, feedback, places };
  return (
    <>
      <div className="auth-two">
        <PhilippinePhoneInput
          {...feedback.attrs('phone')}
          label={t('auth.phone')}
          helper={t('auth.phoneHelp')}
          required
          value={values.phone}
          onChange={(event) => change('phone', event.target.value)}
        />
        <TextInput
          {...feedback.attrs('email')}
          label={t('auth.email')}
          helper={t('auth.emailHelp')}
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(event) => change('email', event.target.value)}
        />
      </div>
      {places.length > 0 && (
        <p className="text-small text-muted">
          {places.some(({ id }) => id.startsWith('fixture-')) &&
            t('authDevelopment.addressDemo')}
        </p>
      )}
      <PhilippineAddressFields
        {...addressProps}
        prefix="home"
        title={t('auth.address')}
      />
      {guardian && (
        <>
          <Checkbox
            label={t('auth.shared')}
            checked={values.shared}
            onChange={(event) => change('shared', event.target.checked)}
          />
          {!values.shared && (
            <PhilippineAddressFields
              {...addressProps}
              prefix="child"
              title={t('auth.childAddress')}
            />
          )}
        </>
      )}
    </>
  );
}

function LegalAcknowledgment({ keyName, values, change, feedback }) {
  const { t } = useTranslation();
  return (
    <div>
      {keyName !== 'authority' && (
        <Dialog
          trigger={<Button variant="link">{t(`auth.${keyName}`)}</Button>}
          title={t(`auth.${keyName}`)}
        >
          <LegalContent kind={keyName} />
        </Dialog>
      )}
      <Checkbox
        {...feedback.attrs(keyName)}
        label={t(`auth.ack.${keyName}`)}
        required
        checked={values[keyName]}
        onChange={(event) => change(keyName, event.target.checked)}
      />
    </div>
  );
}

export function RegistrationReview({
  values,
  guardian,
  places,
  edit,
  change,
  feedback,
}) {
  const { t, i18n } = useTranslation();
  const display = (prefix) =>
    [
      [
        values[prefix + 'first'],
        values[prefix + 'middle'],
        values[prefix + 'last'],
        values[prefix + 'suffix'] === 'other'
          ? t('auth.other')
          : values[prefix + 'suffix'],
      ]
        .filter(Boolean)
        .join(' '),
      formatCalendarDate(values[prefix + 'birth'], i18n.resolvedLanguage),
    ].join(' · ');
  function displayAddress(prefix) {
    const { cities, barangays } = addressOptions(
      places,
      values[prefix + 'province'],
      values[prefix + 'municipality'],
    );
    return [
      [places, 'province'],
      [cities, 'municipality'],
      [barangays, 'barangay'],
    ]
      .map(
        ([items, key]) =>
          items.find(({ id }) => id === values[prefix + key])?.label,
      )
      .filter(Boolean)
      .map((label) => t(`authDevelopment.${label}`, { defaultValue: label }))
      .join(', ');
  }
  const phone = normalizePhilippineMobile(values.phone);
  const summaries = [
    ['patient', display('patient'), 0],
    ...(guardian
      ? [
          [
            'guardian',
            `${display('guardian')} · ${t(`auth.relationships.${values.relationship}`)}`,
            0,
          ],
        ]
      : []),
    [
      'contact',
      [
        phone && maskContact({ channel: 'sms', value: phone }),
        values.email.trim() &&
          maskContact({ channel: 'email', value: values.email.trim() }),
      ]
        .filter(Boolean)
        .join(' · '),
      1,
    ],
    ['address', displayAddress('home'), 1],
    ...(guardian
      ? [
          [
            'childAddress',
            values.shared ? t('auth.shared') : displayAddress('child'),
            1,
          ],
        ]
      : []),
    ['security', t('auth.passwordSet'), 2],
  ];
  return (
    <>
      <ul className="auth-review">
        {summaries.map(([key, text, step]) => (
          <li key={key}>
            <div className="min-w-0">
              <h2 className="font-bold">{t(`auth.${key}`)}</h2>
              <p className="text-small text-muted">{text}</p>
            </div>
            <Button
              variant="ghost"
              aria-label={t('auth.editSection', { section: t(`auth.${key}`) })}
              onClick={() => edit(step)}
            >
              {t('auth.edit')}
            </Button>
          </li>
        ))}
      </ul>
      {['privacy', 'terms', ...(guardian ? ['authority'] : [])].map(
        (keyName) => (
          <LegalAcknowledgment
            key={keyName}
            {...{ keyName, values, change, feedback }}
          />
        ),
      )}
    </>
  );
}
