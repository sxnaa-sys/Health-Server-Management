import { CareRelationships } from './CareRelationships.jsx';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Dialog, Drawer } from '../../components/overlays/Overlays.jsx';
import {
  Checkbox,
  SearchableSelect,
} from '../../components/forms/Selection.jsx';
import {
  formatCalendarDate,
  formatOperationalDate,
  operationalCalendarDate,
} from '../../utils/date-time.js';
import { patientAdminRead, patientAdminWrite } from '../auth/login-api.js';
import {
  addressLocalities,
  addressOptions,
  updateAddress,
} from '../auth/validation.js';

const path = '/admin/patients';
const duplicatePath = '/admin/patient-duplicates';
const reasons = [
  'ADMINISTRATIVE_CORRECTION',
  'IDENTITY_REVIEW',
  'DUPLICATE_REVIEW',
  'ENTERED_IN_ERROR',
  'OTHER',
];
const outcomes = [
  'FURTHER_REVIEW_REQUIRED',
  'EXISTING_PATIENT_CONFIRMED',
  'DISTINCT_PATIENT_CONFIRMED',
];
const personal = [
  'firstName',
  'middleName',
  'lastName',
  'suffix',
  'dateOfBirth',
  'sex',
  'mobileNumber',
  'email',
];
const address = ['region', 'province', 'municipality', 'barangay', 'details'];
const fullName = (row) =>
  [row.firstName, row.middleName, row.lastName, row.suffix]
    .filter(Boolean)
    .join(' ');
