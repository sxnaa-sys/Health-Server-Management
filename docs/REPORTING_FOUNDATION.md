# Phase 8.1 reporting foundation

Two read-only reporting routes under `/api/auth/admin/reporting` expose an approved metric dictionary and bounded aggregate counts. The server loads them in a test process with explicit opt-in and verifies a dedicated loopback MongoDB replica set and synthetic database namespace before reading reporting sources. They reuse Express, staff sessions and MFA, Mongoose models, and the existing audit log. MongoDB computes the aggregates on demand from primary operational records.

| Module                    | Responsibility                                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `routes.js`               | Administrator authorization, strict query validation, separate request quota, response envelope                               |
| `metrics.js`              | Internal metric registry and explicit Administrator-facing projection                                                         |
| `service.js`              | Database and index readiness, account revalidation, snapshot transaction, aggregation, data-quality handling and access audit |
| `calendar.js`             | Manila periods and deterministic day, Monday-week and month buckets                                                           |
| `statistics.js`           | Integer normalization, ratio calculations and suppression for approved fixed partitions                                       |
| `config.js`, `indexes.js` | Startup configuration validation and guarded isolated index installation and inspection                                       |

Current counts describe entities observed at the request snapshot. Dated metrics use source timestamps within a selected period. Scheduled placement is a separate dated view of the latest authoritative appointment placement, so rescheduling can change prior period results. The dictionary specifies availability and interpretation for each result. [Metric dictionary](REPORTING_METRIC_DICTIONARY.md)

Future phases can build on the versioned definitions, period utilities, response projections, audit events and readiness probes with separate approval. Dashboard navigation, visualization, exports, printing, custom report building, production reporting, scheduled generation, materialized snapshots and persistent report caching are outside Phase 8.1. Reporting introduces no warehouse, duplicated Patient dataset, application-connected index installer or additional role.

[Aggregation and API contracts](REPORTING_AGGREGATION.md) · [Data sources](REPORTING_DATA_SOURCES.md) · [Authorization](REPORTING_AUTHORIZATION.md) · [Database readiness](REPORTING_DATABASE_READINESS.md)

## Phase 8.5 presentation and delivery

The Administrator dashboard uses versioned discovery and the bounded aggregate routes. A shared allowlisted presenter applies authorized result availability to the browser and all three delivery routes. [Dashboard](ADMIN_ANALYTICS_DASHBOARD.md) · [Report exports](REPORT_EXPORTS.md)

## Phase 8.6 release evidence

All thirteen reporting routes use snapshot preparation and mandatory auditing with a final current session and Administrator check before response release. The existing activation switch remains disabled by default. [Integrated verification](REPORTING_SECURITY_INTEGRATION_TESTING.md)
