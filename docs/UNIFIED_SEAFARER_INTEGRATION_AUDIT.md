# Unified Seafarer Interview PWA — Integration Audit

**Status:** Source audit and module-contract definition; no application integration or production release.
**ER baseline:** `main` at `c791b98006100232fe3a0ae7176cb03e9fcaf12e` (15 Dec 2026).
**Working branch:** `unified-seafarer-integration-audit`.
**A1 decision update:** owner-confirmed profile decisions recorded in commit to follow.
**A2 status:** module registry, lifecycle foundation and isolated manifest-driven dashboard preview committed. The preview is not integrated into the legacy UI and has no Vault, bank, interview-launch or PDF connection. CI and browser acceptance remain required.
**Rule:** preserve all source applications and approved data packages unchanged. Do not use real candidate data.

## 1. ER baseline inventory

| Area | Current source | Observed responsibility | Reuse decision |
|---|---|---|---|
| Shell / dashboard / editor | `index.html`, `app.js`, `styles.css` | CE/EOW selection, profile selection, interview lifecycle, register, interviewer profile, Guidance import | Reuse lifecycle patterns and neutral UI components; replace engine-specific navigation with module registry. |
| Public banks | `data/ce-question-bank.json`, `data/eow-question-bank.json` | CE (14 / 700), EOW (9 / 662) | Keep as immutable, separate module assets. |
| Profiles | `data/profiles.json` | Four CE profiles; three EOW watchkeeping profiles | Preserve source profile IDs and eligibility rules. |
| Vault | `storage.js`, `vault-backup.js`, `vault-bootstrap.js` | IndexedDB encrypted records, Development/Production Vault lifecycle, backup/restore | Reuse only after security and browser acceptance; current database is engine-specific legacy source. |
| Private guidance | Vault IDs `private-guidance-CE`, `private-guidance-EOW` | Separately imported encrypted material | Never place in public banks, public ZIPs or candidate-facing output. |
| CE report | `ce-report.js` | CE-specific three-page A4 report | Dedicated renderer. |
| EOW report | `eow-report.js` | EOW-specific two-page A4 report | Dedicated renderer. |
| Print primitives | `print-common.js` | Shared logo, print CSS, print-window lifecycle | Reuse neutral primitives only; preserve form-specific layouts. |

## 2. Audited module contracts

### 2.1 CE — Engine

- Four supported profiles in ER source: Chief Engineer Initial; Second Engineer Initial; Promotion to Second Engineer; Promotion to Chief Engineer.
- 14 competencies / 700 approved questions.
- One random eligible question per competency; manual replacement is confined to that competency.
- Replacing a question clears only that competency's comment and grade.
- Manual grades: Excellent, Very Good, Good, Satisfactory, Below Satisfactory.
- Official footer: **Form 001 CE — Rev.2 / Dec.2026**. Any Dec.2027 string in the source package is a known print/year typo and must not be propagated.
- Three-page A4 CE-specific report renderer.
- Private CE Auditor Guidance is imported separately into encrypted Vault storage; it is not a public bank asset.

### 2.2 EOW — Engine

- Three source profiles: Second Engineer, Third Engineer and Fourth Engineer Watchkeeping.
- 9 sections / 662 questions.
- One question per section; replacement is confined to the same section.
- Sections 8–9 have rank-specific eligibility: Second Engineer 01–50; Third Engineer 51–100; Fourth Engineer 101–150. Sections 1–7 are not rank-filtered in the audited baseline.
- Manual evaluation labels in the ER implementation: Excellent, Very Good, Good, Satisfactory, Below Satisfactory.
- Official footer: **Form 001 EOW — Rev.2 / 12-2026**. Stale bank metadata Rev.1 / 09-2026 must not override the approved report revision.
- Two-page A4 EOW-specific report renderer.
- Private EOW Auditor Guidance must be imported separately into encrypted Vault storage and excluded from public JSON and public build artifacts.

### 2.3 OOW — Deck

**Authoritative Library artifacts inspected**
- `OOW_Interview_Question_Bank_14_Sections_v1.0.json`
- `OOW_Interview_Question_Bank_JSON_Schema_v1.0.json`
- `OOW_Interview_Question_Bank_Integration_Types_v1.0.ts`
- `OOW_PWA_Question_Bank_Integration_Spec_v1.0.md`
- `4. INTERVIEW FORM OOW(2).docx` (Form 001 OOW Rev.1 / 09-2026)

**Bank contract**
- Schema: `oow_interview_unified_question_bank`, version `1.0.0`; bank ID `FORM-001-OOW-REV1-2026-09`.
- Audience explicitly recorded in the bank: Second Officer, Third Officer, Promotion OOW.
- 14 owner-approved sections; 700 approved and active questions; 50 per section.
- Per section: 25 Knowledge Check and 25 Scenario-Based; totals 350 / 350.
- IDs follow `OOW-NN.NN`, are immutable primary keys and must never be recycled.
- Eligible question filter is strictly `status === "approved" && active === true`.
- Question record retains source section string, nullable topic, exact question wording, type, approval/active state, original answer-time value, recommended answer-time range and six Auditor Guidance fields.
- Recommended UI answer times: Knowledge Check 15–30 seconds; Scenario-Based 30–60 seconds. Original source answer-time values must remain unchanged.
- Select and store interview-specific candidate comments/evaluations separately from the read-only master bank.

