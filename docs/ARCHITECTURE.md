# Architecture

## Current local application

Vite proxies same-origin API calls to Express. React Router loads public, authentication, staff and Patient workspaces on demand. The shared shell handles navigation and language. Feature readers manage request cancellation and refresh. Express creates the app separately from the listener and scheduler. Server middleware derives the principal from the session and enforces role, scope and readiness before feature services query MongoDB. A Guardian uses a Patient account with a separately checked relationship. Direct browser access to Atlas is never required.

Operational dashboards use scoped workflow queries. Reporting has a separate aggregate, disclosure, quota and audit path. Notification jobs use simulated delivery. See the [verification boundary](FINAL_DEVELOPMENT.md) for the distinction between the configured application and the loopback test replica.

## Runtime

React and React Router provide the public landing and not-found routes. The system-status welcome is development-only at `/dev`. Vite handles development and bundling. Tailwind CSS supplies the design tokens and responsive styles. Lucide provides interface icons and Plus Jakarta Sans is bundled. Vite development also exposes a lazy-loaded brand preview whose code and assets are excluded from production. i18next resolves English and Filipino resources and stores only the language preference in browser local storage. Zod validates API response shapes and the app presents recognized service statuses with localized text.

The browser uses relative `/api` URLs. Vite proxies them to Express in development. In production mode Express serves the prebuilt SPA and the API at the same origin. Mount the application behind an HTTPS reverse proxy for deployment. Cross-origin browser access requires a reviewed architecture change.

Express app creation is separate from the HTTP listener. Middleware applies safe JSON errors, rate limiting, security headers, JSON size limits and route input validation. Pino uses fixed events and selected metadata. Startup loads server configuration, connects via Mongoose when configured, and registers shutdown handling. Readiness verifies the MongoDB driver can execute a ping. Atlas is the intended MongoDB host and Compass is an administrative client.

## Code ownership

| Location     | Responsibility                                                                                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client/src` | Composition in app, page routes, layouts, reusable components, status hook, API service, locale resources, date formatting and styles. Add assets and feature modules when needed. |
| `server/src` | Startup, app assembly, config, middleware, routes, validation and SMS service. Controllers, models, repositories, jobs and utilities are reserved for features that need them.     |
| `shared`     | Language-independent roles, API paths and operational time zone.                                                                                                                   |
| `database`   | Database-specific source artifacts when their phases introduce real implementations.                                                                                               |
| `docs`       | Product, architecture, contracts, decisions and roadmap.                                                                                                                           |
| `scripts`    | Development utilities.                                                                                                                                                             |

## SMS

The provider contract accepts a recipient and message body and returns a receipt. The Phase 1 simulation adapter generates unique receipts marked `simulated`, without transport or persistence. Live mode fails configuration validation.

Phase 7 will use Twilio Programmable Messaging for appointment approval confirmation, upcoming reminders, rescheduling and cancellation notices. Plan configurable reminder timing, contact preferences, durable jobs, idempotency keys, bounded retries and safe provider error classification. Validate provider webhook signatures and reconcile delivery updates with restricted SMS logs. Provider acceptance and handset delivery are distinct states. Keep clinical content, diagnoses, findings and unnecessary identifiers out of messages.

Twilio trial limits can include expiration, verified recipients, geographic restrictions and preset content. Verify the actual account's trial eligibility and Philippine sender rules before any pilot. Budget for ongoing number or sender costs, message segments and applicable carrier fees. Review local destination pricing at the time of integration. [Twilio trial terms](https://www.twilio.com/docs/usage/trials) · [Philippines SMS pricing](https://www.twilio.com/en-us/sms/pricing/ph)
