const registerFiles = [
  "assets.csv",
  "market-observations.csv",
  "organizations.csv",
  "purchases.csv",
  "use-cases.csv",
  "value-rankings.csv",
] as const;

export async function createSiteDataBundle(
  fetchSource: (path: string) => Promise<Response>,
  subtle: SubtleCrypto,
) {
  const context = (await (await fetchSource("agent-context.json")).json()) as {
    format?: unknown;
    version?: unknown;
    registers?: Record<string, { sha256?: unknown }>;
  } | null;
  if (
    context?.format !== "pc-hardware-plan-agent-context" ||
    context.version !== 1 ||
    !registerFiles.every((name) => {
      const hash = context.registers?.[name]?.sha256;
      return typeof hash === "string" && /^[0-9a-f]{64}$/.test(hash);
    })
  ) {
    throw new Error("The dashboard snapshot has missing or unsupported register checksums.");
  }

  // Keep a leading BOM so restoring the bundle reproduces the original file bytes.
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const entries = await Promise.all(
    registerFiles.map(async (name) => {
      const bytes = await (await fetchSource(`local/${name}`)).arrayBuffer();
      const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
      const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (sha256 !== context.registers?.[name]?.sha256) {
        throw new Error(`${name} differs from the dashboard snapshot. Try downloading again.`);
      }
      return [name, { sha256, content: decoder.decode(bytes) }] as const;
    }),
  );
  return {
    format: "pc-hardware-plan-site-data",
    version: 1,
    created_at: new Date().toISOString(),
    files: Object.fromEntries(entries),
  };
}
