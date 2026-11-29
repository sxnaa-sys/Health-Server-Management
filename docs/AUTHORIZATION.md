# Authorization foundation

Authentication re-fetches current account status, role and security version. Roles in bodies, headers and cookies confer no authority. The principal contains only user ID, role, active state and MFA verification state. Staff issuance requires recent verified MFA evidence. Staff middleware rejects a session without the matching marker or an account with MFA disabled.

Role middleware supports the three approved account roles. Dependent access requires an active adult patient account with an approved relationship for the exact profile. Resource access, clinical release and staff provisioning remain later workflows. Prepared staff states are password verified, MFA enrollment required, MFA verification required, and fully authenticated. Future TOTP secrets require encrypted storage and recovery codes require hashing. No TOTP secret is generated in Phase 3.1.

Phase 3.3 exposes only the current authenticated Patient account. Staff password verification confers no authenticated privileges. Pending guardian links provide no dependent access. See [Protected routes](PROTECTED_ROUTES.md).

## Phase 3.6 resource policies

The current backend principal is derived from server-side session metadata and current account state. Guardian review, Patient profile ownership, and Doctor own-profile authorization use named permissions alongside resource checks. A staff role confers no clinical grant. Read and write routes under the authentication API inherit CSRF, origin checks, rate limits, no-store responses and audit conventions. See [guardian permissions and rollout](GUARDIAN_DEPENDENT_ACCESS.md).
