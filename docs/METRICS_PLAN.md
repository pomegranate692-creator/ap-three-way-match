# Metrics plan

**Status legend:** `MEASURED` = produced by running code in this repo (reproduce with the command shown) · `ESTIMATED` = reasoned, not measured · `UNTESTED` = placeholder, no data yet.

> All MEASURED values below come from **synthetic, self-authored fixtures**: the same team wrote the document generator and the extractor. They are an optimistic ceiling and say nothing reliable about real-world accuracy. The honest next step is to run the same harness on real, unseen supplier documents (with permission).

## 1. Measured on the 25-bundle synthetic set (`npm run eval`, results in `docs/results/eval-results.json`)
| KPI | Definition | Result | Status |
|---|---|---|---|
| Document-type accuracy | PO/receipt/invoice detected correctly | 72/72 = 100% | MEASURED (synthetic) |
| **Field extraction F1** | Per-field value equality vs generator gold (header + totals + line fields); wrong value counts as FP and FN | 100.0% overall (header 100.0%, line fields 100.0%) | MEASURED (synthetic) |
| **Line-item match accuracy** | Gold lines whose SKU, qty, price and amount (receipt: SKU, qty) were all extracted correctly | 162/162 = 100% | MEASURED (synthetic) |
| **Exception precision / recall** (bundle level) | Flagged vs seeded: 8 seeded discrepancies, 17 clean | precision 100%, recall 100% (TP 8 · FP 0 · FN 0 · TN 17) | MEASURED (synthetic) |
| Exact exception code | Produced code set equals intended code set | 25/25 | MEASURED (synthetic) |
| Baseline B0 — *total-only compare* | Flag when invoice total ≠ PO total | precision 50%, recall 50%, F1 50% | MEASURED (synthetic) |
| Baseline B1 — *zero-tolerance line compare* | Flag any qty/price difference or qty > received; no tax/currency/duplicate logic | precision 80%, recall 50%, F1 61.5% | MEASURED (synthetic) |
| Latency, PDF → fields (per invoice, warm) | `analyzePdf` wall time, 50 runs on this laptop | median 1.7 ms · p95 2.3 ms | MEASURED (this machine, tiny 1-page PDFs) |
| Test suite | `npm test` (unit + integration) / `npm run test:e2e` (browser) | 112 passed / 4 passed | MEASURED |

Why B0/B1: they are the transparent "simple deterministic alternatives" a spreadsheet user would apply. They fail in specific, explainable ways — B0 cannot see over-billing that preserves the PO total and false-flags every partial receipt; B1 cannot see tax, currency, duplicates or injected text.

## 1b. SYNTHETIC STRESS TEST: OCR on degraded phone-style photos (`npm run eval:stress`, results in `docs/results/stress-results.json`)
**Kept separate from §1 (clean synthetic PDFs) and from any future real-document results. This is not real-world accuracy.** 10 invoices from fictional vendors, drawn with layouts, fonts, label wording, date formats and currency placements that are not in the 25-bundle fixtures (`fixtures/stress/`, generator `scripts/make-stress-fixtures.mjs`), then degraded like phone photos (rotation, skew, uneven lighting and a cast shadow, blur, low resolution, sensor noise, JPEG compression). Ground truth is computed from the source numbers, not read from the images. Every expected field is scored exactly one way: **correct**, **wrong** (a different value was read) or **missed** (nothing read); a value read where the truth is "absent" is **spurious**. A read counts as *confident* when the extractor's own confidence is at or above 0.8, the app's review threshold.

**Current result** (measured 2026-11-30 with the code as of commit `3a7e81f`; two runs gave identical output, so it is reproducible):

| Damage level (docs) | Fields expected | Correct | Wrong | Missed | Spurious | Wrong or spurious at conf ≥ 0.8 | Mean OCR word conf. |
|---|---|---|---|---|---|---|---|
| Light (3): ≤ 0.8° rotation, blur 0.5 px, 85% scale, JPEG q80 | 94 | 45 (47.9%) | 3 | 46 | 0 | 1 | 0.80 |
| Medium (4): ≤ 2° rotation, blur 1.0 px, 60% scale, shadow, JPEG q60 | 164 | 84 (51.2%) | 7 | 73 | 0 | 0 | 0.76 |
| Heavy (3): ≤ 4° rotation, blur 1.4 px, 50% scale, strong shadow, desk background, JPEG q40 | 137 | 0 (0.0%) | 0 | 137 | 0 | 0 | 0.27 |
| **All (10)** | **395** | **129 (32.7%)** | **10** | **256** | **0** | **1** | |

Key fields only (invoice number, date, currency, subtotal, tax, total; line SKU, quantity, unit price, amount): 86 of 276 correct (31.2%), 3 wrong, 187 missed, 0 confident errors. Light 34/66, medium 52/108, heavy 0/102. Document type was recognised from the page text in 7 of 10; the three heavy scans fell back to INVOICE after a "could not be determined" warning, so they do not count as read. 41 of the 129 correct values were themselves marked below 0.8 (a human would be asked to check them).

