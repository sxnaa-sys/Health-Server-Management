# Guardian-assisted registration

An adult uses the PATIENT registration path and verifies the adult's own mobile number. The form requires the minor's approved identity fields, a separate or shared address, a relationship type, and an acknowledgment of the claimed authority. No identity documents or second password are collected.

After successful verification, the transaction creates the adult's account and profile, an independent minor patient profile without an account ID, and a PENDING_REVIEW guardian relationship. There is no automatic matching or merging of minors. Pending relationships grant no dependent profile, appointment or clinical access. Authority verification, minor confidentiality, identity matching, and review and revocation workflows require institutional approval and later implementation.

## Verify the isolated workflow

1. Use a disposable local replica set and match the browser origin to the pilot settings. Starting from the [staff pilot setup](STAFF_AUTHENTICATION.md), set `GUARDIAN_REVIEW_ENABLED=true` in the environment used only for the loopback backend. The switch requires development mode, simulated OTP, registration and login enabled, a loopback MongoDB URI and origin, and the isolated `manito_health_registration_dev` database.
2. Run the paired client and server. In the same pilot origin register a fictional guardian and fictional dependent, then complete simulated mobile verification. Sign in as the guardian and open **My Family**. Existing eligible Patients can also select **Add dependent**. Pending requests do not appear in the profile selector.
3. In a separate browser session sign in as Administrator and open **Guardian Requests**. Review the synthetic request, select the permitted scopes, confirm the development verification step, then save. The localhost password-only Administrator must re-enter their password. MFA-backed Administrators require recent MFA.
4. Return to the guardian browser and select the approved profile. Revoke the relationship as Administrator, using the reason and confirmation controls. Subsequent profile requests are denied. Focusing the guardian window refreshes the selector.

Leave the switch disabled on other databases. The workflow never sends SMS or email.
