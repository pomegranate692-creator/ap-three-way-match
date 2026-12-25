import { beforeAll, describe, expect, it } from "vitest";
import { createClaudeAdapters } from "../../server/llm/adapters.ts";
import { U, bundleByLabel, makeApp } from "../helpers.ts";

describe("AI line suggestion (mock model)", () => {
  let sent = "";
  const llm = createClaudeAdapters({ apiKey: "test", model: "mock", transport: async (r) => {
    sent = r.user;
    return { status: 200, text: '{"match":1,"reason":"Same item under the supplier\'s own code."}' };
  } }, "mock");
  const t = makeApp(llm);
  const dana = t.as(U.harbor, "clerk");
  beforeAll(async () => { await t.as(U.harbor, "controller").post("/api/demo/load"); }, 120_000);

  it("suggests without changing anything, then approval re-runs the rules", async () => {
    const before = await bundleByLabel(dana, "B01");
    const inv = before.documents.find((x: any) => x.role === "invoice");
    const poSku = before.run.result.lines.find((l: any) => l.invLine === 1).sku;
    await dana.put(`/api/documents/${inv.id}/fields/line.1.sku`, { value: "SUPPLIER-77", reason: "simulate a supplier code" });
    const broken = await bundleByLabel(dana, "B01");
    expect(broken.exceptions.some((e: any) => e.code === "UNORDERED_ITEM" && e.status === "open")).toBe(true);

    const s = await dana.post(`/api/bundles/${before.bundle.id}/lines/1/suggest`);
    expect(s.status).toBe(200);
    expect(s.data.match.sku).toBe(poSku);
    expect(sent).not.toMatch(/unitPrice|"qty"|amount/);
    const after = await bundleByLabel(dana, "B01");
    expect(after.run.version).toBe(broken.run.version);

    await dana.put(`/api/documents/${s.data.invoiceDocumentId}/fields/${s.data.fieldKey}`, { value: s.data.match.sku, reason: "Approved AI suggestion" });
    const fixed = await bundleByLabel(dana, "B01");
    expect(fixed.bundle.recommendation).toBe("READY_FOR_APPROVAL");
    expect(fixed.run.result.computed).toEqual(before.run.result.computed);
  });
  it("refuses a role that cannot correct fields, and is off when AI is disabled", async () => {
    const id = (await bundleByLabel(dana, "B02")).bundle.id;
    expect((await t.as(U.harbor, "purchasing").post(`/api/bundles/${id}/lines/1/suggest`)).status).toBe(403);
    expect((await makeApp().as(U.harbor, "clerk").post(`/api/bundles/${id}/lines/1/suggest`)).status).toBe(409);
  });
});
