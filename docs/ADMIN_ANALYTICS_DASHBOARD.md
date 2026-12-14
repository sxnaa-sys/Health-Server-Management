# Administrator analytics dashboard

The existing Reports & Analytics navigation opens `/admin/reports` inside the protected Administrator shell. The section loads on demand and uses the existing MFA-backed session and reporting discovery request. The ordinary application and a password-only local Administrator receive an unavailable state. Analytics is an isolated synthetic feature.

| Section             | Report presentation                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview            | Five separate current counts for Patient and Doctor profiles, eligible Doctor profiles, total services, and active services                                                                  |
| Patients            | Patient profile creation by closed Manila month and privacy states for age, recorded sex, municipality, barangay, dependency provenance, and demographic evidence                            |
| Appointments        | Current status and scheduled placement, logical requests, committed lifecycle events, rescheduling events versus distinct appointments, compatible outcome rates, and evidence status        |
| Healthcare services | Demand, completed utilization, and outcomes using existing historical service attribution                                                                                                    |
| Doctors             | Aggregate workload, scheduled and effective capacity, reservations, remaining time, and elapsed consultation evidence. Contributor-level figures and rankings stay outside the presentation. |

Tabs and report selectors reuse localized navigation and the existing semantic palette, font, cards, alerts, buttons and dialogs. Date ranges use Asia/Manila, regardless of the browser's timezone. Dated reports offer recent 30 calendar days, current month, previous complete month and custom periods where supported. The registration report requires one complete past month and monthly grouping. The server remains authoritative over date validation and release. Current reports have no historical filters. Requests are transient and abort when their scope unmounts or changes. Export actions use the last applied report scope and language.

Rows use the discovered definitions and stable identifiers. Verified zero, empty, unavailable, suppressed, withheld, and not applicable have text labels. A released single interval can render as one bar and multiple fully authorized intervals can render as a trend. The period table supplies the same data. Sensitive categories have no authorized numeric comparison chart in this phase. Tables render within the bounded report scope and use semantic header associations. Sorting and pagination controls are outside the current report presentation.

[Reporting definitions](REPORTING_METRIC_DICTIONARY.md) · [Report exports](REPORT_EXPORTS.md) · [Manual acceptance](PHASE_8_5_MANUAL_ACCEPTANCE.md)

## Checkpoint presentation

Authorized time-series charts show Manila chronology, localized units and a matching accessible table. Hypothetical categorical capability was verified in test-only fixtures under the existing runtime withholding policy. [Fixture evidence](REPORTING_PRESENTATION_VERIFICATION.md)
