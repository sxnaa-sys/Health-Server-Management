import { useEffect, useRef, useState } from 'react';
import { CalendarDays, HeartHandshake, Info, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button, IconButton } from '../../components/Button.jsx';
import { Card, SectionCard, Surface } from '../../components/Card.jsx';
import {
  Avatar,
  Badge,
  IdentitySummary,
  StatusBadge,
} from '../../components/data-display/Identity.jsx';
import {
  ActiveFilterChip,
  ClearFiltersButton,
  DataTable,
  TableFilter,
  TablePagination,
  TableRowActions,
  TableSearch,
  TableToolbar,
} from '../../components/data-display/Table.jsx';
import {
  AccessDeniedState,
  Alert,
  EmptyState,
  ErrorState,
  LoadingIndicator,
  NotFoundState,
  OfflineState,
  ProgressBar,
  ServiceUnavailableState,
  SkeletonCard,
  SkeletonTable,
  ToastViewport,
  useToasts,
} from '../../components/feedback/Feedback.jsx';
import {
  FormActions,
  FormSection,
  PasswordInput,
  PasswordRequirements,
  PhilippinePhoneInput,
  SearchInput,
  Textarea,
  TextInput,
} from '../../components/forms/Fields.jsx';
import {
  Checkbox,
  CheckboxGroup,
  RadioGroup,
  SearchableSelect,
  Select,
  Switch,
} from '../../components/forms/Selection.jsx';
import {
  AppointmentCard,
  DoctorCard,
  NotificationItem,
  PatientSummaryCard,
  ScheduleCard,
  ServiceCard,
  StatCard,
} from '../../components/healthcare/Healthcare.jsx';
import {
  Divider,
  Inline,
  PageHeader,
  ResponsiveGrid,
  Stack,
} from '../../components/layout/Layout.jsx';
import {
  Breadcrumbs,
  NavigationItem,
  Tabs,
} from '../../components/navigation/Navigation.jsx';
import {
  AlertDialog,
  ConfirmationDialog,
  Dialog,
  Drawer,
  Popover,
  Tooltip,
} from '../../components/overlays/Overlays.jsx';
import {
  AppointmentSlotPicker,
  Calendar,
  DatePicker,
  DateRangePicker,
  TimePicker,
} from '../../components/scheduling/Scheduling.jsx';
import { normalizePhilippineMobile } from '../../utils/phone.js';
import { copy, sectionNames } from './showcase-copy.js';

const sampleDate = '2026-11-26';
const restrictions = {
  min: '2026-01-01',
  max: '2027-12-31',
  disabledDates: ['2026-11-27'],
  availableDates: ['2026-11-28'],
};
const timeOptions = [
  { value: '09:00' },
  { value: '09:30', disabled: true },
  { value: '10:00' },
];
const slots = [
  { id: 'a', time: '09:00' },
  { id: 'b', time: '09:30', state: 'full' },
  { id: 'c', time: '10:00', state: 'unavailable' },
  { id: 'd', time: '10:30', state: 'disabled' },
];
const sampleRows = Array.from({ length: 14 }, (_, index) => ({
  id: `DEMO-${String(index + 1).padStart(2, '0')}`,
  status: index % 2 ? 'inactive' : 'active',
}));

