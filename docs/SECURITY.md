# Security and privacy

## Phase 1 safeguards

- Helmet security headers, with HSTS enabled in production mode. Vite and Express expose loopback listeners in development.
- Same-origin browser requests, a 16 KB JSON parser limit and a 120-requests-per-minute in-memory API limit per IP.
- Validated request query shapes and server environment settings. API errors use safe messages. Logs use fixed events and allowlisted metadata with redaction as a second layer.
- Server-only MongoDB credentials, bounded connection pooling, TLS with certificate and hostname verification, and database readiness based on a ping.
- No patient data, authentication routes, SMS delivery endpoints or patient caches. The language preference is the only application data stored in local storage.

## Requirements before real data

Design with the Philippine Data Privacy Act of 2012 (RA 10173) in mind. Real patient data processing requires RHU authorization, appropriate privacy safeguards and a production security review. Confirm data handling purposes, access assignments, retention, exports, processor arrangements, and incident response with the RHU and appropriate privacy personnel. Phase 1 makes no compliance or production readiness determination. Use synthetic data for all development and demos. [National Privacy Commission text of RA 10173](https://privacy.gov.ph/data-privacy-act/)

Implement secure password hashing, server-managed sessions with secure cookie settings and session rotation, secure account recovery, role-based and object-level authorization, anti-CSRF controls where applicable, and context-sensitive output handling against XSS. Validate every supported operation, reject unexpected fields, construct safe MongoDB filters and updates explicitly, and prevent NoSQL injection and mass assignment. Keep administrative and clinical permissions separate.

Minimize sensitive collection fields and audit authorized reads, writes and exports. Restrict export generation, handling and access. Protect logs and backups, verify restore procedures, and enforce retention and archival policies. Never store patient records in local storage or service worker caches.

Provision HTTPS, scoped Atlas access, secret rotation, production monitoring and backup/restore before deployment. If deployed behind a reverse proxy, set Express proxy trust for the verified topology before relying on per-client IP rate limits. Add a shared limiter store for multiple instances and consider separate limits for account recovery and authentication. Confirm secure browser headers and proxy forwarding in the target environment.

## Phase 4.1 patient records foundation

The server separates demographics from clinical records. Internal services check server-derived principals and active, scoped care relationships. Finalized corrections use versions and protected clinical storage. The audit trail records resource references and bounded reasons without clinical payloads. The models use no healthcare record TTL. Institutional identity verification, deployment encryption and key management, retention, and actual clinical access authorization remain release prerequisites. See [Patient records foundation](PATIENT_RECORDS_FOUNDATION.md).

Phase 4.3 rechecks the Doctor's current patient-specific care grant on every clinical operation. The isolated staff MFA pilot is the only environment enabled for care administration and Doctor clinical reads and writes. Model version history carries confidential clinical values and reasons. General audit events carry only safe references. Production requires separately approved grant, amendment and archived-record access policies.

Phase 4.4 separates private drafts, finalized originals, amendments and unreleased summary drafts. Consultation operations recheck the current care scope, and mutation transactions serialize against archive and grant revocation. Clinical reasons and content remain in protected clinical collections. General audit events identify the operation and resource without recording clinical text.

Phase 4.5 adds an explicit release boundary. Patient and guardian APIs query only summaries with `RELEASED` status and apply current owner, guardian, archive and scope checks on every request. Guardian projections require an audience that explicitly includes guardians. Administrative and clinical correction queues are separated server-side. Event notifications include no clinical payload. This development control is not a legal determination of disclosure authority. RHU policy, privacy review, retention policy and production security review remain required before real records are processed.
