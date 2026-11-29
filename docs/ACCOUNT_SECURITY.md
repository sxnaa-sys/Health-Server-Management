# Account and security

Patient settings and staff dashboards expose password change, active sessions, individual revocation, sign-out everywhere and recent security events. Password change and sign-out everywhere require the current password and explicit confirmation. Staff also supply a fresh TOTP. Version changes invalidate all prior sessions. Individual revocation uses an account-scoped opaque reference and a MongoDB revocation marker. Sessions created before the structured format remain readable, expire normally, and enter the device list after a fresh sign-in.

Activity uses a minimal event type and timestamp. Operational dates are displayed in Asia/Manila. Device rows show whether they are the current session and their timestamps. Browser or location attribution has not been added.
