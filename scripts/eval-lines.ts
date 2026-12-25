/** Practice-set baselines for line matching. Never opens the locked set. */
import { readFileSync } from "node:fs";
import { currentRules, fuzzyRules, score, tuneThreshold, type LineMatchCase } from "../server/eval/lineMatch.ts";
const f = JSON.parse(readFileSync(new URL("../fixtures/line-match/practice.json", import.meta.url), "utf8")) as { labelStatus: string; cases: LineMatchCase[] };
if (f.labelStatus !== "human-checked") console.log("PROVISIONAL: labels not checked by a person yet");
const t = tuneThreshold(f.cases);
console.log("current rules ", score(f.cases, f.cases.map(currentRules)));
console.log(`rules + fuzzy (threshold ${t})`, score(f.cases, f.cases.map(fuzzyRules(t))));