**Guidance privacy**
- Six fields: `expected_answer`, `key_points_to_verify`, `auditor_hint`, `follow_up_question`, `critical_error_red_flag`, `reference`.
- Auditor-only. Do not show to candidate, print in official Form 001, auto-write comments or auto-assign grades.
- Library contains a separate private OOW Guidance import file. Treat it as restricted input for encrypted Vault import; never copy Guidance into the public question-bank JSON or a distributable public build.

**Form / interview behavior**
- Form 001 OOW Rev.1 / 09-2026 identifies 2nd and 3rd Officer initial interview and promotion.
- Form has 14 questionnaire topics, interview points, candidate details, last three contracts, conclusion YES/NO, remarks, purpose Newcomer/Promotion and method Office/Web Camera/Telephone.
- The integration package states it is data contract only; it does not prescribe a PWA database, lifecycle, PDF renderer or deployment. Those must be implemented as an OOW-owned adapter, not inferred from CE/EOW.

### 2.4 Master / Chief Officer — Deck

**Authoritative Library artifacts inspected**
- `Master_Interview_PWA_V1_GitHub_Pages_RC20(1).zip`
- `Form_001_MST_Interactive.xlsx`
- `2 INTERVIEW FORM Master_CO promotion(1).docx`
- `Seafarer_Interview_Checklist.xlsx`
- `MST_Question_Bank_Audit_2026-11-10.json`

**PWA RC20 source facts**
- App title: Master Interview; official form revision shown in PWA: Form 001 MST Rev.2 / 11-2026.
- Public seed bank: 658 approved question records; 609 active for random selection; 49 approved/inactive.
- 15 Form 001 questionnaire sections. The PWA `sections.json` maps form items to bank section numbers; form item 10 maps to bank section 11, item 11 to 12, item 12 to 13, item 13 to 10, and items 14–15 to 14–15. Preserve this mapping exactly.
- The 25 IMSBC supplement entries are owner-approved/inactive; four are marked as requiring additional current-Code validation. They must not be silently activated.
- One random active question is selected for each of the 15 form sections. Interview snapshot stores question ID, exact text, revision, comment and grade.
- Grade labels: Excellent, Very Good, Good, Satisfactory, Below Satisfactory.
- PWA stores last three contracts, five initial-assessment fields, 13 inspection-experience rows, questionnaire, YES/NO conclusion, remarks, purpose, method and interviewer.
- Purpose values: Newcomer / Promotion. Method values: Office face-to-face / Web Camera / Telephone.
- Rank selector values in the audited RC20 code: Master; Chief officer; promotion to Master; promotion for Chief officer. These are rank field options, not a proven four-module profile matrix.
- PWA provides a detailed annex toggle for 15 questions, off by default; main PDF renderer is separate from CE/EOW renderers.
- RC20 is a legacy PWA baseline to adapt, not to copy wholesale. Its four-digit PIN is explicitly warned as weak against offline brute force; do not inherit that security model into Unified Vault.

**Bank governance**
- The bank audit and RC20 UI distinguish 658 Approved / 609 Active / 49 Inactive.
- The 609 active pool is the owner-fixed random-selection target.
- The 25 IMSBC supplement records are among approved records but remain inactive; preserve this state.
- Do not change 609/658/49 counts, reactivate inactive IDs, alter the section mapping or silently reconcile counts without explicit owner approval.

**Form scope**
- Form 001 MST Rev.1 / 09-2026 document says it is used for Master initial interview and Chief Officer promotion. The PWA RC20 uses Form 001 MST Rev.2 / 11-2026.
- The interactive Excel form includes previous three contracts, five initial-assessment areas, 13 inspection/experience rows, 15 questionnaire topics, conclusion and remarks.
- The checklist adds critical competencies and behavioral/leadership assessment dimensions. It is a supplementary checklist source and must not silently replace the official Form 001.
- Owner-confirmed A1 decision: implement one MST module with rank and interview-purpose selection. Master Initial and Chief Officer Promotion are selectable combinations within that module; retain one 15-section bank and the dedicated MST report renderer. Do not create duplicate banks or renderers.

## 3. Verified profile matrix and unresolved profile labels

| Module | Source-supported audience / use | Implementation profile status |
|---|---|---|
| CE | Chief Engineer Initial; Second Engineer Initial; Promotion to Second Engineer; Promotion to Chief Engineer | Four explicit profiles in source code/config |
| EOW | Second / Third / Fourth Engineer Watchkeeping | Three explicit profiles in source config; do not invent extra initial/promotion variants |
| OOW | Second Officer and Third Officer; Newcomer/Initial and Promotion purposes | Two rank profiles (Second Officer, Third Officer); Initial/Promotion is a separate purpose selector. Use adapter-owned profile IDs; do not fabricate bank IDs |
| Master | Master Initial; Chief Officer Promotion | Form scope explicit; RC20 rank and purpose fields exist, but require exact profile mapping before menu implementation |
| CO | Owner confirms mapping to Chief Officer | Treat CO as the Chief Officer position within the MST module; do not create a separate Question Bank or independent module solely for this label |

## 4. Unified module interface (implemented contract)

Each adapter must independently provide:
- `moduleId`, department, display label, source/form revision, profile manifest;
- bank loader, schema version, source checksum and immutable ID policy;
- eligibility predicate, per-section selection and replacement functions;
- candidate/interview record schema and validation;
- assessment labels, scoring semantics and conclusion rules;
- private Guidance import schema, validation and encrypted storage namespace;
- storage namespace, record schema version and legacy migration adapter;
- dedicated PDF renderer, page/layout expectations and visual regression fixtures;
- module-specific test suite.

