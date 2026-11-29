# Staff account management

The pilot Administrator dashboard supports invitation creation, one-time copying and revocation. The existing live staff account endpoints offer a minimal cursor-paginated listing with role, status and identifier filters, Doctor lifecycle mutations, and a redacted staff audit listing. The Doctor dashboard displays the authenticated identity. Clinical modules remain outside this scope.

The Administrator workspace includes staff account filters, next-page navigation, explicit lifecycle confirmation and a redacted audit list. Both staff roles have a recovery-code replacement action. Richer profile editing and a production dashboard rollout remain pending.

The authenticated **Doctors** route lists Doctor accounts and invitations. **User Accounts** adds minimal Administrator, Doctor and Patient listings with search, role and status filtering. **Audit Logs** shows a redacted staff event feed. Only the existing Doctor lifecycle transitions are available. Local password-only Administrators reauthenticate with their current password for mutations, while MFA-backed Administrators retain recent MFA enforcement.
