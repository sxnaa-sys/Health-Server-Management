# Manito Health

Manito Health Services Management System is a capstone for the Rural Health Unit of Manito, Albay, Philippines. The implemented application includes role-based authentication, Patient records, Doctor and healthcare service management, appointment scheduling, Child Appointments for authorized Guardians, simulated SMS reminders, audit history, and Administrator analytics. The interface supports English and Filipino.

The Atlas defense cutover is complete for the local synthetic demonstration. The approved Atlas defense database serves the application. A separate disposable loopback MongoDB replica set serves integration and browser tests.

## Start from a fresh clone

Use Node.js 22.12+ within Node 22 or Node 24, npm 10+, and Git.

```sh
npm ci
npm run dev
```

The public landing page opens at `http://127.0.0.1:5173/`. Express listens at `http://127.0.0.1:5000/` by default, and Vite proxies relative `/api` requests. The landing page, development previews, and workspace tests can run without database credentials. The readiness endpoint reports the database unavailable until a reachable database is explicitly configured.

`server/.env.example` and `server/defense.env.example` are safe templates. Keep private settings in ignored local files or inject them through your environment. Environment variables set in the shell take precedence over the selected file.

## Run the Atlas defense profile

1. Copy `server/defense.env.example` to the ignored, owner-readable `server/.env.defense` in a new checkout. Keep the configured database as `manito_health_defense`.
2. Obtain the approved database-scoped Atlas URI privately. Populate `MONGODB_URI` and generate independent 32-byte base64url values for the blank session, OTP, and staff keys. Keep TLS certificate validation enabled. [Atlas connection guide](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)
3. Run `npm run dev:defense`. Open `http://127.0.0.1:5174/` and check `http://127.0.0.1:5174/api/ready`. The backend defaults to loopback port `5001`.

The defense profile pins the approved Atlas target and checks the application role and all 95 required index definitions before startup. It uses simulated OTP and SMS. Index administration uses a separate private operator credential. See the [Atlas defense runbook](docs/ATLAS_DEFENSE.md) for index inspection, first Administrator provisioning, acceptance evidence, and recovery. This profile is for a local synthetic demonstration. Public deployment requires separate approval.

## Isolated database tests

`npm test` runs the workspace tests. For database integration and browser tests, start a separate single-node loopback replica set named `manitoTest` and set `MANITO_TEST_MONGO_PORT` to that disposable instance's port. Use a shell outside the defense profile.

```sh
MANITO_TEST_MONGO_PORT=27563 npm run test:integration
npm run build
MANITO_TEST_MONGO_PORT=27563 npm run test:records:browser
```

Use the port of your own disposable replica set in these commands. Keep private environment files, database backups and exports, authentication material, and fixture credentials outside Git.

## Commands

| Command                | Purpose                                                                           |
| ---------------------- | --------------------------------------------------------------------------------- |
| `npm run dev`          | Start the Vite and Express watchers together.                                     |
| `npm run dev:defense`  | Start the local Atlas-backed synthetic defense profile.                           |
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
- [Proposed database design](docs/DATABASE_DESIGN.md)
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
