# Manito Health

Manito Health Services Management System is a capstone for the Rural Health Unit of Manito, Albay, Philippines. The implemented application includes role-based authentication, Patient records, Doctor and healthcare service management, appointment scheduling, Child Appointments for authorized Guardians, simulated SMS reminders, audit history, and Administrator analytics. The interface supports English and Filipino.

The application uses the ManitoHealth Atlas cluster and the `manito_health` database with the `manito_health_app` user. Local MongoDB is reserved for isolated automated tests. OTP and notification SMS are simulated; public deployment is deferred.

See the [role manuals and capstone demonstration](docs/USER_GUIDE.md) and [final development report](docs/FINAL_DEVELOPMENT.md). For local verification without application writes, follow the report's isolated test instructions. Normal application startup may run scheduled database jobs.

## Start from a fresh clone

Use Node.js 22.12+ within Node 22 or Node 24, npm 10+, and Git.

```sh
npm ci
```

Only on a new authorized installation without an existing environment, copy `server/.env.example` to the ignored `server/.env`. Configure the Atlas URI and independent session, OTP, and staff security keys, then start the app:

```sh
npm run dev
```

The frontend opens at `http://127.0.0.1:5174/`; Express listens at `http://127.0.0.1:5001/`. Vite proxies `/api` requests. Verify `http://127.0.0.1:5174/api/ready` reports ready.

`server/.env.example` is the sole sanitized template. Shell variables take precedence over values from `server/.env`.

## Application environment and startup

Keep the active database fixed at `manito_health`; do not configure a local application database fallback. The application user needs only `readWrite` on that database. Keep TLS certificate validation enabled. See the [Atlas runbook](docs/ATLAS_DEFENSE.md) for access controls, index readiness, recovery, and administrator provisioning. Public deployment is not enabled.

## Isolated database tests

`npm test` runs the workspace tests. For database integration and browser tests, start a separate single-node loopback replica set named `manitoTest` and set `MANITO_TEST_MONGO_PORT` to that disposable instance's port. The integration runner removes application database variables from test subprocesses and verifies a dedicated loopback replica set.

```sh
MANITO_TEST_MONGO_PORT=27563 npm run test:integration
npm run build
MANITO_TEST_MONGO_PORT=27563 npm run test:records:browser
```

Use the port of your own disposable replica set in these commands. Keep private environment files, database backups and exports, authentication material, and fixture credentials outside Git.

## Commands

| Command                | Purpose                                                                           |
| ---------------------- | --------------------------------------------------------------------------------- |
| `npm run dev`          | Start the Atlas-backed Vite and Express app from `server/.env`.                   |
| `npm run dev:client`   | Start Vite alone.                                                                 |
| `npm run dev:server`   | Start Express with Node watch mode.                                               |
| `npm run build`        | Generate the frontend bundle in `client/dist`.                                    |
| `npm run start`        | Run Express without the watcher. In production mode it also serves the built SPA. |
| `npm run lint`         | Run ESLint.                                                                       |
| `npm run format`       | Format supported source and documentation files.                                  |
| `npm run format:check` | Verify formatting.                                                                |
| `npm run test`         | Run both Vitest suites. Backend tests bind ephemeral loopback ports.              |

With both development servers running, run `node scripts/check-local.mjs` to verify direct and proxied health and readiness. Set `MANITO_CHECK_API_ORIGIN` or `MANITO_CHECK_WEB_ORIGIN` if using a different origin.

Review the deployment prerequisites in [Security](docs/SECURITY.md) before any separately authorized deployment.

## Documentation

- [Atlas defense setup and verification](docs/ATLAS_DEFENSE.md)
- [Child Appointments](docs/CHILD_APPOINTMENTS_REFINEMENT.md)
- [Product scope](docs/PRODUCT_SPEC.md)
- [Architecture and SMS design](docs/ARCHITECTURE.md)
- [Database design and current inventory](docs/DATABASE_DESIGN.md)
- [API contract](docs/API_SPEC.md)
- [Security and privacy](docs/SECURITY.md)
- [FDD roadmap](docs/DEVELOPMENT_PLAN.md)
- [Architecture decisions](docs/DECISIONS.md)
- [Changelog](docs/CHANGELOG.md)

## Phase 2.1 brand preview

Run `npm run dev` and open `http://127.0.0.1:5173/dev/brand` to inspect the official logo, archived concepts, and design tokens. The route is available only in Vite development.

- [Brand guidelines](docs/BRAND_GUIDELINES.md)
- [Design tokens](docs/DESIGN_TOKENS.md)
- [UI and UX specification](docs/UI_UX_SPEC.md)
- [Accessibility](docs/ACCESSIBILITY.md)

## Phase 2.2 component showcase

With Vite running, visit `http://127.0.0.1:5173/dev/components` to try the reusable controls with synthetic data. See the [component library guide](docs/COMPONENT_LIBRARY.md).

See the [public landing page specification](docs/PUBLIC_LANDING_PAGE.md) for the proposed services and feature previews.
