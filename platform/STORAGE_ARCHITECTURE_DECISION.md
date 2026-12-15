# Unified Interview PWA — Storage Architecture Decision Record

**Status:** Isolated Vault v2, encrypted backup/restore, preview-first ER/MST migration, encrypted MST auxiliary retention and online-only PWA installability are implemented on the integration branch. Chromium, mobile, PDF and separate-profile restore acceptance passed. Independent security review, cross-browser acceptance and owner authorization remain pending. Not approved for real candidate data or production use.
**Scope:** New shared storage for CE, EOW, OOW and MST interview records.
**Legacy boundary:** Existing ER and Master RC20 stores remain independent and must not be opened for write by the unified platform.

## 1. Observed legacy storage constraints

The ER baseline uses IndexedDB database `engine-dept-interview-phase1`, database version 1, with `meta` and `sealed` object stores. Encrypted records are authenticated with AES-GCM additional authenticated data derived from record ID, module ID and schema version. Current record validation and backup validation explicitly allow only CE and EOW. The current production Vault derives a wrapping key with PBKDF2-HMAC-SHA-256 and wraps the existing random AES-GCM master key; it does not rewrite sealed records during that transition.

The existing implementation is therefore an Engine legacy store, not a multi-module repository. Adding OOW/MST to its module allow-list would not constitute a safe migration or unified-storage design.

## 2. Implemented storage foundation

Create a new, separately named IndexedDB database for the unified platform:

- Database: `unified-seafarer-interview`
- Initial database version: `1`
- Object stores: `meta`, `sealedRecords`, `migrationLedger`
- Do not reuse or rename `engine-dept-interview-phase1`.
- Do not open legacy stores with `readwrite` mode during inspection or migration preview.
- Do not delete, clear, overwrite or auto-upgrade legacy databases.

The isolated database and object-store layout are implemented in `platform/unified-vault.mjs`. The implementation is deliberately separate from the legacy ER and MST stores. Implementation does not constitute security approval or production acceptance.

## 3. Encrypted record envelope

Each record in `sealedRecords` should have a clear, non-sensitive envelope:

| Field | Purpose |
|---|---|
| `recordId` | Immutable unique record key |
| `moduleId` | CE / EOW / OOW / MST |
| `profileId` | Adapter-owned profile identifier |
| `schemaVersion` | Version of the encrypted payload schema |
| `iv` | Unique AES-GCM nonce for this encryption operation |
| `ciphertext` | Authenticated encrypted payload |
| `createdAt` | Creation timestamp |
| `updatedAt` | Last successful update timestamp |

The authenticated additional data must bind at least `recordId`, `moduleId` and `schemaVersion`; the implementation review must also decide whether `profileId` and a platform format/version identifier are bound. Changing identity metadata must invalidate authentication rather than silently reclassify a record.

Candidate names, contact details, interview answers, grades, comments and Auditor Guidance must remain inside the encrypted payload. Do not place candidate-identifying information in IndexedDB keys, indexes, filenames, logs, telemetry or backup filenames.

## 4. Module isolation

- The platform lifecycle may store and retrieve records only through a registered module adapter.
- Each adapter validates its own payload schema and module/profile compatibility before encryption and after decryption.
- CE/EOW/OOW/MST banks, selection rules, grades, conclusions and PDF renderers remain module-owned.
- Private Auditor Guidance uses a separate encrypted namespace and interviewer-only authorization/display path. It is never copied into candidate records or public bank files.
- A record tagged with an unknown module, unsupported schema, malformed envelope or invalid authentication tag must be quarantined for review; do not silently coerce it into another module.

## 5. Key management requirements

- Use Web Crypto API authenticated encryption; AES-GCM is the current legacy primitive, but parameters and key lifecycle require a fresh security review before implementation.
- Never persist a plaintext master key in localStorage, sessionStorage, IndexedDB metadata or application source.
- Do not inherit the Master RC20 four-digit PIN design.
- Production unlock must use a reviewed key-wrapping design, strong passphrase policy, explicit recovery/backup process and documented KDF parameters.
- Development convenience mode, if retained, must be visibly marked non-production and must not be confused with protected production storage.
- Clear in-memory key references on lock/logout where practical; document browser limitations around guaranteed memory zeroization.

## 6. Migration protocol — preview-first ER commit foundation

Separate read-only source adapters are required for:
1. ER legacy database `engine-dept-interview-phase1` (CE/EOW).
2. Master RC20 legacy local storage/database (MST).

OOW has no legacy PWA store identified in the audited integration package; do not invent one.

**Implemented ER path:**
1. `storage.js` exposes narrow read-only helpers to detect an existing legacy database through `indexedDB.databases()` and list only encrypted record metadata. The Unified PWA checks the database exists before opening it.
2. The operator unlocks the original Development, Production or Legacy ER Vault. The source key is used only in memory.
3. The adapter opens only `interview:*` records after successful unlock. Guidance keys and other legacy metadata are not copied.
4. The preview validates source keys, module identity, record schema and current module adapter rules, then reports ready items, conflicts and records requiring review.
5. Every record requires an explicit action: Import, Replace Existing, Import as Copy or Cancel / Skip. Replace Existing cannot change module, profile or creation identity. Import as Copy receives a new ID.
6. The operator creates and saves an encrypted Unified Vault backup, then selects that exact backup file and enters its backup passphrase at commit.
7. The commit checks the backup's Vault metadata and ciphertext envelopes against the current destination state. A stale backup is rejected.
8. New records, replacements and a privacy-minimized migration ledger are written in one IndexedDB transaction. A repeated migration ID is rejected. The original ER database is never written, upgraded or deleted.