function addressLabel(address, catalog, key) {
  const value = address?.[key];
  if (!value || !catalog?.regions) return value;
  const region = catalog.regions.find((entry) => entry.code === address.region);
  if (key === 'region') return region?.name ?? value;
  if (key === 'province')
    return (
      region?.provinces.find((entry) => entry.code === value)?.name ?? value
    );
  const localities = addressLocalities(
    catalog,
    address.region,
    address.province,
  );
  if (key === 'municipality')
    return localities.find((entry) => entry.code === value)?.name ?? value;
  if (key === 'barangay') {
    const locality = localities.find(
      (entry) => entry.code === address.municipality,
    );
    const barangays = [
      ...(locality?.barangays ?? []),
      ...(locality?.submunicipalities ?? []).flatMap((group) =>
        group.barangays.map((barangay) => ({
          ...barangay,
          submunicipality: group.name,
        })),
      ),
    ];
    const selected = barangays.find((entry) => entry.code === value);
    return selected
      ? [selected.name, selected.submunicipality].filter(Boolean).join(' · ')
      : value;
  }
  return value;
}
const urlFor = (row) => path + '/' + (row.patientId ?? row.id);
const emptyFilters = {
  status: '',
  source: '',
  sort: 'registered',
  from: '',
  to: '',
  municipality: '',
  barangay: '',
  representation: '',
  size: '10',
};
const translatedError = (error) => {
  if (error?.code === 'MFA_REQUIRED') return 'staffAuth.reauthenticate';
  if (error?.code === 'REAUTHENTICATION_FAILED')
    return 'staffAuth.live.passwordFailed';
  return (
    'patientDirectory.error.' +
    (error?.status === 401
      ? 'AUTHENTICATION_REQUIRED'
      : [
            'INVALID_REQUEST',
            'INVALID_ADDRESS',
            'PATIENT_CONFLICT',
            'PATIENT_NOT_FOUND',
            'ACCESS_DENIED',
            'INVALID_CSRF_TOKEN',
            'RATE_LIMIT_EXCEEDED',
          ].includes(error?.code)
        ? error.code
        : 'unavailable')
  );
};
function useRead(url, revision = 0, body = '') {
  const [state, setState] = useState({});
  useEffect(() => {
    if (!url) return;
    let active = true;
    const request = body
      ? patientAdminWrite(url, JSON.parse(body))
      : patientAdminRead(url);
    request.then(
      (data) => {
        if (active) setState({ url, revision, body, data });
      },
      (error) => {
        if (active) setState({ url, revision, body, error });
      },
    );
    return () => {
      active = false;
    };
  }, [url, revision, body]);
  return state.url === url && state.revision === revision && state.body === body
    ? state
    : {};
}
function useLabels() {
  const { t, i18n } = useTranslation();
  const copy = (key, options) => t('patientDirectory.' + key, options);
  return {
    t,
    copy,
    date: (value) =>
      value
        ? formatOperationalDate(new Date(value), i18n.resolvedLanguage)
        : copy('unknown'),
    birth: (value) =>
      value
        ? formatCalendarDate(value, i18n.resolvedLanguage)
        : copy('unknown'),
    source: (row) =>
      copy(
        ['ONLINE_SELF', 'GUARDIAN_ASSISTED'].includes(row.registrationSource)
          ? row.registrationSource
          : 'legacy',
      ),
    representation: (row) =>
      copy(
        row.linked
          ? 'SELF'
          : row.registrationSource === 'GUARDIAN_ASSISTED'
            ? 'GUARDIAN'
            : 'OTHER',
      ),
  };
}
function Result({ data, error, children }) {
  const { t } = useTranslation();
  if (error) return <p role="alert">{t(translatedError(error))}</p>;
  if (!data) return <p role="status">{t('ui.loading')}</p>;
  return children(data);
}
function Field({ label, id, options, children, ...props }) {
  return (
    <label className="mh-field min-w-0">
      <span>{label}</span>
      {options ? (
        <select className="mh-control mh-select" name={id} {...props}>
          {children}
        </select>
      ) : (
        <input className="mh-control mh-select min-w-0" name={id} {...props} />
      )}
    </label>
  );
}
function choices(copy, values, withAll = true) {
  return (
    <>
      {withAll && <option value="">{copy('all')}</option>}
      {values.map((value) => (
        <option key={value} value={value}>
          {copy(value)}
        </option>
      ))}
    </>
  );
}
function Pager({ page, previous, next, hasNext }) {
  const { copy } = useLabels();
  if (page <= 1 && !hasNext) return null;
  return (
    <nav className="mh-inline" aria-label={copy('pagination')}>
      <Button variant="secondary" disabled={page <= 1} onClick={previous}>
        {copy('previous')}
      </Button>
      <span aria-live="polite">{copy('page', { page })}</span>
      <Button variant="secondary" disabled={!hasNext} onClick={next}>
        {copy('next')}
      </Button>
    </nav>
  );
}
function PatientList() {
  const { copy, date, birth, source, representation } = useLabels();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState(emptyFilters);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);
  const params = Object.fromEntries(
    Object.entries({ ...filters, search, page }).filter(([, value]) => value),
  );
  const rows = useRead(path + '/search', revision, JSON.stringify(params));
  const stats = useRead(path + '/statistics', revision);
  const select = (id, values) => (
    <Field
      label={copy(id)}
      id={id}
      options
      value={filters[id]}
      onChange={(e) => update(id, e.target.value)}
    >
      {choices(copy, values, !['sort', 'size'].includes(id))}
    </Field>
  );
  function update(id, value) {
    setFilters((current) => ({ ...current, [id]: value }));
    setPage(1);
  }
  const filterFields = (
    <>
      <div className="grid min-w-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {select('status', ['ACTIVE', 'ARCHIVED'])}
        {select('source', ['ONLINE_SELF', 'GUARDIAN_ASSISTED'])}
        {select('representation', ['SELF', 'GUARDIAN', 'OTHER'])}
        {select('sort', ['registered', 'updated', 'name', 'id'])}
        {select('size', ['10', '25', '50'])}
        {['municipality', 'barangay', 'from', 'to'].map((id) => (
          <Field
            key={id}
            label={copy(id)}
            id={id}
            value={filters[id]}
            maxLength={100}
            type={['from', 'to'].includes(id) ? 'date' : 'text'}
            onChange={(e) => update(id, e.target.value)}
          />
        ))}
        <Button
          className="justify-self-start"
          variant="secondary"
          onClick={() => {
            setFilters(emptyFilters);
            setText('');
            setSearch('');
            setPage(1);
          }}
        >
          {copy('clear')}
        </Button>
      </div>
    </>
  );
  return (
    <>
      <p>{copy('intro')}</p>
      <div className="mh-inline">
        <Button variant="secondary" onClick={() => refresh(revision + 1)}>
          {copy('refresh')}
        </Button>
        <Link className="underline" to={path + '/duplicates'}>
          {copy('duplicates')}
        </Link>
      </div>
      <Result {...stats}>
        {(values) => (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {['total', 'newThisMonth', 'active', 'archived'].map((id) => (
              <SectionCard key={id} title={copy(id)}>
                <p className="text-section font-bold">{values[id]}</p>
              </SectionCard>
            ))}
          </div>
        )}
      </Result>
      <SectionCard title={copy('filters')}>
        <Field
          label={copy('search')}
          id="search"
          value={text}
          maxLength={100}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="hidden sm:block">{filterFields}</div>
        <div className="sm:hidden">
          <Drawer
            title={copy('filters')}
            open={filtersOpen}
            onOpenChange={setFiltersOpen}
            trigger={<Button variant="secondary">{copy('filters')}</Button>}
          >
            {filtersOpen && filterFields}
          </Drawer>
        </div>
      </SectionCard>
      <Result {...rows}>
        {({ rows, total, page: current, size }) => (
          <SectionCard title={copy('results', { count: total })}>
            {rows.length === 0 ? (
              <p>{copy('empty')}</p>
            ) : (
              <div
                className="relative min-w-0 max-w-full overflow-x-auto"
                tabIndex={0}
                role="region"
                aria-label={copy('title')}
              >
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      {[
                        'id',
                        'name',
                        'dateOfBirth',
                        'mobileNumber',
                        'source',
                        'representation',
                        'status',
                        'registered',
                        'actions',
                      ].map((id) => (
                        <th className="bg-slate-100 p-3" scope="col" key={id}>
                          {copy(id)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr className="border-b border-border" key={row.id}>
                        {[
                          row.patientId ?? copy('unknown'),
                          fullName(row),
                          birth(row.dateOfBirth),
                          row.mobileNumber ?? copy('unknown'),
                          source(row),
                          representation(row),
                          copy(row.status),
                          date(row.createdAt),
                        ].map((value, index) => (
                          <td className="p-3 break-words" key={index}>
                            {value}
                          </td>
                        ))}
                        <td className="p-3">
                          <Link
                            className="underline text-dark-teal"
                            to={urlFor(row)}
                            aria-label={
                              copy('detailsAction') + ' · ' + fullName(row)
                            }
                          >
                            {copy('detailsAction')}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              page={current}
              previous={() => setPage(current - 1)}
              next={() => setPage(current + 1)}
              hasNext={current * size < total && current < 1000}
            />
          </SectionCard>
        )}
      </Result>
    </>
  );
}
function Facts({ rows }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0 break-words">
          <dt className="font-semibold">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
function age(value) {
  const today = operationalCalendarDate();
  return (
    Number(today.slice(0, 4)) -
    Number(value.slice(0, 4)) -
    Number(today.slice(5) < value.slice(5))
  );
}
function PatientDetails({ row, passwordOnly, reload }) {
  const { copy, t, date, birth, source, representation } = useLabels();
  const addressCatalog = useRead(path + '/address-catalog');
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const activity = useRead(
    urlFor(row) + '/activity?page=' + page + '&size=10',
    row.version,
  );
  const transition = row.status === 'ARCHIVED' ? 'restore' : 'archive';
  return (
    <>
      <div className="mh-inline">
        <Link className="underline" to={path}>
          {copy('back')}
        </Link>
        {row.status === 'ACTIVE' && (
          <Link className="underline" to={urlFor(row) + '/edit'}>
            {copy('edit')}
          </Link>
        )}
        <Dialog
          title={copy(transition)}
          description={copy(transition + 'Help')}
          open={open}
          onOpenChange={setOpen}
          trigger={<Button variant="secondary">{copy(transition)}</Button>}
        >
          {open && (
            <Decision
              passwordOnly={passwordOnly}
              label={copy(transition)}
              submit={(values) =>
                patientAdminWrite(urlFor(row) + '/' + transition, {
                  ...values,
                  version: row.version,
                })
              }
              completed={() => {
                setOpen(false);
                reload();
              }}
            />
          )}
        </Dialog>
      </div>
      <SectionCard title={fullName(row)}>
        <Facts
          rows={[
            ['id', row.patientId],
            ['status', copy(row.status)],
            ['registered', date(row.createdAt)],
            ['source', source(row)],
            ['representation', representation(row)],
            ...personal.map((id) => [
              id,
              id === 'dateOfBirth'
                ? birth(row[id])
                : id === 'sex' && row[id]
                  ? copy(row[id])
                  : row[id],
            ]),
            ['age', row.dateOfBirth && age(row.dateOfBirth)],
            ...address.map((id) => [
              id,
              addressLabel(row.address, addressCatalog.data, id),
            ]),
            [
              'accountStatus',
              row.account &&
                t('staffAuth.status.' + row.account.status, {
                  defaultValue: copy(row.account.status),
                }),
            ],
            [
              'mobileVerification',
              row.account &&
                copy(row.account.mobileVerified ? 'verified' : 'unverified'),
            ],
            [
              'emailVerification',
              row.account &&
                copy(row.account.emailVerified ? 'verified' : 'unverified'),
            ],
          ].map(([id, value]) => [copy(id), value ?? copy('unknown')])}
        />
      </SectionCard>
      <CareRelationships
        key={row.id}
        patient={row}
        passwordOnly={passwordOnly}
      />
      <SectionCard title={copy('guardian')}>
        {row.guardian.length === 0 && <p>{copy('noGuardian')}</p>}
        <ul className="mh-stack">
          {row.guardian.map((relationship) => (
            <li key={relationship._id}>
              <Link
                className="underline"
                to={'/admin/guardian-requests?relationship=' + relationship._id}
              >
                {t('guardianAccess.status.' + relationship.status)}
              </Link>
              <p>
                {t('guardianAccess.relation.' + relationship.relationshipType, {
                  defaultValue: copy('guardian'),
                })}{' '}
                · {date(relationship.requestedAt)}
              </p>
              {relationship.reviewedAt && (
                <p>
                  {copy('reviewed')} · {date(relationship.reviewedAt)}
                </p>
              )}
              {relationship.revokedAt && (
                <p>
                  {copy('revoked')} · {date(relationship.revokedAt)}
                </p>
              )}
              <p>
                {(relationship.approvedScopes ?? [])
                  .map((scope) =>
                    t('guardianAccess.scope.' + scope, {
                      defaultValue: scope,
                    }),
                  )
                  .join(', ')}
              </p>
            </li>
          ))}
        </ul>
      </SectionCard>
      <SectionCard title={copy('activity')}>
        <Result {...activity}>
          {(events) => (
            <>
              {!events.length && <p>{copy('noActivity')}</p>}
              <ol className="divide-y divide-border">
                {events.map((event) => (
                  <li className="py-2" key={event.id}>
                    <strong>{copy('event.' + event.eventType)}</strong>
                    <p>
                      {[
                        date(event.occurredAt),
                        event.actor,
                        event.reason &&
                          copy(event.reason, { defaultValue: copy('unknown') }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </li>
                ))}
              </ol>
              <Pager
                page={page}
                previous={() => setPage(page - 1)}
                next={() => setPage(page + 1)}
                hasNext={events.length === 10 && page < 1000}
              />
            </>
          )}
        </Result>
      </SectionCard>
    </>
  );
}
function Decision({ passwordOnly, label, submit, completed, children }) {
  const { copy, t } = useLabels();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    if (form.elements.currentPassword) form.elements.currentPassword.value = '';
    setBusy(true);
    setError(undefined);
    try {
      await submit(values);
      completed();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="mh-stack" onSubmit={save}>
      {children}
      <Field id="reason" label={copy('reason')} options required>
        {choices(copy, reasons)}
      </Field>
      {passwordOnly && (
        <Field
          id="currentPassword"
          label={copy('password')}
          type="password"
          autoComplete="current-password"
          required
        />
      )}
      {error && <p role="alert">{t(translatedError(error))}</p>}
      <Button variant="primary" type="submit" disabled={busy}>
        {busy ? t('ui.loading') : label}
      </Button>
    </form>
  );
}
function PatientAddressFields({ catalog, value, change, copy }) {
  const { t } = useTranslation();
  const geo = addressOptions(
    catalog,
    value.region,
    value.province,
    value.municipality,
  );
  const fields = [
    ['region', geo.regions, true],
    ...(geo.provinces.length
      ? [['province', geo.provinces, !geo.provinceOptional]]
      : []),
    ['municipality', geo.cities, true],
    ['barangay', geo.barangays, true],
  ];
  const fieldLabel = (key) =>
    key === 'region'
      ? t('auth.region')
      : key === 'municipality'
        ? t('auth.municipality')
        : t('auth.' + key);
  return (
    <div className="grid min-w-0 gap-3 sm:col-span-2 sm:grid-cols-2">
      {fields.map(([key, entries, required]) => {
        const props = {
          name: key,
          label: fieldLabel(key),
          required,
          disabled: !entries.length,
          value: value[key],
          onChange: (event) => change(key, event.target.value),
        };
        const options = entries.map(({ code, name, submunicipality }) => ({
          value: code,
          label: [name, key === 'barangay' && submunicipality]
            .filter(Boolean)
            .join(' · '),
        }));
        return entries.length > (key === 'barangay' ? 40 : 30) ? (
          <SearchableSelect key={key} {...props} options={options} />
        ) : (
          <Field key={key} id={key} options {...props}>
            <option value="" disabled={required}>
              {t('ui.choose')}
            </option>
            {entries.map(({ code, name, submunicipality }) => (
              <option key={code} value={code}>
                {[name, key === 'barangay' && submunicipality]
                  .filter(Boolean)
                  .join(' · ')}
              </option>
            ))}
          </Field>
        );
      })}
      <Field
        id="details"
        label={copy('details')}
        value={value.details}
        maxLength={180}
        onChange={(event) => change('details', event.target.value)}
      />
    </div>
  );
}
function PatientEdit({ row, passwordOnly }) {
  const { copy } = useLabels();
  const navigate = useNavigate();
  const [fresh, setFresh] = useState(row);
  const [draftBase, setDraftBase] = useState(row);
  const [error, setError] = useState(false);
  const catalog = useRead(path + '/address-catalog');
  const [formKey, setFormKey] = useState(0);
  const [replaceAddress, setReplaceAddress] = useState(false);
  const [addressDraft, setAddressDraft] = useState(() =>
    Object.fromEntries(
      ['region', 'province', 'municipality', 'barangay', 'details'].map(
        (key) => [
          key,
          /^\d{10}$/.test(row.address?.[key] ?? '') || key === 'details'
            ? (row.address?.[key] ?? '')
            : '',
        ],
      ),
    ),
  );
  async function checkLatest() {
    try {
      setFresh(await patientAdminRead(urlFor(row)));
      setError(false);
    } catch {
      setError(true);
    }
  }
  if (draftBase.status === 'ARCHIVED')
    return <p role="alert">{copy('error.PATIENT_CONFLICT')}</p>;
  function submit(values) {
    const { reason, currentPassword } = values;
    const profile = Object.fromEntries(
      personal.filter((key) => values[key]).map((key) => [key, values[key]]),
    );
    if (replaceAddress)
      profile.address = Object.fromEntries(
        Object.entries(addressDraft).filter(([, value]) => value),
      );
    return patientAdminWrite(
      urlFor(row),
      { profile, reason, currentPassword, version: draftBase.version },
      'PATCH',
    );
  }
  return (
    <SectionCard title={fullName(row)} description={copy('editHelp')}>
      <Link className="underline" to={urlFor(row)}>
        {copy('back')}
      </Link>
      <Button variant="secondary" onClick={checkLatest}>
        {copy('checkLatest')}
      </Button>
      {error && <p role="alert">{copy('error.unavailable')}</p>}
      {fresh.version !== draftBase.version && (
        <div className="mh-stack">
          <p role="status">{copy('latestNotice')}</p>
          <Facts
            rows={[...personal, ...address].map((id) => [
              copy(id),
              fresh[id] ?? fresh.address?.[id] ?? copy('unknown'),
            ])}
          />
          <Button
            variant="secondary"
            onClick={() => {
              setDraftBase(fresh);
              setFormKey(formKey + 1);
            }}
          >
            {copy('replaceDraft')}
          </Button>
        </div>
      )}
      <Decision
        key={formKey}
        passwordOnly={passwordOnly}
        label={copy('save')}
        submit={submit}
        completed={() =>
          navigate(urlFor(row), { state: { directoryNotice: 'updated' } })
        }
      >
        {Object.values(draftBase.address ?? {}).some(Boolean) && (
          <p className="text-small text-muted">
            {copy('currentAddress')}:{' '}
            {[
              ...address.map((key) =>
                addressLabel(draftBase.address, catalog.data, key),
              ),
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
        )}
        <Checkbox
          label={copy('replaceAddress')}
          checked={replaceAddress}
          onChange={(event) => setReplaceAddress(event.target.checked)}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          {personal.map((id) =>
            id === 'sex' ? (
              <Field
                key={id}
                id={id}
                options
                label={copy(id)}
                defaultValue={draftBase[id] ?? ''}
              >
                {choices(copy, ['FEMALE', 'MALE', 'UNKNOWN'])}
              </Field>
            ) : (
              <Field
                key={id}
                id={id}
                label={copy(id)}
                defaultValue={draftBase[id] ?? ''}
                required={['firstName', 'lastName', 'dateOfBirth'].includes(id)}
                type={
                  id === 'dateOfBirth'
                    ? 'date'
                    : id === 'email'
                      ? 'email'
                      : id === 'mobileNumber'
                        ? 'tel'
                        : 'text'
                }
                maxLength={id === 'suffix' ? 24 : id === 'email' ? 254 : 100}
              />
            ),
          )}
          {replaceAddress && (
            <PatientAddressFields
              catalog={catalog.data}
              value={addressDraft}
              change={(level, value) =>
                setAddressDraft((current) =>
                  updateAddress(current, '', level, value),
                )
              }
              copy={copy}
            />
          )}
        </div>
      </Decision>
    </SectionCard>
  );
}
function Duplicates({ passwordOnly }) {
  const { copy, date, birth } = useLabels();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [review, setReview] = useState(null);
  const data = useRead(
    duplicatePath +
      '?' +
      new URLSearchParams({ page, ...(status && { status }) }),
    revision,
  );
  return (
    <>
      <Link className="underline" to={path}>
        {copy('back')}
      </Link>
      <Field
        id="duplicateStatus"
        label={copy('status')}
        options
        value={status}
        onChange={(event) => {
          setStatus(event.target.value);
          setPage(1);
        }}
      >
        {choices(copy, outcomes)}
      </Field>
      <Result {...data}>
        {(rows) => (
          <>
            {rows.length === 0 && <p>{copy('noDuplicates')}</p>}
            {rows.map((row) => (
              <SectionCard key={row.id} title={copy(row.status)}>
                <p>
                  {date(row.createdAt)} · {row.reviewer}{' '}
                  {row.reviewReason && copy(row.reviewReason)}{' '}
                  {row.reviewedAt && date(row.reviewedAt)}
                </p>
                <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                  {[
                    ['patient', row.patient],
                    ['candidate', row.candidate],
                  ].map(([id, profile]) => (
                    <SectionCard key={id} title={copy(id)}>
                      {profile && (
                        <>
                          <Link className="underline" to={urlFor(profile)}>
                            {fullName(profile)}
                          </Link>
                          <Facts
                            rows={[
                              [
                                copy('id'),
                                profile.patientId ?? copy('unknown'),
                              ],
                              [copy('dateOfBirth'), birth(profile.dateOfBirth)],
                              [
                                copy('mobileNumber'),
                                profile.mobileNumber ?? copy('unknown'),
                              ],
                              [
                                copy('municipality'),
                                profile.address?.municipality ??
                                  copy('unknown'),
                              ],
                            ]}
                          />
                        </>
                      )}
                    </SectionCard>
                  ))}
                </div>
                {row.status === 'FURTHER_REVIEW_REQUIRED' && (
                  <Button variant="secondary" onClick={() => setReview(row)}>
                    {copy('review')}
                  </Button>
                )}
              </SectionCard>
            ))}
            <Pager
              page={page}
              previous={() => setPage(page - 1)}
              next={() => setPage(page + 1)}
              hasNext={rows.length === 10 && page < 1000}
            />
          </>
        )}
      </Result>
      <Dialog
        title={copy('review')}
        description={copy('reviewHelp')}
        open={Boolean(review)}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
      >
        {review && (
          <Decision
            passwordOnly={passwordOnly}
            label={copy('save')}
            submit={(body) =>
              patientAdminWrite(
                duplicatePath + '/' + review.id + '/review',
                body,
              )
            }
            completed={() => {
              setReview(null);
              setRevision(revision + 1);
            }}
          >
            <Field label={copy('outcome')} id="status" options required>
              {choices(copy, outcomes)}
            </Field>
          </Decision>
        )}
      </Dialog>
    </>
  );
}
function LoadedPatient({ id, mode, passwordOnly }) {
  const [revision, setRevision] = useState(0);
  const { state } = useLocation();
  const { copy } = useLabels();
  const [notice, setNotice] = useState(
    state?.directoryNotice === 'updated' ? 'updated' : '',
  );
  const data = useRead(path + '/' + encodeURIComponent(id), revision);
  return (
    <>
      {notice && <p role="status">{copy('success.' + notice)}</p>}
      <Result {...data}>
        {(row) =>
          mode === 'edit' ? (
            <PatientEdit key={row.id} {...{ row, passwordOnly }} />
          ) : (
            <PatientDetails
              {...{ row, passwordOnly }}
              reload={() => {
                setNotice(row.status === 'ARCHIVED' ? 'restored' : 'archived');
                setRevision(revision + 1);
              }}
            />
          )
        }
      </Result>
    </>
  );
}
export function PatientRecords({ view, passwordOnly }) {
  const { copy } = useLabels();
  if (view === 'patients') return <PatientList />;
  if (view === 'patients/duplicates')
    return <Duplicates passwordOnly={passwordOnly} />;
  const [, id, mode, extra] = view.split('/');
  if (
    !/^(MH-\d{6,}|[a-f\d]{24})$/i.test(id) ||
    extra !== undefined ||
    (mode && mode !== 'edit')
  )
    return <p role="alert">{copy('error.PATIENT_NOT_FOUND')}</p>;
  return <LoadedPatient key={view} {...{ id, mode, passwordOnly }} />;
}
