/** Scores saved model answers (blind run, no API) against the line-match sets, next to the rule baselines. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { currentRules, fuzzyRules, score, tuneThreshold, type LineMatchCase } from "../server/eval/lineMatch.ts";
const at = (p: string) => new URL(`../${p}`, import.meta.url);
const load = (n: string) => (JSON.parse(readFileSync(at(`fixtures/line-match/${n}.json`), "utf8")) as { cases: LineMatchCase[] }).cases;
const threshold = tuneThreshold(load("practice"));
for (const set of ["practice", "locked"]) {
  const answers = JSON.parse(readFileSync(at(`docs/results/line-match-answers-${set}.json`), "utf8")) as { id: string; match: number | null; reason: string }[];
  const cases = load(set);
  if (answers.length !== cases.length) throw new Error(`${set}: expected ${cases.length} answers`);
  const byId = new Map(answers.map((a) => [a.id, a]));
  const ai = cases.map((c) => { const a = byId.get(c.id); if (!a) throw new Error(`missing ${c.id}`); return a.match; });
  const fuzzy = cases.map(fuzzyRules(threshold));
  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) cases.map(fuzzyRules(threshold));
  const result = {
    set, method: "Blind run by a fresh Claude Sonnet session on a Claude plan, all 20 cases in one prompt. Not run through the app's API adapter.",
    currentRules: score(cases, cases.map(currentRules)), fuzzy: { threshold, msPer20: Number(((performance.now() - t0) / 1000).toFixed(3)), ...score(cases, fuzzy) }, ai: score(cases, ai),
    apiCostUsd: "not measured", aiLatency: "not measured per line",
    wrong: cases.map((c, i) => ({ id: c.id, type: c.type, invoice: c.invoice.description, answer: c.answer, ai: ai[i], fuzzy: fuzzy[i] })).filter((r) => r.ai !== r.answer || r.fuzzy !== r.answer),
  };
  writeFileSync(at(`docs/results/line-match-${set}.json`), JSON.stringify(result, null, 2) + "\n");
  console.log(set, JSON.stringify({ rules: result.currentRules, fuzzy: result.fuzzy, ai: result.ai }));
  for (const w of result.wrong) console.log("  ", w.id, w.type, w.invoice, "| right", w.answer, "ai", w.ai, "fuzzy", w.fuzzy);
}
