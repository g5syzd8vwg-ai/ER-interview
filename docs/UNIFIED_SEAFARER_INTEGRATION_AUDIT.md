# Unified Seafarer Interview PWA — Integration Audit

**Status:** Architecture and source audit only; no application integration or production release.
**Audit baseline:** `main` at `c791b98006100232fe3a0ae7176cb03e9fcaf12e` (15 Dec 2026).
**Working branch:** `unified-seafarer-integration-audit`.
**Rule:** preserve the ER baseline; all future implementation is isolated on this branch or a successor branch. Do not use real candidate data.

## 1. ER baseline inventory

| Area | Current source | Observed responsibility | Reuse decision |
|---|---|---|---|
| Shell / dashboard / editor | `index.html`, `app.js`, `styles.css` | CE/EOW selection, profile selection, interview lifecycle, register, interviewer profile, Guidance import | Reuse lifecycle patterns and neutral UI components; replace engine-specific navigation with a module registry. |
| Public banks | `data/ce-question-bank.json`, `data/eow-question-bank.json` | Separate CE (14 / 700) and EOW (9 / 662) banks | Keep as immutable module assets; never merge question records. |
| Profiles | `data/profiles.json` | Four CE profiles; three EOW watchkeeping ranks | Convert to per-module profile manifests without changing source profile IDs or semantics. |
| Vault | `storage.js`, `vault-backup.js`, `vault-bootstrap.js` | IndexedDB encrypted records, Production key wrapping, backup/restore | Reuse only after independent security and browser acceptance. Current DB is engine-specific and schema v1; design a versioned unified envelope and explicit legacy adapters. |
| Private guidance | Vault IDs `private-guidance-CE`, `private-guidance-EOW` | Encrypted, separately imported private material | Preserve separation; never put private guidance in public banks, source ZIPs, or candidate-facing output. |
| CE report | `ce-report.js` | CE-specific three-page A4 report | Keep a dedicated renderer and approved form revision. |
| EOW report | `eow-report.js` | EOW-specific two-page A4 report | Keep a dedicated renderer and approved form revision. |
| Print primitives | `print-common.js` | Shared logo, print CSS, print-window lifecycle | Reuse only common primitives; do not unify form-specific layouts. |
| Automated checks | `tests/*`, `.github/workflows/*` | Syntax, JSON and synthetic Vault lifecycle/backup tests | Extend with module contract, migration, browser, PDF and PWA acceptance tests. |

## 2. ER baseline profiles and business rules

### CE
- Four source profiles: Chief Engineer Initial, Second Engineer Initial, Promotion to Second Engineer, Promotion to Chief Engineer.
- 14 competencies / 700 questions.
- Select one eligible active/approved question per competency; replacement remains within the same competency.
- Form footer/revision: **Form 001 CE — Rev.2 / Dec.2026**.
- Dedicated three-page A4 report renderer.

### EOW
- Three source profiles: Second, Third and Fourth Engineer Watchkeeping.
- 9 sections / 662 questions.
- One question per section; replacement remains within the same section.
- Sections 8–9 apply rank eligibility: Second Engineer 01–50, Third Engineer 51–100, Fourth Engineer 101–150. Do not introduce rank filtering to sections 1–7 without owner approval.
- Form footer/revision: **Form 001 EOW — Rev.2 / 12-2026**.
- Dedicated two-page A4 report renderer.
- Private EOW Auditor Guidance must remain outside public JSON and public build artifacts.

## 3. Target Unified module registry

The unified shell should route to independent module packages. A module contract should expose:
- `moduleId`, department, display label and supported interview profiles;
- bank loader and bank schema/version;
- eligibility and question-selection functions;
- candidate/interview data schema and validation;
- assessment labels, scoring and conclusion rules;
- private Guidance import/validation contract;
- storage namespace and migration adapter;
- dedicated report renderer, form revision and print acceptance tests.

| Department | Module | Source status | Integration status |
|---|---|---|---|
| Engine | CE | Audited ER source + approved CE bank | Candidate module; not integrated |
| Engine | EOW | Audited ER source + approved EOW bank | Candidate module; not integrated |
| Deck | OOW | Approved 14-section / 700-question bank and integration specification in Library | Separate module; not integrated |
| Deck | Master Initial | Form 001 MST source and Master PWA history in Library | Requires source/code and form audit |
| Deck | Chief Officer / СПКМ Promotion | Form 001 MST promotion form and checklist in Library | Requires confirmation that СПКМ denotes Chief Officer in this project, then separate profile/form audit |

