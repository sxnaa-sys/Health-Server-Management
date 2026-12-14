# Healthcare service reporting

The immutable service ObjectId and the existing appointment service snapshot establish historical attribution. Similar display names do not merge distinct identities. Current catalog names, categories, durations, state and publication are not joined into historical groups. Untrusted or missing historical identity evidence enters an internal unknown group. The stored snapshot does not preserve a historical category and the report does not supply one.

- **Demand** counts distinct logical appointments by original creation. Rescheduling adds no demand.
- **Completed utilization** counts distinct appointments with authoritative committed completion, using occurrence date. Neither confirmed or in-progress placements nor clinical finalization count toward this measure.
- **Service outcomes** attribute committed confirmations, rejections, cancellations, completions and no-shows using each event's occurrence date.

The guarded fixture counted demand of four and five for two services initially sharing a display name and one unknown historical relationship. Each known service had one completed utilization. The fixture renamed, archived and restored a service and verified its historical groups remained stable. These are operational appointment measures. The scope excludes revenue, clinical outcomes, service coverage and other population measures.

Public reports withhold counts and service membership. Fixed metadata exposes no service identifiers, labels, category presence or ranking. [Install and readiness evidence](REPORTING_DATABASE_READINESS.md) · [Privacy policy](REPORTING_PRIVACY_CONTROLS.md)
