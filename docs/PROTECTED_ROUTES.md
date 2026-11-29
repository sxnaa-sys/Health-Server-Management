# Protected routes

The frontend restores server session state before rendering the Patient portal. Anonymous requests redirect to sign-in. Safe return paths are exact, approved Patient routes. External, encoded, role-specific and resource-targeted paths are discarded. ADMIN and DOCTOR remain unavailable. The API revalidates account status, security version, expiration, role and verification provenance independently of the browser's route guards.

The Patient dashboard uses minimal current-account data and masked contacts. Future appointment, clinical and guardian-dependent data require object-level authorization and have no data endpoint in this phase. Pending guardian relationships confer no access. Development dashboards are isolated under explicit development routes and are excluded from the production bundle.

All session data resides on the server. Browser history revalidation and same-origin session-change signals clear protected content. Signals carry no account details, password, cookie or CSRF token.
