# CVBuildr Pro 2.6.1 – security and release notes

## Protections implemented

- Passwords use versioned PBKDF2-SHA256 hashes (310,000 iterations). Unknown users incur dummy-hash work, and oversized credentials are rejected before expensive hashing.
- Password reset codes are generated server-side, hashed before persistence, delivered through configured SMTP, rate-limited, limited to verification attempts, expired, and never returned by an API response. Undelivered codes are invalidated.
- Successful password reset revokes refresh sessions and increments the account token version so old access tokens are rejected.
- Access tokens are kept in page memory. Refresh cookies are HttpOnly, SameSite=Strict, scoped to `/api/auth`, and marked Secure in production.
- Refresh rotation includes a short encrypted concurrent-tab recovery window. Logout revokes the token family and access-token session checks enforce immediate logout. Active sessions per account are bounded.
- Login, registration, password recovery, verification, reset completion and refresh endpoints have in-memory IP rate limits. Cookie-authenticated refresh/logout requests require same-origin checks.
- CV HTML is allowlist-sanitized server-side and sanitized again before rendering. Imported CV data is normalized, bounded, and checked for unsafe links/image protocols and invalid CSS colors.
- Personal projects are isolated by user ID, with count and byte quotas. Imported backups are validated, capped and stored as personal projects rather than public examples.
- JSON writes use temporary files and atomic rename. Mutating API requests are serialized in a bounded single-process queue.
- Static-file paths are constrained to the public root (plus allowlisted data assets), reject traversal/dotfiles, and handle HEAD correctly.
- Security headers include a self-only script CSP, frame restrictions, content-type sniffing protection, a restricted permissions policy and production HSTS.
- Production startup requires a stable JWT secret and the parser-based `sanitize-html` dependency. It refuses default admin credentials and validates token-lifetime configuration.
- SMTP uses implicit TLS or requires STARTTLS for non-implicit-TLS connections.

## Install and deployment requirements

1. Run `npm install` in a network-enabled environment. This reconstruction has no `package-lock.json` because the package registry was inaccessible while building; generate and commit a real lockfile, then use `npm ci` in CI/deployment.
2. Review the lockfile and run `npm audit`; resolve or document advisories before production.
3. Use HTTPS and `NODE_ENV=production`; keep `config/.env` outside version control.
4. Set a stable random JWT secret and unique admin credentials. Rotate secrets deliberately because rotation invalidates active sessions.
5. Configure SMTP and verify delivery, TLS, mailbox routing, expiry and failure behavior with a real mailbox.
6. Ensure a reverse proxy preserves host/origin headers used by same-origin checks. Do not trust arbitrary `X-Forwarded-For` values for security decisions.
7. Back up the JSON database and public CV library; test restore procedures.
8. Verify the real server behind production proxy/TLS/mail/storage before accepting user CVs.

## Remaining risks and limitations

- This release has not undergone an independent penetration test. Automated tests do not prove the application is vulnerability-free.
- The active database, mutation queue, session list and rate-limit buckets are process-local JSON/in-memory implementations. Do not run multiple instances against the same JSON file. Migrate to a transactional database and shared session/rate-limit services for production scale.
- `nodemailer` 10.6.1 and `sanitize-html` 2.18.2 are declared as runtime dependencies. They could not be installed or audited in the offline build environment. Production must install dependencies, generate a lockfile and audit packages.
- User-uploaded images may reference external HTTP(S) resources. Consider a server-side image proxy or stricter host policy if external image tracking/privacy is a concern.
- Current-version browser smoke uses the real shipped HTML/CSS/JS with mocked same-origin API responses; backend integration tests exercise the real local HTTP server. This is not full browser end-to-end coverage of real user/admin APIs.
- PDF print regression, real SMTP delivery, production database restore/failover, assistive-technology testing and independent security review remain outstanding.
- Inline styles remain permitted because the editor uses controlled per-document styles/CSS variables. Inline scripts and event-handler attributes are not permitted by active CSP. Do not weaken the script policy or extend the sanitizer allowlist without review.
