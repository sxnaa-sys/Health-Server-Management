import { ActionDialog, useAccessCopy } from '../service-access/Shared.jsx';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Dialog } from '../../components/overlays/Overlays.jsx';
import { formatOperationalDate } from '../../utils/date-time.js';
import { patientAdminWrite } from '../auth/login-api.js';
import { useSession } from '../auth/SessionProvider.jsx';
import { useRead } from './useManagementRead.js';
import { CatalogSuggestionFields } from './CatalogSuggestionFields.jsx';
import { serviceCategorySuggestions } from './catalog-suggestions.js';

const base = '/admin/services';
const categories = '/admin/service-categories';
const query = (path, params) => path + '?' + new URLSearchParams(params);
const statuses = ['ACTIVE', 'INACTIVE'];
const reasons = ['ADMINISTRATIVE_CORRECTION', 'CARE_ASSIGNMENT', 'OTHER'];

function useCopy() {
  const { t, i18n } = useTranslation();
  return {
    c: (key, values) => t('serviceManagement.' + key, values),
    date: (value) =>
      value && formatOperationalDate(new Date(value), i18n.resolvedLanguage),
  };
}
const keyFor = (error) =>
  ({
    CATALOG_INDEXES_REQUIRED: 'indexes',
    CONFLICT: 'conflict',
    CATEGORY_UNAVAILABLE: 'categoryUnavailable',
    CATEGORY_HAS_ACTIVE_SERVICES: 'dependencies',
    DOCTOR_INELIGIBLE: 'doctorIneligible',
    INVALID_INPUT: 'invalid',
    INVALID_REQUEST: 'invalid',
    ACCESS_DENIED: 'denied',
    AUTHENTICATION_REQUIRED: 'denied',
    MFA_REQUIRED: 'denied',
    SESSION_EXPIRED: 'denied',
    CATALOG_UNAVAILABLE: 'unavailable',
  })[error?.code] ?? 'failed';
