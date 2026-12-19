# Manito Health component library

Phase 2.2 adds reusable presentation primitives for the existing React and Tailwind application. The code is in `client/src/components`. The existing Manito Health brand, project routes, health probes, and role constants continue to serve the application. Start Vite and visit `http://127.0.0.1:5173/dev/components` to try 24 interactive examples. Both development previews are excluded from the production bundle.

## Component inventory

| Source under `client/src/components`    | Exports and contracts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button.jsx`                            | `Button`, `IconButton`. Variants primary, secondary, outline, ghost, destructive and link. Sizes small, medium, large and icon. Native button attributes, leading and trailing icon nodes, loading, disabled, full width, and mandatory accessible `label` for an IconButton.                                                                                                                                                                                                                                                                                                                               |
| `Card.jsx`                              | `Surface`, `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`, `SectionCard`. Surface supports flat, bordered and raised and an explicit element `as`. CardHeader and SectionCard accept action nodes. CardTitle supports changing its heading level with `as`.                                                                                                                                                                                                                                                                                                              |
| `forms/Fields.jsx`                      | `FormField`, `FormLabel`, `FormDescription`, `FormMessage`, `FormSection`, `FormActions`, `RequiredIndicator`, `TextInput`, `Textarea`, `PasswordInput`, `PasswordRequirements`, `PhilippinePhoneInput`, `SearchInput`. Text controls accept native props, label, description, helper, error and icon slots. SearchInput takes a controlled string and a string callback. PasswordRequirements takes entries with id, localized label and optional met flag.                                                                                                                                                |
| `forms/Selection.jsx`                   | `Select`, `SearchableSelect`, `Checkbox`, `CheckboxGroup`, `RadioGroup`, `Switch`. Option objects use stable string value, localized label and optional disabled flag. Select and Checkbox expose native change events. Groups take controlled scalar or array values and report values through onChange. SearchableSelect uses a separate search field and accessible native dropdown.                                                                                                                                                                                                                     |
| `scheduling/Scheduling.jsx`             | `Calendar`, `DatePicker`, `DateRangePicker`, `TimePicker`, `AppointmentSlotPicker`. Calendar and picker accept ISO calendar strings, onChange, min, max, disabledDates and availableDates. Picker accepts label, required, disabled, helper, error and clearable. Range takes {start, end}. Time options use HH:mm strings. Slot items use id, time or label, and state of available, full, unavailable or disabled. Selection is derived from value.                                                                                                                                                       |
| `data-display/Identity.jsx`             | `Badge`, `StatusBadge`, `Avatar`, `IdentitySummary`. Badge tones neutral, success, warning, error and information. StatusBadge maps provisional stable codes to localized copy and accepts a custom label or tone. Avatar accepts src, name, initials, decorative and small/medium/large size, with image fallback.                                                                                                                                                                                                                                                                                         |
| `data-display/Table.jsx`                | `DataTable`, `Pagination`, `TablePagination`, `TableToolbar`, `TableSearch`, `FilterButton`, `FilterPanel`, `TableFilter`, `ClearFiltersButton`, `ActiveFilterChip`, `TableRowActions`. DataTable accepts caption, columns, rows and getRowId, with optional sort/onSort, selectedIds/onSelectionChange, rowActions, loading, error and emptyKind. Columns accept id, header, sortable and a render function cell. Pagination accepts controlled page, pageSize, total and callbacks, optional pageSizes and edge controls.                                                                                 |
| `feedback/Feedback.jsx`                 | `Alert`, `ToastViewport`, `Spinner`, `LoadingIndicator`, `Skeleton`, `SkeletonCard`, `SkeletonTable`, `ProgressBar`, `FeedbackState`, `EmptyState`, `ErrorState`, `OfflineState`, `ServiceUnavailableState`, `AccessDeniedState`, `NotFoundState`. Alert accepts semantic variant, title, description, optional icon, action, onDismiss and announce. FeedbackState accepts localized copy, headings and optional actions. `useToasts` provides local create/dismiss controls and removes duplicates. Duration zero keeps a toast until dismissal.                                                          |
| `overlays/Overlays.jsx`                 | `Dialog`, `ConfirmationDialog`, `AlertDialog`, `Drawer`, `Popover`, `Tooltip`, `DropdownMenu`. Pass an accessible button trigger that accepts Radix event props and ref. Dialogs accept title, description and optional open/onOpenChange. Confirmation uses an explicit onConfirm. Menu items take id, label, disabled and onSelect. Popover accepts an accessible label and alignment.                                                                                                                                                                                                                    |
| `navigation/Navigation.jsx`             | `Breadcrumbs`, `Tabs`, `NavigationItem`. Breadcrumbs accept items with id, label and route; the last item indicates the current page. Tabs accept items with value, label, content and disabled, plus Radix controlled or default state. NavigationItem takes a route and current flag.                                                                                                                                                                                                                                                                                                                     |
| `healthcare/Healthcare.jsx`             | `AppointmentCard`, `DoctorCard`, `ServiceCard`, `PatientSummaryCard`, `ScheduleCard`, `NotificationItem`, `StatCard`. Appointment takes reference, service, doctor, date, time, status and actions. Doctor takes name, image, designation, availability and action. Service takes name, description, icon, availability and action. Patient accepts only name, reference, age and appointmentSummary. Schedule takes date, start, end, availability, capacity and status. Notification takes title, description, timestamp, read and action. Stat takes label, value, icon, description, trend and loading. |
| `layout/Layout.jsx`                     | `Container`, `Stack`, `Inline`, `ResponsiveGrid`, `PageSection`, `PageHeader`, `SectionHeader`, `Divider`. Layout primitives use the shared shell and wrap or reflow by default. Headers accept title, description and action content.                                                                                                                                                                                                                                                                                                                                                                      |
| Existing brand and application controls | `BrandLogo` and `LanguageSelector` retain their approved brand variants and accessibility behavior. `ErrorBoundary` remains the app-level failure boundary.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

The library exposes 91 function components including BrandLogo and LanguageSelector, plus the existing ErrorBoundary class. Lightweight aliases share implementations when they describe different composition roles. SearchableSelect and CheckboxGroup cover the current search-and-select and multiple-selection needs. Separate multi-select and avatar-group widgets are deferred until a screen requires them.

## Field and action rows

Use `.mh-field-toolbar` for a labeled search field with actions. Use `.mh-date-toolbar` with a labeled date input followed by `.mh-date-actions` for a date and its three navigation buttons. Order controls consistently in the DOM and visually. Both layouts align the input and button bottoms. Compact layouts respond to the available container width. Reserve `.mh-inline` for peers such as a group of buttons. Check with `node scripts/test-toolbar-layout.mjs`.

## Composite control styling

Give a control one visible boundary. The language label positions decorative icons over the native select, which owns the complete hit area. For wrapped text and date inputs, `.mh-input-wrap` owns the border and field focus indicator. A nested clear or visibility button gets an independent inset indicator when tabbed to. Standalone selects and calendar triggers keep their own border. Run `node scripts/test-composite-controls.mjs` after changing shared form defaults.

## Usage

Use a button for actions and a link for navigation. Provide a textual label for every meaningful control, including custom icons.

```jsx
<Button type="submit" variant="primary" loading={saving}>
  {t('account.save')}
