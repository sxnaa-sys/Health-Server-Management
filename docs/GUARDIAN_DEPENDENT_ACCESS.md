# Guardian and dependent access

One synthetic PATIENT account may switch between its primary profile and an authorized dependent. My Family lists verified and pending sample relationships. Starting a dependent request requires fictional names, a valid date, a relationship and acknowledgment of verification. Submission creates a pending request with no record access and no document upload.

RHU and legal review must confirm verification of authority, consent, revocation, and minor confidentiality. Resource-specific clinical access needs a separate grant even for a relationship authorized to manage appointments.

## Phase 3.6 implementation

| Role                         | Implemented authority                                                                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Administrator                | Review synthetic guardian requests in the isolated pilot. Mutations require explicit confirmation, the approved verification acknowledgment or a reason, and recent MFA or trusted local Administrator password reauthentication. No clinical payload is available. |
| Doctor                       | Read their own professional profile if it exists. Assignment checks require the signed-in Doctor and a stored assignment. Clinical grant issuance and related endpoints remain future work.                                                                         |
| Patient                      | Read their own Patient profile where one exists, see their own relationship states, and in the pilot submit a dependent request. An approved relationship with administrative-profile scope allows only the permitted dependent identity projection.                |
| Unauthenticated or suspended | Protected endpoints reject access.                                                                                                                                                                                                                                  |

The server uses the current session principal, existing role middleware, named permissions, and relationship and ownership checks. Profile selection is browser-memory context. Selecting a dependent preserves the authenticated account identity. Each resource request rechecks the relationship and scope. On navigation, focus and a 15-second refresh, the selector drops unavailable profiles. Server denial takes effect on subsequent requests as soon as revocation commits.

New guardian registrations verify the adult's eligibility without automatically adding a personal Patient profile. Existing personal profiles are preserved. Requests assign a new dependent profile only for synthetic new-dependent enrollment. Existing-record matching requires an RHU-controlled process. The existing active-pair uniqueness index remains, and a unique guardian and submission-ID index prevents duplicate retry writes. Review is versioned by state and uses conditional transitions with a transactional audit record. Approval and rejection apply to PENDING_REVIEW. Revocation applies to APPROVED. Terminal states and profile data are retained.

When a dependent turns 18 by the Asia/Manila calendar, the portal marks the relationship for review and denies dependent access. The age threshold is provisional. Institutional policy must define continued representation, verification, ownership transfer, historical access, retention, and protected document handling before live rollout. No automatic ownership transfer occurs.
