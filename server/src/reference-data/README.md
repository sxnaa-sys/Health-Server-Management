# Philippine geographic reference data

`psgc-2026-10-12.json` is a compact, code-only hierarchy of Philippine regions, provinces, cities, municipalities and barangays. It contains no geometry or coordinates. PSGC identifiers remain ten-character strings, including leading zeros. The `specialAreas` and `submunicipalities` nodes preserve the BARMM Special Geographic Area and Manila's intermediate hierarchy.

## Source and attribution

- Authority: Philippine Statistics Authority (PSA), Philippine Standard Geographic Code, Third Quarter 2026 publication, released 12 October 2026 and current as of 30 September 2026: <https://psa.gov.ph/classification/psgc>.
- PSA's published totals verified here: 18 regions, 82 provinces, 149 cities, 1,493 municipalities and 42,010 barangays. The PSA page states that its website content is licensed CC BY 4.0 unless otherwise stated and requires credit to PSA as the PSGC source.
- The transformed source file was the 2026-10-12 flat JSON export from <https://github.com/bendlikeabamboo/barangay-data-repository/tree/main/2026-10-12>. That repository identifies its conversion code as MIT licensed; the underlying PSGC names and codes remain PSA data. No converter implementation or map data is included here.
- SHA-256 of the downloaded flat JSON source: `440755bcb8a119e1314104352c280b2096d58007baaeb487a589a1f54b445bad`.
- SHA-256 of the compact project snapshot: `79b9cbc2802ebda6f2198d6062b074b7702fd07303621556923ee543ab90e5db`.

Display the attribution near address selection: “Geographic names and codes: Philippine Statistics Authority, PSGC 2026-Q3.” Keep this notice and the provenance metadata with redistributed copies.

## Repeatable update procedure

1. Download the newest PSA PSGC publication workbook from the official page in a browser. PSA may block scripted downloads. Verify the release date, reference note, level totals and reported changes against the PSA summary and change file.
2. Obtain a flat JSON export for that exact PSA release from a version-pinned source, retaining ten-digit codes as strings. Keep its source URL and SHA-256 in the review record. Do not use map geometry or runtime APIs.
3. Update the release metadata, expected PSA totals and destination filename in `scripts/build-psgc-catalog.mjs` for the reviewed release.
4. Run `node scripts/build-psgc-catalog.mjs /path/to/verified-PSGC-flat.json`. The builder rejects malformed codes, duplicate identifiers, missing parents, unexpected totals, missing locality barangays, and a changed Manito path; it preserves special-area and submunicipality nesting.
5. Review the output diff and checksum. Run `npm test`, `npm run lint`, `npm run format:check`, `npm run build`, and `node scripts/check-frontend-build.mjs`. Do not migrate existing patient addresses as part of a dataset refresh.

Address selection and validation read this pinned server-side snapshot. It is served through the application API and is not bundled into the frontend assets or fetched from a third-party service at runtime.
