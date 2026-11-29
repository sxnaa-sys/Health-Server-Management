# Residential address data

The selector cascades from a province or independent area to a municipality or city and then to a barangay. Changing an upstream choice clears its dependents. Stable IDs are separate from labels. The independent-area branch supports Philippine localities without an ordinary province grouping.

The Philippine Statistics Authority lists the official 3Q 2026 PSGC publication as of 30 September 2026. The workbook download returned HTTP 403 in this workspace. Phase 2.4 therefore uses the clearly labeled, synthetic development fixture in `demo-service.js`. Its names and `fixture-*` IDs are sample data. The fixture is not the official PSGC dataset and is absent from production. [PSA PSGC release](https://psa.gov.ph/classification/psgc)

Before rollout, import and verify an official versioned PSGC snapshot, retain source and version metadata, and preserve coverage beyond Manito. Avoid live third-party requests during registration. Confirm residence eligibility separately with the RHU.
