# QuizFlow — Local Security Hardening and Regression Audit

**Date:** 16 December 2026  
**Scope:** Provided `QuizFlow_3D_Student_Attempt_Shuffle_FIXED.zip`, FastAPI/API, HTML portal, quiz submissions, teacher/admin access, live quiz, imports, audit/logging, and local setup.  
**Safety:** This is an authorized local source-code audit, **not an external penetration test or proof of complete security**. No production infrastructure was accessed or modified.

## Verification summary

- **59 automated tests passed** (43 existing + 16 additional security regression tests).
- **Local HTTP smoke test passed:** homepage, login page, student quiz HTML, static CSS, `/health`, new-account registration, login, authenticated profile, and rejection of untrusted CORS origin.
- Python source compilation completed successfully.
- Source original SQLite databases and backups verified **unchanged by SHA-256**.
- Tested against an isolated temporary SQLite database; no production data used.

## Confirmed issues fixed

| Severity | Area | Issue and remediation |
|---|---|---|
| Critical | Exam integrity | Active public attempts could request the results endpoint and receive correct answer reviews; results are now blocked until submission. |
| Critical | Exam integrity | Exam-mode attempts could call practice feedback endpoint for correct answers. Correct-answer checking now requires a live, unexpired **practice** attempt. |
| Critical | Admin bootstrap | A pre-registered user with the configured superuser email could be silently promoted to admin. Bootstrap now **refuses** to promote existing accounts; CLI conversion requires explicit `--upgrade-existing`. |
| High | Exam submissions | Submitted attempt payloads could modify saved answers after completion; finished attempts are now immutable. Foreign question IDs and invalid letters are rejected before saving; late submissions cannot introduce new answers. |
| High | Live quiz | Cross-session participant tokens, repeated submissions, and answers to non-current questions could manipulate scores; session binding, one-answer-per-question database uniqueness and current-question checks added. |
| High | Live quiz | Client-supplied time could grant inflated speed bonuses; scoring no longer trusts client timing. Current secure fallback is **600 fixed points per correct answer**. Implement server-side timing before restoring speed bonuses. |
| High | Unauthorized data access | Draft quiz metadata and join codes were obtainable through numeric quiz IDs; details are now restricted to public, published, enabled quizzes or the owner/admin. |
| High | Session security | Password changes did not revoke older JWTs. New JWTs are bound to the current password hash via a keyed fingerprint, so password changes revoke earlier tokens. JWTs must include subject, issue and expiry claims. Existing users must sign in again after installing this release. |
| High | File upload | Uploads were copied without size bounds; requests now have a 12 MiB cap, individual uploads 8 MiB, Office archive expansion checks, and a 300,000-character extraction ceiling. |
| High | CSV exports | Spreadsheet formula injection from student-supplied fields; dangerous leading characters are escaped before export. |
| Medium | Quiz functionality | Quiz creation and updates did not persist selected exam/practice and option/question shuffle settings. These choices are now saved and respected. |
| Medium | Public link host | Host-header manipulation could pollute generated share links; request origins are validated against local/private hosts or configured trusted domains. Production should set `PUBLIC_BASE_URL`. |
| Medium | Web security | Removed default permissive credentialed CORS wildcard, disabled caching of sensitive API/quiz pages, strengthened frame/referrer/content headers, and disabled public API documentation in production. |
| Medium | Auth | Stronger password-change validation, cryptographically strong live/join codes, 8-hour default JWT expiry, safe invalid-token handling, production requirements for a persistent >=32-character secret and lower default debug logging. |
| Medium | Abuse resistance | Added in-process per-IP throttling for authentication, student starts, AI/import calls, and live actions; also bounded integrity-event count/payload. |
| Defense in depth | Dormant import code | Added teacher-ownership checks and safe file handling to an older import route, which is currently not included in the API router. |

## Explicit limitations and remaining important risks

1. **Not a guarantee of absolute security.** No Internet-facing penetration test, fuzz campaign, cross-worker load/DoS test, dependency CVE scan, formal SAST/DAST or third-party audit was performed.
2. **Browser XSS/CSP:** The legacy web portal still has large inline JavaScript and event-handler attributes. A strict `script-src` CSP would currently break navigation. The deployed CSP protects object/base/form/frame use, but **does not fully prevent injected JavaScript**. Refactor to external JS and event listeners, then add strict nonce/hash CSP.
3. **Bearer tokens:** The web client uses browser-accessible token storage. A malicious script could steal an active session. Consider HTTP-only Secure SameSite cookies plus proper CSRF defenses, or carefully designed token/session handling. MFA and device/session management are not implemented.
4. **Multi-worker throttling:** Current counters are **in-memory per process**; a shared CDN/WAF rate limit or Redis-backed counter is needed across multiple replicas. Do not trust unsanitized `X-Forwarded-For` headers from clients.
5. **Guest identity:** Public students have no account verification. A share link acts as a capability; students can enter another person's name/email, and accountless attempts cannot guarantee identity. Sensitive exams need verified identity and stronger exam integrity controls.
6. **Live quiz PINs** use cryptographically generated six-character codes. Students with valid PINs can join freely, as designed. If adversarial classrooms matter, require teacher admission or verified session enrollment.
7. **File parser risk:** Size and archive expansion controls reduce exposure, but parser library vulnerabilities, pathological PDFs/images and OCR timeouts need sandboxed processing and dependency scanning.
8. **Audit trail:** The existing audit logs are application database records, not cryptographically tamper-evident or write-once logs; an administrator with database privileges could modify them. Export to protected append-only audit storage for critical compliance needs.
9. **No user-interface rendering audit:** Chromium/Firefox/WebKit executables are not available in the present environment, so full browser screenshot and interaction tests were not executed. The existing blue–teal UI files and assets remain in place.
10. **Security operations:** No vulnerability disclosure process, backup restoration drill, incident response exercise, or production monitoring/alerting integration was run.

## Production deployment checklist — NOT automatically performed

1. Make and verify a **database backup**; perform a staged migration/test first.
2. Set `ENVIRONMENT=production`, `DEBUG=False`, unique high-entropy `SECRET_KEY` of at least 32 characters, and a **TLS/SSL** protected database URL.
3. Set `PUBLIC_BASE_URL=https://your-real-host.example`; set `TRUSTED_HOSTS` only for additional verified hosts.
4. Explicitly configure `BACKEND_CORS_ORIGINS` without a wildcard; prefer same-origin browser requests.
5. Put the app behind a TLS-terminating reverse proxy with WAF/shared rate limiting, trusted proxy headers, upload quotas, and security alerting.
6. Run `pip-audit`, `bandit`, npm audits where relevant, browser E2E tests, authenticated and anonymous DAST and backup recovery drills before public deployment.
7. Refactor inline JavaScript and storage for a strict script CSP and stronger session security.
8. Re-test live quiz scoring with instructors: speed bonus is deliberately disabled until server-authoritative timestamps are implemented.
9. Inform users they may need to log in again because older JWTs lack the new session fingerprint.
10. Review the full ZIP privately: it retains the original local `quizflow.db` and SQLite backups. **Use the source-only patch for public repositories, not the full data-bearing ZIP.**

## Local run and test

From the extracted `ONLINE QUIZ SYSTEM` directory, run `START_QUIZFLOW.bat` (Windows). It launches the 3D **web** interface, not the legacy CustomTkinter desktop app.

Run regression tests from `ONLINE QUIZ SYSTEM/QuizFlow/backend`:

```bash
python -m pip install -r requirements.txt
python -m pytest tests -q
```

All operations above are local to this audit. No GitHub commit/push or Render/Neon deployment was performed.
