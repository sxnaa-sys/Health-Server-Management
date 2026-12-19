import { useRead } from './useManagementRead.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { formatOperationalDate } from '../../utils/date-time.js';
import { changeStaffStatus, patientAdminWrite } from '../auth/login-api.js';
import { useSession } from '../auth/SessionProvider.jsx';
import { CatalogSuggestionFields } from './CatalogSuggestionFields.jsx';
import { specialtySuggestions } from './catalog-suggestions.js';

const api = '/admin/doctors';
const taxonomy = '/admin/specialties';
const control = 'mh-control';
const operations = ['ACTIVE', 'INACTIVE', 'UNAVAILABLE'];
const verification = ['UNVERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED'];
const accountStates = [
  'ACTIVE',
  'SUSPENDED',
  'PENDING_SETUP',
  'PENDING_VERIFICATION',
];
const reasons = [
  'OTHER',
  'IDENTITY_REVIEW',
  'ADMINISTRATIVE_CORRECTION',
  'CARE_ASSIGNMENT',
];
const staffReasons = ['ACCESS_REVIEW', 'EMPLOYMENT_CHANGE', 'SECURITY_REVIEW'];
const encode = (query) => '?' + new URLSearchParams(query);
const failure = (error) =>
  ({
    AUTHENTICATION_REQUIRED: 'denied',
    ACCESS_DENIED: 'denied',
    SESSION_EXPIRED: 'denied',
    MFA_REQUIRED: 'mfa',
    CATALOG_INDEXES_REQUIRED: 'indexes',
    DIRECTORY_INDEXES_REQUIRED: 'indexes',
    INVALID_INPUT: 'invalid',
    INVALID_REQUEST: 'invalid',
    CONFLICT: 'conflict',
    CATALOG_UNAVAILABLE: 'unavailable',
    ACCOUNT_TRANSITION_DENIED: 'conflict',
  })[error?.code] ?? 'failed';

function useCopy() {
  const { t, i18n } = useTranslation();
  return {
    c: (key, options) => t('doctorManagement.' + key, options),
    when: (date) =>
      date
        ? formatOperationalDate(new Date(date), i18n.resolvedLanguage)
        : t('doctorManagement.unset'),
    reasonLabel: (code) => t('doctorManagement.' + code),
  };
}

function Result({ state, children }) {
  const { c } = useCopy();
  if (state.error) return <p role="alert">{c(failure(state.error))}</p>;
  return state.data === undefined ? (
    <p role="status">{c('loading')}</p>
  ) : (
    children(state.data)
  );
}

