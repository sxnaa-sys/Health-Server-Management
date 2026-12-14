# Controlled report exports

All actions start under `/api/auth/admin/reporting`. The client explicitly selects a format from a confirmation dialog. The server recomputes the selected report in a fresh coherent snapshot using the same release definitions as the dashboard.

| POST path     | Content type               | Output                                                                                                                                |
| ------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `/export/csv` | `text/csv; charset=utf-8`  | UTF-8 comma-delimited rows with CRLF                                                                                                  |
| `/export/pdf` | `application/pdf`          | Manito Health A4 document rendered in offline Chromium with locally packaged fonts and logo                                           |
| `/print`      | `text/html; charset=utf-8` | Branded A4 preparation document. The dashboard previews it in a script-disabled sandboxed frame and requires a separate Print action. |

The body is a strict object containing an approved `report` identifier and `locale` (`en` or `fil`). A dated report can also accept `startDate` and `endDate` as a pair and a supported `granularity`. The date-less reports accept only report and locale. Query parameters and duplicate body fields are rejected. Use the existing authenticated same-origin CSRF context. Response filenames use only the fixed report identifier and format extension.

CSV columns are `report_id`, `report_version`, `metric_id`, `metric_version`, `metric_label`, `period_start`, `period_end`, `timezone`, `unit`, `value`, `availability`, `numerator`, `denominator`, `generated_at`, and `note`. Text is quoted and embedded quotes doubled. Formula-like text is neutralized with a leading apostrophe, including after whitespace and control prefixes. Released numeric fields remain machine-readable. Non-released numeric cells are blank. Text labels are localized while identifiers, dates and states stay stable.

Print and PDF contain report title, period, Asia/Manila timezone, generation time, version and privacy-safe tables. They embed the approved logo and local Plus Jakarta Sans. PDF uses numbered pages and repeated table headings. Browser and OS capabilities determine physical printing. A successful request records preparation only. Tables provide printable alternatives to charts.

Delivery is synchronous. The existing five-second reporting budget covers report computation and generation. Each process permits up to three delivery requests per Administrator per minute, one in-flight request per Administrator and two overall. There are ceilings of 400 rows, 2 MiB, and 32 PDF pages. There are no persistent runtime export files, download links or scheduled export jobs. [Security](REPORT_EXPORT_SECURITY.md)

## Checkpoint renderer safeguards

The PDF renderer requires the Chromium OS sandbox and uses a dedicated offline context without JavaScript or service workers. It produces tagged A4 PDFs. The reporting deadline includes context setup and rendering. [Checkpoint](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Cancelled requests

A disconnected client aborts delivery preparation and causes the PDF renderer to close. The export route returns its slot to the existing quota. Audit records describe the server-side preparation and failure boundaries. [Targeted verification](PHASE_8_5_COMPLETION_CHECKPOINT.md)

## Phase 8.6 version and errors

Registration exports carry structured version 2 for the committed creation-evidence cohort. Final authorization and confirmed audit commitment gate every output. A sanitized REPORTING_COMMIT_UNCERTAIN response includes no attachment.
