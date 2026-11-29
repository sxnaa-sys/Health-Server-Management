# Doctor invitations

Open the authenticated [local Administrator workspace](http://localhost:5174/admin/dashboard) and select **Doctors**, then **Add Doctor**. Enter a unique username, first name and last name. Middle name, suffix, email and Philippine mobile are optional in the pilot. Professional profile fields and license validation remain separate from account creation.

Use the staff pilot configuration in [Staff authentication](STAFF_AUTHENTICATION.md). The Doctors, User Accounts and Audit Logs modules use the same protected application and require `STAFF_MFA_ENABLED=true`. A password-only local Administrator supplies their current password for each create, revoke, suspend or reactivate action. MFA-backed Administrators require sign-in with MFA within the last five minutes for these actions. Password reauthentication is limited to the established localhost-only Administrator mode.

Select **Create invitation**, then copy the secure setup link and give it only to the intended development Doctor. Open it in a separate browser session and enter and confirm a password of at least 15 characters. Complete authenticator setup and save the displayed recovery codes. Once activated, sign in through the normal login page with that username, password and a fresh authenticator code. Existing Doctor email or mobile sign-in continues where configured.

The pilot returns the 256-bit bearer token only in the creation response. The database stores a digest and the configured deadline, which defaults to 24 hours. Active pending invitations reserve normalized usernames. The setup page removes the link fragment and the password submission consumes the invitation atomically. New Doctor accounts begin in pending setup. Confirming authenticator enrollment activates them.

A copied pilot link records simulation provenance and leaves email and mobile verification unset. Production onboarding requires approved delivery and genuine contact verification. The pilot sends no email or SMS.

When an Administrator is still signed in, opening the invitation does not consume it. Submitting it in that browser profile returns HTTP 409 with `INVITATION_ACTIVE_SESSION`. Use a private window or separate profile to keep the Administrator signed in and complete Doctor setup with the same link.

After password setup the Doctor remains in pending setup. Authenticator confirmation activates the account and displays recovery codes. Save the codes and select **Continue to sign in**. The setup context closes, and normal Doctor sign-in requires the username, password and a fresh MFA code. If password setup was committed but the security step could not start, sign in with the new Doctor password to resume enrollment.
