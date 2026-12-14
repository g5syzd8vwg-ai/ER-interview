# EOW PDF Report Generator

Accepted baseline: uploaded `EOW_Report_Prototype_Rev2_Dec2026_v9.pdf` (2 pages). This branch is isolated from `main` while implementation is tested.

## Locked requirements
- Preserve approved Form 001 EOW structure and A–D section names.
- Title appears on page 1 only; no page numbers in top header.
- Footer on every page: `Form 001 EOW – Rev.2 / 12-2026`; page number only in footer.
- Remove `TO BE COMPLETED BY RECRUITING MANAGER.` completely.
- Previous Experience table keeps its approved width and equal row heights.
- Engine notes remain verbatim, red, 5 pt, with no extra inter-line gap:
  - `* MAN B&W, KOBE DIESEL, MAK, PIELSTICK, SULZER, MAN, WARTSILA, etc.`
  - `** YANMAR, MAN B&W, WARTSILA, DAIHATSU, DEUTZ, CATERPILLAR, WARTSILA, etc.`
- Remarks has at least four equal-height rows.
- Interviewer name, position and signature are held in an encrypted local profile; signature is inserted in Completed by without increasing row height.
- Previously generated PDFs are immutable; private Auditor Guidance is never printed.

## Initial implementation
- Encrypted interviewer profile and PNG/JPG upload (downscaled before storage).
- EOW-only Generate PDF action using the current interview snapshot.
- Browser print dialog supports Save as PDF.

## Validation required before release
- Compare rendered output against v9 at A4 print scale.
- Add overflow-aware pagination for long question comments and remarks; the initial renderer is a two-page baseline and must not be released as production-ready until overflow tests pass.
- Test all three EOW ranks, blank optional fields, long text, missing/replaced signature, and PDF printing.
- Current PWA is in development Vault mode; do not use real candidate data until Vault hardening is complete.