**Before and after.** The first measurement, taken before any OCR image preprocessing existed, was 46 of 395 correct (11.6%): light 39, medium 7, heavy 0; 3 wrong; 1 confident error; key fields 31 of 276; mean OCR word confidence 0.74 / 0.49 / 0.27. The work in between (commit `11a83d9`) added image clean-up before OCR (grayscale, upscale toward 300 dpi, lighting flattening, deskew), a choice between the original and the enhanced reading, a guard that lowers the confidence of figures that do not add up arithmetically, and mapping of source boxes back to the original photo. The effect of each piece was not isolated.

What the numbers say, and what they do not:
- **Medium-damage photos improved most (7 to 84 correct); heavy ones are still unreadable (0 of 137).** Tesseract returns almost nothing on them (mean word confidence 0.27), so the extractor never sees the table. Light damage improved only modestly (39 to 45); S01 (9 of 35) and S03 (2 of 24) are still poor. The earlier diagnosis for light photos (ruled table borders read as `|`, `Invoice #` read as `Invoice &`) was not re-checked after preprocessing.
- **Most failures are still "read nothing" (256 of 395), but wrong reads rose from 3 to 10.** 9 of the 10 wrong reads were marked below 0.8, so the app would ask for review: a stray `~~` as a PO number (0.11), a tax ID one digit off (0.50) and another with an extra letter (0.24), a line amount `492.001` (0.47), SKU `ki` (0.53), a garbled description (0.23), unit `FA` for `EA` (0.73), and a description differing only in capitalisation (0.79). **The one confident error is a vendor name cut to "Saltmarsh" (0.81).**
- **Watch the currency misread.** In S06 the currency `CAD` was read as `USD` at confidence 0.77, just under the 0.8 threshold. It was flagged, but a small shift in confidence would have let a wrong currency through; a currency check against the supplier record would be a sensible guard (not built).
- **These numbers are a development-set figure, not held out.** The preprocessing and guards were developed while measuring against this same set. Four intermediate runs are kept as `docs/results/stress-pre1.json` to `stress-pre4.json` (129, 85 and 129 correct in the later three; 56 in the first); what each run changed is not recorded here. An earlier version of this section said no extractor changes were made to fit the set; that statement applied only to the first measurement.
- **Other caveats.** 10 documents, one layout each; damage severity was chosen by the author before OCR was run (heavy was eased once, before any OCR number existed); the same author wrote the generator and the scorer. Tesseract was left at its defaults. Header locale hints (number format, day/month order) are supplied per document, as an organisation setting would supply them.
- **Earlier fix kept:** the "hidden text" risk flag now applies only to PDF text layers, because OCR noise produced tiny word boxes on 3 of the 10 scans (test `tests/unit/injection-ocr.test.ts`).

## 2. Not yet measured (placeholders)
| KPI | Method to measure | Value |
|---|---|---|
| **Human correction time** | Instrument the review screen (time from opening a bundle to approve/reject) over N real clerks × M bundles; report median and IQR; compare with §3 | `[UNTESTED]` |
| Manual baseline time-on-task | Time-and-motion on the manual three-document comparison (≥ 10 bundles per clerk, ≥ 3 clerks) | `[UNTESTED]` (PRD guess of 8–15 min/bundle is an ESTIMATE, not data) |
| Error rate with app vs manual | Seed known errors into a blinded set; count missed/false flags per condition | `[UNTESTED]` |
| Correction rate on real documents | corrections ÷ extracted fields (the app already stores both; `GET /api/stats`) | `[UNTESTED]` (synthetic demo value is 0 until someone edits) |
| End-to-end completion rate | share of bundles reaching approved/rejected without developer help | `[UNTESTED]` |
| Reliability | uptime/error rate over a real pilot | `[UNTESTED]` |
| Cost per run | tokens × price if the Claude adapters are enabled; deterministic path costs no API fees | `[UNTESTED]` — adapters never run live here |
| User satisfaction | SUS or 5-point post-task survey | `[UNTESTED]` |
| Accuracy on scanned / handwritten / unseen layouts | run `npm run eval` against a real, labelled set | Scanned: one run on 5 synthetic scans (4 clean ~220 dpi, 1 deliberately poor ~90 dpi), 107 ground-truth fields from the same documents' PDF text: 87 read correctly, 5 wrong, 15 missing; all 5 wrong reads carried confidence below the 0.8 review threshold (none confidently wrong); document type right 5/5. Rendered by the same project, so an optimistic bound. Handwritten, real-world scans and unseen layouts `[UNTESTED]` |

## 3. Measurement protocol (for the untested items)
1. **Sample**: ≥ 30 real bundles (de-identified) incl. partial receipts, discounts, multi-currency; hold out ≥ 10 never used while tuning rules.
2. **Gold**: two people label fields independently; resolve disagreements; store as `fixtures/real-gold.json` (kept private).
3. **Accuracy**: extend `server/eval/*` with the real set; report F1 with per-supplier breakdown and 95% bootstrap intervals.
4. **Time**: A/B within-subject, order counterbalanced: manual (spreadsheet) vs app; stopwatch from "open PDFs" to "decision recorded".
5. **Errors**: seed ≥ 10 known discrepancies into a blinded pool; compare misses and false alarms.
6. **Cost/latency**: if the LLM adapter is enabled, log tokens and wall time per call (client already counts calls) and report per bundle.
7. Record date, commit, machine, fixture hash for every reported number.

## 4. Known threats to validity
Self-authored fixtures; three layout families only; native-text PDFs only; one-page documents; the extractor's label vocabulary was written knowing the fixtures; no real users yet.
