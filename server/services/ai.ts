import type { Ctx } from "../context.ts";
import { audit, conflict, forbidden, notFound } from "../context.ts";
import { get, newId, run } from "../db.ts";
import { canCorrectFields } from "../../shared/permissions.ts";
import { LlmUnavailable } from "../llm/claude.ts";
import { bundleDocs, canonOf, getSettings, sha256, type BundleRow } from "./common.ts";
import { getBundleDetail } from "./queries.ts";

/**
 * Optional plain-language summary. The deterministic explanations always exist; this only rewords them.
 * It is rejected unless every number in the model's text already appears in the computed evidence.
 */
export async function generateAiSummary(ctx: Ctx, bundleId: string): Promise<{ summary: string; model: string | null }> {
  const status = ctx.llm.status();
  if (!status.enabled || !ctx.llm.explain) throw conflict(`AI summaries are unavailable: ${status.reason} The template explanations on each exception are used instead.`);
  const d = getBundleDetail(ctx, bundleId);
  const open = d.exceptions.filter((e) => e.status === "open");
  if (!open.length) throw conflict("There are no open exceptions to summarise.");
  const input = {
    bundleLabel: d.bundle.label, recommendation: d.bundle.recommendation ?? "n/a",
    exceptions: open.map((e) => ({ code: e.code, severity: e.severity, title: e.title, explanation: e.explanation, expected: e.expected, actual: e.actual, delta: e.delta, currency: e.currency })),
  };
  let summary: string | null;
  try {
    summary = await ctx.llm.explain(input);
  } catch (e) {
    const why = e instanceof LlmUnavailable ? e.reason : "error";
    audit(ctx, { action: "ai.summary_failed", entityType: "bundle", entityId: bundleId, bundleId, kind: "agent", note: `Falling back to templates (${why}: ${(e as Error).message})` });
    throw conflict(`The AI service is unavailable right now (${why}). Template explanations remain available.`);
  }
  if (!summary) {
    audit(ctx, { action: "ai.summary_rejected", entityType: "bundle", entityId: bundleId, bundleId, kind: "agent", note: "Model text quoted a number not present in the computed evidence; discarded." });
    throw conflict("The AI summary was discarded because it contained a figure that is not in the computed evidence. Template explanations remain available.");
  }
  run(ctx.db, `INSERT INTO decisions(id,org_id,bundle_id,document_id,run_id,kind,actor,model,input_hash,output_json,created_at) VALUES (?,?,?,NULL,?,'explanation','llm',?,?,?,?)`,
    newId("dec"), ctx.orgId, bundleId, d.run?.id ?? null, status.model, sha256(JSON.stringify(input)), JSON.stringify({ summary }), ctx.now());
  audit(ctx, { action: "ai.summary_created", entityType: "bundle", entityId: bundleId, bundleId, kind: "agent", note: `Summary by ${status.model}; numbers verified against evidence` });
  return { summary, model: status.model };
}

export interface LineSuggestionResult { invoiceDocumentId: string; fieldKey: string; match: { sku: string; description: string | null } | null; reason: string; model: string | null }

/**
 * Suggest which PO line an unpaired invoice line refers to. Changes nothing: a person approves it through the normal
 * field correction, which re-runs the deterministic match. No quantities or prices are sent to the model.
 */
export async function suggestPoLine(ctx: Ctx, bundleId: string, lineIndex: number): Promise<LineSuggestionResult> {
  const status = ctx.llm.status();
  if (!status.enabled || !ctx.llm.suggestLine) throw conflict(`AI suggestions are unavailable: ${status.reason}`);
  if (!canCorrectFields(ctx.actor.role)) throw forbidden("Your role cannot correct invoice lines. Ask an AP Clerk or Controller.");
  const bundle = get<BundleRow>(ctx.db, "SELECT * FROM bundles WHERE id=? AND org_id=?", bundleId, ctx.orgId);
  if (!bundle) throw notFound("Bundle");
  const { po, invoice } = bundleDocs(ctx.db, bundleId);
  if (!po || !invoice) throw conflict("A purchase order and an invoice are both needed.");
  const settings = getSettings(ctx.db, ctx.orgId);
  const line = canonOf(ctx.db, invoice, settings).lines.find((l) => l.index === lineIndex);
  if (!line) throw notFound("Invoice line");
  const poLines = canonOf(ctx.db, po, settings).lines.filter((l) => l.sku);
  if (!poLines.length) throw conflict("The purchase order has no item codes to match against.");
  const text = (l: typeof line) => ({ sku: l.sku, description: l.description ?? "", uom: l.uom });
  const input = { invoice: text(line), poLines: poLines.map(text) };
  let out: { match: number | null; reason: string };
  try {
    out = await ctx.llm.suggestLine(input);
  } catch (e) {
    const why = e instanceof LlmUnavailable ? e.reason : "error";
    audit(ctx, { action: "ai.line_failed", entityType: "bundle", entityId: bundleId, bundleId, kind: "agent", note: `Invoice line ${lineIndex}: no suggestion (${why})` });
    throw conflict(`The AI service is unavailable right now (${why}). Correct the item code by hand instead.`);
  }
  const hit = out.match === null ? null : poLines[out.match - 1]!;
  run(ctx.db, `INSERT INTO decisions(id,org_id,bundle_id,document_id,run_id,kind,actor,model,input_hash,output_json,created_at) VALUES (?,?,?,?,NULL,'recommendation','llm',?,?,?,?)`,
    newId("dec"), ctx.orgId, bundleId, invoice.id, status.model, sha256(JSON.stringify(input)), JSON.stringify({ type: "line_suggestion", line: lineIndex, ...out }), ctx.now());
  audit(ctx, { action: "ai.line_suggested", entityType: "bundle", entityId: bundleId, bundleId, kind: "agent", note: `Invoice line ${lineIndex}: ${hit ? `suggested PO item ${hit.sku}` : "no match suggested"} by ${status.model}. Nothing changes until a person approves.` });
  return { invoiceDocumentId: invoice.id, fieldKey: `line.${lineIndex}.sku`, match: hit ? { sku: hit.sku!, description: hit.description } : null, reason: out.reason, model: status.model };
}
