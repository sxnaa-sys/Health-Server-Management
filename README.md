# Manito Health

Manito Health Services Management System with Patient Records, Appointment Scheduling and SMS Reminder is a capstone for the Rural Health Unit of Manito, Albay, Philippines. Phase 1 establishes the development foundation and a bilingual welcome screen with live service checks.

## Local setup

Use Node.js 22.12+ within Node 22 or Node 24, npm 10+, and Git. Visual Studio Code is the intended editor. MongoDB Compass is optional for administration. The public landing page and automated tests work without an Atlas account or local MongoDB. The development welcome at `/dev` shows live API and database readiness.

```sh
npm ci
npm run dev
```

Open the public page at `http://127.0.0.1:5173/`. Development previews start at `http://127.0.0.1:5173/dev`. The backend listens on `http://127.0.0.1:5000/` by default. The browser calls relative `/api` URLs through the Vite proxy. Port 5173 must be available. If changing the backend port, set `PORT` in `server/.env` or in the shell shared by the two processes. Restart both processes after changing configuration.

Copy `server/.env.example` to `server/.env` when overriding defaults. Keep server credentials in that file or inject them through the process environment. Exported variables take precedence. `CLIENT_URL` records the intended frontend origin. Phase 1 uses same-origin requests in development and production and emits no cross-origin permission headers. No public Vite configuration is required.

## MongoDB Atlas

1. Create or select a development Atlas deployment and create a dedicated database user with the minimum access needed for `manito_health`. The Atlas account and database user are separate identities.
2. Allowlist the public egress IP of the server. Add the workstation's public egress IP separately if connecting via Compass. Keep network access narrow.
3. In Atlas, select **Connect → Drivers** and copy the Node.js URI. Substitute the database username and URL-encoded password locally. Set `MONGODB_URI` in `server/.env` and keep `MONGODB_DB_NAME=manito_health`. Leave TLS verification enabled.
   The Manito Health development cluster URI template is:

   ```text
   mongodb+srv://<db_username>:<db_password>@manitohealth.roslmia.mongodb.net/
   ```

   Mongoose uses this URI with the configured database name. Encode reserved characters in the username and password before substituting them.

4. Restart the backend. Check `GET /api/health` and `GET /api/ready`. Readiness returns HTTP 200 only when a database ping succeeds. Without credentials it returns HTTP 503 by design.
5. For manual inspection, use **Connect → Compass** with a separately authorized account. MongoDB may omit the database from the Compass listing until a later, authorized phase creates a collection. A successful ping verifies connectivity, while future write privileges require separate verification.

See the [Atlas connection guide](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) and [Compass connection troubleshooting](https://www.mongodb.com/docs/compass/troubleshooting/connection-errors/).

## Commands

| Command                | Purpose                                                                           |
| ---------------------- | --------------------------------------------------------------------------------- |
| `npm run dev`          | Start the Vite and Express watchers together.                                     |
| `npm run dev:client`   | Start Vite alone.                                                                 |
| `npm run dev:server`   | Start Express with Node watch mode.                                               |
| `npm run build`        | Generate the frontend bundle in `client/dist`.                                    |
| `npm run start`        | Run Express without the watcher. In production mode it also serves the built SPA. |
| `npm run lint`         | Run ESLint.                                                                       |
| `npm run format`       | Format supported source and documentation files.                                  |
| `npm run format:check` | Verify formatting.                                                                |
| `npm run test`         | Run both Vitest suites. Backend tests bind ephemeral loopback ports.              |

With both development servers running, run `node scripts/check-local.mjs` to verify direct and proxied health and readiness. Set `MANITO_CHECK_API_ORIGIN` or `MANITO_CHECK_WEB_ORIGIN` if using a different origin.

For production-mode evaluation, build the frontend first and inject `NODE_ENV=production` and a valid reachable MongoDB configuration. Express binds all interfaces in that mode. Follow the deployment prerequisites in [Security](docs/SECURITY.md) before exposing a deployment.

## Documentation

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
