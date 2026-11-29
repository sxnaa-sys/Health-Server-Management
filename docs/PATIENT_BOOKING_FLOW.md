# Patient booking flow

Select an authorized patient, select a synthetic visit type, optionally select a preferred doctor, choose a Manila date and time, then review and explicitly submit. The confirmation displays the synthetic reference and pending review. Review links edit prior steps and a profile change clears incompatible inputs after confirmation. Drafts stay in memory.

The preferred doctor and time are preferences. The adapter checks permitted visit types, doctors, the current Manila date, eligible time slots and patient access again on submission. One request token prevents repeat submission in the same wizard instance. Approval and assignment remain pending.

The sample dates and visit types have no operational meaning. Phase 6 needs verified scheduling policies, authoritative availability, idempotency and reservation concurrency controls.
