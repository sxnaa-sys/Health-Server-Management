# MFA enrollment

The pilot uses OTPAuth for six-digit SHA-1 RFC 6238 TOTP with a 30-second period and one adjacent step of tolerance. QRCode generates a local PNG data URL. The server encrypts each per-account secret with AES-256-GCM, a fresh nonce, and account-bound authenticated data. Enrollment and replay counters use atomic updates.

Back up the encryption key separately from MongoDB via the approved secret manager before any future production release. Ciphertext carries a key version. A future rotation procedure must load both approved versions, re-encrypt and verify all existing records, and retire the old key only after the rotation and restoration checks. The pilot uses version 1 and has no operational rotation command.