function DemoSection({ id, names, children }) {
  return (
    <SectionCard id={id} className="scroll-mt-4" title={names[id]}>
      {children}
    </SectionCard>
  );
}
function ButtonExamples({ c, notify }) {
  const [busy, setBusy] = useState(false);
  const timeout = useRef(null);
  useEffect(() => () => clearTimeout(timeout.current), []);
  return (
    <Stack>
      <Inline>
        {[
          'primary',
          'secondary',
          'outline',
          'ghost',
          'destructive',
          'link',
        ].map((variant) => (
          <Button key={variant} variant={variant} onClick={notify}>
            {c(variant)}
          </Button>
        ))}
      </Inline>
      <Inline>
        <Button size="small" onClick={notify}>
          {c('small')}
        </Button>
        <Button size="large" onClick={notify}>
          {c('large')}
        </Button>
        <IconButton label={c('run')} onClick={notify}>
          <Plus size={20} aria-hidden="true" />
        </IconButton>
        <Button disabled>{c('run')}</Button>
      </Inline>
      <Button
        variant="primary"
        fullWidth
        loading={busy}
        onClick={() => {
          setBusy(true);
          timeout.current = setTimeout(() => {
            setBusy(false);
            notify();
          }, 650);
        }}
      >
        {c('run')}
      </Button>
    </Stack>
  );
}
function TextExamples({ c, notify }) {
  const [name, setName] = useState('');
  const [checked, setChecked] = useState(false);
  const [query, setQuery] = useState('');
  const invalid = name.trim().length < 2;
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setChecked(true);
        if (!invalid) notify();
      }}
    >
      <FormSection title={c('synthetic')}>
        <ResponsiveGrid>
          <TextInput
            name="example-name"
            label={c('demoName')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => {
              if (name) setChecked(true);
            }}
            required
            helper={c('nameHelp')}
            error={checked && invalid ? c('nameError') : undefined}
          />
          <TextInput
            label={c('demoEmail')}
            type="email"
            autoComplete="off"
            placeholder="demo@example.invalid"
          />
          <TextInput
            label={c('numeric')}
            type="number"
            min={0}
            defaultValue={2}
          />
          <TextInput label={c('readonly')} value="DEMO-01" readOnly />
          <SearchInput
            label={c('searchField')}
            value={query}
            onChange={setQuery}
          />
          <Textarea label={c('notes')} />
        </ResponsiveGrid>
        <FormActions>
          <Button type="submit" variant="primary">
            {c('validate')}
          </Button>
        </FormActions>
      </FormSection>
    </form>
  );
}
function PasswordExample({ c }) {
  const [password, setPassword] = useState('');
  return (
    <Stack>
      <PasswordInput
        label={c('password')}
        helper={c('passwordHint')}
        autoComplete="new-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <PasswordRequirements
        requirements={[
          {
            id: 'demo-length',
            label: c('demoRule'),
            met: password.length >= 4,
          },
        ]}
      />
    </Stack>
  );
}
function PhoneExample({ c }) {
  const [phone, setPhone] = useState('');
  const [checked, setChecked] = useState(false);
  const normalized = normalizePhilippineMobile(phone);
  return (
    <Stack>
      <PhilippinePhoneInput
        label={c('phone')}
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        error={checked && !normalized ? c('phoneError') : undefined}
      />
      <Inline>
        <Button onClick={() => setChecked(true)}>{c('normalize')}</Button>
        {checked && normalized && (
          <output className="font-semibold tabular-nums">{normalized}</output>
        )}
      </Inline>
    </Stack>
  );
}
function SelectionExamples({ c }) {
  const [selected, setSelected] = useState('');
  const [searchable, setSearchable] = useState('');
  const [checked, setChecked] = useState([]);
  const [radio, setRadio] = useState('a');
  const options = [
    { value: 'a', label: c('optionA') },
    { value: 'b', label: c('optionB') },
    { value: 'c', label: c('optionC'), disabled: true },
  ];
  return (
    <ResponsiveGrid>
      <Stack>
        <Select
          label={c('select')}
          required
          options={options}
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
        />
        <SearchableSelect
          label={c('searchable')}
          options={options}
          value={searchable}
          onChange={(event) => setSearchable(event.target.value)}
        />
        <Checkbox label={c('checkbox')} />
        <Switch label={c('switch')} />
      </Stack>
      <Stack>
        <CheckboxGroup
          label={c('group')}
          options={options}
          value={checked}
          onChange={setChecked}
        />
        <RadioGroup
          label={c('radio')}
          options={options}
          value={radio}
          onChange={setRadio}
        />
      </Stack>
    </ResponsiveGrid>
  );
}
function DateExamples({ c }) {
  const [date, setDate] = useState(sampleDate);
  const [range, setRange] = useState({ start: sampleDate, end: '' });
  const [time, setTime] = useState('');
  return (
    <ResponsiveGrid>
      <Stack>
        <DatePicker
          {...restrictions}
          label={c('date')}
          value={date}
          onChange={setDate}
        />
        <DateRangePicker {...restrictions} value={range} onChange={setRange} />
        <TimePicker
          options={timeOptions}
          label={c('time')}
          value={time}
          onChange={(event) => setTime(event.target.value)}
        />
      </Stack>
      <Calendar {...restrictions} value={date} onChange={setDate} />
    </ResponsiveGrid>
  );
}
function TableExamples({ c, names, section, setReference }) {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(false);
  const [state, setState] = useState('normal');
  const [sort, setSort] = useState({ column: 'id', direction: 'ascending' });
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [selection, setSelection] = useState([]);
  const entries = sampleRows.map((row) => ({ ...row, name: c('row', row) }));
  const matches = entries.filter(
    (row) =>
      (!active || row.status === 'active') &&
      `${row.id} ${row.name}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const collator = new Intl.Collator(
    i18n.resolvedLanguage === 'fil' ? 'fil-PH' : 'en-PH',
  );
  const rows = matches.toSorted(
    (a, b) =>
      collator.compare(a[sort.column], b[sort.column]) *
      (sort.direction === 'ascending' ? 1 : -1),
  );
  function reset() {
    setQuery('');
    setActive(false);
    setPage(1);
  }
  return (
    <>
      {section(
        'table',
        <DataTable
          caption={names.table}
          rows={
            state === 'normal' ? rows.slice((page - 1) * size, page * size) : []
          }
          columns={[
            { id: 'id', header: c('record'), sortable: true },
            { id: 'name', header: c('recordName'), sortable: true },
            {
              id: 'status',
              header: names.statuses,
              cell: (row) => <StatusBadge status={row.status} />,
            },
          ]}
          getRowId={(row) => row.id}
          sort={sort}
          onSort={(next) => {
            setSort(next);
            setPage(1);
          }}
          emptyKind={
            state === 'normal' && (query || active) ? 'noMatches' : 'empty'
          }
          loading={state === 'loading'}
          error={state === 'error'}
          selectedIds={selection}
          onSelectionChange={setSelection}
          rowActions={(row) => (
            <TableRowActions
              label={c('rowAction', row)}
              items={[
                {
                  id: 'reference',
                  label: c('openRow'),
                  onSelect: () => setReference(row.id),
                },
              ]}
            />
          )}
        />,
      )}
      {section(
        'filters',
        <Stack>
          <TableToolbar>
            <TableSearch
              value={query}
              onChange={(value) => {
                setQuery(value);
                setPage(1);
              }}
            />
            <TableFilter onReset={reset}>
              <Checkbox
                label={c('activeOnly')}
                checked={active}
                onChange={(event) => {
                  setActive(event.target.checked);
                  setPage(1);
                }}
              />
            </TableFilter>
            <Select
              label={c('tableState')}
              value={state}
              onChange={(event) => setState(event.target.value)}
              options={[
                { value: 'normal', label: c('normal') },
                { value: 'empty', label: c('empty') },
                { value: 'loading', label: t('ui.loading') },
                { value: 'error', label: c('error') },
              ]}
            />
          </TableToolbar>
          {(active || query) && (
            <Inline>
              {active && (
                <ActiveFilterChip
                  label={c('activeOnly')}
                  onRemove={() => {
                    setActive(false);
                    setPage(1);
                  }}
                />
              )}
              <ClearFiltersButton onClick={reset} />
            </Inline>
          )}
        </Stack>,
      )}
      {section(
        'pagination',
        <TablePagination
          page={page}
          pageSize={size}
          total={state === 'normal' ? rows.length : 0}
          onPageChange={setPage}
          onPageSizeChange={(value) => {
            setSize(value);
            setPage(1);
          }}
        />,
      )}
    </>
  );
}

export default function ComponentShowcase() {
  const { t, i18n } = useTranslation();
  const index = i18n.resolvedLanguage === 'fil' ? 1 : 0;
  const c = (key, values = {}) =>
    copy[key][index].replace(/\{\{(\w+)\}\}/g, (_, name) =>
      String(values[name] ?? ''),
    );
  const names = Object.fromEntries(
    Object.entries(sectionNames).map(([id, labels]) => [id, labels[index]]),
  );
  const { toasts, addToast, dismissToast } = useToasts();
  const [slot, setSlot] = useState('');
  const [progress, setProgress] = useState(0);
  const [alertVisible, setAlertVisible] = useState(true);
  const section = (id, children) => (
    <DemoSection id={id} names={names}>
      {children}
    </DemoSection>
  );
  const notify = () =>
    addToast({ variant: 'success', title: c('exampleSaved') });

  return (
    <div className="grid min-w-0 grid-cols-1 gap-5">
      <PageHeader
        title={c('title')}
        description={c('intro')}
        actions={
          <Link className="preview-link" to="/dev/brand">
            {c('brand')}
          </Link>
        }
      />
      <nav aria-label={c('sections')} className="panel">
        <h2 className="mb-3 text-card font-bold">{c('sections')}</h2>
        <ul className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(names).map(([id, label]) => (
            <li key={id}>
              <a className="preview-link" href={`#${id}`}>
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {section('buttons', <ButtonExamples {...{ c, notify }} />)}
      {section('text', <TextExamples {...{ c, notify }} />)}
      {section('password', <PasswordExample c={c} />)}
      {section('phone', <PhoneExample c={c} />)}
      {section('selection', <SelectionExamples c={c} />)}
      {section('dates', <DateExamples c={c} />)}
      {section(
        'slots',
        <Stack>
          <p className="text-muted">{c('slotHint')}</p>
          <AppointmentSlotPicker
            slots={slots}
            value={slot}
            onChange={setSlot}
          />
        </Stack>,
      )}
      {section(
        'cards',
        <ResponsiveGrid>
          <StatCard
            label={c('stat')}
            value={14}
            icon={<CalendarDays size={20} aria-hidden="true" />}
            description={c('synthetic')}
          />
          <Surface variant="raised">{c('synthetic')}</Surface>
          <Surface variant="flat">{c('synthetic')}</Surface>
        </ResponsiveGrid>,
      )}
      {section(
        'statuses',
        <Inline>
          {Object.keys(t('ui.status', { returnObjects: true })).map(
            (status) => (
              <StatusBadge key={status} status={status} />
            ),
          )}
        </Inline>,
      )}
      {section(
        'avatars',
        <Inline>
          <Avatar size="small" />
          <Avatar name={c('patient')} initials="DE" size="large" />
          <IdentitySummary name={c('patient')} description="DEMO-01" />
        </Inline>,
      )}
      <TableExamples
        {...{ c, names, section }}
        setReference={(id) => addToast({ title: id })}
      />
      {section(
        'alerts',
        <ResponsiveGrid>
          {alertVisible ? (
            <Alert
              title={c('info')}
              description={c('alertBody')}
              onDismiss={() => setAlertVisible(false)}
            />
          ) : (
            <Button onClick={() => setAlertVisible(true)}>{c('info')}</Button>
          )}
          <Alert
            variant="success"
            title={c('success')}
            description={c('alertBody')}
          />
          <Alert
            variant="warning"
            title={c('warning')}
            description={c('alertBody')}
          />
          <Alert
            variant="error"
            title={c('error')}
            description={c('alertBody')}
          />
        </ResponsiveGrid>,
      )}
      {section('toasts', <Button onClick={notify}>{c('toast')}</Button>)}
      {section(
        'dialogs',
        <Inline>
          <Dialog
            trigger={<Button>{c('dialog')}</Button>}
            title={c('dialogTitle')}
            description={c('dialogBody')}
          />
          <ConfirmationDialog
            trigger={<Button>{c('confirm')}</Button>}
            title={c('confirm')}
            description={c('alertBody')}
            onConfirm={notify}
          />
          <AlertDialog
            trigger={
              <Button variant="destructive">{c('destructiveConfirm')}</Button>
            }
            title={c('remove')}
            description={c('removeBody')}
            confirmLabel={c('remove')}
            onConfirm={() =>
              addToast({ variant: 'information', title: c('removed') })
            }
          />
        </Inline>,
      )}
      {section(
        'drawers',
        <Drawer
          trigger={<Button>{c('drawer')}</Button>}
          title={c('drawerTitle')}
          description={c('dialogBody')}
        />,
      )}
      {section(
        'popovers',
        <Inline>
          <Tooltip
            trigger={
              <Button leadingIcon={<Info size={16} aria-hidden="true" />}>
                {c('tooltip')}
              </Button>
            }
          >
            {c('tooltipBody')}
          </Tooltip>
          <Popover
            trigger={<Button>{c('popover')}</Button>}
            label={c('popover')}
          >
            <p className="p-2 text-small">{c('popoverBody')}</p>
          </Popover>
        </Inline>,
      )}
      {section(
        'loading',
        <ResponsiveGrid>
          <Stack>
            <LoadingIndicator />
            <SkeletonCard />
            <SkeletonTable rows={2} />
          </Stack>
          <Stack>
            <ProgressBar label={c('progress')} value={progress} max={4} />
            <Button
              disabled={progress === 4}
              onClick={() => setProgress((value) => value + 1)}
            >
              {c('demoProgress')}
            </Button>
          </Stack>
        </ResponsiveGrid>,
      )}
      {section(
        'feedback',
        <ResponsiveGrid>
          <EmptyState />
          <ErrorState />
          <OfflineState />
          <ServiceUnavailableState />
          <ServiceUnavailableState database />
          <AccessDeniedState />
          <NotFoundState />
        </ResponsiveGrid>,
      )}
      {section(
        'navigation',
        <Stack>
          <Breadcrumbs
            items={[
              { id: 'home', to: '/', label: c('home') },
              { id: 'current', label: c('title') },
            ]}
          />
          <Tabs
            defaultValue="a"
            label={c('tabs')}
            items={[
              { value: 'a', label: c('optionA'), content: c('optionA') },
              { value: 'b', label: c('optionB'), content: c('optionB') },
            ]}
          />
          <Inline>
            <NavigationItem to="/dev/brand">{c('brand')}</NavigationItem>
          </Inline>
        </Stack>,
      )}
      {section(
        'healthcare',
        <ResponsiveGrid>
          <AppointmentCard
            reference="DEMO-01"
            service={c('service')}
            doctor={c('doctor')}
            date={sampleDate}
            time="09:00"
            status="pending"
          />
          <DoctorCard
            name={c('doctor')}
            designation={c('designation')}
            availability={<Badge variant="success">{t('ui.available')}</Badge>}
          />
          <ServiceCard
            name={c('service')}
            description={c('synthetic')}
            icon={<HeartHandshake size={20} aria-hidden="true" />}
          />
          <PatientSummaryCard
            name={c('patient')}
            reference="DEMO-01"
            appointmentSummary={c('service')}
          />
          <ScheduleCard
            date={sampleDate}
            start="09:00"
            end="09:30"
            capacity={c('capacity')}
            status="active"
          />
          <NotificationItem
            title={c('synthetic')}
            description={c('alertBody')}
            timestamp="2026-11-26T01:00:00Z"
            read={false}
          />
        </ResponsiveGrid>,
      )}
      {section(
        'layout',
        <Stack>
          <ResponsiveGrid>
            {['optionA', 'optionB', 'optionC'].map((key) => (
              <Card key={key}>{c(key)}</Card>
            ))}
          </ResponsiveGrid>
          <Divider />
        </Stack>,
      )}
      {section(
        'accessibility',
        <p className="text-muted">{c('screenReader')}</p>,
      )}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
