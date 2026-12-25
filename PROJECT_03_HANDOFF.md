# Project 03 handoff: AP Document Intelligence & Three-Way Match

Rewritten 2026-11-30 as one current document (it replaces the earlier dated patch notes). **Verified at commit `3a7e81f`: `main` = `origin/main`, working tree clean.** The app is built, tested, published and has a public read-only demo. Continue from "Next steps"; do not rebuild anything.

## 1. Purpose and requirements
A standalone, local-first app: upload purchase orders (PO), receiving records (GRN) and invoices (text PDFs, or PNG/JPEG scans via local OCR); extract fields with source references; match supplier, SKU, quantity, price, tax and totals line by line; flag exceptions; let a human review, correct and approve; export results; keep an audit trail. **It never executes payments or posts to a ledger.**

Spec: `/Users/romaanmalik/Downloads/🛠️ Projects/AP Three-Way Match/Start_Here_Claude_Project_03.txt` (read it if a requirement is unclear). Key points:
- Users: AP clerk, controller, purchasing lead. Decimal money, configurable tolerances, explicit currency rules.
- Synthetic data only: 25 three-document bundles (3 organisations) with 8 planted discrepancies.
- Document text is untrusted (prompt-injection defence). AI output is schema-validated, grounded in document text, and never decides.
- Honest KPIs: field extraction F1, line-item match accuracy, exception precision, human correction time. **No invented numbers**; unmeasured items stay labelled unmeasured.
- Docs required by the spec all exist in `docs/` (PRD, architecture, data-contracts, risks, acceptance-tests, BUILD_PLAN, METRICS_PLAN, SECURITY, OPERATIONS, DEMO_SCRIPT, CASE_STUDY_DRAFT, FEASIBILITY, plus CASE_STUDY and DEPLOY).

## 2. Location and state
- Folder: `/Users/romaanmalik/ap-three-way-match`. Repo: https://github.com/pomegranate692-creator/ap-three-way-match (**public**, MIT). **This handoff file is tracked in that public repo.**
- Branches: `main` (current). `redesign/dashboard-ui` is fully merged into main (can be deleted). `backup/pre-redesign` and `backup/pre-publish` are local recovery points.
- Public demo: https://ap-three-way-match-demo.onrender.com/ (Render free tier; `render.yaml` Blueprint builds from `main`; health check returned 200 on 2026-11-30). It runs `PUBLIC_DEMO=1 DEMO_OPEN=1 ENABLE_OCR=0 ENABLE_LLM=0`: no password, synthetic data only, uploads/deletions/settings return 403 `DEMO_READ_ONLY`, data resets every 12 h and on wake from sleep (first load can take about a minute). A `DEMO_PASSWORD` may still exist in the Render dashboard; `DEMO_OPEN` wins. See `docs/DEPLOY.md`.
- Git identity must stay the GitHub no-reply address (`323246042+pomegranate692-creator@users.noreply.github.com`).

