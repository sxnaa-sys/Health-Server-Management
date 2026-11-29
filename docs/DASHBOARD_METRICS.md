# Dashboard metrics

Default reporting scope is This Month. Today, Monday-based week, month, and custom ranges are inclusive Manila calendar dates. Custom input rejects invalid or reversed dates. Fixture generation is deterministic for an explicit reference date and otherwise centers on the current Manila date.

| Statistic              | Definition                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Registered patients    | Distinct synthetic patient profiles registered on or before the selected end date.                                                   |
| Today's appointments   | Appointments approved as of the current Manila date and scheduled for that date. The reporting filter does not change this snapshot. |
| Pending requests       | Requests awaiting decision at the selected period end, including those scheduled outside the period.                                 |
| Active doctors         | Profiles active at period end. Availability is a separate concept.                                                                   |
| Completed appointments | Appointments with a completion event in the selected period.                                                                         |
| SMS reminders sent     | Simulated sent or delivered reminders updated in the period. Queued and failed reminders are excluded.                               |

Both charts use appointments whose scheduled date at period end falls within the selected period, with the status at period end. The bar chart counts approved and completed as mutually exclusive and uses six-hour blocks, days, or multiday groups depending on period length. Its data table discloses the exact counts. The donut metric includes every status and shows counts and percentages. Empty data does not draw a donut or bar series.

Recent requests come from the same scheduled-date subset and sort by submission time. Review history preserves earlier date/status snapshots. A proposal changes the requested slot while retaining the pending review status. Appointment completion totals use completion events and can differ from the scheduled-date chart. These reporting definitions require RHU review.

## Phase 2.6 Doctor preview

The Doctor preview adds four measures derived from assigned visits and authorized consultations. It uses Manila calendar dates and completion event timestamps. See the definitions in [Doctor dashboard](DOCTOR_DASHBOARD.md).
