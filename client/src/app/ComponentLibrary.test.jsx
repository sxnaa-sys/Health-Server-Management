import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.jsx';
import { createAppI18n, languageKey } from './i18n.js';
import { Button, IconButton } from '../components/Button.jsx';
import {
  PasswordInput,
  SearchInput,
  TextInput,
} from '../components/forms/Fields.jsx';
import { RadioGroup, Select } from '../components/forms/Selection.jsx';
import {
  Calendar,
  DateRangePicker,
  AppointmentSlotPicker,
} from '../components/scheduling/Scheduling.jsx';
import { StatusBadge } from '../components/data-display/Identity.jsx';
import {
  DataTable,
  Pagination,
  TableRowActions,
} from '../components/data-display/Table.jsx';
import {
  Alert,
  ToastViewport,
  useToasts,
} from '../components/feedback/Feedback.jsx';
import {
  AlertDialog,
  Dialog,
  Tooltip,
} from '../components/overlays/Overlays.jsx';
import { normalizePhilippineMobile } from '../utils/phone.js';
import {
  formatCalendarDate,
  formatCalendarRange,
  formatOperationalDate,
  formatOperationalTime,
  operationalCalendarDate,
  parseCalendarDate,
} from '../utils/date-time.js';

function setup(child, language = 'en') {
  localStorage.setItem(languageKey, language);
  return render(
    <I18nextProvider i18n={createAppI18n()}>{child}</I18nextProvider>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllEnvs());

describe('buttons and forms', () => {
  it('retains button names and blocks disabled and loading clicks', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    setup(
      <>
        <Button onClick={onClick} variant="primary">
          Save
        </Button>
        <Button onClick={onClick} disabled>
          Disabled
        </Button>
        <Button onClick={onClick} loading>
          Loading record
        </Button>
        <IconButton label="Inspect">+</IconButton>
      </>,
    );
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveAttribute('type', 'button');
    expect(save).toHaveAttribute('data-variant', 'primary');
    await user.click(save);
    await user.click(screen.getByRole('button', { name: 'Disabled' }));
    const loading = screen.getByRole('button', { name: 'Loading record' });
    expect(loading).toBeDisabled();
    expect(loading).toHaveAttribute('aria-busy', 'true');
    await user.click(loading);
    expect(screen.getByRole('button', { name: 'Inspect' })).toBeVisible();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('associates labels, helper and error text, and retains native edits', async () => {
    setup(
      <TextInput
        label="Name"
        required
        helper="Example only"
        error="Check the name"
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Name' });
    expect(input).toBeRequired();
    expect(input).toHaveAccessibleDescription('Example only Check the name');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(input, 'Example');
    expect(input).toHaveValue('Example');
    expect(screen.getByRole('alert')).toHaveTextContent('Check the name');
  });

  it('toggles password visibility without losing the value', async () => {
    setup(
      <PasswordInput
        label="Example password"
        defaultValue="mock-secret"
        autoComplete="new-password"
      />,
    );
    const input = screen.getByLabelText('Example password');
    await userEvent.click(
      screen.getByRole('button', { name: 'Show password' }),
    );
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveValue('mock-secret');
    await userEvent.click(
      screen.getByRole('button', { name: 'Hide password' }),
    );
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('autocomplete', 'new-password');
  });

  it('clears a controlled search and returns focus to the input', async () => {
    function Example() {
      const [value, setValue] = useState('demo');
      return <SearchInput value={value} onChange={setValue} />;
    }
    setup(<Example />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it.each(['09171234567', '9171234567', '+63 917-123-4567'])(
    'normalizes %s to E.164',
    (sample) => {
      expect(normalizePhilippineMobile(sample)).toBe('+639171234567');
    },
  );
  it.each(['0917', '091712345678', '0917letters', '+6309171234567'])(
    'rejects %s',
    (sample) => {
      expect(normalizePhilippineMobile(sample)).toBeNull();
    },
  );

  it('labels native options and supports keyboard movement within radios', async () => {
    const options = [
      { value: 'a', label: 'One' },
      { value: 'b', label: 'Two' },
      { value: 'c', label: 'Three', disabled: true },
    ];
    function Example() {
      const [value, setValue] = useState('a');
      return (
        <>
          <Select label="Pick a record" options={options} />
          <RadioGroup
            label="Pick one"
            options={options}
            value={value}
            onChange={setValue}
          />
        </>
      );
    }
    setup(<Example />);
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Pick a record' }),
      'b',
    );
    expect(screen.getByRole('combobox', { name: 'Pick a record' })).toHaveValue(
      'b',
    );
    expect(screen.getByRole('option', { name: 'Three' })).toBeDisabled();
    screen.getByRole('radio', { name: 'One' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Two' })).toBeChecked();
  });
});

describe('scheduling primitives', () => {
  it('preserves calendar dates and handles the Manila midnight boundary', () => {
    const boundary = new Date('2026-11-25T16:00:00Z');
    expect(operationalCalendarDate(boundary)).toBe('2026-11-26');
    expect(formatOperationalDate(boundary, 'en')).toMatch(/26/);
    expect(formatOperationalTime(boundary, 'en')).toMatch(/12:00/);
    expect(formatCalendarDate('2026-11-25', 'en')).toMatch(/25/);
    expect(parseCalendarDate('2026-02-30')).toBeUndefined();
    expect(formatCalendarRange('2026-11-26', '2026-11-25', 'en')).toBe('');
  });

  it('picks dates and blocks disabled calendar dates', async () => {
    const change = vi.fn();
    setup(
      <Calendar
        value="2026-11-26"
        min="2026-11-01"
        max="2026-12-31"
        disabledDates={['2026-11-27']}
        onChange={change}
      />,
    );
    expect(screen.getByRole('group', { name: 'Calendar' })).toHaveAttribute(
      'lang',
      'en-PH',
    );
    const unavailable = screen.getByRole('button', {
      name: /November 27, 2026/,
    });
    expect(unavailable).toBeDisabled();
    await userEvent.click(unavailable);
    expect(change).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('button', { name: /November 28, 2026/ }),
    );
    expect(change).toHaveBeenCalledWith('2026-11-28');
  });

  it('reports a reversed range and clears both fields', async () => {
    const change = vi.fn();
    setup(
      <DateRangePicker
        value={{ start: '2026-11-26', end: '2026-11-25' }}
        onChange={change}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The end date must be on or after the start date.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Clear range' }));
    expect(change).toHaveBeenCalledWith({ start: '', end: '' });
  });

  it('selects offered slots and rejects fully booked or unavailable slots', async () => {
    const change = vi.fn();
    setup(
      <AppointmentSlotPicker
        slots={[
          { id: 'x', label: 'Morning' },
          { id: 'y', label: 'Late', state: 'full' },
          { id: 'z', label: 'Afternoon', state: 'unavailable' },
        ]}
        onChange={change}
      />,
    );
    const full = screen.getByRole('radio', { name: /Late Fully booked/ });
    expect(full).toBeDisabled();
    expect(
      screen.getByRole('radio', { name: /Afternoon Unavailable/ }),
    ).toBeDisabled();
    await userEvent.click(full);
    await userEvent.click(
      screen.getByRole('radio', { name: /Morning Available/ }),
    );
    expect(change).toHaveBeenCalledExactlyOnceWith('x');
  });
});

describe('tables and feedback', () => {
  const columns = [{ id: 'id', header: 'Record', sortable: true }];
  const props = { caption: 'Records', columns, getRowId: (row) => row.id };
  it('renders sorting and row actions with explicit controls', async () => {
    const onSort = vi.fn();
    const inspect = vi.fn();
    setup(
      <DataTable
        {...props}
        rows={[{ id: 'DEMO-1' }]}
        sort={{ column: 'id', direction: 'ascending' }}
        onSort={onSort}
        rowActions={() => (
          <TableRowActions
            label="Inspect DEMO-1"
            items={[{ id: 'open', label: 'Show example', onSelect: inspect }]}
          />
        )}
      />,
    );
    expect(
      screen.getByRole('columnheader', { name: 'Record' }),
    ).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByRole('cell', { name: 'DEMO-1' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Record' }));
    expect(onSort).toHaveBeenCalledWith({
      column: 'id',
      direction: 'descending',
    });
    const rowAction = screen.getByRole('button', { name: 'Inspect DEMO-1' });
    rowAction.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Show example' }),
    );
    expect(inspect).toHaveBeenCalledTimes(1);
  });

  it('renders separate loading, empty and error states', () => {
    setup(
      <>
        <DataTable {...props} rows={[]} />
        <DataTable {...props} rows={[]} loading />
        <DataTable {...props} rows={[]} error />
      </>,
    );
    expect(screen.getByText('No records yet')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(screen.getByText('Something went wrong')).toBeVisible();
  });

  it('sets controlled navigation and page size with clear range labels', async () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();
    setup(
      <Pagination
        page={1}
        pageSize={10}
        total={14}
        {...{ onPageChange, onPageSizeChange }}
      />,
    );
    expect(screen.getByText('Records 1–10 of 14')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Records per page' }),
      '25',
    );
    expect(onPageSizeChange).toHaveBeenCalledWith(25);
  });

  it('localizes appointment and SMS states', () => {
    setup(
      <>
        <StatusBadge status="approved" />
        <StatusBadge status="simulated" />
      </>,
      'fil',
    );
    expect(screen.getByText('Aprubado')).toBeVisible();
    expect(screen.getByText('Pagsubok lamang')).toBeVisible();
  });

  it('announces an alert, deduplicates notifications, and dismisses them', async () => {
    function Example() {
      const { toasts, addToast, dismissToast } = useToasts();
      return (
        <>
          <Alert variant="error" title="Example error" announce />
          <Button
            onClick={() => addToast({ title: 'Example notice', duration: 0 })}
          >
            Notify
          </Button>
          <ToastViewport toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }
    setup(<Example />);
    expect(screen.getByRole('alert')).toHaveTextContent('Example error');
    const trigger = screen.getByRole('button', { name: 'Notify' });
    await userEvent.click(trigger);
    await userEvent.click(trigger);
    expect(screen.getAllByText('Example notice')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Example notice')).not.toBeInTheDocument();
  });
});

describe('overlays and development routes', () => {
  it('opens a named dialog, traps focus and restores it after Escape', async () => {
    setup(
      <Dialog
        trigger={<Button>View details</Button>}
        title="Example details"
        description="Synthetic only."
      />,
    );
    const trigger = screen.getByRole('button', { name: 'View details' });
    await userEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Example details' });
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
    await userEvent.tab();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('focuses cancel first and requires explicit destructive confirmation', async () => {
    const confirm = vi.fn();
    setup(
      <AlertDialog
        trigger={<Button>Review action</Button>}
        title="Remove example"
        description="Removes a synthetic item."
        onConfirm={confirm}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Review action' });
    await userEvent.click(trigger);
    const dialog = screen.getByRole('alertdialog', { name: 'Remove example' });
    expect(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    ).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(confirm).not.toHaveBeenCalled();
    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it('shows tooltip text on keyboard focus', async () => {
    setup(
      <Tooltip trigger={<Button>More detail</Button>} delayDuration={0}>
        Extra information
      </Tooltip>,
    );
    await userEvent.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Extra information',
    );
  });

  it('shows the development showcase and switches its language', async () => {
    vi.stubEnv('DEV', true);
    render(
      <MemoryRouter initialEntries={['/dev/components']}>
        <App i18n={createAppI18n()} />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Component showcase',
        level: 1,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('navigation', { name: 'Showcase sections' }),
    ).toBeVisible();
    const language = screen.getByRole('combobox', {
      name: 'Interface language',
    });
    await userEvent.selectOptions(language, 'fil');
    expect(
      screen.getByRole('heading', {
        name: 'Mga halimbawa ng component',
        level: 1,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Suriin ang format ng numero' }),
    ).toBeVisible();
  });

  it('keeps the showcase unavailable when development routes are disabled', () => {
    vi.stubEnv('DEV', false);
    render(
      <MemoryRouter initialEntries={['/dev/components']}>
        <App i18n={createAppI18n()} />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole('heading', { name: 'Page not found' }),
    ).toBeVisible();
  });
});