## 3. Built and tested
**Features:** PDF text-layer ingest (pdf.js); rules extractor with grounding and per-field confidence; deterministic match engine (line-level PO/GRN/invoice, partial and split receipts, discounts, freight, tax, currency policy strict|convert, duplicates incl. near-duplicates); 22 exception codes; SQLite (`node:sqlite`); Hono API with idempotency keys; human correction with before/after/reason that re-runs the match (v+1); approval controls (role limits, clerk limit default 5000, separation of duties, supersede-on-change); CSV/XLSX export with formula-injection neutralisation; injection flagging; audit trail; optional Claude adapters (disabled by default, mock-tested only); demo identity switcher (**not authentication**).
**Local OCR:** `tesseract.js` reads PNG/JPEG scans (`server/ingest/{ocr,imageInfo,frame,preprocess}.ts`; `ENABLE_OCR=0` disables; language data about 10 MB downloads once into gitignored `data/ocr/`). Original image viewer with source boxes and OCR warnings. Image-only PDFs are still rejected. Scanned fixtures in `fixtures/scanned/`. Unrecognised currency codes cap at confidence 0.5. HIDDEN_TEXT flag does not apply to OCR layers.
**Dashboard redesign (merged):** dark navy theme; sidebar (Overview, Invoice Processing, Three-Way Match, Exceptions, Approvals, Documents, Audit Trail, Reports, Settings); code in `web/src/pages/{Overview,Invoices,ThreeWay,Approvals,Documents,SettingsHub}.tsx`, `web/src/components/dash/*`, `web/src/dashboard.css`; API `GET /api/dashboard?days=&source=`, `GET /api/documents`, `DELETE /api/documents/:id` (Controller only, refused for approved/exported, re-matches, audited), `POST /api/demo/scenario/missing-po`. KPI definitions (state them honestly): *processed* = bundles received in range; *auto-match* = first run READY_FOR_APPROVAL; *exceptions KPI* = invoices whose first run was not clean (the alerts card counts OPEN exception rows, so they differ); *avg processing time* = measured upload-to-match ms (shows "—" for older data); *total value* = org base currency only, others listed, never converted. Demo load spreads synthetic received dates over 28 days; trend arrows hide until the prior period has 5+ invoices. "Request Info" is a `hold` decision and sends nothing. (Redesign details are from that session's notes; its tests pass.)
**Public demo mode:** `server/access.ts`, `resetAllDemo` (server/services/demo.ts), Dockerfile, `fly.toml`, `render.yaml`.

**Verified today (2026-11-30):** `npm run typecheck` passes; `npm test` = **185 tests, 18 files, all pass**; `npm run test:e2e` = **14 Playwright tests pass** (desktop demo path, keyboard, dashboard, responsive 1024/768/375, AT-13 scanned invoice, mobile); `data/app.db` byte-identical before and after.
**Eval on synthetic fixtures** (committed `docs/results/eval-results.json`, dated 2026-11-07, not re-run today): doc type 100%; field F1 100%; line-item match 162/162; exception detection precision 100%, recall 100% (TP 8, FP 0, FN 0, TN 17); baselines B0 F1 50.0%, B1 F1 61.5%. These fixtures were made alongside the extractor, so 100% is an **optimistic upper bound**.
**OCR stress test (SYNTHETIC, measured today on `3a7e81f` with `npm run eval:stress`):** 10 degraded invoices. **129/395 fields correct (32.7%)**, 10 wrong, 256 missed, 0 spurious, 1 confident error (conf >= 0.8). Light 45/94, medium 84/164, heavy 0/137 (heavy scans unreadable, OCR confidence about 0.25-0.29, doc type defaulted to INVOICE). Key fields 86/276 correct, 3 wrong, 0 confident errors. Compare the pre-preprocessing baseline: 46/395 (11.6%), 3 wrong. Preprocessing lifted medium from 7 to 84 correct but wrong reads rose from 3 to 10. `docs/results/stress-results.json`, `docs/METRICS_PLAN.md` §1b, BUILD_PLAN, README and the case study draft were updated with these numbers on 2026-11-30 (commit `d00d999`). Treat 129/395 as a development-set figure: the preprocessing was tuned against this same set (intermediate runs kept in `docs/results/stress-pre1..4.json`). The one confident error is vendor name cut to "Saltmarsh" (0.81); S06 currency CAD read as USD at 0.77 is a key-field misread just under the 0.8 review threshold.
**Seeded discrepancies:** B05 QTY_OVER_RECEIVED (billed 100, received 80), B06 PRICE_VARIANCE, B08 TAX_MISMATCH, B12 MISSING_RECEIPT, B14 TOTAL_ARITHMETIC (fix by correction, second reviewer approves), B16 SUSPECT_INSTRUCTIONS, B20 CURRENCY_MISMATCH, B25 DUPLICATE_INVOICE. B01 is clean ($1,512.79). Orgs: Harbor & Pine Hardware, Cobalt Bay Foods, Meridian Labs GmbH.
**Other deliverables:** `docs/CASE_STUDY.md`; 95-second captioned demo `demos/ap-three-way-match-demo.webm` (WebM, not MP4: the installed Playwright ffmpeg only encodes VP8/VP9; Safari/iPhone playback unverified); `scripts/record-demo.mjs` (own DB).

## 4. Known issues and incomplete work
No failing tests or known code bugs. Gaps:
1. (Done 2026-11-30) Stress results and docs now reflect the preprocessing result above.
2. OCR is weak on photos: heavy-damage scans yield nothing, 10 wrong reads on the stress set, one confident error remains. Image-only PDFs, handwriting and real scans untested.
0. (2026-12-25) Branch `ai-line-match` adds AI line suggestions with human approval. Blind test result and limits: `docs/EVALUATION.md`. The app's API path is still mock-tested only; the user does not want paid API calls.
3. **LLM extraction/explanation never run live** (`ENABLE_LLM=0`, no key). Do not claim the AI adds measured value.
4. **No real-document evaluation** (user has no permitted real invoices yet). The stress test and fixtures must never be quoted as real-world accuracy.
5. Not measured: human correction time, manual-baseline time on task, user satisfaction, LLM cost per run.
6. Public demo has no auth by design (read-only mode); a non-demo public instance would let anyone act as Controller. Dockerfile is used by Render's build but was not built locally (no Docker here).
7. Dashboard: not pixel-exact to the reference (IBM Plex Sans), mobile queue scrolls sideways inside its card. Real phone, Safari and manual screen-reader checks are not done (axe scans pass).
8. Sections reserved for the user's own contribution in docs are placeholders; do not fill them in.

## 5. Architecture and decisions
- Stack: TypeScript, Node 24 (`node:sqlite`), Hono, React 19 + Vite, Zod, `decimal.js`, pdf.js, `tesseract.js`, `@napi-rs/canvas` (now a declared dependency), exceljs, vitest, Playwright + axe. Local-first single-user MVP; SQLite not Postgres.
- Layout: `shared/` (money, normalize, schemas, permissions, csvSafe, exceptionCategories) · `server/ingest/` · `server/extract/` · `server/engine/match.ts` (pure deterministic) · `server/pipeline/analyze.ts` · `server/services/` (ingest, matching, review, exports, ai, queries, demo, dashboard) · `server/llm/` · `server/export/` · `server/eval/` (extraction, matching, stress) · `server/access.ts` · `web/src/{pages,components,components/dash,lib}`.
- **Rule that matters:** money, tolerance, tax, duplicate, RBAC and validation are deterministic code, never an LLM. An LLM may only propose grounded extracted fields or reword an explanation whose numbers are verified. No JS floats for money (`shared/money.ts`).
- Document text is untrusted. Every state change writes an `audit_events` row; retryable mutations take an Idempotency-Key. No payment or posting route exists (test AT-9).
- Ports: app 8791; Playwright 8793 with `data/e2e/` (isolated so `data/app.db` is never touched); recording script 8795. Env vars: `PORT DB_PATH HOST NODE_ENV ENABLE_LLM ANTHROPIC_API_KEY ANTHROPIC_MODEL ENABLE_OCR OCR_LANG OCR_CACHE_PATH OCR_LANG_PATH PUBLIC_DEMO DEMO_OPEN DEMO_PASSWORD DEMO_RESET_HOURS`.

## 6. Next steps, priority order
1. ~~Record the measured preprocessing result~~ done (commit `d00d999`). If new OCR work is measured, rerun `npm run eval:stress`, compare against 129/395 (wrong 10, 1 confident error), and update METRICS_PLAN §1b.
2. Improve OCR preprocessing carefully, ideally with a few new held-out stress images so you are not tuning on the same 10 (heavy-damage scans, ruled table borders read as `|`, `Invoice #` read as `Invoice &`, vendor name taken from the wrong line): one change at a time, measure with `npm run eval:stress`, add a regression test per fix, watch the wrong-read count, not just correct count.
3. Real-document evaluation on a permitted, de-identified set when the user has one; report honestly.
4. Run the Claude adapters live only if the user supplies a key and approves cost; then measure cost per run and fill-in accuracy.
5. Measure human correction time and time on task against a manual baseline (needs the user); update METRICS_PLAN measured-vs-estimated table.
6. Real-phone/Safari checks (including WebM demo playback), manual screen-reader pass, optional OCR for image-only PDFs.

## 7. Commands
```bash
cd /Users/romaanmalik/ap-three-way-match
npm install                 # only if node_modules is missing
npm run fixtures            # regenerate the 25 synthetic bundles (deterministic)
npm run seed                # load them into data/app.db (non-destructive)
npm run build && npm start  # production on http://localhost:8791
npm run dev                 # API 8791 + Vite 5173
npm run check               # typecheck + 194 unit/integration tests
npm run test:e2e            # 14 Playwright tests (screenshots go to test-results/; SCREENSHOT_DIR=screenshots refreshes tracked ones)
npm run eval                # extraction + matching metrics (rewrites docs/results/eval-results.json)
npm run eval:stress         # OCR stress test (rewrites docs/results/stress-results.json)
PORT=8797 DB_PATH=/some/scratch.db NODE_ENV=production npx tsx server/index.ts   # throwaway instance
```
Quick demo: open B05 (blocked, quantity mismatch) and click "100" to see the source highlight; B14 (correct the total, switch to the Controller identity, approve, export).

## 8. Rules for the next session
- Work only in this folder. Do **not** touch the user's portfolio website, the Agent Dashboard, other repos, or scheduled tasks.
- **Preserve `data/app.db`, `data/uploads`, `data/exports`**: never reset, delete or reseed. Tests use isolated data.
- Do not push, publish or deploy, and do not change Render settings, without the user's explicit approval. Ask before installing packages or other large changes.
- `npm run eval` and `npm run eval:stress` rewrite tracked results files; restore with `git checkout -- docs/results/eval-results.json docs/results/stress-results.json` unless the update is intended.
- Describe the project honestly: "an AI-assisted working prototype tested on synthetic documents." No claims of real-world accuracy, measured time savings, active AI features, or that the user hand-wrote the code. Never invent metrics.
- Commits: `type: description`, local, no attribution lines, no-reply identity. Keep `CLAUDE.md` short (about 1.3 KB). Run `npm run check` before calling a milestone done.
- The user wants concise answers and one short closing report; work done, not plans.
