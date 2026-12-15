# Unified Interview PWA — Storage Architecture Decision Record

**Status:** Isolated Vault v2, encrypted backup/restore and preview-first ER migration commit foundation implemented on the integration branch. Independent security review, real-browser acceptance, MST auxiliary-data retention and migration with real source records remain pending. Not approved for real candidate data or production use.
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

MST remains preview-only. If the decrypted RC20 snapshot contains `bank` or `settings`, batch preparation is blocked until archived IDs, custom bank entries, revisions, private Guidance and user settings have a dedicated encrypted retention/import path. Partial MST interview-only transfer is not allowed while auxiliary assets would be left behind.

Migration must preserve original IDs, question IDs and text snapshots, comments, grades/evaluations, timestamps, status, purpose, method, interviewer metadata and module identity. Any field that cannot be mapped exactly must be reported; it must not be silently discarded or synthesized.

## 7. Backup and restore

Implemented in `platform/unified-vault-backup.mjs` and `platform/unified-vault.mjs`:
- Versioned archive format `UNIFIED-SEAFARER-VAULT-BACKUP`, separate from ER and MST legacy formats.
- PBKDF2-HMAC-SHA-256 (650,000 iterations) derives the backup AES-256-GCM key. The archive encrypts the Vault metadata and already-encrypted record envelopes; candidate payloads are not exported in plaintext.
- Archive metadata includes format version, creation time, record count and encrypted payload.
- Inspection verifies the archive authentication tag and snapshot structure. Restore additionally requires the original Vault passphrase, validates all record tags and module schemas, and writes only to an empty target in one transaction.
- Unified Vault migration commit requires a previously saved and re-uploaded backup that matches the exact current destination ciphertext state.
- Wrong backup password, wrong original Vault password, tampered data and non-empty restore target are covered by synthetic tests.

Separate-browser-profile and separate-installation restore rehearsals are still outstanding acceptance gates.

## 8. Remaining acceptance gates before production use

- Threat model and security review of key derivation, key wrapping, nonce generation, lock lifecycle and backup recovery.
- IndexedDB transaction/upgrade tests and interrupted-write recovery tests.
- Adapter-specific schema validation for all four modules.
- Synthetic-data migration round-trip tests for ER CE/EOW and MST RC20.
- Duplicate/conflict tests for Replace Existing / Import as Copy / Cancel.
- Negative tests for tampering, wrong key, unknown module, unsupported schema and corrupted backup.
- Separate-browser-profile backup/restore rehearsal.
- No real candidate data during development or acceptance.

## 9. Explicit non-goals

This implementation does not authorize:
- Changes to the legacy ER database schema, crypto parameters, stored records or write paths in `storage.js`; the only addition is read-only discovery/metadata listing used by the migration preview UI.
- Changes to existing `vault-backup.js`.
- Opening the existing ER Vault under a new multi-module schema.
- Automatic migration, deletion or conversion of legacy data.
- Changes to question banks, profile eligibility, assessment logic, Guidance content or PDF layouts.
- Production release or use with real candidate records.

**Decision state:** Vault v2, encrypted backup/restore and ER preview-first commit code are implemented and covered by synthetic tests. No real legacy candidate records have been migrated. MST auxiliary retention, independent security review, browser/profile restore rehearsal, PDF visual acceptance and owner approval remain open.