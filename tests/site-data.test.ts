import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createSiteDataBundle } from "../web/lib/site-data.js";

const registerNames = [
  "assets.csv",
  "market-observations.csv",
  "organizations.csv",
  "purchases.csv",
  "use-cases.csv",
  "value-rankings.csv",
];

function fixture(overrides: Record<string, string> = {}) {
  const content = "\uFEFFid,note\r\n1,café\r\n";
  const bytes = new TextEncoder().encode(content);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const context = {
    format: "pc-hardware-plan-agent-context",
    version: 1,
    registers: Object.fromEntries(registerNames.map((name) => [name, { sha256 }])),
  };
  const fetchSource = async (path: string) =>
    path === "agent-context.json" ? Response.json(context) : new Response(overrides[path] ?? bytes);
  return { content, sha256, fetchSource };
}

test("site bundles preserve UTF-8 CSV bytes including BOM and CRLF", async () => {
  const { content, sha256, fetchSource } = fixture();
  const bundle = await createSiteDataBundle(fetchSource, crypto.subtle);
  assert.equal(bundle.format, "pc-hardware-plan-site-data");
  assert.equal(bundle.version, 1);
  assert.deepEqual(
    bundle.files,
    Object.fromEntries(registerNames.map((name) => [name, { sha256, content }])),
  );
});

test("site bundles reject a CSV from a different snapshot even when its header matches", async () => {
  const { fetchSource } = fixture({ "local/assets.csv": "\uFEFFid,note\r\n2,other\r\n" });
  await assert.rejects(
    createSiteDataBundle(fetchSource, crypto.subtle),
    /assets\.csv differs from the dashboard snapshot/,
  );
});
