# Authentication interfaces

Phase 2.4 adds `/login`, `/register`, `/verify-account`, `/forgot-password`, `/reset-password`, `/privacy`, and `/terms`. A shared responsive AuthLayout reuses Concept A, the language dropdown, and the landing page facility photo and placeholder. The form comes first on small screens. AuthScreen and the layout load separately from the public page.

The landing page links to the real interface routes. Booking opens the standard sign-in form at `/login?intent=appointment`. Sign-in failures appear beside the submit button and clear when the user edits the form or retries. Public registration is for patients only. The login destination comes from the authenticated session or an allowed internal route.

In development, the mock service supports controlled, in-memory flows. `/dev/auth` demonstrates hypothetical role destinations and challenge failures with synthetic fixtures. The public demo login gives a generic failure with no account lookup. Future automatic role selection must consume the authenticated server response. No portal or session is created here.

Production credential forms are disabled and submission handlers require a development adapter. The production build excludes the simulator, role fixture module, address fixtures, and preview route. Privacy and Terms are bilingual capstone drafts for institutional review. For enrollment details see [registration flow](REGISTRATION_FLOW.md) and [guardian registration](GUARDIAN_REGISTRATION.md).
