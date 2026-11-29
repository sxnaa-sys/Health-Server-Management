# Frontend performance review

| Production asset, gzip           |  Baseline |     Final |
| -------------------------------- | --------: | --------: |
| Main JavaScript                  | 133.76 kB | 133.76 kB |
| Main CSS                         |  11.75 kB |  11.75 kB |
| Authentication screen JavaScript |  31.57 kB |  31.57 kB |
| Authentication layout JavaScript |   0.83 kB |   0.83 kB |

The production build keeps authentication routes lazy and tree-shakes development routes, preview adapters, sample clinical records and the OTP simulator. Run `node scripts/check-frontend-build.mjs` after building for a marker check. Recharts remains in the development Admin feature. No package or lockfile changed. The npm registry audit reported zero known advisories at the time of review.

The production output includes three local Plus Jakarta Sans WOFF2 subsets. Existing SVGs, responsive aspect ratios and the official facility placeholder are preserved. No approved photo was supplied. Screenshots live in documentation and are excluded from application assets. Production builds still yield two existing Rollup warnings about Zod annotations. Real-device load timing, CPU throttling and field performance remain unmeasured.
