# Line matching evaluation

**Question:** when an invoice line and a PO line describe the same item differently, can AI suggest the right match better than simple text matching?

**Answer so far:** yes on this small synthetic test. It is not evidence of accuracy on real invoices.

## Test set
40 synthetic cases, each one invoice line and four PO lines. 30 have one right match and 10 have none. They cover abbreviations, different wording, unit conversions, supplier codes, near misses, fees, and two lines with instructions hidden in the text.

- **Practice (20):** used to set the fuzzy threshold. Labels written by AI, not reviewed by a person.
- **Locked (20):** labels written by AI, then all 20 reviewed by Romaan Malik before the run, with no changes. Run once. SHA-256 `0d6d9a06...a03f0`.

The set only contains lines the current rules cannot pair, so the current rules score low by design.

## Methods
1. **Current rules:** same item code, or same description when there is no code.
2. **Rules plus fuzzy text:** closest description by letter pair similarity, threshold 0.45 chosen on the practice set.
3. **AI:** a fresh Claude Sonnet session that saw only the instructions, invoice lines and PO options, never the answers. The wording is the same as the app's `suggestLine` adapter.

## Results, locked set (20)
| Method | Right | Right match | Right "no match" | Wrong match | Missed |
|---|---|---|---|---|---|
| Current rules | 5 (25%) | 0 of 15 | 5 of 5 | 0 | 15 |
| Rules plus fuzzy text | 9 (45%) | 8 of 15 | 1 of 5 | 6 | 5 |
| AI | 20 (100%) | 15 of 15 | 5 of 5 | 0 | 0 |

Practice set (20): current rules 5, fuzzy 11, AI 20.

**Wrong answers.** AI: none in either set. Fuzzy, locked set: LM02, LM04, LM06, LM12, LM30 missed; LM10, LM18, LM32, LM36, LM38, LM40 matched to the wrong item. It tends to pick a near miss, such as size L gloves for XL or an open bearing for a sealed one. Full list: `docs/results/line-match-locked.json`.

## Cost and speed
| Method | Cost | Speed |
|---|---|---|
| Current rules, fuzzy text | $0 | under 1 ms for 20 lines |
| AI | API cost **not measured** | per line speed **not measured** |

The AI answers came from a Claude plan session with all 20 lines in one prompt, not from the paid API. The app sends one line at a time, so results could differ.

## Limits
- Small: with 20 of 20 right, the true rate on similar lines could still be as low as about 83% (95% interval, 83% to 100%).
- AI wrote the test lines and AI answered them. That likely makes them easier than real supplier text.
- Common products and four options per line. Real POs can be longer and messier.
- **The app's own API path has never run live.** It is tested against a fake model only.
- No real invoices were used.

## Safety
AI only suggests. It never sees prices or quantities, a person must approve, and approval goes through the normal audited correction, which reruns the rules. The feature is off by default.

## Reproduce
`npx tsx scripts/record-line-results.ts` rescores the saved answers. `scripts/eval-lines-live.ts` is the unused paid runner; it needs a key and a spending cap.