Shared platform services may provide navigation, register/search, common lifecycle orchestration, encrypted storage primitives, backup/restore framework and neutral print utilities. They must not own or override module question selection, eligibility, scoring, conclusion or form layout.

## 5. Cross-cutting implemented architecture

1. **Unified shell:** dashboard, department/module/profile routing, interview register, search and common navigation.
2. **Common lifecycle service:** create/open/edit, autosave, Draft/Completed, archive/register and deletion controls.
3. **Module-owned domain logic:** independent selection, eligibility, assessment, conclusion and report behavior.
4. **Versioned encrypted storage:** module-tagged records, schema versions, authenticated encryption, backup/restore and explicit migration adapters.
5. **Private material boundary:** encrypted Guidance records, interviewer-only display and no public distribution.
6. **Independent report pipeline:** CE, EOW, OOW and Master/Chief Officer renderers remain separate. Common print utilities may be shared.
7. **Validation/release gates:** schema tests, bank integrity, migration round-trip, browser acceptance, PDF visual comparison, mobile layout, security review and PWA installability checks; offline use is intentionally not supported (online-only).

## 6. Migration and data safety requirements

- Preserve legacy payloads, IDs, question IDs/text, comments, grades/evaluations, timestamps, status and module identity.
- Build read-only legacy inspection and migration preview before any write.
- Provide encrypted pre-migration backup and verify restore independently.
- Detect duplicate IDs and require explicit Replace Existing / Import as Copy / Cancel.
- Never reset or overwrite a legacy Vault automatically; never delete the original Vault as part of migration.
- Do not use real candidate records during development or acceptance.
- Keep candidate records and backups out of public GitHub, Actions artifacts and public ZIPs.
- Treat `engine-dept-interview-phase1` and Master RC20 storage as separate legacy sources requiring separate migration adapters.
- Master RC20's four-digit PIN security is insufficient as the target unified security design.

## 7. ER release blockers inherited by any reuse — current disposition

Historical ER Stage 3 findings were subsequently addressed by the Unified branch: Chromium browser tests now cover four module workflows, PDF generation, mobile layout, manifest/service-worker registration and independent browser-profile backup/restore. Offline use remains intentionally unsupported. Cross-browser functional acceptance in Firefox and WebKit has passed; pixel-level print comparison and independent security review remain open. The baseline remains **pre-release**, not production-accepted.

Master RC20 also requires independent review of its weak PIN design, legacy storage and PDF/browser behavior before any migration or reuse. Do not use its local vault as the unified security baseline.

## 8. Owner-confirmed A1 decisions

The owner explicitly confirmed the following decisions on 15 Dec 2026:

1. **CO = Chief Officer.** CO is the English abbreviation for Chief Officer and is used as the position label in the MST module; no separate CO bank/module is created.
2. **Master / Chief Officer = one MST module.** The module exposes rank and interview-purpose choices. Master Initial and Chief Officer Promotion are valid combinations under the same MST module, retaining the existing 15-section bank, bank mapping, and dedicated MST report renderer.
3. **OOW = two rank profiles.** The module exposes Second Officer and Third Officer. Initial/Promotion is a separate interview-purpose choice, not duplicated into four independent profile entries. Bank IDs and source audience semantics remain unchanged.

These are menu/profile architecture decisions only. They do not authorize changes to question banks, question eligibility, assessment logic, source form revisions, or PDF layouts.

## 9. Implementation sequence

- **A0 — Source freeze:** retain ER baseline and approved source packages unchanged. Complete.
- **A1 — Contract definition:** source audit and owner decisions recorded. Complete.
- **A2 — Unified shell skeleton:** module registry, lifecycle abstraction and isolated dashboard preview implemented; legacy UI integration, browser acceptance and storage design remain open.
- **A3 — Engine adapters:** integrate CE and EOW independently; run bank and report regression checks.
- **A4 — Deck adapters:** integrate OOW, Master and Chief Officer profiles only after exact profile mapping and form acceptance.
- **A5 — Migration:** preview-first legacy adapters and backup/restore rehearsal using synthetic records.
- **A6 — Acceptance:** Chromium browser, separate-profile restore, PDF visual, mobile and PWA installability gates; cross-browser functional acceptance has passed; pixel-level print comparison and independent security review remain outstanding. Offline use is not a release target.
- **A7 — Release:** explicit owner approval only; do not merge into the ER baseline as an unreviewed replacement.

## 10. Remaining owner decisions / confirmations

- No outstanding A1 profile-label decision remains.
- Master bank baseline remains fixed at 658 Approved / 609 Active / 49 Inactive, including 25 IMSBC supplement entries remaining inactive; this decision is unchanged and remains a hard data-integrity constraint.
- Detailed visual acceptance of the shell, lifecycle UX, migration preview and report outputs remains a later acceptance activity; A2 does not authorize production release.


## 11. A2 dashboard preview (isolated)

- Preview entry: `platform/dashboard-preview.html`; stylesheet and behavior are isolated in `platform/dashboard-preview.css` and `platform/dashboard-preview.mjs`.
- The page loads `platform/module-manifest.json` and renders Department → Module → Rank/Profile → Purpose selections.
- MST rank options are presented as Master and Chief Officer choices under one MST module. The English display label is **CO — Chief Officer**; no Cyrillic alias is stored.
- EOW and MST purpose labels use the audited source terminology Newcomer / Promotion. OOW uses Initial / Promotion as a separate selector for each of its two rank profiles. CE retains its four explicit source profiles.
- This is a navigation prototype only. It does not read or modify IndexedDB/Vault, candidate records, question banks, private Guidance, interview history or PDF output. It does not alter `index.html`, `app.js` or the production entry point.
- The preview has not yet passed real-browser visual and interaction acceptance. It must not be treated as a deployable production dashboard.