function Result({ state, children }) {
  const { c } = useCopy();
  if (state.error) return <p role="alert">{c(keyFor(state.error))}</p>;
  return state.data === undefined ? (
    <p role="status">{c('loading')}</p>
  ) : (
    children(state.data)
  );
}
function useReady(revision = 0) {
  return useRead(base + '/readiness', revision);
}
function Readiness({ state }) {
  const { c } = useCopy();
  return state.error || state.data?.ready === false ? (
    <p role="status">{c('indexes')}</p>
  ) : null;
}
function Input({ name, label, value, required, maxLength, area, number }) {
  const props = {
    name,
    defaultValue: value ?? '',
    required,
    maxLength,
    className: 'mh-control',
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
          type={number ? 'number' : 'text'}
          {...(number && { min: 1, max: 1440, step: 1 })}
        />
      )}
    </label>
  );
}
function Select({ name, label, value, options, empty, required }) {
  return (
    <label className="mh-field">
      {label}
      <select
        className="mh-control"
        name={name}
        defaultValue={value ?? ''}
        required={required}
      >
        {empty && <option value="">{empty}</option>}
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
function Pager({ data, go }) {
  const { c } = useCopy();
  if (data.page <= 1 && data.total <= data.size) return null;
  return (
    <nav aria-label={c('pages')} className="mh-inline my-2">
      <Button disabled={data.page <= 1} onClick={() => go(data.page - 1)}>
        {c('previous')}
      </Button>
      <span>{c('page', { page: data.page })}</span>
      <Button
        disabled={data.page * data.size >= data.total || data.page >= 999}
        onClick={() => go(data.page + 1)}
      >
        {c('next')}
      </Button>
    </nav>
  );
}

function Mutation({ label, action, done, disabled, children, form = false }) {
  const { c } = useCopy();
  const { refresh } = useSession() ?? {};
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState();
  useEffect(() => {
    if (!open || !dirty || !form) return;
    const block = (event) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', block);
    return () => window.removeEventListener('beforeunload', block);
  }, [open, dirty, form]);
  function close() {
    if (busy || (dirty && form && !window.confirm(c('discard')))) return;
    setOpen(false);
    setDirty(false);
    setError(undefined);
  }
  return (
    <Dialog
      title={label}
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      trigger={<Button disabled={disabled}>{label}</Button>}
    >
      <form
        className="mh-stack"
        onChange={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || error?.code === 'CONFLICT') return;
          const input = new FormData(event.currentTarget);
          setBusy(true);
          setError(undefined);
          try {
            const result = await action(input);
            setDirty(false);
            setOpen(false);
            done(result);
          } catch (error) {
            setError(error);
            if (error.status === 401) refresh?.(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
        {error && <p role="alert">{c(keyFor(error))}</p>}
        <div className="mh-inline">
          <Button type="submit" disabled={busy || error?.code === 'CONFLICT'}>
            {c(busy ? 'loading' : form ? 'save' : 'confirm')}
          </Button>
          <Button onClick={close} disabled={busy}>
            {c('cancel')}
          </Button>
          {error?.code === 'CONFLICT' && (
            <Button onClick={() => done()}>{c('refresh')}</Button>
          )}
        </div>
      </form>
    </Dialog>
  );
}

function Reason() {
  const { c } = useCopy();
  return (
    <Select
      name="reason"
      label={c('reason')}
      empty={c('choose')}
      required
      options={reasons.map((value) => [value, c(value)])}
    />
  );
}

function CategoryPicker({ current, required }) {
  const { c } = useCopy();
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(current);
  const state = useRead(
    query(categories, { search, page, ...(required && { status: 'ACTIVE' }) }),
  );
  function applySearch() {
    setPage(1);
    setSearch(draft);
  }
  return (
    <fieldset className="mh-form-section">
      <legend>{c('category')}</legend>
      <label className="mh-field">
        {c('searchCategories')}
        <input
          className="mh-control"
          maxLength={100}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              applySearch();
            }
          }}
        />
      </label>
      <Button onClick={applySearch}>{c('filter')}</Button>
      <input type="hidden" name="categoryId" value={selected?._id ?? ''} />
      <p role="status">
        {selected ? c('selected', { name: selected.name }) : c('choose')}
      </p>
      <Result state={state}>
        {(data) => (
          <>
            <ul className="grid gap-1">
              {data.rows.map((row) => (
                <li key={row._id}>
                  <Button
                    aria-pressed={selected?._id === row._id}
                    onClick={() => setSelected(row)}
                  >
                    {row.name}
                  </Button>
                </li>
              ))}
            </ul>
            {!data.total && <p>{c('empty')}</p>}
            <Pager data={data} go={setPage} />
          </>
        )}
      </Result>
      {!required && selected && (
        <Button onClick={() => setSelected(undefined)}>
          {c('clearCategory')}
        </Button>
      )}
    </fieldset>
  );
}

function serviceValues(data) {
  return {
    name: data.get('name'),
    categoryId: data.get('categoryId'),
    description: data.get('description'),
    durationMinutes: Number(data.get('durationMinutes')),
    preparation: data.get('preparation').trim() || null,
  };
}
function ServiceForm({ row, disabled, done }) {
  const { c } = useCopy();
  return (
    <Mutation
      label={c(row ? 'editService' : 'addService')}
      form
      disabled={disabled}
      done={done}
      action={(data) =>
        patientAdminWrite(
          row ? base + '/' + row._id : base,
          row
            ? { version: row.version, details: serviceValues(data) }
            : serviceValues(data),
        )
      }
    >
      <Input
        name="name"
        label={c('name')}
        value={row?.name}
        maxLength={120}
        required
      />
      <CategoryPicker current={row?.category} required />
      <Input
        name="description"
        label={c('description')}
        value={row?.description}
        maxLength={2000}
        area
        required
      />
      <Input
        name="durationMinutes"
        label={c('duration')}
        value={row?.durationMinutes}
        number
        required
      />
      <p>{c('durationHelp')}</p>
      <Input
        name="preparation"
        label={c('preparation')}
        value={row?.preparation}
        maxLength={2000}
        area
      />
    </Mutation>
  );
}

function useDirectoryFilters({ path, service, revision = 0 }) {
  const { c } = useCopy();
  const [params, set] = useSearchParams();
  const archived = params.get('scope') === 'archived';
  const allowed = service
    ? ['search', 'category', 'status', 'eligibility', 'scope', 'page']
    : ['search', 'status', 'scope', 'page'];
  const filters = Object.fromEntries(
    [...params].filter(([field]) => allowed.includes(field)),
  );
  const result = useRead(query(path, filters), revision);
  const fieldsKey = JSON.stringify({ ...filters, page: undefined });
  const taxonomy = path === categories;
  const change = (data) =>
    set(Object.fromEntries(Object.entries(data).filter(([, value]) => value)));
  return {
    archived,
    result,
    filters,
    go: (page) => change({ ...filters, page }),
    controls: (
      <>
        <nav
          className={`mh-inline ${taxonomy ? 'admin-taxonomy-scope' : ''}`}
          aria-label={c('scope')}
        >
          <Button
            aria-pressed={!archived}
            onClick={() => change({ ...filters, scope: '', page: '' })}
          >
            {c('currentView')}
          </Button>
          <Button
            aria-pressed={archived}
            onClick={() => change({ ...filters, scope: 'archived', page: '' })}
          >
            {c('archived')}
          </Button>
        </nav>
        <form
          key={fieldsKey}
          className={`mh-stack my-3 ${taxonomy ? 'admin-taxonomy-filter' : ''}`}
          onSubmit={(event) => {
            event.preventDefault();
            const { categoryId, ...values } = Object.fromEntries(
              new FormData(event.currentTarget),
            );
            change({
              ...values,
              category: categoryId,
              scope: archived ? 'archived' : '',
            });
          }}
        >
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input
              name="search"
              label={c('search')}
              value={filters.search}
              maxLength={100}
            />
            <Select
              name="status"
              label={c('status')}
              value={filters.status}
              empty={c('all')}
              options={statuses.map((value) => [value, c(value)])}
            />
            {service && (
              <Select
                name="eligibility"
                label={c('delivery')}
                value={filters.eligibility}
                empty={c('all')}
                options={['eligible', 'ineligible'].map((value) => [
                  value,
                  c(value),
                ])}
              />
            )}
          </div>
          {service && (
            <details>
              <summary>{c('categoryFilter')}</summary>
              <FilterCategory id={filters.category} />
            </details>
          )}
          <div
            className={`mh-inline ${taxonomy ? 'admin-taxonomy-filter-actions' : ''}`}
          >
            <Button type="submit">{c('filter')}</Button>
            <Button
              onClick={() => change({ scope: archived ? 'archived' : '' })}
            >
              {c('clearFilters')}
            </Button>
          </div>
        </form>
      </>
    ),
  };
}

function FilterCategory({ id }) {
  const match = useRead(id ? categories + '/' + id : null);
  if (id && !match.data && !match.error)
    return <input type="hidden" name="categoryId" value={id} />;
  return (
    <CategoryPicker
      current={match.data ?? (id ? { _id: id, name: id } : undefined)}
    />
  );
}

function ServiceDirectory() {
  const { c, date } = useCopy();
  const navigate = useNavigate();
  const { controls, archived, result, filters, go } = useDirectoryFilters({
    path: base,
    service: true,
  });
  const readiness = useReady();
  const statistics = useRead(base + '/statistics');
  const columns = [
    'name',
    'identifier',
    'category',
    'duration',
    'activeAssignments',
    'eligibleDoctors',
    'status',
    'delivery',
    ...(archived ? ['archivedAt'] : []),
    'details',
  ];
  const data = (row) => ({
    name: row.name,
    identifier: row.serviceId,
    category: row.category?.name ?? c('unknown'),
    duration: c('minutes', { count: row.durationMinutes }),
    activeAssignments: row.activeAssignments,
    eligibleDoctors: row.eligibleDoctors,
    status: c(row.status),
    delivery: c(row.deliverable ? 'eligible' : 'ineligible'),
    archivedAt: date(row.archivedAt),
    details: (
      <Link
        className="underline"
        to={base + '/' + row._id}
        state={{ back: query(base, filters) }}
        aria-label={c('openService', { name: row.name })}
      >
        {c('details')}
      </Link>
    ),
  });
  return (
    <>
      <p>{c('intro')}</p>
      <div className="mh-inline">
        <ServiceForm
          disabled={!readiness.data?.ready}
          done={(row) => {
            if (row) navigate(base + '/' + row.id);
          }}
        />
        <Link className="underline" to={categories}>
          {c('categoriesTitle')}
        </Link>
      </div>
      <Readiness state={readiness} />
      <Result state={statistics}>
        {(counts) => (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Object.entries(counts).map(([key, count]) => (
              <SectionCard key={key} title={c('stat_' + key)}>
                <strong>{count}</strong>
              </SectionCard>
            ))}
          </div>
        )}
      </Result>
      <SectionCard title={c(archived ? 'archivedServices' : 'directory')}>
        {controls}
        <Result state={result}>
          {(page) => (
            <>
              <p role="status">{c('results', { count: page.total })}</p>
              {!page.rows.length ? (
                <p>{c('empty')}</p>
              ) : (
                <>
                  <div className="hidden overflow-x-auto lg:block">
                    <table className="w-full text-left">
                      <caption className="sr-only">{c('directory')}</caption>
                      <thead>
                        <tr>
                          {columns.map((column) => (
                            <th className="p-2" scope="col" key={column}>
                              {c(column)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {page.rows.map((row) => {
                          const fields = data(row);
                          return (
                            <tr
                              className="border-t border-border"
                              key={row._id}
                            >
                              {columns.map((column) => (
                                <td className="p-2 break-words" key={column}>
                                  {fields[column]}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <ul className="grid gap-3 lg:hidden">
                    {page.rows.map((row) => {
                      const fields = data(row);
                      return (
                        <li
                          key={row._id}
                          className="rounded-lg border border-border p-3"
                        >
                          <h3 className="font-bold break-words">{row.name}</h3>
                          <dl>
                            {columns.slice(1, -1).map((column) => (
                              <div
                                className="flex flex-wrap gap-2"
                                key={column}
                              >
                                <dt className="font-medium">{c(column)}</dt>
                                <dd>{fields[column]}</dd>
                              </div>
                            ))}
                          </dl>
                          {fields.details}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              <Pager data={page} go={go} />
            </>
          )}
        </Result>
      </SectionCard>
    </>
  );
}

function CategoryDirectory() {
  const { c, date } = useCopy();
  const [revision, setRevision] = useState(0);
  const { controls, archived, result, go } = useDirectoryFilters({
    path: categories,
    revision,
  });
  const [saved, setSaved] = useState(false);
  const readiness = useReady(revision);
  const ready = readiness.data?.ready === true;
  const done = (result) => {
    setSaved(Boolean(result));
    setRevision(revision + 1);
  };
  const fields = (row) => (
    <>
      {row ? (
        <Input
          name="name"
          label={c('name')}
          value={row.name}
          maxLength={120}
          required
        />
      ) : (
        <CatalogSuggestionFields
          c={c}
          suggestions={serviceCategorySuggestions}
        />
      )}
      <Input
        name="description"
        label={c('description')}
        value={row?.description}
        maxLength={1000}
        area
      />
      <Select
        name="status"
        label={c('status')}
        value={row?.status ?? 'INACTIVE'}
        options={statuses.map((value) => [value, c(value)])}
      />
    </>
  );
  const detail = (data) => ({
    name: data.get('name'),
    description: data.get('description').trim() || null,
    status: data.get('status'),
  });
  return (
    <>
      <Link className="underline" to={base}>
        {c('back')}
      </Link>
      <Readiness state={readiness} />
      {saved && <p role="status">{c('saved')}</p>}
      <SectionCard
        title={c(archived ? 'archivedCategories' : 'categoriesTitle')}
        className="admin-taxonomy-card"
        key={revision}
      >
        <div className="admin-taxonomy-controls">
          <Mutation
            label={c('addCategory')}
            form
            done={done}
            disabled={!ready}
            action={(data) =>
              patientAdminWrite(categories, {
                code: data.get('code'),
                ...detail(data),
              })
            }
          >
            {fields()}
          </Mutation>
          {controls}
        </div>
        <Result state={result}>
          {(data) => (
            <>
              {data.rows.length ? (
                <ul className="divide-y divide-border">
                  {data.rows.map((row) => (
                    <li className="mh-stack py-3" key={row._id}>
                      <strong className="break-words">
                        {row.name} · {row.code}
                      </strong>
                      <span>
                        {c(row.archivedAt ? 'archived' : row.status)}
                        {row.archivedAt && ' · ' + date(row.archivedAt)}
                        {row.archiveReason && ' · ' + c(row.archiveReason)}
                      </span>
                      <p>
                        {c('dependentCount', { count: row.activeServices })}
                      </p>
                      {row.description && (
                        <p className="whitespace-pre-wrap break-words">
                          {row.description}
                        </p>
                      )}
                      <div className="mh-inline">
                        {!row.archivedAt && (
                          <Mutation
                            label={c('editCategory')}
                            form
                            disabled={!ready}
                            done={done}
                            action={(data) =>
                              patientAdminWrite(categories + '/' + row._id, {
                                version: row.version,
                                details: detail(data),
                              })
                            }
                          >
                            {fields(row)}
                          </Mutation>
                        )}
                        <Mutation
                          label={c(
                            row.archivedAt
                              ? 'restoreCategory'
                              : 'archiveCategory',
                          )}
                          disabled={
                            !ready ||
                            (!row.archivedAt && row.activeServices > 0)
                          }
                          done={done}
                          action={(data) =>
                            patientAdminWrite(
                              categories +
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
                          <p>
                            {c(
                              row.archivedAt
                                ? 'restoreCategoryHelp'
                                : 'archiveCategoryHelp',
                            )}
                          </p>
                          <Reason />
                        </Mutation>
                      </div>
                      {!row.archivedAt && row.activeServices > 0 && (
                        <Link
                          className="underline"
                          to={query(base, {
                            category: row._id,
                            status: 'ACTIVE',
                          })}
                        >
                          {c('dependencyLink')}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{c('empty')}</p>
              )}
              <Pager data={data} go={go} />
            </>
          )}
        </Result>
      </SectionCard>
    </>
  );
}

function DoctorInfo({ doctor }) {
  const { c } = useCopy();
  return doctor ? (
    <>
      <strong className="break-words">{doctor.displayName}</strong>
      <p>
        {[
          doctor.doctorId,
          doctor.primarySpecialty,
          ...(doctor.additionalSpecialties ?? []),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </>
  ) : (
    <strong>{c('unknown')}</strong>
  );
}
function AssignedDoctors({ row, ready, done }) {
  const { c, date } = useCopy();
  const [assignmentPage, setAssignmentPage] = useState(1);
  const [candidatePage, setCandidatePage] = useState(1);
  const [search, setSearch] = useState('');
  const path = base + '/' + row._id;
  const history = useRead(
    query(path + '/assignments', { page: assignmentPage }),
  );
  const candidates = useRead(
    row.archivedAt
      ? null
      : query(path + '/candidates', { search, page: candidatePage }),
  );
  const change = (action, fields, data) =>
    patientAdminWrite(path + '/' + action, {
      confirmed: true,
      reason: data.get('reason'),
      ...fields,
    });
  return (
    <>
      <SectionCard title={c('assignmentHistory')}>
        <Result state={history}>
          {(data) => (
            <>
              {!data.rows.length && <p>{c('empty')}</p>}
              <ul className="divide-y divide-border">
                {data.rows.map((assignment) => (
                  <li className="mh-stack py-3" key={assignment._id}>
                    <DoctorInfo doctor={assignment.doctor} />
                    <p>
                      {c(
                        assignment.deactivationReason
                          ? 'revoked'
                          : assignment.status,
                      )}{' '}
                      · {c(assignment.eligibility)} ·{' '}
                      {date(assignment.createdAt)}
                    </p>
                    {assignment.deactivatedAt && (
                      <p>
                        {date(assignment.deactivatedAt)}
                        {assignment.deactivationReason &&
                          ' · ' + c(assignment.deactivationReason)}
                      </p>
                    )}
                    {!row.archivedAt && assignment.status === 'ACTIVE' && (
                      <Mutation
                        label={c('revoke')}
                        disabled={!ready}
                        done={done}
                        action={(data) =>
                          change(
                            'revoke',
                            {
                              version: assignment.version,
                              assignmentId: assignment._id,
                            },
                            data,
                          )
                        }
                      >
                        <Reason />
                      </Mutation>
                    )}
                    {!row.archivedAt &&
                      row.status === 'ACTIVE' &&
                      assignment.status === 'INACTIVE' && (
                        <Mutation
                          label={c('reassign')}
                          disabled={!ready}
                          done={done}
                          action={(data) =>
                            change(
                              'reassign',
                              {
                                version: row.version,
                                doctorId: assignment.doctorId,
                                assignmentId: assignment._id,
                                assignmentVersion: assignment.version,
                              },
                              data,
                            )
                          }
                        >
                          <p>{c('reassignHelp')}</p>
                          <Reason />
                        </Mutation>
                      )}
                  </li>
                ))}
              </ul>
              <Pager data={data} go={setAssignmentPage} />
            </>
          )}
        </Result>
      </SectionCard>
      {!row.archivedAt && (
        <SectionCard title={c('assignDoctor')}>
          <form
            className="mh-field-toolbar mb-3"
            onSubmit={(event) => {
              event.preventDefault();
              setCandidatePage(1);
              setSearch(new FormData(event.currentTarget).get('search'));
            }}
          >
            <Input label={c('searchDoctors')} name="search" maxLength={100} />
            <Button type="submit">{c('filter')}</Button>
          </form>
          <Result state={candidates}>
            {(data) => (
              <>
                {!data.rows.length && <p>{c('empty')}</p>}
                <ul className="divide-y divide-border">
                  {data.rows.map((doctor) => (
                    <li className="mh-stack py-3" key={doctor._id}>
                      <DoctorInfo doctor={doctor} />
                      <p>{c(doctor.eligibility)}</p>
                      <Mutation
                        label={c('assignDoctor')}
                        disabled={!ready || doctor.eligibility !== 'ELIGIBLE'}
                        done={done}
                        action={(data) =>
                          change(
                            'assign',
                            { version: row.version, doctorId: doctor._id },
                            data,
                          )
                        }
                      >
                        <p>{doctor.displayName}</p>
                        <Reason />
                      </Mutation>
                    </li>
                  ))}
                </ul>
                <Pager data={data} go={setCandidatePage} />
              </>
            )}
          </Result>
        </SectionCard>
      )}
    </>
  );
}

function Activity({ path }) {
  const { c, date } = useCopy();
  const [page, setPage] = useState(1);
  const state = useRead(query(path + '/activity', { page }));
  return (
    <Result state={state}>
      {(data) => (
        <>
          {!data.rows.length && <p>{c('empty')}</p>}
          <ul className="divide-y divide-border">
            {data.rows.map((event) => (
              <li className="py-3" key={event._id}>
                <strong>
                  {c(
                    (event.resourceType === 'DOCTOR_SERVICE'
                      ? 'assignment_'
                      : '') + event.eventType,
                  )}
                </strong>
                <p>
                  {date(event.occurredAt)} ·{' '}
                  {(event.actor &&
                    ([event.actor.firstName, event.actor.lastName]
                      .filter(Boolean)
                      .join(' ') ||
                      event.actor.username)) ||
                    c('unknown')}{' '}
                  · {c(event.outcome)}
                </p>
                {event.actionReason && <p>{c(event.actionReason)}</p>}
              </li>
            ))}
          </ul>
          <Pager data={data} go={setPage} />
        </>
      )}
    </Result>
  );
}

function ServiceDetail({ id, back }) {
  const { c, date } = useCopy();
  const { c: access } = useAccessCopy();
  const [section, setSection] = useState('overview');
  const [revision, setRevision] = useState(0);
  const [saved, setSaved] = useState(false);
  const path = base + '/' + id;
  const state = useRead(path, revision);
  const readiness = useReady(revision);
  const ready = readiness.data?.ready === true;
  const done = (result) => {
    setSaved(Boolean(result));
    setRevision(revision + 1);
  };
  return (
    <>
      <div className="mh-inline">
        <Link className="underline" to={back ?? base}>
          {c('back')}
        </Link>
        <Button onClick={() => done()}>{c('refresh')}</Button>
      </div>
      <Readiness state={readiness} />
      {saved && <p role="status">{c('saved')}</p>}
      <Result state={state}>
        {(row) => {
          const archived = Boolean(row.archivedAt);
          const transition = (action, extra, data) =>
            patientAdminWrite(path + '/' + action, {
              version: row.version,
              confirmed: true,
              reason: data.get('reason'),
              ...extra,
            });
          return (
            <>
              <SectionCard title={row.name} description={row.serviceId}>
                {archived && (
                  <p>
                    {c('archived')} · {date(row.archivedAt)} ·{' '}
                    {c(row.archiveReason)}
                  </p>
                )}
                <nav className="mh-inline" aria-label={c('sections')}>
                  {['overview', 'details', 'assigned', 'activity'].map(
                    (part) => (
                      <Button
                        key={part}
                        aria-pressed={section === part}
                        onClick={() => setSection(part)}
                      >
                        {c(part)}
                      </Button>
                    ),
                  )}
                </nav>
              </SectionCard>
              <SectionCard key={section + revision} title={c(section)}>
                {section === 'overview' && (
                  <>
                    <dl className="grid gap-2 sm:grid-cols-2">
                      {Object.entries({
                        category: row.category?.name ?? c('unknown'),
                        duration: c('minutes', { count: row.durationMinutes }),
                        status: c(row.status),
                        delivery: c(
                          row.deliverable ? 'eligible' : 'ineligible',
                        ),
                        activeAssignments: row.activeAssignments,
                        eligibleDoctors: row.eligibleDoctors,
                      }).map(([field, value]) => (
                        <div key={field}>
                          <dt className="font-bold">{c(field)}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <p>
                      {access(row.publicationCurrent ? 'published' : 'private')}
                    </p>
                    {!archived &&
                      (row.status === 'ACTIVE' || row.published) && (
                        <ActionDialog
                          label={access(
                            row.publicationCurrent
                              ? 'unpublishService'
                              : 'publishService',
                          )}
                          disabled={!ready}
                          done={() => done(true)}
                          submit={() =>
                            patientAdminWrite(path + '/publication', {
                              version: row.version,
                              published: !row.publicationCurrent,
                              categoryVersion: row.category?.contentVersion,
                              confirmed: true,
                            })
                          }
                        >
                          <p>{access('servicePublicationHelp')}</p>
                          <p>
                            {row.name} · {row.category?.name} ·{' '}
                            {access('duration', { count: row.durationMinutes })}
                          </p>
                          <p className="whitespace-pre-wrap break-words">
                            {row.description}
                          </p>
                          {row.preparation && (
                            <p className="whitespace-pre-wrap break-words">
                              {row.preparation}
                            </p>
                          )}
                        </ActionDialog>
                      )}
                    {row.status === 'ACTIVE' && !row.deliverable && (
                      <p role="status">{c('staffingWarning')}</p>
                    )}
                    <div className="mh-inline">
                      {!archived && (
                        <Mutation
                          label={c(
                            row.status === 'ACTIVE' ? 'deactivate' : 'activate',
                          )}
                          disabled={!ready}
                          done={done}
                          action={(data) =>
                            transition(
                              'status',
                              {
                                status:
                                  row.status === 'ACTIVE'
                                    ? 'INACTIVE'
                                    : 'ACTIVE',
                              },
                              data,
                            )
                          }
                        >
                          <p>{c('statusHelp')}</p>
                          <Reason />
                        </Mutation>
                      )}
                      <Mutation
                        label={c(
                          archived ? 'restoreService' : 'archiveService',
                        )}
                        disabled={!ready}
                        done={done}
                        action={(data) =>
                          transition(archived ? 'restore' : 'archive', {}, data)
                        }
                      >
                        <p>
                          {c(
                            archived
                              ? 'restoreServiceHelp'
                              : 'archiveServiceHelp',
                          )}
                        </p>
                        <Reason />
                      </Mutation>
                    </div>
                  </>
                )}
                {section === 'details' && (
                  <>
                    <h3 className="font-bold">{c('description')}</h3>
                    <p className="whitespace-pre-wrap break-words">
                      {row.description}
                    </p>
                    <h3 className="font-bold">{c('preparation')}</h3>
                    <p className="whitespace-pre-wrap break-words">
                      {row.preparation ?? c('unknown')}
                    </p>
                    {!archived && (
                      <ServiceForm row={row} disabled={!ready} done={done} />
                    )}
                  </>
                )}
                {section === 'assigned' && (
                  <AssignedDoctors row={row} ready={ready} done={done} />
                )}
                {section === 'activity' && <Activity path={path} />}
              </SectionCard>
            </>
          );
        }}
      </Result>
    </>
  );
}

export function ServiceManagement({ view, back }) {
  const { c } = useCopy();
  if (view === 'services') return <ServiceDirectory />;
  if (view === 'service-categories') return <CategoryDirectory />;
  const id = view.split('/')[1];
  return /^[a-f0-9]{24}$/i.test(id) ? (
    <ServiceDetail key={id} id={id} back={back} />
  ) : (
    <p role="alert">{c('unavailable')}</p>
  );
}
