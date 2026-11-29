# Doctor workflow

| Transition              | Preview requirements                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Approved → In progress  | Assigned visit, separate clinical access, no existing encounter and explicit acknowledgment that the patient is present. |
| In progress → Completed | Assigned visit, authorized unfinalized encounter, a clinician-authored summary and explicit completion confirmation.     |
| Approved → No-show      | Assigned unstarted visit strictly past its scheduled start and explicit confirmation.                                    |

My Appointments exposes date, status and search filters, and appointment details present administrative context and permission-aware actions. The service rechecks transitions and rejects invalid direct calls. A no-show creates a preview event only. There is no grace period policy, penalty, notification delivery or future booking restriction in this preview.

Admin and doctor previews use the same shared appointment status values with separate in-memory datasets. Within the doctor preview, one workspace service drives appointments, schedule, dashboard, consultations and reminders. Changes do not propagate across roles. Production workflow rules, concurrency checks and transactional appointment changes belong to Phase 6 and require RHU approval.