## 12. Isolated Vault v2 implementation

- Implemented `platform/unified-vault.mjs` for a new isolated `unified-seafarer-interview` IndexedDB database (`meta`, `sealedRecords`, `migrationLedger`). The implementation uses PBKDF2-HMAC-SHA-256 (650,000 iterations) to wrap a random AES-256-GCM data key and authenticates record identity through AES-GCM additional authenticated data.
- The proposal explicitly prohibits writing to or upgrading the existing ER legacy database `engine-dept-interview-phase1` during inspection or migration preview.
- ER CE/EOW and Master RC20 require separate migration adapters. OOW has no legacy PWA store identified in the audited package.
- Record envelopes bind identity metadata to authenticated encryption; candidate-identifying data remains inside the encrypted payload.
- The proposal requires preview-first migration, verified encrypted backup, explicit conflict handling and retention of all original legacy data.
- The Vault is a separate implementation and does not change `storage.js` or `vault-backup.js`. It is a development foundation only; security review, unified backup/restore, migration writes, conflict-resolution execution and rollback acceptance remain open. The ADR status was updated accordingly.

## 13. Additional manifest contract tests

- Added checks for EOW rank and Newcomer/Promotion purpose labels.
- Added checks for the four CE source profiles.
- Added checks for one MST module with two rank choices and Newcomer/Promotion purposes.
- CI Run #37 exposed a stale MST test assertion that still expected the removed Cyrillic alias. The manifest and test source were aligned; Run #38 passed.

## 14. Interview Register foundation

- Added `platform/INTERVIEW_REGISTER_SPEC.md` defining the unified register, module adapter projection boundary, search and filters, archive semantics, privacy rules, performance expectations and acceptance criteria.
- Added `platform/interview-register.mjs` as a pure in-memory projection/query service. It accepts only already-decrypted records supplied after Vault unlock; it does not access IndexedDB, localStorage, legacy stores or network services.
- Candidate/interviewer metadata exists only in the ephemeral projection. Failed projections are isolated as unavailable entries without copying decrypted payload fields.
- Added synthetic-data tests for cross-module projection, identity validation, privacy isolation, search, filters, archive visibility, sorting and pagination.
- `projectRegisterEntry(record)` is now a required module-adapter method, enforced by the registry. It must return a minimal projection from a validated, decrypted record.
- The lifecycle coordinator now provides reversible `archive(id)` and `unarchive(id)` operations. Archive metadata is independent of Draft / Completed business status; archived records cannot be edited or completed until restored.
- Register and lifecycle tests use synthetic data only. The full integration suite passed in CI Run #237: 108 tests, 0 failures.
- Added `platform/interview-register-controller.mjs` to coordinate Vault-session unlock/lock, repository list loading, ephemeral projection refresh, module-owned record opening and archive/unarchive refresh.
- Added controller tests for lock-time clearing, owner-module dispatch, and archive visibility refresh.
- All four CE/EOW/OOW/MST adapters implement `projectRegisterEntry(record)` and are covered by module-specific tests. The register controller is implemented but had not yet been connected to a user-facing production dashboard at this checkpoint.
- The register controller is connected to the isolated Vault and the branch-only `unified.html` dashboard through the workspace composition root. The root production entry point remains unchanged. The ER migration UI reads the legacy ER store only after database detection and original Vault unlock; it performs no source writes.

## Current implementation checkpoint — 15 December 2026

### Implemented in the working branch

The branch now contains four independently validated module adapters and one composition factory:

- **CE** — `modules/ce/adapter.mjs`: four approved profiles, 14 competencies, 700 approved/active source questions, one selected question per competency, section-local replacement, assessment reset on replacement, Form 001 CE Rev.2 / Dec.2026, existing CE report renderer.
- **EOW** — `modules/eow/adapter.mjs`: three watchkeeping rank profiles, nine sections, 662 source questions, one selected question per section, rank eligibility restricted to sections 8–9 only (2E 01–50; 3E 51–100; 4E 101–150), Form 001 EOW Rev.2 / 12-2026 and existing EOW report renderer.
- **OOW** — `modules/oow/adapter.mjs`: two rank profiles (Second Officer / Third Officer), separate Initial / Promotion purpose, 14 sections / 700 approved active questions, 25 Knowledge Check and 25 Scenario-Based questions per section, ten Form 001 interview-point rows, Form 001 OOW Rev.1 / 09-2026.
- **MST** — `modules/mst/adapter.mjs`: one module/profile with separate Master / Chief Officer rank choice and Newcomer / Promotion purpose; 15 Form 001 items with the audited section mapping; 658 approved questions (609 active / 49 inactive); 25 IMSBC supplement questions remain approved/inactive; manual selection can select an approved inactive question but random selection remains active-only.

The common composition factory `platform/create-seafarer-module-registry.mjs` instantiates the four adapters using explicitly injected public Question Banks. `platform/create-unified-interview-workspace.mjs` connects that registry to the isolated Vault repository, lifecycle coordinator and session-scoped Interview Register. It provides Vault create/unlock/lock, interview create/update/complete/open, module-owned report dispatch, question replacement, archive/unarchive, encrypted backup/restore and preview-first ER migration preparation/commit. The new user interface is a separate branch-only entry point at `unified.html`; the legacy production entry point is unchanged.

### Question Bank and private Guidance boundaries

