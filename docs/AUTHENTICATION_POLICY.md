# Authentication policy

The account roles remain ADMIN, DOCTOR and PATIENT. PATIENT starts in PENDING_VERIFICATION and activation requires completed registration and verified mobile ownership. ADMIN and DOCTOR start in PENDING_SETUP. Staff activation requires secure setup and authenticator-app MFA enrollment. Doctors also require invitation acceptance and contact verification. A suspended account cannot use a session or reactivate itself.

An adult guardian uses a PATIENT account. Dependent profiles can exist without a login. A relationship starts in PENDING_REVIEW and must be separately approved. The foundation checks an adult birthday against the Manila calendar date. RHU and privacy review still govern proof of authority, revocation, guardian registration and clinical access.

Established passwords require 15–128 Unicode code points. Staff inactivity is 15 minutes and patient inactivity is 30 minutes. Provisional absolute limits are eight and twelve hours. OTPs have six ASCII digits, expire in five minutes, have a 60-second resend cooldown and allow at most five attempts per challenge. Verified contacts alone can be used for future recovery. Pending replacement contacts carry no recovery authority.
