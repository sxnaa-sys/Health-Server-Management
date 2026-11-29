import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Filter,
  MoreHorizontal,
  X,
} from 'lucide-react';
import { Button, IconButton } from '../Button.jsx';
import { Checkbox, Select } from '../forms/Selection.jsx';
import { SearchInput } from '../forms/Fields.jsx';
import { DropdownMenu, Popover } from '../overlays/Overlays.jsx';
import {
  EmptyState,
  ErrorState,
  LoadingIndicator,
  SkeletonTable,
} from '../feedback/Feedback.jsx';

export function DataTable({
  caption,
  columns,
  rows,
  getRowId,
  sort,
  onSort,
  loading,
  error,
  emptyKind,
  rowActions,
  selectedIds,
  onSelectionChange,
}) {
  const { t } = useTranslation();
  const selectRows = Boolean(onSelectionChange);
  return (
    <div className="mh-scroll" role="region" aria-label={caption} tabIndex={0}>
      <table className="mh-table" aria-busy={loading || undefined}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {selectRows && <th scope="col">{t('ui.selection')}</th>}
            {columns.map(({ id, header, sortable }) => {
              const direction =
                sort?.column === id ? sort.direction : undefined;
              const SortIcon =
                direction === 'ascending'
                  ? ArrowUp
                  : direction === 'descending'
                    ? ArrowDown
                    : ArrowUpDown;
              return (
                <th key={id} scope="col" aria-sort={direction}>
                  {sortable && onSort ? (
                    <Button
                      variant="ghost"
                      trailingIcon={<SortIcon size={16} aria-hidden="true" />}
                      onClick={() =>
                        onSort({
                          column: id,
                          direction:
                            direction === 'ascending'
                              ? 'descending'
                              : 'ascending',
                        })
                      }
                    >
                      {header}
                    </Button>
                  ) : (
                    header
                  )}
                </th>
              );
            })}
            {rowActions && <th scope="col">{t('ui.actions')}</th>}
          </tr>
        </thead>
        <tbody>
          {loading || error || !rows.length ? (
            <tr>
              <td
                colSpan={
                  columns.length +
                  Number(selectRows) +
                  Number(Boolean(rowActions))
                }
              >
                {loading ? (
                  <>
                    <LoadingIndicator />
                    <SkeletonTable />
                  </>
                ) : error ? (
                  <ErrorState
                    description={typeof error === 'string' ? error : undefined}
                  />
                ) : (
                  <EmptyState kind={emptyKind} />
                )}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const id = getRowId(row);
              const checked = selectedIds?.includes(id) ?? false;
              return (
                <tr key={id}>
                  {selectRows && (
                    <td>
                      <Checkbox
                        label={
                          <span className="sr-only">
                            {t('ui.selectRow', { id })}
                          </span>
                        }
                        checked={checked}
                        onChange={() =>
                          onSelectionChange(
                            checked
                              ? selectedIds.filter((item) => item !== id)
                              : [...(selectedIds ?? []), id],
                          )
                        }
                      />
                    </td>
                  )}
                  {columns.map(({ id: column, cell }) => (
                    <td key={column}>{cell ? cell(row) : row[column]}</td>
                  ))}
                  {rowActions && <td>{rowActions(row)}</td>}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizes = [10, 25, 50],
  edges = true,
}) {
  const { t } = useTranslation();
  const last = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(last, Math.max(1, page));
  return (
    <nav aria-label={t('ui.pagination')} className="mh-pagination">
      <p className="text-small text-muted" aria-live="polite">
        {t(total ? 'ui.recordRange' : 'ui.noRecords', {
          first: (current - 1) * pageSize + 1,
          last: Math.min(current * pageSize, total),
          total,
        })}
      </p>
      <div className="mh-inline">
        {edges && (
          <Button disabled={current <= 1} onClick={() => onPageChange(1)}>
            {t('ui.first')}
          </Button>
        )}
        <Button
          disabled={current <= 1}
          onClick={() => onPageChange(current - 1)}
        >
          {t('ui.previous')}
        </Button>
        <span className="text-small" aria-current="page">
          {t('ui.pageOf', {
            page: total ? current : 0,
            total: total ? last : 0,
          })}
        </span>
        <Button
          disabled={current >= last}
          onClick={() => onPageChange(current + 1)}
        >
          {t('ui.next')}
        </Button>
        {edges && (
          <Button disabled={current >= last} onClick={() => onPageChange(last)}>
            {t('ui.last')}
          </Button>
        )}
      </div>
      {onPageSizeChange && (
        <Select
          label={t('ui.pageSize')}
          value={String(pageSize)}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
          options={pageSizes.map((size) => ({
            value: String(size),
            label: String(size),
          }))}
        />
      )}
    </nav>
  );
}
export function TablePagination(props) {
  return <Pagination {...props} />;
}
export function TableToolbar({ children }) {
  return <div className="mh-toolbar">{children}</div>;
}
export function TableSearch(props) {
  return <SearchInput {...props} />;
}
export function FilterButton({ children, ...props }) {
  const { t } = useTranslation();
  return (
    <Button {...props} leadingIcon={<Filter size={16} aria-hidden="true" />}>
      {children ?? t('ui.filters')}
    </Button>
  );
}
export function FilterPanel({ children, onReset, label }) {
  const { t } = useTranslation();
  return (
    <Popover
      label={label ?? t('ui.filters')}
      trigger={
        <FilterButton
          trailingIcon={<ChevronDown size={16} aria-hidden="true" />}
        />
      }
    >
      <div className="mh-stack">
        {children}
        {onReset && <ClearFiltersButton onClick={onReset} />}
      </div>
    </Popover>
  );
}
export function TableFilter(props) {
  return <FilterPanel {...props} />;
}
export function ClearFiltersButton(props) {
  const { t } = useTranslation();
  return (
    <Button {...props} variant="ghost">
      {t('ui.clearFilters')}
    </Button>
  );
}
export function ActiveFilterChip({ label, onRemove }) {
  const { t } = useTranslation();
  return (
    <Button
      variant="secondary"
      onClick={onRemove}
      aria-label={t('ui.removeFilter', { label })}
      trailingIcon={<X size={16} aria-hidden="true" />}
    >
      {label}
    </Button>
  );
}
export function TableRowActions({ label, items }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu
      items={items}
      trigger={
        <IconButton label={label ?? t('ui.actions')} variant="ghost">
          <MoreHorizontal size={20} aria-hidden="true" />
        </IconButton>
      }
    />
  );
}
