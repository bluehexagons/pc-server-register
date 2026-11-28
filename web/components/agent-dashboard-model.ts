import type { CsvRecord } from "../lib/csv.js";
import { httpUrl } from "../lib/links.js";

export type AgentEntry = {
  register: string;
  key: Record<string, string>;
  portfolio_id: string;
  title: string;
  status: string;
  reasons: string[];
};
export type AgentTask = { id: string; title: string; description: string; entries: AgentEntry[] };
export type AgentRecommendation = CsvRecord & {
  item_id: string;
  title: string;
  portfolio_id: string;
  use_case_label: string;
  status: string;
};
export type AgentContext = {
  format: "pc-hardware-plan-agent-context";
  version: 1;
  as_of: string;
  source: "local" | "schemas";
  freshness_days: number;
  registers: Record<
    string,
    { path: string; sha256: string; headers: string[]; records: CsvRecord[] }
  >;
  tasks: AgentTask[];
  recorded_recommendations: AgentRecommendation[];
};

export function scopedTasks(context: AgentContext, portfolio: string): AgentTask[] {
  return context.tasks.map((task) => ({
    ...task,
    entries: task.entries.filter((entry) => !portfolio || entry.portfolio_id === portfolio),
  }));
}

export function registerRecords(context: AgentContext, register: string): CsvRecord[] {
  return context.registers[register]?.records ?? [];
}

export function scopedRecords(
  context: AgentContext,
  register: string,
  portfolio: string,
): CsvRecord[] {
  return registerRecords(context, register).filter(
    (row) => !portfolio || (row.portfolio_id || "UNASSIGNED") === portfolio,
  );
}

export function scopedRecommendations(
  context: AgentContext,
  portfolio: string,
): AgentRecommendation[] {
  return context.recorded_recommendations.filter(
    (row) => !portfolio || row.portfolio_id === portfolio,
  );
}

export function recommendationRecord(
  context: AgentContext,
  recommendation: AgentRecommendation,
): CsvRecord | undefined {
  return registerRecords(context, recommendation.register ?? "").find(
    (row) => row.record_id === recommendation.item_id,
  );
}

/** Describe the recorded ranking without inventing a purchase approval or a health check. */
export function decisionKind(row: AgentRecommendation): "reuse" | "wait" | "resolve" | "compare" {
  if (/^wait\b/i.test(row.tier ?? "")) return "wait";
  if (row.register === "assets.csv") return "reuse";
  if (/^(requirement|map first)\b/i.test(row.tier ?? "")) return "resolve";
  return "compare";
}

const usdFormatter = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function usd(value: string | undefined): string {
  if (!value?.trim()) return "Unknown";
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return "Unknown";
  return usdFormatter.format(amount);
}

export function validEvidenceDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Market rows have no portfolio field. Associate them only through exact validated source URLs. */
export function scopedEvidence(context: AgentContext, portfolio: string): CsvRecord[] {
  let observations = registerRecords(context, "market-observations.csv");
  if (portfolio) {
    const urls = new Set(
      scopedRecords(context, "purchases.csv", portfolio).map((row) => httpUrl(row.url ?? "")),
    );
    urls.delete(null);
    observations = observations.filter((row) => urls.has(httpUrl(row.source_url ?? "")));
  }
  return observations
    .map((row) => {
      const date = row.observation_date ?? "";
      return { row, date: date <= context.as_of && validEvidenceDate(date) ? date : "" };
    })
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(({ row }) => row);
}

/** Reviews stay concise; a targeted task includes its stable keys for fresh-data verification. */
export function agentRequest(context: AgentContext, portfolio: string, taskId = ""): string {
  const tasks = scopedTasks(context, portfolio).filter((task) => !taskId || task.id === taskId);
  const goal = taskId
    ? (tasks[0]?.title ?? "Review the plan")
    : "Review the plan and recommend the next useful decisions: reuse existing hardware, buy, or wait.";
  const lines = [
    `PC & Server Register: ${goal}`,
    `Planning scope: ${portfolio || "all portfolios"}. Dashboard snapshot: ${context.as_of}.`,
    "Read AGENTS.md and agent/workflow.md in the PC & Server Register repository. Run npm run --silent agent:context -- --json" +
      (portfolio ? ` --portfolio '${portfolio.replaceAll("'", "'\\''")}'` : "") +
      " to read the current canonical registers; the dashboard may be older.",
    "Use existing records and planning notes first. Research what you can, cite sources and dates, and preserve unknowns. Ask me only for decisions or facts that require my input. Keep portfolio labels separate from legal ownership.",
    taskId
      ? "Focus on this work batch and verify the reference keys below against fresh context."
      : "Triage the work batches and refresh evidence that affects the next decisions. Start with a short recommendation, its reasoning, delivered-cost assumptions, and any decision-blocking questions.",
    "Maintain the registers with a validated data:apply patch, run the project checks, and follow the workspace’s deployment instructions when refreshing the dashboard. Do not buy equipment or claim physical checks were completed. Report changed evidence, decision conditions, and remaining questions.",
  ];
  for (const task of taskId ? tasks : []) {
    if (!task.entries.length) continue;
    lines.push("", `${task.title}: ${task.description}`);
    for (const entry of task.entries) {
      lines.push(`${entry.register} ${JSON.stringify(entry.key)}`);
    }
  }
  return lines.join("\n");
}