function Select({ name, label, options, blank, defaultValue, required }) {
  return (
    <label className="mh-field">
      {label}
      <select className={control} {...{ name, defaultValue, required }}>
        {blank !== undefined && <option value="">{blank}</option>}
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
function Text({
  name,
  label,
  value,
  required,
  maxLength,
  area = false,
  secret = false,
}) {
  const props = {
    name,
    defaultValue: value,
    required,
    maxLength,
    className: control,
  };
  return (
    <label className="mh-field">
      {label}
      {required && ' *'}
      {area ? (
        <textarea {...props} rows={3} />
      ) : (
        <input
          {...props}
          type={secret ? 'password' : 'text'}
          autoComplete={secret ? 'new-password' : 'off'}
        />
      )}
    </label>
  );
}
const options = (c, values) => values.map((value) => [value, c(value)]);
const inputs = (form) => new FormData(form);
function Pager({ page, hasNext, go }) {
  const { c } = useCopy();
  if (page <= 1 && !hasNext) return null;
  return (
    <nav className="mh-inline mt-3" aria-label={c('pagination')}>
      <Button
        variant="secondary"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
      >
        {c('previous')}
      </Button>
      <span>{c('page', { page })}</span>
      <Button
        variant="secondary"
        disabled={!hasNext || page >= 999}
        onClick={() => go(page + 1)}
      >
        {c('next')}
      </Button>
    </nav>
  );
}

function useFilters(allowed) {
  const [params, setParams] = useSearchParams();
  const query = Object.fromEntries(
    [...params].filter(([key]) => allowed.includes(key)),
  );
  return {
    query,
    archived: query.scope === 'archived',
    change: (data) =>
      setParams(
        Object.fromEntries(Object.entries(data).filter(([, value]) => value)),
      ),
    page: (page) => setParams({ ...query, page }),
  };
}

function FilterForm({ query, archived, change, children, className = '' }) {
  const { c } = useCopy();
  return (
    <>
      <nav
        className={`mh-inline ${className ? 'admin-taxonomy-scope' : ''}`}
        aria-label={c('directory')}
      >
        <Button
          variant={archived ? 'secondary' : 'primary'}
          aria-pressed={!archived}
          onClick={() =>
            change({ ...query, scope: undefined, page: undefined })
          }
        >
          {c('current')}
        </Button>
        <Button
          variant={archived ? 'primary' : 'secondary'}
          aria-pressed={archived}
          onClick={() =>
            change({ ...query, scope: 'archived', page: undefined })
          }
        >
          {c('archived')}
        </Button>
      </nav>
      <form
        key={JSON.stringify({ ...query, page: undefined })}
        className={`grid min-w-0 items-end gap-3 ${className ? '' : 'sm:grid-cols-2 lg:grid-cols-3'} ${className}`}
        onSubmit={(event) => {
          event.preventDefault();
          change({
            ...Object.fromEntries(inputs(event.currentTarget)),
            scope: archived ? 'archived' : undefined,
          });
        }}
      >
        <Text
          label={c('search')}
          name="search"
          value={query.search}
          maxLength={100}
        />
        {children}
        <div
          className={`mh-inline ${className ? 'admin-taxonomy-filter-actions' : ''}`}
        >
          <Button type="submit">{c('filter')}</Button>
          <Button
            variant="secondary"
            onClick={() => change({ scope: archived ? 'archived' : undefined })}
          >
            {c('clear')}
          </Button>
        </div>
      </form>
    </>
  );
}

function Readiness({ state }) {
  const { c } = useCopy();
  return !state.data?.doctorWritesReady && state.data !== undefined ? (
    <p role="status">{c('indexes')}</p>
  ) : state.error ? (
    <p role="alert">{c(failure(state.error))}</p>
  ) : null;
}

const doctorFilters = [
  'scope',
  'search',
  'page',
  'specialty',
  'accountStatus',
  'operationalStatus',
  'verificationStatus',
  'completeness',
  'sort',
];
function Directory() {
  const { c, when } = useCopy();
  const filters = useFilters(doctorFilters);
  const { query } = filters;
  const state = useRead(api + encode(query));
  const stats = useRead(api + '/statistics');
  const readiness = useRead(api + '/readiness');
  const columns = [
    'name',
    'number',
    'specialty',
    'accountStatus',
    'operationalStatus',
    'verificationStatus',
    'completeness',
    'manage',
  ];
  function cell(row, column) {
    const profile = row.profile ?? {};
    return {
      name: row.name ?? c('unset'),
      number: profile.doctorId ?? c('unset'),
      specialty: row.specialty ?? c('unset'),
      accountStatus: c(row.status),
      operationalStatus: c(profile.operationalStatus ?? 'unset'),
      verificationStatus: c(profile.verificationStatus ?? 'UNVERIFIED'),
      completeness: c(row.complete ? 'complete' : 'incomplete'),
      manage: (
        <Link
          className="underline"
          to={api + '/' + row._id}
          state={{ back: api + encode(query) }}
          aria-label={c('detailsFor', { name: row.name })}
        >
          {c('details')}
        </Link>
      ),
    }[column];
  }
  return (
    <>
      <div className="mh-inline">
        <Link
          className="action"
          data-variant="primary"
          to={api + '/invitations?action=add'}
        >
          {c('invite')}
        </Link>
      </div>
      <Readiness state={readiness} />
      <Result state={stats}>
        {(data) => (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Object.entries(data).map(([key, value]) => (
              <SectionCard key={key} title={c('stat_' + key)}>
                <strong>{value}</strong>
              </SectionCard>
            ))}
          </div>
        )}
      </Result>
      <SectionCard
        title={c(filters.archived ? 'archivedDoctors' : 'directory')}
      >
        <FilterForm {...filters}>
          <SpecialtyFilter value={query.specialty} />
          {Object.entries({
            accountStatus: accountStates,
            operationalStatus: operations,
            verificationStatus: verification,
            completeness: ['complete', 'incomplete'],
          }).map(([key, items]) => (
            <Select
              key={key}
              name={key}
              label={c(key)}
              options={options(c, items)}
              defaultValue={query[key]}
              blank={c('all')}
            />
          ))}
          <Select
            name="sort"
            label={c('sort')}
            defaultValue={query.sort}
            options={options(c, ['name', 'number', 'recent'])}
          />
        </FilterForm>
        <Result state={state}>
          {({ rows, page, size, total }) =>
            rows.length || page > 1 ? (
              <>
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left">
                    <caption className="sr-only">{c('directory')}</caption>
                    <thead>
                      <tr>
                        {columns.map((column) => (
                          <th key={column} scope="col" className="p-2">
                            {c(column)}
                          </th>
                        ))}
                        {filters.archived && (
                          <th scope="col" className="p-2">
                            {c('archivedAt')}
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row._id} className="border-t border-border">
                          {columns.map((column) => (
                            <td key={column} className="p-2 break-words">
                              {cell(row, column)}
                            </td>
                          ))}
                          {filters.archived && (
                            <td className="p-2">
                              {when(row.profile?.archivedAt)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="grid gap-3 lg:hidden">
                  {rows.map((row) => (
                    <li
                      key={row._id}
                      className="border border-border rounded-lg p-3"
                    >
                      <h3 className="font-bold">{row.name}</h3>
                      <dl className="grid gap-1">
                        {columns.slice(1, -1).map((column) => (
                          <div key={column} className="flex flex-wrap gap-2">
                            <dt className="font-medium">{c(column)}</dt>
                            <dd>{cell(row, column)}</dd>
                          </div>
                        ))}
                        {filters.archived && (
                          <div>
                            <dt>{c('archivedAt')}</dt>
                            <dd>{when(row.profile?.archivedAt)}</dd>
                          </div>
                        )}
                      </dl>
                      {cell(row, 'manage')}
                    </li>
                  ))}
                </ul>
                <Pager
                  page={page}
                  hasNext={page * size < total}
                  go={filters.page}
                />
              </>
            ) : (
              <p role="status">{c('noResults')}</p>
            )
          }
        </Result>
      </SectionCard>
    </>
  );
}

function SpecialtyFilter({ value }) {
  const { c } = useCopy();
  const current = useRead(taxonomy + encode({ page: 1 }));
  const archived = useRead(taxonomy + encode({ page: 1, scope: 'archived' }));
  const entries = new Map(
    [...(current.data?.rows ?? []), ...(archived.data?.rows ?? [])].map(
      (row) => [
        String(row._id),
        row.name + (row.archivedAt ? ` · ${c('archived')}` : ''),
      ],
    ),
  );
  return (
    <Select
      name="specialty"
      label={c('specialtyFilter')}
      defaultValue={value}
      blank={c('all')}
      options={[...entries]}
    />
  );
}

function Confirm({
  label,
  title,
  children,
  execute,
  saved,
  disabled,
  variant = 'secondary',
}) {
  const { c } = useCopy();
  const { refresh } = useSession() ?? {};
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  return (
    <Dialog
      title={title ?? label}
      open={open}
      onOpenChange={(value) => {
        if (busy) return;
        setOpen(value);
        setError(undefined);
      }}
      trigger={
        <Button disabled={disabled} {...{ variant }}>
          {label}
        </Button>
      }
    >
      <form
        className="mh-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError(undefined);
          try {
            await execute(inputs(event.currentTarget));
            setOpen(false);
            saved();
          } catch (error) {
            setError(error);
            if (error.status === 401) refresh?.(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
        {error && <p role="alert">{c(failure(error))}</p>}
        <div className="mh-inline">
          <Button type="submit" disabled={busy}>
            {c(busy ? 'loading' : 'confirm')}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            {c('cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function SpecialtyPicker({
  row,
  onSelect,
  label,
  activeOnly = true,
  showLegend = true,
}) {
  const { c } = useCopy();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const state = useRead(
    taxonomy + encode({ ...(activeOnly && { active: 'yes' }), search, page }),
  );
  const draft = useRef(null);
  function applySearch() {
    setPage(1);
    setSearch(draft.current.value);
  }
  return (
    <fieldset className="mh-form-section">
      {showLegend && <legend className="font-bold">{label}</legend>}
      {row && <p>{row.name}</p>}
      <label className="mh-field">
        {c('searchSpecialties')}
        <input
          className={control}
          ref={draft}
          maxLength={100}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              applySearch();
            }
          }}
        />
      </label>
      <Button variant="secondary" onClick={applySearch}>
        {c('filter')}
      </Button>
      <Result state={state}>
        {({ rows, size, total }) => (
          <>
            <ul className="grid gap-1">
              {rows.map((item) => (
                <li key={item._id}>
                  <Button
                    disabled={item._id === row?._id}
                    variant="secondary"
                    onClick={() => onSelect(item)}
                  >
                    {item.name}
                  </Button>
                </li>
              ))}
            </ul>
            <Pager page={page} go={setPage} hasNext={page * size < total} />
          </>
        )}
      </Result>
    </fieldset>
  );
}

function EditProfile({ doctor, path, done, cancel }) {
  const { c } = useCopy();
  const { refresh } = useSession() ?? {};
  const profile = doctor.profile ?? {};
  const [primary, setPrimary] = useState(
    doctor.specialties?.find((row) => row._id === profile.primarySpecialtyId),
  );
  const [extra, setExtra] = useState(
    doctor.specialties?.filter((row) =>
      profile.additionalSpecialtyIds?.includes(row._id),
    ) ?? [],
  );
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState();
  const discardMessage = c('discard');
  useEffect(() => {
    if (!dirty) return;
    const prevent = (event) => {
      event.preventDefault();
      event.returnValue = true;
    };
    const guardLink = (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = event.target.closest?.('a[href]');
      if (
        !anchor ||
        anchor.target ||
        anchor.origin !== window.location.origin ||
        anchor.href === window.location.href ||
        window.confirm(discardMessage)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('beforeunload', prevent);
    document.addEventListener('click', guardLink, true);
    return () => {
      window.removeEventListener('beforeunload', prevent);
      document.removeEventListener('click', guardLink, true);
    };
  }, [dirty, discardMessage]);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = inputs(form);
    const licenseNumber = data.get('licenseNumber').trim();
    const confirmation = Boolean(
      licenseNumber && profile.verificationStatus === 'VERIFIED',
    );
    if (!primary || extra.some((row) => row._id === primary._id)) {
      setError({ code: 'INVALID_INPUT' });
      return;
    }
    if (confirmation && !window.confirm(c('licenseWarning'))) return;
    form.elements.namedItem('licenseNumber').value = '';
    setError(undefined);
    setBusy(true);
    try {
      await patientAdminWrite(path + '/profile', {
        version: profile.version ?? null,
        confirmLicenseChange: confirmation,
        details: {
          displayName: data.get('displayName'),
          professionalTitle: data.get('professionalTitle'),
          primarySpecialtyId: primary._id,
          additionalSpecialtyIds: extra.map(({ _id }) => _id),
          biography: data.get('biography').trim() || null,
          ...(licenseNumber && { licenseNumber }),
        },
      });
      done();
    } catch (error) {
      setError(error);
      if (error.status === 401) refresh?.(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="mh-stack"
      onSubmit={submit}
      onChange={() => setDirty(true)}
    >
      <Text
        name="displayName"
        label={c('name')}
        value={profile.displayName ?? doctor.name}
        maxLength={120}
        required
      />
      <Text
        name="professionalTitle"
        label={c('professionalTitle')}
        value={profile.professionalTitle}
        maxLength={120}
        required
      />
      <SpecialtyPicker
        row={primary}
        onSelect={(row) => {
          setDirty(true);
          setPrimary(row);
        }}
        label={c('specialty')}
      />
      <SpecialtyPicker
        label={c('additional')}
        onSelect={(row) => {
          if (
            row._id === primary?._id ||
            extra.length >= 20 ||
            extra.some((item) => item._id === row._id)
          )
            return;
          setDirty(true);
          setExtra([...extra, row]);
        }}
      />
      <ul className="mh-stack">
        {extra.map((row) => (
          <li key={row._id} className="mh-inline">
            {row.name}
            <Button
              variant="secondary"
              onClick={() => {
                setDirty(true);
                setExtra(extra.filter((item) => item._id !== row._id));
              }}
            >
              {c('remove')}
            </Button>
          </li>
        ))}
      </ul>
      <Text
        name="licenseNumber"
        label={c(profile.hasLicense ? 'replaceLicense' : 'license')}
        maxLength={100}
        required={!profile.hasLicense}
        secret
      />
      {profile.verificationStatus === 'VERIFIED' && (
        <p>{c('licenseWarning')}</p>
      )}
      <Text
        name="biography"
        label={c('biography')}
        value={profile.biography}
        maxLength={2000}
        area
      />
      {error && <p role="alert">{c(failure(error))}</p>}
      <div className="mh-inline">
        <Button type="submit" disabled={busy}>
          {c(busy ? 'loading' : 'save')}
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            if (!dirty || window.confirm(c('discard'))) cancel();
          }}
        >
          {c('cancel')}
        </Button>
      </div>
    </form>
  );
}

function LicenseValue({ path, close }) {
  const [result, setResult] = useState();
  const { refresh } = useSession() ?? {};
  useEffect(() => {
    let active = true;
    const end = () => close();
    window.addEventListener('pagehide', end);
    window.addEventListener('blur', end);
    patientAdminWrite(path + '/reveal', {}).then(
      (data) => {
        if (active) setResult({ data });
      },
      (error) => {
        if (!active) return;
        setResult({ error });
        if (error.status === 401) refresh?.(true);
      },
    );
    return () => {
      active = false;
      window.removeEventListener('pagehide', end);
      window.removeEventListener('blur', end);
    };
  }, [path, close, refresh]);
  useEffect(() => {
    if (!result?.data) return;
    const timer = setTimeout(close, 20000);
    return () => clearTimeout(timer);
  }, [result, close]);
  return (
    <Result state={result ?? {}}>
      {(data) => <p className="break-all">{data.licenseNumber}</p>}
    </Result>
  );
}

function Reveal({ path }) {
  const { c } = useCopy();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <Dialog
      title={c('license')}
      open={open}
      onOpenChange={setOpen}
      trigger={<Button variant="secondary">{c('reveal')}</Button>}
    >
      {open && <LicenseValue path={path} close={close} />}
    </Dialog>
  );
}

function Activity({ path, reviewOnly = false }) {
  const { c, when, reasonLabel } = useCopy();
  const [page, setPage] = useState(1);
  const state = useRead(
    path +
      '/activity' +
      encode({ page, ...(reviewOnly && { scope: 'review' }) }),
  );
  return (
    <Result state={state}>
      {({ rows, hasNext }) => (
        <>
          {!rows.length && <p>{c('noResults')}</p>}
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row._id} className="py-2">
                <strong>{c(row.eventType)}</strong>
                <p>
                  {when(row.occurredAt)} · {row.actor ?? c('unset')} ·{' '}
                  {c(row.outcome)}
                </p>
                {(row.actionReason || row.reasonCode) && (
                  <p>{reasonLabel(row.actionReason ?? row.reasonCode)}</p>
                )}
              </li>
            ))}
          </ul>
          <Pager page={page} hasNext={hasNext} go={setPage} />
        </>
      )}
    </Result>
  );
}

function Publication({ path, ready, saved }) {
  const { c } = useCopy();
  const state = useRead(path + '/preview');
  return (
    <Result state={state}>
      {(preview) =>
        preview && (
          <>
            <p>{c(preview.published ? 'published' : 'private')}</p>
            <SectionCard title={c('preview')} description={c('previewHelp')}>
              <p>{preview.fields.displayName}</p>
              <p>{preview.fields.professionalTitle}</p>
              <p>
                {preview.fields.specialties.map(({ name }) => name).join(', ')}
              </p>
              <p className="whitespace-pre-wrap break-words">
                {preview.fields.biography}
              </p>
            </SectionCard>
            <Confirm
              label={c(preview.approved ? 'unpublish' : 'publish')}
              disabled={!ready || (!preview.eligible && !preview.approved)}
              saved={saved}
              execute={() =>
                patientAdminWrite(path + '/publication', {
                  version: preview.version,
                  token: preview.token,
                  confirmed: true,
                  published: !preview.approved,
                })
              }
            >
              <p>{c('publicationHelp')}</p>
            </Confirm>
          </>
        )
      }
    </Result>
  );
}

function DoctorDetail({ id, back }) {
  const { c, when } = useCopy();
  const { t } = useTranslation();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState(false);
  const [section, setSection] = useState('overview');
  const [editing, setEditing] = useState(false);
  const path = api + '/' + id;
  const state = useRead(path, revision);
  const readiness = useRead(api + '/readiness', revision);
  const ready = readiness.data?.doctorWritesReady === true;
  function saved() {
    setEditing(false);
    setNotice(true);
    setRevision(revision + 1);
  }
  return (
    <>
      <div className="mh-inline">
        <Link className="underline" to={back ?? api}>
          {c('back')}
        </Link>
        <Button
          variant="secondary"
          onClick={() => {
            if (editing && !window.confirm(c('discard'))) return;
            setEditing(false);
            setNotice(false);
            setRevision(revision + 1);
          }}
        >
          {c('refresh')}
        </Button>
      </div>
      <Readiness state={readiness} />
      {notice && <p role="status">{c('saved')}</p>}
      <Result state={state}>
        {(doctor) => {
          const profile = doctor.profile;
          const archived = Boolean(profile?.archivedAt);
          const commit = (action, fields) =>
            patientAdminWrite(path + '/' + action, {
              version: profile.version,
              confirmed: true,
              ...fields,
            });
          const review =
            {
              UNVERIFIED: ['PENDING_REVIEW'],
              PENDING_REVIEW: ['VERIFIED', 'REJECTED'],
              REJECTED: ['PENDING_REVIEW'],
            }[profile?.verificationStatus] ?? [];
          return (
            <>
              <SectionCard
                title={doctor.name ?? c('unset')}
                description={[profile?.doctorId, doctor.specialty]
                  .filter(Boolean)
                  .join(' · ')}
              >
                {profile?._id && (
                  <SectionCard title={t('schedules.section')}>
                    <Link
                      className="underline"
                      to={'/admin/schedules/' + profile._id}
                    >
                      {t('schedules.view')}
                    </Link>
                  </SectionCard>
                )}
                {archived && (
                  <p>
                    {c('archived')} · {when(profile.archivedAt)} ·{' '}
                    {c(profile.archiveReason)}
                  </p>
                )}
                <nav className="mh-inline" aria-label={c('sections')}>
                  {[
                    'overview',
                    'professional',
                    'review',
                    'account',
                    'publication',
                    'activity',
                  ].map((item) => (
                    <Button
                      key={item}
                      variant={section === item ? 'primary' : 'secondary'}
                      aria-pressed={section === item}
                      disabled={editing && section !== item}
                      onClick={() => setSection(item)}
                    >
                      {c(item)}
                    </Button>
                  ))}
                </nav>
              </SectionCard>
              <SectionCard title={c(section)} key={section + revision}>
                {section === 'overview' && (
                  <>
                    <dl className="grid gap-2 sm:grid-cols-2">
                      {Object.entries({
                        completeness: c(
                          doctor.complete ? 'complete' : 'incomplete',
                        ),
                        accountStatus: c(doctor.status),
                        operationalStatus: c(
                          profile?.operationalStatus ?? 'unset',
                        ),
                        verificationStatus: c(
                          profile?.verificationStatus ?? 'UNVERIFIED',
                        ),
                        enrolled: c(doctor.enrolled ? 'yes' : 'no'),
                      }).map(([key, text]) => (
                        <div key={key}>
                          <dt className="font-bold">{c(key)}</dt>
                          <dd>{text}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="mh-inline">
                      {profile && !archived && (
                        <Confirm
                          label={c('changeOperation')}
                          disabled={!ready}
                          saved={saved}
                          execute={(data) =>
                            commit('operational-status', {
                              status: data.get('status'),
                            })
                          }
                        >
                          <p>{c('operationHelp')}</p>
                          <Select
                            name="status"
                            label={c('operationalStatus')}
                            defaultValue={profile.operationalStatus}
                            options={options(c, operations)}
                          />
                        </Confirm>
                      )}
                      {profile && (
                        <Confirm
                          label={c(archived ? 'restore' : 'archive')}
                          disabled={!ready}
                          saved={saved}
                          execute={(data) =>
                            commit(archived ? 'restore' : 'archive', {
                              reason: data.get('reason'),
                            })
                          }
                        >
                          <p>{c(archived ? 'restoreHelp' : 'archiveHelp')}</p>
                          <Select
                            name="reason"
                            label={c('reason')}
                            options={options(c, reasons)}
                            blank={c('choose')}
                            required
                          />
                        </Confirm>
                      )}
                    </div>
                  </>
                )}
                {section === 'professional' &&
                  (editing ? (
                    <EditProfile
                      doctor={doctor}
                      path={path}
                      done={saved}
                      cancel={() => setEditing(false)}
                    />
                  ) : (
                    <>
                      <dl className="grid gap-2">
                        <div>
                          <dt className="font-bold">
                            {c('professionalTitle')}
                          </dt>
                          <dd>{profile?.professionalTitle ?? c('unset')}</dd>
                        </div>
                        <div>
                          <dt className="font-bold">{c('specialty')}</dt>
                          <dd>{doctor.specialty ?? c('unset')}</dd>
                        </div>
                        <div>
                          <dt className="font-bold">{c('additional')}</dt>
                          <dd>
                            {doctor.specialties
                              ?.filter((row) =>
                                profile?.additionalSpecialtyIds?.includes(
                                  row._id,
                                ),
                              )
                              .map(({ name }) => name)
                              .join(', ') || c('unset')}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-bold">{c('biography')}</dt>
                          <dd className="whitespace-pre-wrap break-words">
                            {profile?.biography ?? c('unset')}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-bold">{c('license')}</dt>
                          <dd>
                            {profile?.hasLicense ? '••••••••' : c('unset')}
                          </dd>
                        </div>
                      </dl>
                      <div className="mh-inline">
                        {!archived && profile?.hasLicense && (
                          <Reveal path={path} />
                        )}
                        {!archived && (
                          <Button
                            disabled={!ready}
                            onClick={() => setEditing(true)}
                          >
                            {c(doctor.complete ? 'edit' : 'completeProfile')}
                          </Button>
                        )}
                      </div>
                    </>
                  ))}
                {section === 'review' && (
                  <>
                    <p>
                      {c(profile?.verificationStatus ?? 'UNVERIFIED')} ·{' '}
                      {when(profile?.verifiedAt)}
                    </p>
                    <p>{c('reviewHelp')}</p>
                    <div className="mh-inline">
                      {!archived &&
                        doctor.complete &&
                        review.map((status) => (
                          <Confirm
                            key={status}
                            label={c('action_' + status)}
                            disabled={!ready}
                            saved={saved}
                            execute={(data) =>
                              commit('verification', {
                                decision: { status, notes: data.get('notes') },
                                reason: data.get('reason'),
                              })
                            }
                          >
                            <Select
                              name="reason"
                              label={c('reason')}
                              options={options(c, reasons)}
                              defaultValue="IDENTITY_REVIEW"
                              required
                            />
                            <Text
                              area
                              name="notes"
                              label={c('reviewReason')}
                              required
                              maxLength={1000}
                            />
                          </Confirm>
                        ))}
                    </div>
                    <Activity path={path} reviewOnly />
                  </>
                )}
                {section === 'account' && (
                  <>
                    <p>
                      {c(doctor.status)} · {doctor.username ?? c('unset')}
                    </p>
                    <p>{c('accountHelp')}</p>
                    {doctor.enrolled &&
                      ['ACTIVE', 'SUSPENDED'].includes(doctor.status) && (
                        <Confirm
                          label={c(
                            doctor.status === 'ACTIVE'
                              ? 'suspend'
                              : 'reactivate',
                          )}
                          saved={saved}
                          execute={(data) =>
                            changeStaffStatus(
                              doctor.status === 'ACTIVE'
                                ? 'suspend'
                                : 'reactivate',
                              {
                                id,
                                reason: data.get('reason'),
                                confirmed: true,
                              },
                            )
                          }
                        >
                          <Select
                            name="reason"
                            label={c('reason')}
                            blank={c('choose')}
                            required
                            options={options(c, staffReasons)}
                          />
                        </Confirm>
                      )}
                  </>
                )}
                {section === 'publication' &&
                  (profile ? (
                    <Publication
                      path={path}
                      ready={ready && !archived}
                      saved={saved}
                    />
                  ) : (
                    <p>{c('private')}</p>
                  ))}
                {section === 'activity' && <Activity path={path} />}
              </SectionCard>
            </>
          );
        }}
      </Result>
    </>
  );
}

function SpecialtyManager() {
  const { c } = useCopy();
  const filters = useFilters(['scope', 'search', 'page']);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState(false);
  const state = useRead(taxonomy + encode(filters.query), revision);
  const readiness = useRead(api + '/readiness', revision);
  const ready = readiness.data?.doctorWritesReady === true;
  const saved = () => {
    setNotice(true);
    setRevision(revision + 1);
  };
  const details = (data) => ({
    name: data.get('name'),
    description: data.get('description').trim() || null,
    status: data.get('status'),
  });
  function fields(row) {
    return (
      <>
        {row ? (
          <Text
            name="name"
            label={c('name')}
            required
            maxLength={120}
            value={row.name}
          />
        ) : (
          <CatalogSuggestionFields c={c} suggestions={specialtySuggestions} />
        )}
        <Text
          name="description"
          label={c('description')}
          area
          maxLength={1000}
          value={row?.description}
        />
        <Select
          name="status"
          label={c('operationalStatus')}
          options={options(c, ['ACTIVE', 'INACTIVE'])}
          defaultValue={row?.status ?? 'INACTIVE'}
        />
      </>
    );
  }
  return (
    <SectionCard title={c('specialties')} className="admin-taxonomy-card">
      <Readiness state={readiness} />
      {notice && <p role="status">{c('saved')}</p>}
      <div className="admin-taxonomy-controls">
        <Confirm
          label={c('addSpecialty')}
          disabled={!ready}
          saved={saved}
          execute={(data) =>
            patientAdminWrite(taxonomy, {
              code: data.get('code'),
              ...details(data),
            })
          }
        >
          {fields()}
        </Confirm>
        <FilterForm {...filters} className="admin-taxonomy-filter" />
      </div>
      <Result state={state}>
        {({ rows, total, page, size }) => (
          <>
            {!rows.length && <p role="status">{c('noResults')}</p>}
            <ul className="divide-y divide-border">
              {rows.map((row) => (
                <li key={row._id} className="mh-stack py-3">
                  <strong>
                    {row.name} · {row.code}
                  </strong>
                  <span>
                    {c(row.archivedAt ? 'archived' : row.status)}
                    {row.referenced && ' · ' + c('referenced')}
                  </span>
                  {row.description && (
                    <p className="break-words">{row.description}</p>
                  )}
                  <div className="mh-inline">
                    {!row.archivedAt && (
                      <Confirm
                        label={c('edit')}
                        saved={saved}
                        disabled={!ready}
                        execute={(data) =>
                          patientAdminWrite(taxonomy + '/' + row._id, {
                            version: row.version,
                            details: details(data),
                          })
                        }
                      >
                        {fields(row)}
                      </Confirm>
                    )}
                    <Confirm
                      label={c(row.archivedAt ? 'restore' : 'archive')}
                      saved={saved}
                      disabled={!ready}
                      execute={(data) =>
                        patientAdminWrite(
                          taxonomy +
                            '/' +
                            row._id +
                            (row.archivedAt ? '/restore' : '/archive'),
                          {
                            version: row.version,
                            confirmed: true,
                            reason: data.get('reason'),
                          },
                        )
                      }
                    >
                      <p>{c('specialtyArchiveHelp')}</p>
                      <Select
                        name="reason"
                        label={c('reason')}
                        blank={c('choose')}
                        required
                        options={options(c, reasons)}
                      />
                    </Confirm>
                  </div>
                </li>
              ))}
            </ul>
            <Pager
              page={page}
              go={filters.page}
              hasNext={page * size < total}
            />
          </>
        )}
      </Result>
    </SectionCard>
  );
}

export function DoctorManagement({ view, back }) {
  const { c } = useCopy();
  if (view === 'doctors') return <Directory />;
  if (view === 'specialties') return <SpecialtyManager />;
  const id = view.split('/')[1];
  return /^[a-f0-9]{24}$/i.test(id) ? (
    <DoctorDetail key={id} id={id} back={back} />
  ) : (
    <p role="alert">{c('unavailable')}</p>
  );
}
