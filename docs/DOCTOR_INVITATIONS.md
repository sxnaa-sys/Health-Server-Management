# Doctor invitations

Open the authenticated [local Administrator workspace](http://localhost:5174/admin/dashboard) and select **Doctors**, then **Add Doctor**. Enter a unique username, first name and last name. Middle name, suffix, email and Philippine mobile are optional in the pilot. Professional profile fields and license validation remain separate from account creation.

Use the staff pilot configuration in [Staff authentication](STAFF_AUTHENTICATION.md). Doctor invitations are Administrator-only. Creating or regenerating a link always requires Administrator MFA completed within the preceding five minutes. The localhost-only password reauthentication exception for other management actions does not apply to link issuance. A password-only local Administrator cannot create or regenerate links until using an MFA-backed Administrator session.

Select **Create invitation**, then copy the secure setup link and give it only to the intended development Doctor. The raw 256-bit bearer token is returned only in that response and exists in the page's memory until hidden or the page is left. It is never persisted in browser storage. Open the link in a separate browser session and enter a password of at least eight characters with an uppercase letter and a number. Complete authenticator setup and save the displayed recovery codes.

## Pending invitation management

The invitation page reloads safe metadata after navigation, refresh, and a later Administrator sign-in. It shows the Doctor identity and username, current status, creation date, and expiration date. The list API never returns the token, token digest, or invitation URL. Opening the page is audited.

Invitation tokens are stored as HMAC-SHA-256 digests keyed by the server's `STAFF_INVITATION_KEY`; the original token cannot be recovered. If a link is lost, use **Regenerate link** after confirming the action. Creating and regenerating links require an Administrator whose MFA was verified within the previous five minutes. The localhost-only password reauthentication mode does not qualify. A successful regeneration returns a new link once, preserves the invitation ID, Doctor identity, username, onboarding information, and original creation date, and atomically replaces the token digest. The previous link immediately becomes invalid. Each regenerated link uses the configured `STAFF_INVITATION_HOURS` lifetime (default 24 hours, maximum 72 hours). Up to three regenerations are permitted per invitation.

An expired invitation can be regenerated within that limit. Consumed or revoked invitations cannot be retrieved or regenerated. Once a Doctor has accepted the invitation, sign in as that Doctor to resume any incomplete setup; do not issue another invitation for that account. If the regeneration limit is reached, Administrator review is required before a new invitation is created.

Regeneration and revocation require confirmation. Link retrieval metadata, regeneration, revocation, and acceptance are audited without storing bearer tokens or complete invitation URLs. Links are not written to application logs or analytics. The pilot sends no email or SMS and leaves email and mobile verification unset. Production onboarding requires separately approved delivery and genuine contact verification.

When an Administrator is still signed in, opening the invitation does not consume it. Submitting it in that browser profile returns HTTP 409 with `INVITATION_ACTIVE_SESSION`. Use a private window or separate profile to keep the Administrator signed in and complete Doctor setup with the same link.

After password setup the Doctor remains in pending setup. Authenticator confirmation activates the account and displays recovery codes. Save the codes and select **Continue to sign in**. The setup context closes, and normal Doctor sign-in requires the username, password and a fresh MFA code. If password setup was committed but the security step could not start, sign in with the new Doctor password to resume enrollment.
