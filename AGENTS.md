# Manito Health coding instructions

- Inspect existing files, Git status, scripts, and relevant documentation before editing. Preserve user changes and working behavior. Keep changes focused.
- Follow Feature-Driven Development. Check the approved phase in `docs/DEVELOPMENT_PLAN.md`. Wait for explicit approval to start any subsequent phase. Update the changelog and affected specification, API, database, security, or decision documents when behavior changes.
- Use a private npm workspaces monorepo and one root lockfile. Use modern JavaScript ES modules, React with Vite, Tailwind CSS, Lucide React, React Router, i18next and react-i18next, Zod, Node.js with Express, MongoDB Atlas with Mongoose, and MongoDB Compass for administration. Use Recharts in the approved analytics phase and Twilio Programmable Messaging in the approved SMS phase. Use local SMS simulation during development. Use Git and Visual Studio Code. Do not introduce SQL databases, Firebase, PHP, Laravel, XAMPP, Next.js, or TypeScript.
- Keep account roles limited to ADMIN, DOCTOR, and PATIENT. Apply server-side role and object-level checks when authorized to implement access control. Administrative privileges alone must never grant unrestricted clinical access.
- Translate all interface strings into English and Filipino. Default and fall back to English. Persist the language preference and update HTML lang. Store timestamps in UTC and present operational dates in Asia/Manila. Keep persisted identifiers language-independent. Preserve user-entered text.
- Keep UI, routing, transport, data access, and business logic modular. Keep Express startup separate from app creation. Favor clear names, validated allowlists, consistent response envelopes, ESLint, and Prettier. Add directories or files when their feature needs them.
- Use explicit Mongoose collections, controlled enums, schema validation, ObjectId relationships, and intentional indexes. Validate inputs and construct queries and updates from permitted fields. Enforce slot consistency and booking uniqueness on the backend and in MongoDB.
- Use synthetic data for development and tests. Never expose Atlas directly to the browser, store credentials in client configuration, log secrets or patient data, or cache patient records in browser storage. Require RHU authorization, privacy safeguards, and a production security review before processing real records. Design with RA 10173 in mind.
- Write meaningful Vitest, React Testing Library, or Supertest coverage for changed behavior. Mock external systems and avoid real SMS and production databases. Run lint, format checks, tests, and build. Report verification gaps accurately.
- Exclude automated diagnosis, AI medical recommendations, automated treatment, electronic prescriptions, pharmacy inventory, medicine dispensing, labs, imaging, billing, payments, insurance claims, admissions, ambulance tracking, telemedicine, and external hospital integrations.

## Visual identity

- Use Manito Health as the untranslated wordmark. Use the official Concept A Shared care logo and its approved variants. Keep Concepts B and C archived. Use Plus Jakarta Sans from the local font package and distinguish provisional taglines from the approved logo.
- Use the semantic Tailwind tokens in `client/src/styles/tokens.css`, light mode, Lucide interface icons and bilingual copy. Preserve native keyboard controls, visible focus, accessible contrast and reduced-motion handling.
- Keep the development brand preview out of the production bundle. Follow the Phase 2 subphase approval gates before implementing the component library, public landing page or portal navigation.

- Reuse the Phase 2.2 components and their documented contracts before creating new primitives. Keep validation, persistence, security and business rules out of presentation components. Keep `/dev/components` and demonstration data development-only.

- Keep the public landing page at `/` factual and bilingual. Publish only verified RHU operational details and keep public action links within the approved interface scope. Keep `/dev`, `/dev/brand`, `/dev/components`, and technical status translations out of the production client.

- Keep Phase 2.4 authentication and enrollment as interface-only until Phase 3 is approved. Never use the development adapter, role fixtures, or address fixtures in a production build. Keep credentials and registration drafts ephemeral and preserve the fixed appointment intent.

- Keep the Phase 2.5 administrator portal and its synthetic adapter development-only until the approved server-side authorization is available. Reuse the shared portal shell in later phases and keep clinical data out of administrative payloads.

- Keep the Phase 2.6 Doctor portal and clinical fixtures development-only. Reuse the portal shell and shared appointment statuses. Scope appointments to the assigned doctor and check separate clinical and encounter grants before projecting any notes. Keep drafts in memory and leave Phase 2.7 gated by explicit approval.

- Keep the Phase 2.7 Patient portal development-only. Keep the account identity separate from the active patient profile. Restrict dependents, notifications and released records at the service boundary, and keep contact changes and drafts in memory. Wait for approval before Phase 2.8.

- For frontend changes, verify route reflow, keyboard navigation and bilingual labels. After `npm run build`, run `node scripts/check-frontend-build.mjs` to inspect production preview isolation. Keep Phase 3 gated by explicit approval and use `docs/PHASE_3_READINESS.md` for authentication integration boundaries.

- Phase 3.1 authentication primitives are server-only. Keep public account endpoints gated by their approved subphases. Use the existing Atlas connection, run write tests only against a dedicated loopback MongoDB test namespace, and use additive index creation after a read-only review. Treat the historic matching-code OTP report as open until it is reproduced and resolved.

- Phase 3.2 registration uses an HttpOnly pre-auth context, authoritative OTP and transactions. Keep simulated enrollment in the designated development database and never use simulated verification for production authentication. Keep login and authenticated portal wiring gated by explicit Phase 3.3 approval.

- Phase 3.3 enables real Patient login with an explicit LOGIN_ENABLED switch. Maintain server-side role/provenance checks, verified-email policy, Mongo-backed opaque sessions and explicit continuation. Keep staff sessions and guardian-dependent data unavailable until the applicable approved phases.

- Phase 3.4 staff workflows are a loopback pilot. Keep copied Doctor invitations simulation-only, MFA secrets encrypted with a distinct key, staff actions server-authorized, and Administrator bootstrap explicitly gated. Keep Phase 3.5 gated by explicit approval.

- Phase 3.5 recovery and contact changes are loopback simulations. Preserve verified-contact and session-version checks, generic recovery responses, and proof isolation. Keep institutional staff recovery and live delivery gated until approved. Do not advance phases without explicit approval.

- Phase 3.6 guardian review is opt-in and loopback-only. Use server-derived principals, ownership and approved scope per request. Keep development verification distinct from RHU legal verification. Preserve relationship history and deny dependent access after revocation or adulthood. Wait for explicit Phase 3.7 approval.

- Phase 4 patient profiles originate only from mobile-verified online adult self-registration and guardian-assisted dependent workflows. Administrators may manage existing profiles within authorization but may not create Patient accounts or profiles. Preserve legacy registration provenance and allow Doctors with scoped care access to document consultations without appointments. Phase 4.2 is Administrator Patient Directory and Management and requires explicit approval.

- Phase 4.5 patient and guardian record views may expose only an explicitly Doctor-released, patient-facing summary. Keep drafts, raw consultations, amendments and internal clinical data server-confidential. Recheck current ownership, guardian relationship, scope, archive and release audience on every request. Separate administrative correction requests from clinical correction requests. A new release or withdrawal must be versioned, audited and immediately reflected in access. Do not start a later phase without explicit approval.