</Button>

<TextInput
  label={t('account.displayName')}
  name="displayName"
  required
  autoComplete="name"
  value={name}
  onChange={(event) => setName(event.target.value)}
  error={submitted ? errors.displayName : undefined}
/>

<AppointmentSlotPicker
  slots={illustrativeSlots}
  value={slotId}
  onChange={setSlotId}
/>
```

The examples assume a caller-provided translation namespace and parent-controlled form state. Keep schemas and validation timing at the form boundary. `FormField` passes label and description associations to a render prop. DatePicker displays required information and supplied errors; submit-time validation and any serialized date field belong to its parent. Date-only values are calendar strings. Persist eventual appointment timestamps in UTC and present them in Asia/Manila. `utils/phone.js` normalizes supported Philippine mobile formats to E.164 or returns null. Syntax does not verify ownership, carrier, or whether a number is active.

For tables pass the visible rows and stable identifiers. Handle sorting, page slicing and fetching in the parent. Keep persistent form errors by their fields. Toasts are auxiliary feedback, expire by default, and have explicit dismiss controls. Supply persistent duration for an important action a user must have time to reach. Dialog and menu focus behavior comes from Radix. DayPicker owns calendar keyboard navigation. Provide adjacent instructions for information conveyed by a tooltip.

## Styling and scope

Use the existing semantic token palette, local Plus Jakarta Sans and Lucide icons. The shared stylesheet adds variant, focus, sizing, scrolling and responsive rules. Calendar-specific styling loads with its module. Keep table overflow local. Reusable text uses the `ui` i18next namespace, while callers supply localized item labels and copy. Preview data are synthetic and local. Authorization, appointment availability, clinical data, SMS delivery and production portal layouts belong to later phases.

## Dependencies

- `@radix-ui/react-dialog` 1.3.1 and `@radix-ui/react-alert-dialog` 1.2.1 provide modal focus, dismissal and safe confirmation.
- `@radix-ui/react-dropdown-menu` 2.2.1, `@radix-ui/react-popover` 1.3.1 and `@radix-ui/react-tooltip` 1.4.1 provide positioned floating controls and keyboard interaction.
- `@radix-ui/react-tabs` 1.2.1 provides keyboard tabs.
- `react-day-picker` 10.0.2 provides calendar navigation, modifiers and selection.

The production entry does not import those features solely for the benefit of the showcases.

## Public landing integration

The landing page composes BrandLogo, LanguageSelector, Button, IconButton, ServiceCard, Surface, Alert, Dialog, and Drawer. BrandLogo's `compactMark` uses the compact symbol with the live-text lockup. A controlled Dialog may omit its trigger and supply `onCloseAutoFocus` when its owner coordinates multiple entry points or hands off from the mobile drawer.

Phase 2.4 reuses the text, password, selection, legal dialog, and alert components. AuthLayout composes the same facility photo frame as the public page. The labeled OtpInput accepts six ASCII digits in a single native input for keyboard and paste support.

Phase 2.5 adds the shared portal shell, configurable grouped navigation, search, mobile drawer and account menu. Admin-specific components reuse existing tables, language selector, dialogs and feedback. See [portal architecture](PORTAL_ARCHITECTURE.md).

## Phase 2.6 Doctor preview

The doctor feature reuses PortalLayout, section cards, statuses, form fields, drawers and confirmation dialogs. The doctor timeline, schedule agenda, administrative and clinical projections remain feature-specific.

## Phase 2.7 Patient preview

Phase 2.7 reuses Calendar, DatePicker and AppointmentSlotPicker in booking and rescheduling. The patient feature adds a profile switcher, mobile tabs, progress indicator and appointment timeline.

## Phase 2.8 frontend audit

Single-column stacks and fields constrain their grid track to the available width. Account controls include their visible name and use a decorative person icon. The Doctor table provides a named horizontal scroll region. The shared appointment calendar exposes a language-specific group name and language attribute.
