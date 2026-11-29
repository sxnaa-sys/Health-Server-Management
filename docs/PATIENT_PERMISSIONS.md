# Patient permissions

The local service fixes the synthetic account identity and separately checks the selected profile, account relationship and requested resource. Appointment details, mutations and notification destinations must belong to the selected profile. Booking may explicitly select another authorized profile in the same account. Pending and unrelated profiles cannot be selected.

Clinical reads require an authorized profile, an explicit release and an account-specific grant. Guardian appointment access conveys no clinical grant. Unauthorized lookups return no private content. Account contact and optional SMS settings remain account-wide.

Production needs verified sessions, server-side object authorization for every read and write, clinical disclosure auditing, access revocation, data minimization, and an RHU privacy review. These browser checks model intended behavior; the fixtures are fictional.
