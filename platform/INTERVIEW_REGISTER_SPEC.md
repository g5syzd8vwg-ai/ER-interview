# Interview Register — Functional and Security Specification

**Status:** Implemented on the integration branch. The session-scoped register projection/controller is connected to the isolated Vault and the branch-only Unified dashboard; it remains subject to browser/mobile and security acceptance.
**Scope:** One cross-module register for CE, EOW, OOW and MST.
**Compatibility:** Module-owned interview payloads and report renderers remain independent.
**Language:** All application-facing labels, identifiers and documentation are English. CO is displayed as **CO — Chief Officer**.

## 1. Purpose

The Interview Register is the shared navigation and record-discovery surface for interviews created by any registered module. It must provide one consistent list without merging module-specific schemas, question banks, assessment rules, Auditor Guidance or PDF layouts.

The register is a platform service. It does not become the owner of candidate or interview domain data.

## 2. Record ownership and adapter boundary

Each stored interview remains owned by exactly one module and retains its immutable module and profileId identifiers. The register obtains a read-only display projection through the matching module adapter.

Required adapter contract addition:

- **projectRegisterEntry(record)** — required adapter method; accepts a validated, decrypted module record and returns a minimal register projection.
- The projection must include id, moduleId, profileId, rankLabel, purposeLabel, candidateDisplayName, interviewDate, updatedAt, status, and optional interviewerLabel.
- The adapter must not expose question text, comments, grades, Guidance, candidate contact details, passport/ID data, or full interview payload in the projection.
- The platform verifies that projected id and moduleId match the source record. A projection failure is isolated to that record and reported as an unavailable entry; it must not silently relabel the record or block other modules.

For MST, the rank label must use **Master** or **CO — Chief Officer**. CO is a display abbreviation; the canonical position remains Chief Officer.

## 3. Register fields

| Field | Behavior |
|---|---|
| Candidate | Candidate display name, supplied by module adapter after Vault unlock |
| Module | CE, EOW, OOW, MST |
| Rank / profile | Module-owned rank/profile label |
| Purpose | Source terminology for the module (e.g. Initial, Newcomer, Promotion) |
| Interview date | Date of interview, not record creation date |
| Interviewer | Optional display label |
| Status | Draft or Completed, plus separate Archived filter state |
| Last updated | Record update timestamp |

The list is sorted by interviewDate descending, then updatedAt descending, then stable id ascending. Missing dates sort after dated records. Date values must be valid ISO-8601 dates/timestamps; invalid values are surfaced as unavailable metadata rather than guessed.

## 4. Search and filters

Search is case-insensitive and matches candidate display name, interviewer label, module label, rank label and purpose label. It does not search question text, comments, Guidance or report contents.

Filters:
- Module: All / CE / EOW / OOW / MST.
- Rank/profile: options scoped to selected module.
- Purpose: options scoped to selected module/profile.
- Status: All / Draft / Completed.
- Archive visibility: Active only (default) / Archived only / All.
- Interview date: from / to, inclusive, based on the interview's local calendar date.

Filters compose with AND semantics. Search terms are trimmed and consecutive whitespace is normalized. Empty search returns all records that satisfy filters.

## 5. Privacy and Vault behavior

- The register is available only after the unified Vault is unlocked.
- Candidate names and interviewer labels are part of the encrypted interview payload; they must not be copied into plaintext IndexedDB indexes, localStorage, sessionStorage, URLs, analytics, console logs or service-worker caches.
- Decryption and adapter projection happen after unlock. Search/filter operate on an ephemeral in-memory projection.
- On Vault lock, logout, page lifecycle teardown or explicit cache clear, the in-memory register projection and search text are cleared.
- The register must not display records from a locked Vault or infer names from filenames.
- No candidate data may be added to public GitHub files, test fixtures, Actions artifacts or public ZIPs. Automated tests use synthetic records only.

## 6. Archive semantics

Archive is a reversible visibility state, not deletion and not a replacement for interview completion status.

- Keep the business status as Draft or Completed.
- Store archivedAt as an optional timestamp in the encrypted record. No timestamp means active; a valid timestamp means archived.
- Archiving preserves the record, module identity, profile, payload, grades, comments, question snapshot and report data.
- Unarchive removes archivedAt; it does not modify Draft/Completed status.
- Archived records are hidden by default but remain searchable when Archived or All is selected.
- There is no permanent-delete action in the register specification. Any future retention/deletion policy requires a separate explicit decision and backup safeguards.

## 7. User actions

- **Open:** route to the record's owning module adapter and open the same record ID. Never open a record through a different module.
- **Archive / Unarchive:** update only archive metadata through the lifecycle service.
- **Create interview:** return to the module/profile selection flow; creation remains owned by the selected module adapter.
- **Export / backup:** use the common encrypted backup service. The register must not create plaintext candidate exports.
- **Complete:** not a register action; completion remains in the owning module interview workflow after its validation rules pass.

## 8. Performance and resilience

- Build the projection once per Vault unlock and update it after successful lifecycle mutations.
- Search and filtering are in-memory operations over projections, not repeated decryption per keystroke.
- Use bounded rendering/pagination for large histories; default page size 25, with 25 / 50 / 100 options.
- Preserve filter and sort state while opening a record and returning to the register during the same unlocked session.
- A malformed or unsupported record must be visible as a recoverable unavailable entry keyed by its record ID, without exposing decrypted payload or preventing other entries from loading.
- The register must not silently skip records. Show a count of successfully indexed records and unavailable records.

## 9. Acceptance criteria

1. One register lists records from CE, EOW, OOW and MST while preserving each record's module identity.
2. CO appears as **CO — Chief Officer** in the MST rank/profile display; no Cyrillic alias is stored or rendered.
3. Search and filters operate only on adapter projections and do not mutate source records.
4. Candidate names and interviewer labels are absent from plaintext persistence, URLs, logs and public artifacts.
5. Vault lock clears all in-memory candidate projections and search text.
6. Draft and Completed remain business statuses; Archived is a reversible flag and never deletes data.
7. Opening a row always dispatches to the matching module adapter.
8. A failure in one adapter or record does not hide healthy records from other modules.
9. Register sorting, filtering, pagination and archive behavior are covered by synthetic-data unit tests.
10. The register remains disconnected from legacy ER/MST stores until separate migration adapters and preview-first migration are accepted.

## 10. Out of scope

- Rewriting CE/EOW/OOW/MST interview payload schemas.
- Merging or normalizing question banks.
- Changing question eligibility, random selection, assessment, scoring or conclusion rules.
- Displaying Auditor Guidance in the register.
- Generating a common PDF or changing module-specific report renderers.
- Reading or modifying legacy Vaults.
- Production UI integration, persistence implementation or release approval.

## Implementation checkpoint — 15 December 2026

- `platform/interview-register.mjs` builds allow-listed in-memory projections only from decrypted records supplied by the unlocked Vault repository.
- `platform/interview-register-controller.mjs` provides session-scoped unlock, refresh, query, snapshot, module-routed open, archive and restore operations. It clears projections and search state on Vault lock.
- The unified dashboard connects the register to all four module adapters and displays search, module/profile/purpose/status/archive/date filters, pagination, archive/restore and module-specific open actions.
- Candidate identifiers, interview answers, comments, grades and private Guidance are not copied into the register projection. Unavailable records appear only as sanitized placeholders.
- The original ER and MST source Vaults remain outside the register; they are accessed only through their dedicated read-only migration adapters.