- Public CE, EOW, OOW and MST Question Bank files are kept separate.
- OOW public bank is derived from the owner-approved 700-question source with all 700 inline Auditor Guidance objects removed. The six-field private Guidance contract is in `modules/oow/guidance.mjs` and validates separate private records against exact IDs and wording.
- MST private Guidance remains separate from the public bank. `modules/mst/guidance.mjs` validates coverage and wording/revision against all 658 questions and labels all guidance as draft / not approved for operational reliance pending professional review. It is not a source for automatic grading.
- No private CE/EOW/OOW/MST Guidance data has been added to public repository files.
- The OOW report file and MST report wrapper are separate module report entry points. The MST wrapper loads the original RC20 PDF engine and the original three Form 001 page scans from repository assets; detailed annex generation remains an explicit opt-in.

### Validation checkpoint

Latest verified unit/integration CI: [Run #237](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929539) — **108 tests passed, 0 failed**. Real-browser report acceptance: [Browser Run #75](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929663) — Chromium and WebKit, desktop/mobile, PDF and independent-profile backup/restore. Firefox/WebKit module acceptance: [Cross-browser Run #4](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929520).

### Implemented but not yet authorized for production use

- A working Dashboard and four module-specific editors now exist at `unified.html`, `unified-app.mjs` and `unified.css` on this branch. They are not wired into the published root entry point.
- The new UI includes profile/purpose selection, Interview Register search/filter/pagination, archive/restore, module-specific question replacement, manual assessments, autosave, completion and module-specific report dispatch. **Completed remains editable**, matching the source applications and Integration Specification v1.1; Archived remains read-only until restored.
- Encrypted Unified Vault backup/restore is implemented. Restore requires the backup passphrase and original Vault passphrase and writes only to an empty target.
- ER migration preview and guarded commit UI are implemented. The old ER source is checked for existence before opening; only `interview:*` records are read after the original Vault unlock. The old source is not modified.
- ER migration requires explicit per-record resolution, a saved pre-migration Unified Vault backup, and an exact-current-state backup check. The target import/replacement and migration ledger are written in one transaction. Unsupported schema entries block commit.
- MST RC20 migration now has a read-only source adapter for the original `master-interview-v1` IndexedDB database (version 1; `meta` and `sealed` stores). It uses `indexedDB.databases()` before opening, verifies the original RC20 PIN and AES-GCM envelopes, and refuses unsupported schemas without creating or upgrading a source database. The source remains read-only.
- No migration has been run against the user's actual legacy Vaults or candidate records. Existing data has not been deleted or altered.
- Private Guidance import for CE/EOW/OOW/MST is connected to the new UI and to separate encrypted Vault assets. The importer validates module-specific contracts and exact coverage/wording against the public banks; Guidance is not copied into candidate records, public banks or official PDF reports. MST remains draft/unapproved for operational reliance.
- MST migration preserves only approved Master/Newcomer and Chief Officer/Promotion combinations. Historical/custom question snapshots are checked against the current approved bank or retained legacy bank/revision history; unsupported ranks, purposes or unmatched questions remain `needs_review` rather than being inferred.
- Legacy MST `bank` and `settings` payloads, including custom questions, archived IDs, revisions, private Guidance, overrides and settings, are retained as separate encrypted private assets. They are explicitly marked `retained_only_not_applied`; they never replace the current approved public bank or current settings automatically. Workspace APIs expose these assets only while the Unified Vault is unlocked, and complete backup/restore includes them.
- No deployment or publication was made. GitHub Pages and `main` remain unchanged.

The original MST report engine source and original Form 001 JPEG page scans have been restored from the audited Master-Interview-PWA source repository. The corrupted PNG derivatives are no longer used by the renderer. Chromium now verifies the original JPEG assets decode and the original MST engine generates a valid PDF with and without the private signature.

### Legacy migration — ER and MST read-only preview and encrypted commit paths

- `platform/legacy-migration-preview.mjs` accepts only payloads already decrypted after successful unlock of the original source Vault.
- The legacy ER adapter adds `legacyVaultDatabaseExists()` and `listSealedRecordMetadata()` to `storage.js`. It detects the existing database before opening it, returns only non-sensitive encrypted-envelope metadata and does not add a write or upgrade path to the legacy store.
- The new UI reads only ER keys beginning `interview:`; private Guidance keys and other legacy payloads are not copied.
- ER preview validates source-key/payload identity, CE/EOW module mapping, purpose/revision normalization, bank snapshots and adapter schema. Each source record requires explicit Import / Replace Existing / Import as Copy / Cancel selection.
- `platform/legacy-migration-apply.mjs` prepares an immutable batch. Import as Copy assigns a secure new ID without mutating the source payload. Replace Existing preserves module, profile and creation identity.
- Before commit, the operator must select a saved, password-encrypted Unified Vault backup. The commit verifies the archive password, checks that the backup's Vault metadata and sealed envelopes match the current destination and aborts if the destination has changed.
- `platform/unified-vault.mjs` encrypts imported records and writes the batch plus a privacy-minimized migration ledger in one IndexedDB transaction. Duplicate migration IDs, duplicate target IDs, incompatible module identities, stale backups and unapproved resolutions are rejected.
- MST preview validates each `interview:<id>` key and separately identifies `bank` and `settings`. The commit preparer converts each auxiliary payload into a dedicated encrypted private asset in the same IndexedDB transaction as the interview records and migration ledger. Existing asset IDs, duplicate keys, unsupported payloads, oversized payloads and stale destination backups abort the commit.
- The MST reader decrypts the original `MST1:<id>` authenticated records in read-only mode. Bank and settings payloads are size-checked and retained as opaque JSON without applying a new schema or defaults. The original four-digit PIN is used only in memory and is never stored in the Unified Vault.


## Unified PWA browser and package checkpoint — 15 December 2026

- Added `tests/browser/unified-pwa-smoke.mjs` and `.github/workflows/unified-browser-smoke.yml`. The test serves the branch source over local HTTP and drives Chromium through the actual `unified.html` entry point using only synthetic candidate data.
- Browser Run #75 completed successfully: [49631929663](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929663). It exercises all four modules, autosave, replacement, editable completion, register search, encrypted signature asset, lock/unlock, original MST JPEG decoding and PDF generation, verifies no legacy MST database is created when absent, and checks dashboard/editor overflow at a 390px mobile viewport.
- Unit/integration Run #237 passed all 108 tests: [49631929539](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929539).
- Added `.github/workflows/package-unified-pwa.yml` and `UNIFIED_PWA_README_RU.md`. Package Run #62 succeeded and produced the updated standalone source ZIP as a GitHub Actions artifact: [49633120497](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49633120497). The package workflow validates the required Unified entry point, four public Question Banks, four adapters, private Guidance validators, Vault services, original MST PDF source/JPEG assets and Russian operating guide before creating the ZIP. Private Guidance data is not included.
- This package is intended for local HTTP testing only. It is not a Pages deployment and does not change `main`.
- The Unified workspace exposes `listRetainedMSTAuxiliary()` and `getRetainedMSTAuxiliary()` for future controlled review/import of the encrypted legacy assets. Retrieval is blocked while the Vault is locked. The assets remain inactive and are included in complete encrypted backups.


## Integration continuation checkpoint — 15 December 2026

- Read-only MST RC20 source reader added: `platform/legacy-mst-reader.mjs`. It detects the existing `master-interview-v1` database before opening, accepts only version 1 with `meta` and `sealed` stores, verifies the original RC20 four-digit PIN, and decrypts known interview, bank and settings keys using the original PBKDF2-HMAC-SHA-256 (650,000 iterations) and AES-256-GCM `MST1:<id>` AAD contract. No source write, upgrade, clear or delete path exists.
- The migration UI now offers both ER and MST read-only previews. A bug that cleared the entered ER passphrase before unlock was corrected by capturing it in memory before clearing the preview state.
- MST rank normalization is deliberately narrow: `Master + Newcomer` and `Chief Officer + Promotion` are supported. The legacy labels `Chief officer` and `promotion for Chief officer` are normalized only within the Promotion pair. `promotion to Master`, blank purpose and other combinations remain `needs_review`; no purpose or rank is synthesized.
- Historical/custom MST question snapshots are preserved with encrypted record-level provenance only when an exact approved match is found in the current bank or retained legacy bank/revision history. Replacing a question removes the legacy snapshot provenance for that form item.
- MST legacy `bank` and `settings` payloads are atomically encrypted into private assets `legacy-mst-retained:bank` and `legacy-mst-retained:settings`. The payloads include custom bank entries, archived IDs, revisions, private Guidance, overrides and user settings. They are not activated or merged into the current bank/settings. The workspace provides unlocked-only retrieval methods; complete Vault backups include these assets.
- The original MST PDF engine source was restored as `mst-pdf-core.mjs` from the source Master-Interview-PWA repository, together with the original `assets/form-1.jpg`, `form-2.jpg`, `form-3.jpg` and `annex-logo.jpg`. The renderer now loads the original source JPEGs directly rather than the corrupted PNG derivatives.
- EOW Form 001 Rev.2 / 12-2026 follows the approved print decision: both Recruiting Manager labels are absent; engine-type notes and red explanations are exactly 5 pt, red, and the two engine-type lines have no blank line between them. Regression tests enforce the exact wording and CSS.
- The synthetic PDF artifact was downloaded and visually inspected. Structural results: CE 3 A4 pages, EOW 2 A4 pages, OOW 3 A4 pages, MST 3 A4 pages; MST signature and unsigned reports both parse as three-page A4 PDFs. EOW red text was extracted from the generated PDF at 4.995 pt, confirming the 5 pt rule.
- Browser Run #75 passed on synthetic data in Chromium and WebKit: CE, EOW, OOW and MST create/edit/autosave/complete/report flows, original MST page asset decoding, PDF generation with and without private signature, encrypted register persistence, lock/unlock, no-source-database migration safety, and 390px mobile dashboard/editor layout.
- Latest completed syntax/test CI Run #237 passed all 108 tests with zero failures. Package Run #62 succeeded and produced the standalone ZIP artifact with PWA manifest and online-only service worker.
- No real candidate data or actual legacy Vault has been migrated. Production activation remains blocked pending independent threat model/security review and explicit owner release approval.


## PWA installability and final artifact verification — 15 December 2026

- Added `manifest.webmanifest`, a scalable app icon and `service-worker.js`; Unified entry page registers the service worker. Browser Run #62 exercises manifest retrieval and active service-worker registration.
- PWA runtime remains **online-only by design**. The service worker is pass-through and does not cache the shell, JavaScript, question banks or interview data. This follows the existing Master Interview PWA operating model and avoids stale approved banks or app code. Offline use is not claimed.
- Package Run #62 includes the manifest, service worker and app icon. Its package step rewrites the manifest start URL to `./index.html`, matching the standalone package entry point.
- Latest full syntax/storage/migration/module test run #233: **108 passed, 0 failed**.
- Browser-generated synthetic report artifact contains CE (3 A4 pages), EOW (2 A4 pages), OOW (3 A4 pages), and MST Chief Officer (3 original A4 Form 001 pages, signed and unsigned). Visual review confirms pagination and section placement align with the corresponding approved report families. The CE third page is intentional: it carries Interview Details and the telephone-interview note.
- The standalone package artifact was downloaded, its nested package archive extracted and ZIP integrity verified. It contains the four question banks, four module adapters, private Guidance validators, encrypted Vault/migration services, original MST report engine and JPEG form scans, Russian user guides, manifest, service worker and icon.
- Remaining pre-release gates: independent security/threat-model review; owner authorization for real-data migration and production release. No real candidate records have been migrated.


## Final browser recovery acceptance — 15 December 2026

- Browser Run #75: [GitHub Actions](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929663) — **passed** in Chromium and WebKit. It validates report generation, mobile layout, PWA registration and separate-profile encrypted backup/restore. Chromium created a synthetic four-module encrypted Vault backup, downloaded it, opened a separate browser context with a clean IndexedDB profile, restored the backup using separate backup and Vault passphrases, and verified all four records by register search.
- Browser Run #62: [GitHub Actions](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49629217701) — **passed**. Verified PWA manifest, standalone display mode and active service worker.
- Full CI Run #237: **108 tests passed, 0 failed**.
- Package Run #62: [GitHub Actions](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49633120497) — **passed**. Standalone package includes manifest, icon, online-only service worker and the corrected `index.html` start URL.
- The ZIP was downloaded from the build artifact, extracted, verified with `unzip -t`, and the inner standalone ZIP was independently verified. No real candidate data was used.


## Final branch checkpoint — 15 December 2026

- Integration branch: `unified-seafarer-integration-audit`; the final package is built from the branch's deployable source and user guide.
- Latest syntax/storage/migration/module CI Run #237: **108/108 passed**.
- Latest Chromium/WebKit browser acceptance Run #74: **passed**, including the four modules, generated PDF reports, PWA registration, mobile layout and separate-profile encrypted backup/restore. Firefox/WebKit four-module navigation and register acceptance also passed in Cross-browser Run #4.
- Latest standalone package Run #53: **passed**; its downloaded inner ZIP was integrity-tested and retained as the handoff package.
- Production release is intentionally not authorized by this technical completion. Outstanding owner-dependent gates are independent security/threat-model review and explicit approval before any real candidate or legacy production data migration.


## Cross-browser acceptance — 15 December 2026

- Added `tests/browser/cross-browser-smoke.mjs` and `.github/workflows/cross-browser-acceptance.yml`.
- Firefox 144 and Playwright WebKit both passed the four-module create/save/register-search/reopen acceptance using synthetic records: [Cross-browser Run #4](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929520).
- The full Chromium/WebKit report smoke test passed on the current integration head: [Browser Run #75](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929663).
- The first test attempts exposed test-harness assertions (MST purpose option capitalization and register search not cleared before the final record count); the test was corrected. No product-code change was required for those assertions.
- Cross-browser coverage here validates application startup, Vault unlock, module navigation, interview creation, autosave, register search and reopen. PDF visual fidelity remains covered by the dedicated Chromium/PDF acceptance and approved-form comparison; this cross-browser job does not claim pixel-identical printing in Firefox/WebKit.
- These automated browser checks are not an independent security audit and do not authorize production deployment or real-data migration.


## Final acceptance checkpoint — 15 December 2026, latest branch

- Latest full unit/storage/migration/module CI: Run #237, **108 passed / 0 failed**: https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929539.
- Latest Chromium + WebKit report/browser acceptance: Run #75, **passed**: https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929663. It exercises the four modules, autosave, editing, encrypted register, Vault lock/unlock, backup/restore in a separate browser profile, online-only PWA registration, original MST PDF generation and signed/unsigned reports.
- Latest Firefox 144 + WebKit four-module create/save/search/reopen acceptance: Cross-browser Run #4, **both jobs passed**: https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49631929520.
- Latest standalone package: Package Run #62, **passed**: https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49633120497. The artifact is `Unified-Seafarer-Interview-PWA`; it is a local HTTP test package, not a production deployment.
- Downloaded and inspected the synthetic report artifact from Browser Run #75. Chromium PDFs: CE 3 A4 pages, EOW 2 A4 pages, OOW 3 A4 pages, MST 3 A4 pages, with MST signed and unsigned. No blank pages were found. The three-page CE layout is intentional. OOW retains the two Recruiting Manager labels because they are present in the owner-approved OOW source form; the approved EOW Rev.2 output has those labels removed. EOW red explanatory text is 4.995 pt in the generated PDF (the 5 pt CSS rule), on both pages.
- Firefox and WebKit acceptance validates the four-module lifecycle and register flows; PDF print-layout equivalence outside the dedicated Chromium/PDF path is not claimed. WebKit MST signed/unsigned PDF generation is exercised in the browser acceptance.
- The integration branch now includes the current `main` history; the register-controller additions were reconciled by retaining the more complete branch implementation and its sanitized unavailable-record projection. Draft PR #4 is now **clean / mergeable**: https://github.com/g5syzd8vwg-ai/Interview-PWA/pull/4.
- No production merge, Pages deployment, real candidate migration or legacy production Vault write has been performed. Production remains gated on independent security/threat-model sign-off and explicit owner approval.


## Packaged-runtime release candidate verification — 15 December 2026

- The package workflow now tests the actual standalone `index.html` package in Chromium before publishing the ZIP. It validates the packaged manifest start URL, active Service Worker, four-module lifecycle, register persistence, encrypted Vault, PDF generation and MST signature paths.
- Package Run #62 passed end-to-end on branch head `50d3d38c0b85c0623c2f5a1e5654ac047b40332b`: https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49633120497. This supersedes earlier failed package-runtime attempts caused by the runner image moving to unsupported Ubuntu 26.04 and by an invalid newline in the generated manifest; the workflow is now pinned to Ubuntu 24.04 and validates the rewritten manifest as JSON.
- Downloaded the final build artifact (artifact ID `16923636684`), verified both outer and inner ZIP integrity, extracted the inner package, parsed the manifest and all four Question Bank JSON files, and verified the expected module adapters, Vault/migration code, original MST PDF source/JPEG scans and Russian guide are present. Packaged manifest uses `./index.html` for both `id` and `start_url`, with standalone display mode.
- The package is a local HTTP handoff build. It is not deployed to GitHub Pages and does not change `main`.
- Draft PR #4 is clean and mergeable, but intentionally remains unmerged pending independent security/threat-model review and owner approval: https://github.com/g5syzd8vwg-ai/Interview-PWA/pull/4.


## Final package acceptance — 15 December 2026

- Package Run #62 completed successfully: [GitHub Actions](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49633120497). It assembled the standalone package, launched the packaged `index.html` (not the development `unified.html`), passed the full Chromium browser workflow against the assembled files, generated synthetic PDFs, and only then created the ZIP artifact.
- The final ZIP was downloaded and integrity-tested. It contains `index.html`, manifest, online-only service worker, all four public Question Banks, four module adapters, Vault/migration modules, original MST PDF source and JPEG page scans, and the Russian user guide. It does not include private Guidance payloads or real candidate data.
- The packaged runtime PDF artifact was inspected: CE 3 A4 pages, EOW 2 A4 pages, OOW 3 A4 pages, MST 3 A4 pages; signed MST also 3 A4 pages. No blank pages were found.
- Final deliverables are pre-release handoff artifacts only. The branch remains separate from `main` and no GitHub Pages production deployment or real-data migration was performed.


## Security hardening continuation — 15 December 2026

- Added a restrictive baseline Content Security Policy to `unified.html`: same-origin default/script/style/connect sources, no object/plugin content, same-origin base/form actions, and narrowly allowed `data:`/`blob:` images required by local signature and PDF flows.
- Removed the inline Service Worker registration block and moved registration into the same-origin ES module. Browser smoke acceptance now asserts that the CSP is present and no inline script blocks remain.
- Pinned `actions/checkout`, `actions/setup-node` and `actions/upload-artifact` to full commit SHAs in all Unified acceptance/package workflows. Unified CI runners are pinned to Ubuntu 24.04.
- Updated the operator UI and Russian guide: use a unique randomly generated Vault/backup passphrase; recommend 16+ characters; store backup and Vault credentials separately; never reuse the legacy MST PIN.
- Updated `docs/PRE_RELEASE_SECURITY_REVIEW.md` with remediation status. SEC-02 is mitigated for current workflows. SEC-01 and SEC-05 are partially mitigated. SEC-03/04 remain operational threat-model controls.
- **Hosting limitation:** the CSP meta policy cannot enforce `frame-ancestors` or all response headers. Production hosting must provide HTTP security headers (including CSP frame restrictions, `X-Content-Type-Options`, `Referrer-Policy`, HTTPS and HSTS) or use a host/proxy that supports them.
- Automated syntax CI passed after the CSP/workflow changes. Browser, cross-browser and packaged-runtime acceptance are running against the hardened source; their final results must be checked before accepting this revision.
- No production merge, deployment, or real-data migration was performed.


## Final security-hardening acceptance — 15 December 2026

- Latest syntax/storage/module test workflow: [Run #49635125257](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49635125257) — passed.
- Latest Chromium + WebKit browser/PDF workflow: [Run #49635125546](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49635125546) — passed. The CSP regression check passed, and the approved PDF pagination was retained after permitting inline CSS for the existing print-document renderer while continuing to prohibit inline JavaScript.
- Latest Firefox + WebKit cross-browser workflow: [Run #49635125207](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49635125207) — both browser jobs passed.
- Latest packaged runtime workflow: [Run #49635125777](https://github.com/g5syzd8vwg-ai/Interview-PWA/actions/runs/49635125777) — passed against the assembled standalone `index.html`; artifact ID `16922894459`.
- Downloaded the final package artifact, verified the outer and inner ZIP integrity, extracted the package and confirmed: manifest start URL `./index.html`; CSP present; all four public Question Bank JSON files parse; 51 packaged files; no private Guidance data files.
- Downloaded and visually inspected the synthetic PDF artifact from Browser Run #49635125546. CE: 3 A4 pages; EOW: 2 A4 pages; OOW: 3 A4 pages; MST: 3 A4 pages both signed and unsigned. No blank pages were detected. The report layouts retain their expected page counts.
- CI Actions are pinned to full commit SHAs and Unified workflows use Ubuntu 24.04. Weekly GitHub Actions Dependabot monitoring is enabled.
- SEC-02 is mitigated for the current workflows. SEC-01 remains partially mitigated until production HTTP response headers are configured; SEC-03/04 require operational controls and independent review; SEC-05 remains a documented passphrase-policy limitation.
- The final package is a pre-release handoff for local HTTP testing, not a production deployment. No real candidate records or legacy production Vaults were migrated. `main` and GitHub Pages remain unchanged.
