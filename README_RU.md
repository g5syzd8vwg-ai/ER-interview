# Engine Department Interview PWA

## Current release candidate

- Branch: `feature/production-vault-backup-restore`
- Release candidate commit: `e40534781255fcada640b067b91d3db0a51a4d12` (Stage 3 acceptance work continues on this branch).
- Unified interview workspace for Chief Engineer (CE) and Engine Watchkeeping Officer (EOW).
- Local browser storage only. No server-side account or synchronization is configured.
- Do not use real candidate data until browser acceptance, security review, backup/restore acceptance, and release approval are complete.

## Modules and question banks

| Module | Sections | Questions | Revision |
|---|---:|---:|---|
| CE | 14 | 700 | Form 001 CE - Rev.2 / Dec.2026 |
| EOW | 9 | 662 | Form 001 EOW – Rev.2 / 12-2026 |

CE interview profiles: Chief Engineer initial, Second Engineer initial, promotion to Second Engineer, promotion to Chief Engineer.

EOW interview profiles: Second, Third, and Fourth Engineer watchkeeping.

EOW sections 8–9 retain rank-specific eligibility:
- Second Engineer: questions 01–50
- Third Engineer: questions 51–100
- Fourth Engineer: questions 101–150

CE selection uses active approved questions. EOW selection uses the module bank and applies the rank ranges in sections 8–9.

## Interview lifecycle

- Create an interview with one eligible question per section.
- Replace a question only within its section and eligible rank range.
- Replacing a question clears only that question's comment and evaluation.
- Enter candidate details, previous contracts, experience, comments, evaluations, conclusion, and remarks.
- Save Draft manually; autosave is enabled.
- Mark Completed; completed interviews remain editable.
- Interview register separates In progress and Completed / Past interviews.
- Interview records are encrypted in the local IndexedDB Vault.

## Auditor Guidance

Private CE and EOW Auditor Guidance are imported separately into the unlocked Vault. Guidance is not part of the public question-bank JSON files and is not included in the public PWA package.

- CE guidance import expects the approved `CE-PRIVATE-AUDITOR-GUIDANCE` format and validates all 700 question IDs and question text.
- EOW guidance import expects `engine_interview_private_guidance_import_v1`, validates all 662 IDs, required guidance fields, and rank-specific evaluation guidance.
- Stored records use separate encrypted IDs: `private-guidance-CE` and `private-guidance-EOW`.

Keep the original private guidance JSON files in an access-controlled location. Do not commit them to this public repository or include them in a distributable ZIP.

## Vault security and data preservation

### Development Vault

Development mode stores the random AES-256-GCM master key locally in IndexedDB under `development-key`. This is a development convenience, not production-grade protection. Do not store real candidate data in Development mode.

### Production Vault

Production migration wraps the existing random master key using a passphrase-derived AES-256-GCM key (PBKDF2-HMAC-SHA-256, 650,000 iterations). The existing encrypted interview and guidance records are verified before migration and are not re-encrypted. The metadata update and deletion of the development key occur in one IndexedDB transaction.

Use a strong, unique passphrase of at least 12 characters. If the passphrase is lost and no valid backup is available, local encrypted records may become unrecoverable.

### Encrypted JSON backup and restore

- Backup uses PBKDF2-HMAC-SHA-256 (650,000 iterations) and AES-256-GCM.
- The archive contains encrypted Vault records and the master key only inside authenticated ciphertext.
- Store the backup file and its passphrase separately.
- Restore verifies the archive password, authentication tag, master key, and every encrypted record before writing.
- Restore is permitted only into an empty browser Vault. The target metadata and records are written in one transaction; existing data is not overwritten.
- The current import safety limit is 100 MB.

A successful automated test is not a substitute for a user-controlled backup and restore rehearsal in separate browser profiles.

## PDF reports

The application has separate CE and EOW report generators using the shared print engine.

- CE report footer: `Form 001 CE - Rev.2 / Dec.2026`; 3-page A4 portrait layout.
- EOW report footer: `Form 001 EOW – Rev.2 / 12-2026`; 2-page A4 portrait layout.
- Reports use the embedded Intercrewing logo and Times New Roman print styling.
- PDF generation opens a print window; allow pop-ups for the application origin.

Final visual acceptance of the generated PDFs in target browsers/printers remains a release gate. Automated syntax and Vault tests do not validate pagination or print rendering.

## Installation, network, and offline limitations

Serve the application from an HTTPS origin or a local HTTP development server. Do not open `index.html` through `file://`; ES modules and IndexedDB require an origin.

**Offline support is currently disabled.** The current development build removes existing Service Worker registrations and caches to prevent stale code. The current manifest has no application icons. The stylesheet also imports web fonts from Google Fonts. Therefore:
- do not claim offline operation or installability acceptance;
- do not rely on cached assets for operational use;
- restore and validate a production Service Worker, icons, and local font strategy before declaring PWA/offline readiness.

## Automated checks and release status

The CI workflows currently perform JavaScript syntax checks, JSON validation, Vault cryptography/lifecycle tests, and source-package creation.

The latest Vault test run passed all 6 tests:
- encrypted backup round-trip, including synthetic private Guidance;
- wrong backup passphrase rejected;
- tampered ciphertext rejected;
- unsupported archive version rejected;
- malformed JSON rejected;
- Development → Production → encrypted backup → restore lifecycle, including refusal to overwrite a non-empty target.

The PWA source ZIP was built and uploaded as a GitHub Actions artifact.

**Not yet accepted:** real-browser UI regression, restore in a separate browser profile, CE/EOW end-to-end interview workflows, visual PDF pagination, mobile layout, and production Service Worker/offline behavior.

Do not merge to `main`, deploy, or enter production candidate data until the Stage 3 acceptance report records the required browser checks as PASS and the release is explicitly approved.

## Development and test notes

- The automated lifecycle test uses synthetic CE/EOW interviews, synthetic Guidance, and a synthetic interviewer profile.
- The tests use `fake-indexeddb` under Node.js; they do not simulate browser UI, print rendering, service-worker lifecycle, or actual browser download behavior.
- The current Vault database name and version remain `engine-dept-interview-phase1`, version 1. Existing Vault data must not be reset or deleted as part of acceptance.
