import { Link, NavLink, useSearchParams } from 'react-router';
import { Button } from '../../components/Button.jsx';
import { SectionCard } from '../../components/Card.jsx';
import { Input, Pager, Select } from '../admin/DoctorSchedules.jsx';
import { paths, Result, url, useAccessCopy, useRead } from './Shared.jsx';

const root = '/patient/services';
const allowed = new Set(['search', 'category', 'specialty', 'service', 'page']);
export function PatientDirectory({ route }) {
  const { c, s } = useAccessCopy();
  const [, tab, id] = route.split('/');
  const kind = tab === 'doctors' ? 'doctors' : 'services';
  const doctors = kind === 'doctors';
  const path = paths.directory + kind;
  const [params, setParams] = useSearchParams();
  const filter = Object.fromEntries(
    [...params].filter(
      ([key]) =>
        allowed.has(key) &&
        (doctors
          ? key !== 'category'
          : !['specialty', 'service'].includes(key)),
    ),
  );
  const state = useRead(url(path + (id ? '/' + id : ''), id ? {} : filter));
  const options = useRead(!id && doctors ? paths.directory + 'services' : null);
  return (
    <>
      <nav aria-label={c('directory')} className="mh-inline">
        <NavLink className="action" end to={root}>
          {c('services')}
        </NavLink>
        <NavLink className="action" to={root + '/doctors'}>
          {c('doctors')}
        </NavLink>
      </nav>
      <Result state={state}>
        {(data) =>
          id ? (
            <SectionCard title={data.displayName ?? data.name}>
              <PublishedEntry row={data} doctors={doctors} detail />
              {!doctors && data.deliverable && (
                <Link
                  className="action mt-3"
                  data-variant="primary"
                  to="/patient/appointments/new"
                  state={{ serviceRef: data.ref }}
                >
                  {c('bookService')}
                </Link>
              )}
            </SectionCard>
          ) : (
            <SectionCard title={c(kind)}>
              <form
                key={JSON.stringify({ ...filter, page: undefined })}
                className="mh-stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  setParams(
                    Object.fromEntries(
                      [...new FormData(event.currentTarget)].filter(
                        ([, value]) => value,
                      ),
                    ),
                  );
                }}
              >
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    label={c(doctors ? 'searchDoctors' : 'searchServices')}
                    name="search"
                    maxLength={120}
                    defaultValue={filter.search}
                  />
                  <Select
                    label={c(doctors ? 'specialty' : 'category')}
                    name={doctors ? 'specialty' : 'category'}
                    empty={s('any')}
                    defaultValue={filter.specialty ?? filter.category}
                    options={data.options.map((name) => [name, name])}
                  />
                  {doctors && (
                    <Select
                      label={c('serviceFilter')}
                      name="service"
                      empty={s('any')}
                      defaultValue={filter.service}
                      options={(options.data?.rows ?? []).map((row) => [
                        row.ref,
                        row.name,
                      ])}
                    />
                  )}
                </div>
                <div className="mh-inline">
                  <Button type="submit">{c('filter')}</Button>
                  <Button onClick={() => setParams({})}>{c('clear')}</Button>
                </div>
              </form>
              {!data.rows.length && <p>{c('noDirectoryResults')}</p>}
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.rows.map((row) => (
                  <li
                    key={row.ref}
                    className="mh-stack min-w-0 rounded-lg border border-border p-3"
                  >
                    <Link
                      className="font-semibold underline"
                      to={root + '/' + kind + '/' + row.ref}
                    >
                      {row.displayName ?? row.name}
                    </Link>
                    <PublishedEntry row={row} doctors={doctors} />
                  </li>
                ))}
              </ul>
              <Pager
                data={data}
                go={(page) => setParams({ ...filter, page })}
              />
            </SectionCard>
          )
        }
      </Result>
    </>
  );
}
function PublishedEntry({ row, doctors, detail }) {
  const { c } = useAccessCopy();
  const group = doctors ? 'services' : 'doctors';
  return (
    <>
      {doctors ? (
        <>
          {row.professionalTitle && <p>{row.professionalTitle}</p>}
          <p>{row.specialties?.join(', ')}</p>
          {detail && row.biography && (
            <p className="whitespace-pre-wrap break-words">{row.biography}</p>
          )}
        </>
      ) : (
        <>
          <p>
            {row.category} · {c('duration', { count: row.durationMinutes })}
          </p>
          <p className="font-semibold">
            {c(row.deliverable ? 'deliverable' : 'currentlyUnavailable')}
          </p>
          {detail && (
            <>
              <p className="whitespace-pre-wrap break-words">
                {row.description}
              </p>
              {row.preparation && (
                <>
                  <h3 className="font-semibold">{c('preparation')}</h3>
                  <p className="whitespace-pre-wrap break-words">
                    {row.preparation}
                  </p>
                </>
              )}
            </>
          )}
        </>
      )}
      {detail && Boolean(row.relationships?.length) && (
        <>
          <h3 className="font-semibold">{c(group)}</h3>
          <ul className="mh-stack">
            {row.relationships.map((item) => (
              <li key={item.ref}>
                <Link
                  className="underline"
                  to={root + '/' + group + '/' + item.ref}
                >
                  {item.displayName ?? item.name}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {detail && (
        <Link className="underline" to={doctors ? root + '/doctors' : root}>
          {c('back')}
        </Link>
      )}
    </>
  );
}
