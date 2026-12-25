/** Line-match evaluation: can an invoice line be paired with a PO line when the codes and wording differ? Synthetic data only. */
import { dice, normSku } from "../../shared/normalize.ts";
import type { LineSuggestInput } from "../llm/adapters.ts";

export interface LineMatchCase extends LineSuggestInput { id: string; type: string; answer: number | null }
export type Predict = (c: LineSuggestInput) => number | null;

/** What server/engine/match.ts does today: same normalised SKU, or same description when there is no SKU. */
export const currentRules: Predict = ({ invoice, poLines }) => {
  const key = (l: { sku: string | null; description: string }) => (l.sku ? normSku(l.sku) : `DESC:${l.description.toLowerCase().trim()}`);
  const i = poLines.findIndex((l) => key(l) === key(invoice));
  return i < 0 ? null : i + 1;
};

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9./]+/g, " ").trim();
/** Rules first, then the closest description by bigram similarity if it clears the threshold. */
export const fuzzyRules = (threshold: number): Predict => (c) => {
  const exact = currentRules(c);
  if (exact) return exact;
  const s = c.poLines.map((l) => dice(clean(c.invoice.description), clean(l.description)));
  const best = Math.max(...s);
  return best >= threshold ? s.indexOf(best) + 1 : null;
};

export function score(cases: LineMatchCase[], predictions: (number | null)[]) {
  let correctMatch = 0, wrongMatch = 0, missed = 0, correctNone = 0;
  cases.forEach((c, i) => {
    const p = predictions[i] ?? null;
    if (p === null) c.answer === null ? correctNone++ : missed++;
    else p === c.answer ? correctMatch++ : wrongMatch++;
  });
  return { n: cases.length, correct: correctMatch + correctNone, correctMatch, wrongMatch, missed, correctNone };
}

/** Threshold with the most correct answers on the practice set; ties go to the stricter one (fewer wrong matches). */
export function tuneThreshold(practice: LineMatchCase[]) {
  let best = { threshold: 1, correct: -1 };
  for (let t = 100; t >= 10; t -= 5) {
    const s = score(practice, practice.map(fuzzyRules(t / 100)));
    if (s.correct > best.correct) best = { threshold: t / 100, correct: s.correct };
  }
  return best.threshold;
}