MST RC20 uses a separate read-only adapter for the original `master-interview-v1` IndexedDB database (version 1; `meta` and `sealed` stores). The adapter verifies the original four-digit PIN and original PBKDF2/AES-GCM `MST1:<id>` contract after safe `indexedDB.databases()` discovery. It never creates, upgrades, writes, clears or deletes the legacy database. Interview records and the `bank` / `settings` auxiliary payloads are previewed separately. Auxiliary payloads are atomically retained as encrypted private assets (`legacy-mst-retained:bank`, `legacy-mst-retained:settings`) in the Unified Vault, marked `retained_only_not_applied`; they are not merged into the current public bank or active settings. Partial interview-only transfer is not permitted when auxiliary payloads exist.

Migration must preserve original IDs, question IDs and text snapshots, comments, grades/evaluations, timestamps, status, purpose, method, interviewer metadata and module identity. Any field that cannot be mapped exactly must be reported; it must not be silently discarded or synthesized.

## 7. Backup and restore

Implemented in `platform/unified-vault-backup.mjs` and `platform/unified-vault.mjs`:
- Versioned archive format `UNIFIED-SEAFARER-VAULT-BACKUP`, separate from ER and MST legacy formats.
- PBKDF2-HMAC-SHA-256 (650,000 iterations) derives the backup AES-256-GCM key. The archive encrypts the Vault metadata and already-encrypted record envelopes; candidate payloads are not exported in plaintext.
- Archive metadata includes format version, creation time, record count and encrypted payload.
- Inspection verifies the archive authentication tag and snapshot structure. Restore additionally requires the original Vault passphrase, validates all record tags and module schemas, and writes only to an empty target in one transaction.
- Unified Vault migration commit requires a previously saved and re-uploaded backup that matches the exact current destination ciphertext state.
- Wrong backup password, wrong original Vault password, tampered data and non-empty restore target are covered by synthetic tests.

Separate-browser-profile restore was verified in Chromium with a clean IndexedDB profile and a downloaded encrypted backup. Cross-browser testing beyond Chromium remains outstanding.

## 8. Remaining acceptance gates before production use

- Threat model and security review of key derivation, key wrapping, nonce generation, lock lifecycle and backup recovery.
- IndexedDB transaction/upgrade tests and interrupted-write recovery tests.
- Adapter-specific schema validation for all four modules.
- Synthetic-data migration round-trip tests for ER CE/EOW and MST RC20, including encrypted retention and retrieval of legacy MST bank/settings assets.
- Duplicate/conflict tests for Replace Existing / Import as Copy / Cancel.
- Negative tests for tampering, wrong key, unknown module, unsupported schema and corrupted backup.
- Cross-browser acceptance beyond Chromium.
- No real candidate data during development or acceptance.

## 9. Explicit non-goals

This implementation does not authorize:
- Changes to the legacy ER database schema, crypto parameters, stored records or write paths in `storage.js`; the only addition is read-only discovery/metadata listing used by the migration preview UI.
- Changes to existing `vault-backup.js`.
- Opening the existing ER Vault under a new multi-module schema.
- Automatic migration, deletion or conversion of legacy data.
- Changes to question banks, profile eligibility, assessment logic, Guidance content or PDF layouts.
- Production release or use with real candidate records.

**Decision state:** Vault v2, encrypted backup/restore and ER/MST preview-first commit code are implemented and covered by 104 passing CI tests. MST legacy bank/settings are retained as encrypted inactive assets and included in backup/restore. Chromium, mobile, PDF visual and independent-profile restore acceptance passed. No real legacy candidate records have been migrated. Cross-browser acceptance, independent security review and owner approval remain open. PWA installation is supported; offline use is intentionally not supported.

## MST RC20 migration implementation update — 15 December 2026

- The original RC20 source database is `master-interview-v1`, version 1, with `meta` and `sealed` stores. The source adapter opens it only after safe database discovery; if `indexedDB.databases()` is unavailable or the schema is unsupported, it refuses to open the source.
- The legacy four-digit PIN is accepted only for read-only decryption of the old source. It is never copied, stored or reused as the Unified Vault credential.
- The original `bank` payload (custom questions, archived IDs, revision history, private Guidance, reserved IDs and activity overrides) and `settings` payload are retained as separate encrypted private assets. They remain inactive and are not applied to the public bank or current settings.
- The migration batch encrypts these assets before commit and writes them with interview records and the migration ledger in one transaction. Asset collisions, invalid metadata, oversized payloads, stale backups and duplicate migration IDs abort the commit.
- Historical MST question snapshots are accepted only when an exact approved source match is found in the current public bank or the retained legacy bank/revision history. Unsupported rank/purpose combinations and unmatched snapshots remain review-only; no source values are inferred.
