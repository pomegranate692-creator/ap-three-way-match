/**
 * LIVE line-match evaluation. Calls the Claude API and costs money.
 *   npx tsx --env-file=.env scripts/eval-lines-live.ts practice --cap 0.50
 *   npx tsx --env-file=.env scripts/eval-lines-live.ts locked --cap 0.50     (runs once, then refuses)
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { currentRules, fuzzyRules, score, tuneThreshold, type LineMatchCase } from "../server/eval/lineMatch.ts";
import { createClaudeAdapters } from "../server/llm/adapters.ts";

const LOCKED_SHA = "0d6d9a0652433953d9d78fdcea436703048efa295cdcee3896cd8c6fe55a03f0";
/** USD per million tokens, list price checked 2026-12-25. An unlisted model is refused so the cap can never be wrong. */
const PRICES: Record<string, { input: number; output: number }> = { "claude-sonnet-5-5": { input: 2, output: 10 }, "claude-haiku-5-5": { input: 0.1, output: 0.5 } };
const MAX_CALL_TOKENS = { input: 3000, output: 1000 };

const set = process.argv[2];
const cap = Number(process.argv[process.argv.indexOf("--cap") + 1]);
if (set !== "practice" && set !== "locked") throw new Error("Say which set: practice or locked");
if (!process.argv.includes("--cap") || !(cap > 0)) throw new Error("Set a spending cap in dollars, for example --cap 0.50");
const key = process.env.ANTHROPIC_API_KEY;
if (!key) throw new Error("ANTHROPIC_API_KEY is not set in .env");
const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const price = PRICES[model];
if (!price) throw new Error(`No price listed for ${model}`);
const file = (n: string) => new URL(`../fixtures/line-match/${n}.json`, import.meta.url);
const out = new URL(`../docs/results/line-match-${set}.json`, import.meta.url);
if (set === "locked" && existsSync(out)) throw new Error("The locked set has already been run once.");
const raw = readFileSync(file(set), "utf8");
if (set === "locked" && createHash("sha256").update(raw).digest("hex") !== LOCKED_SHA) throw new Error("The locked set has changed since it was reviewed.");
const load = (s: string) => (JSON.parse(s) as { cases: LineMatchCase[] }).cases;
const cases = load(raw);

const usd = (i: number, o: number) => (i * price.input + o * price.output) / 1e6;
const worst = usd(MAX_CALL_TOKENS.input, MAX_CALL_TOKENS.output);
const a = createClaudeAdapters({ apiKey: key, model, maxRetries: 0, timeoutMs: 60_000 });
let failed = 0;
const spent = () => usd(a.client.usage.inputTokens, a.client.usage.outputTokens) + failed * worst; // a failed call is counted at its worst case
const rows: { id: string; type: string; answer: number | null; ai: number | null; reason: string; ms: number }[] = [];
let stopped = false;
for (const c of cases) {
  if (spent() + worst > cap) { stopped = true; break; }
  const t = performance.now();
  try {
    const r = await a.suggestLine!({ invoice: c.invoice, poLines: c.poLines });
    rows.push({ id: c.id, type: c.type, answer: c.answer, ai: r.match, reason: r.reason, ms: Math.round(performance.now() - t) });
  } catch (e) {
    failed++;
    rows.push({ id: c.id, type: c.type, answer: c.answer, ai: null, reason: `CALL FAILED: ${(e as Error).message}`, ms: Math.round(performance.now() - t) });
  }
}
const threshold = tuneThreshold(load(readFileSync(file("practice"), "utf8")));
const done = cases.slice(0, rows.length);
const t0 = performance.now();
const fuzzy = done.map(fuzzyRules(threshold));
const fuzzyMs = performance.now() - t0;
const ms = rows.map((r) => r.ms).sort((x, y) => x - y);
const result = {
  set, model, ranAt: new Date().toISOString(), complete: !stopped, failedCalls: failed,
  currentRules: score(done, done.map(currentRules)), fuzzy: { threshold, totalMs: Number(fuzzyMs.toFixed(2)), ...score(done, fuzzy) }, ai: score(done, rows.map((r) => r.ai)),
  tokens: a.client.usage, costUsd: Number(spent().toFixed(5)), capUsd: cap, latencyMs: { median: ms[Math.floor(ms.length / 2)] ?? null, slowest: ms.at(-1) ?? null },
  wrong: rows.map((r, i) => ({ ...r, fuzzy: fuzzy[i] ?? null })).filter((r) => r.ai !== r.answer || r.fuzzy !== r.answer),
};
writeFileSync(out, JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify({ ...result, wrong: result.wrong.filter((r) => r.ai !== r.answer) }, null, 2));
