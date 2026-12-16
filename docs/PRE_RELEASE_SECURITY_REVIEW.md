# Unified Seafarer Interview PWA — Pre-release Security Review

**Review type:** Internal source-level review; not an independent security audit or penetration test.  
**Review date:** 15 December 2026.  
**Reviewed branch:** `unified-seafarer-integration-audit`.  
**Reviewed commit before remediation:** `ff884b7e58eec5fc47c88f29f1e901130465857c`. Remediation commits follow on the same branch.  
**Release state:** Draft / pre-release. No production merge, Pages deployment, or real-data migration is authorized.

## 1. Scope

The review sampled the following security-sensitive areas:

- `platform/unified-vault.mjs` — Vault key derivation, authenticated encryption, lock/unlock, record/private-asset persistence and migration transaction.
- `platform/unified-vault-backup.mjs` — encrypted backup envelope, verification and restore boundary.
- `platform/legacy-mst-reader.mjs` and `platform/legacy-migration-preview.mjs` — legacy read-only access and preview handling.
- `platform/legacy-migration-apply.mjs` — explicit migration resolution validation and batch preparation.
- `platform/private-guidance.mjs` — private Guidance validation and separation from candidate records.
- `platform/interview-register-controller.mjs` — session-scoped register projection and lock-time clearing.
- `unified-app.mjs` — DOM rendering sinks, user-supplied text escaping, report-window handling and network calls.
- `service-worker.js` — online-only request handling.

This was a targeted manual review of source files, not a complete line-by-line audit of every dependency, build artifact, browser runtime, hosting configuration or threat surface.

## 2. Positive controls observed

1. **Vault cryptography:** the Vault uses PBKDF2-HMAC-SHA-256 with 650,000 iterations to derive an AES-256-GCM key-wrapping key. A random 256-bit data key is wrapped using AES-GCM with a 96-bit random IV and authenticated additional data. The raw master-key byte buffer is cleared after import into a non-extractable CryptoKey.
2. **Encrypted records:** candidate/interview records and private assets are encrypted before persistence. The register is a minimal in-memory projection and is cleared on Vault lock.
3. **Backup protection:** backup files contain Vault metadata and already-encrypted record/private-asset envelopes inside a separate PBKDF2/AES-GCM encrypted archive. Restore validates the backup and is restricted to an empty target Vault.
4. **Migration safeguards:** ER and MST source readers are designed as read-only. Migration requires explicit per-record resolutions; unsupported records are blocked or left for review. MST legacy bank/settings are retained as encrypted, inactive assets rather than applied automatically.
5. **Private Guidance:** Guidance is validated against module banks and stored in separate private Vault assets. Public Question Bank files do not contain the private Guidance payloads.
6. **DOM output:** the inspected user-controlled values rendered through `innerHTML` are escaped by the shared `esc()` helper. Candidate fields and comments are rendered through escaped input/textarea helpers. The register projection intentionally excludes candidate identifiers and interview answers/comments.
7. **Network model:** the app is online-only. The Service Worker does not cache application assets or interview data; it delegates GET requests to the network with `cache: no-store`.

## 3. Findings and release actions

### SEC-01 — Security headers / Content Security Policy

**Severity:** Medium  
**Status:** Partially mitigated — application CSP added; hosting headers remain open.

A restrictive baseline CSP meta policy is now included in `unified.html`; inline JavaScript was removed and Service Worker registration moved into the same-origin ES module. Inline CSS remains permitted because the approved report renderers use an `about:blank` print document with embedded styles; the policy does not permit inline scripts. Browser acceptance asserts the CSP and absence of inline scripts. A meta policy cannot enforce `frame-ancestors` and does not replace HTTP response headers.

**Remaining before production:** enforce CSP via HTTP response headers, including `frame-ancestors 'none'` (or owner-approved framing policy), and set `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, HTTPS and HSTS. The meta CSP is defense in depth only. Do not add broad `unsafe-eval` allowances.

### SEC-02 — GitHub Actions dependencies use mutable major-version tags

**Severity:** Medium  
**Status:** Mitigated in current workflows; periodic maintenance required.

The active Unified workflows now pin `actions/checkout`, `actions/setup-node` and `actions/upload-artifact` to full commit SHAs and use the fixed `ubuntu-24.04` runner image. A weekly GitHub Actions Dependabot update policy has also been added at `.github/dependabot.yml`.

**Remaining:** review Dependabot update PRs before adoption, and review npm package lock strategy and exact CI tool versions on a recurring basis.

### SEC-03 — Browser-side Vault threat-model boundary

**Severity:** Medium  
**Status:** Open — operational control and owner acknowledgement.

Encryption at rest protects the local IndexedDB contents while the Vault is locked. It cannot protect decrypted data while the Vault is unlocked from a compromised browser origin, malicious extension, compromised endpoint/OS, browser debugging access or an authorized user with access to the unlocked session. A public static app also cannot make its client code secret.

**Required before production:** document the trusted-device/browser requirements, lock the Vault when unattended, restrict browser extensions and endpoint access, use HTTPS from a trusted origin, and ensure operational users understand that browser-side encryption is not protection against a compromised endpoint.

### SEC-04 — Legacy MST four-digit PIN is weak by design

**Severity:** Medium  
**Status:** Mitigated for new storage; residual migration risk.

The legacy RC20 source uses a four-digit PIN. The Unified Vault does not inherit this credential model; the PIN is used only in memory to decrypt the legacy source through the read-only migration adapter.

**Required before any real migration:** perform migration only on a trusted, controlled device; do not reuse the legacy PIN as the Unified Vault passphrase; keep the source database untouched; verify the encrypted destination backup; and clear the migration UI/session after completion. This review does not establish the strength of an individual legacy PIN.

### SEC-05 — Passphrase quality is not measured beyond minimum length

**Severity:** Low  
**Status:** Partially mitigated — operator guidance added; no entropy estimator.

The Vault and backup continue to enforce a minimum passphrase length of 12 characters for compatibility. The login/backup guidance and Russian operator guide now recommend a unique randomly generated passphrase of at least 16 characters, stored in a password manager, and explicitly prohibit reuse of the legacy MST PIN. A length check does not establish entropy.

**Remaining:** owner/security reviewer must decide whether to retain the 12-character compatibility floor or introduce a stricter policy in a separately versioned release. Store backup credentials separately from backup files.

## 4. Release decision

**Internal review outcome: conditional pre-release only.** The sampled implementation demonstrates several appropriate controls for a client-side, local encrypted Vault, and no direct DOM injection issue was identified in the inspected rendering paths. The findings above remain open and require documented disposition before production use.

This review is not an independent security sign-off. It does not include penetration testing, dependency vulnerability scanning, cryptographic design validation by a specialist, browser-extension testing, hosting-header verification, or a formal privacy/legal assessment.

Production merge, deployment, and migration of real candidate data remain blocked pending:

1. independent security/threat-model review and owner acceptance of residual risks;
2. production HTTP security headers for SEC-01; formal operational controls for SEC-03/04; and explicit acceptance of remaining SEC-05 limitations;
3. explicit owner authorization for production release and real-data migration.
