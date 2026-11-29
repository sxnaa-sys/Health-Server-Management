# Password security

New passwords use 15–128 Unicode code points with no uppercase, digit or symbol requirement. Spaces and Unicode are preserved exactly. There is no normalization, trimming or truncation. All-whitespace inputs are rejected. Login input is validated separately, allowing an older hash to be verified and upgraded without applying the establishment minimum.

Argon2id uses 19,456 KiB, two iterations and parallelism one, with a unique library-generated salt. Stored PHC parameters are bounded before invoking the native verifier. A hash with weaker supported settings can be upgraded after successful verification. Two operations may run concurrently per process. Calls beyond capacity fail promptly. A maintained compromised-password blocklist remains pending before public registration.

On Node.js v24.22.3 on an AMD Ryzen 5 9600X, 12 sequential measurements after warm-up produced a median hash time of 17.1 ms (14.9–21.6 ms) and median verify time of 16.2 ms (14.3–24.7 ms). Rebenchmark on the deployment host at expected concurrency.
