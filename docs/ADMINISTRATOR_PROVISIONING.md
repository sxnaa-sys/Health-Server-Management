# Administrator provisioning

Use the isolated loopback development replica set. A new Administrator needs only a username and a password with confirmation. Usernames are case-insensitive and allow 4–32 letters, digits, periods, underscores and hyphens. The transaction creates the ADMIN user, the bootstrap guard and the audit event together. Profile collections are untouched. Existing Administrators retain their existing sign-in identifiers and MFA policy.

## Local password sign-in

Set `ADMIN_LOCAL_PASSWORD_LOGIN=true` in the ignored `server/.env.staff-local` and start the staff pilot with it. The pilot requires development mode, the loopback replica set, the development database, simulated OTP, registration and login enabled, a loopback client origin, and trusted proxy disabled. It needs distinct session and OTP keys. Leave `STAFF_MFA_ENABLED=true` and keep its separate MFA keys if using Doctor accounts. The local Administrator does not depend on the staff MFA switch.

Run the command below from the project root in Fish or Bash. Type PROVISION at the confirmation prompt. The password is hidden. The bootstrap flag is scoped to this command.

```sh
bash -c 'set -a; source server/.env.staff-local && STAFF_BOOTSTRAP_ALLOWED=true npm run admin:create'
```

Local-only Administrator passwords entered through the terminal require at least eight characters. MFA-backed Administrator passwords and the signed-in password change form keep the 15-character minimum.

Use http://localhost:5174/login with your username and password. The app sends you to /admin/dashboard. Keep `STAFF_BOOTSTRAP_ALLOWED=false` in the file. The bootstrap command also rejects any database that already has an Administrator or bootstrap guard. If a numeric username overlaps a local phone spelling, use the full +63 form for the existing mobile account.

The password-only account and its sessions are local-only. They cannot be authenticated as production accounts. Remote or forwarded requests are denied for this mode. Do not publish or tunnel the pilot. Doctor MFA and staff operations requiring actual MFA keep their existing protections. The MFA-backed development pilot remains available for username-only Administrators provisioned without the password-only switch.

## Trusted terminal password recovery

Use the following from a trusted terminal on the host. Type RESET, the Administrator username, and the new password twice. The audited update revokes previous sessions and pending MFA challenges. It preserves any enrolled MFA and leaves suspended accounts unchanged.

```sh
bash -c 'set -a; source server/.env.staff-local && ADMIN_PASSWORD_RESET_ALLOWED=true npm run admin:reset-password'
```

Keep `ADMIN_PASSWORD_RESET_ALLOWED=false` in the file. This command is limited to the isolated development database. Institutional production recovery remains a separately approved process. There is no public Administrator reset route.
