# Staff account lifecycle

A Doctor invitation starts in INVITED, with acceptance creating a PENDING_SETUP Doctor. Bootstrap creates a PENDING_SETUP Administrator. Enrollment confirmation activates the account. The pilot can suspend and reactivate eligible Doctors with explicit confirmation and a controlled reason. Both operations increment the security version and invalidate restricted contexts. Previously issued sessions stay unusable after reactivation.

Administrator and Patient accounts cannot be suspended through these pilot endpoints. This keeps the initial Administrator protected and leaves Patient account policy for separate approval.