Do not infer unsupported profiles. OOW source covers 2nd and 3rd Officer initial interview and promotion. Master/Chief Officer form is a distinct promotion form. The exact initial/promotion profile matrix for every rank must be validated against each approved source before enabling menu entries.

## 4. Cross-cutting target architecture

1. **Unified shell:** dashboard, department/module/profile routing, interview register, search, common navigation.
2. **Common lifecycle service:** create/open/edit, autosave, Draft/Completed, archive/register and deletion controls.
3. **Module-owned domain logic:** no shared question selection, rank eligibility, grading or conclusion logic unless a module explicitly delegates a neutral primitive.
4. **Versioned encrypted storage:** module-tagged records, schema versions, authenticated encryption, backup/restore and explicit migration adapters.
5. **Private material boundary:** encrypted Guidance vault records, interviewer-only display, no public distribution.
6. **Independent report pipeline:** CE, EOW, OOW and Master/Chief Officer form renderers remain separate. Common print utilities may be shared.
7. **Validation and release gates:** schema tests, source-bank integrity, migration round-trip, browser acceptance, PDF visual comparison, mobile layout, PWA installability/offline checks.

## 5. Migration and data safety requirements

- Preserve all legacy interview payloads, IDs, question IDs/text, comments, grades/evaluations, timestamps, status and module identity.
- Build read-only legacy inspection and migration preview before any write.
- Provide encrypted pre-migration backup and verify restore independently.
- Detect duplicate IDs and require an explicit Replace Existing / Import as Copy / Cancel decision.
- Never reset or overwrite a legacy Vault automatically; never delete the original Vault as part of migration.
- Do not use real candidate records during development or acceptance.
- Keep candidate records and backup files out of public GitHub, GitHub Actions artifacts and public ZIPs.
- Treat the current ER database name `engine-dept-interview-phase1` and schema v1 as a legacy source, not as the final unified storage contract.

## 6. Current ER release blockers inherited by any reuse

The Stage 3 acceptance report in the audited baseline explicitly leaves the following open:
- real-browser UI regression;
- restore into a genuinely separate browser profile;
- CE/EOW end-to-end interview workflows;
- visual acceptance of generated CE three-page and EOW two-page A4 PDFs;
- mobile layout;
- Service Worker/offline support (currently disabled);
- manifest icons and installability;
- local/offline font strategy.

Automated tests use synthetic data and fake IndexedDB; they do not prove browser UI, browser-profile restore, print rendering, service-worker behavior or installability. Therefore the baseline is **pre-release**, not production-accepted.

## 7. Implementation sequence

- **A0 — Source freeze:** retain the audited ER commit and all approved source packages unchanged.
- **A1 — Contract definition:** finalize module registry schema and module/profile matrix from approved source artifacts.
- **A2 — Unified shell skeleton:** implement navigation and lifecycle abstraction without changing module behavior.
- **A3 — Engine adapters:** integrate CE and EOW as independent adapters; run source-bank and report regression checks.
- **A4 — Deck adapters:** integrate OOW, Master Initial and Chief Officer/СПКМ Promotion only after source/form/profile audits.
- **A5 — Migration:** implement preview-first legacy adapters and backup/restore rehearsal on synthetic data.
- **A6 — Acceptance:** browser, separate-profile restore, PDF visual, mobile, security and PWA installability/offline gates.
- **A7 — Release:** only after explicit owner approval; never merge the integration branch into the ER baseline as an unreviewed replacement.

## 8. Explicit unresolved items

- Confirm whether СПКМ is the intended Chief Officer rank label for this product.
- Audit exact Master PWA source ZIP and approved Master question bank/version before implementation.
- Verify OOW private Guidance extraction and encrypted import format against its approved integration specification.
- Reconcile all module-specific profile variants and form revisions from their authoritative forms; do not infer from rank names.
- Define cross-module search semantics and interview register filters without exposing private Guidance.
