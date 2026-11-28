import type { CsvRecord } from "../lib/csv.js";
import { escapeHtml } from "../lib/html.js";
import { httpUrl, sourceRoute } from "../lib/links.js";
import { recordRoute } from "../lib/record-links.js";
import { humanStatus } from "./value-guide-model.js";
import {
  decisionKind,
  recommendationRecord,
  registerRecords,
  scopedEvidence,
  scopedRecommendations,
  scopedRecords,
  usd,
  validEvidenceDate,
} from "./agent-dashboard-model.js";
import type { AgentContext, AgentRecommendation } from "./agent-dashboard-model.js";

export const REVIEW_VIEWS = [
  ["decisions", "Decisions"],
  ["budgets", "Budgets & scope"],
  ["hardware", "Hardware & roles"],
  ["evidence", "Recent evidence"],
  ["work", "Agent work"],
] as const;
export type ReviewView = (typeof REVIEW_VIEWS)[number][0];

const DECISION_LABELS = {
  reuse: "Reuse / assess",
  wait: "Wait",
  resolve: "Resolve gap",
  compare: "Compare",
};
const unknown = (value: string | undefined): string => escapeHtml(value?.trim() || "Unknown");
const field = (label: string, value: string | undefined): string =>
  `<div><dt>${escapeHtml(label)}</dt><dd>${unknown(value)}</dd></div>`;
const moneyField = (label: string, value: string | undefined): string => field(label, usd(value));

export function recordedText(value: string | undefined): string {
  const paragraphs = (value ?? "").split(/\s+\|\s+/).filter((part) => part.trim());
  return paragraphs.length
    ? paragraphs.map((part) => `<p>${escapeHtml(part)}</p>`).join("")
    : '<p class="agent-empty">Not recorded.</p>';
}

function externalSource(value: string | undefined): string {
  const url = httpUrl(value ?? "");
  return url
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Open source ↗</a>`
    : '<span class="agent-empty">Source link not recorded</span>';
}

function recordLink(register: string, record: CsvRecord, label = "Inspect record"): string {
  const key =
    register === "organizations.csv"
      ? { portfolio_id: record.portfolio_id ?? "" }
      : { record_id: record.record_id ?? "" };
  return `<a href="${escapeHtml(recordRoute(`local/${register}`, key))}">${escapeHtml(label)}</a>`;
}

function portfolioName(context: AgentContext, id: string | undefined): string {
  const row = registerRecords(context, "organizations.csv").find((row) => row.portfolio_id === id);
  return escapeHtml(row?.short_label || row?.display_name || id || "Unassigned / verify");
}

function rankingLink(row: AgentRecommendation): string {
  return `<a href="${escapeHtml(recordRoute("local/value-rankings.csv", { item_id: row.item_id, use_case_id: row.use_case_id ?? "" }))}">Inspect ranking</a>`;
}

function decisionCard(context: AgentContext, row: AgentRecommendation): string {
  const record = recommendationRecord(context, row);
  const kind = decisionKind(row);
  const asset = row.register === "assets.csv";
  const title = record?.manufacturer_model || record?.current_role || record?.role || row.title;
  const costs = asset
    ? field("Equipment", "Already in inventory")
    : `${moneyField("Quoted unit price", record?.unit_price_usd)}${moneyField("Planning amount", record?.budget_usd)}${moneyField("Recorded price gate", record?.price_gate_usd)}`;
  return `<article class="agent-review-card agent-decision-card" data-decision-kind="${kind}">
    <div class="agent-card-top"><span class="agent-eyebrow">${escapeHtml(row.use_case_label)}</span><span class="agent-decision-badge ${kind}">${DECISION_LABELS[kind]}</span></div>
    <h4>${escapeHtml(row.recommendation || "Review the recorded ranking")}</h4>
    <p class="agent-candidate">${escapeHtml(title)}</p>
    <p class="agent-card-meta">${portfolioName(context, row.portfolio_id)} · ${escapeHtml(humanStatus(row.status))}</p>
    <details class="agent-decision-detail"><summary>Reasoning, conditions & evidence</summary>
      <h5>Why this choice</h5>${recordedText(row.reason)}
      <h5>Decision conditions</h5>${recordedText(row.conditions)}
      <dl class="agent-facts">${costs}${asset ? field("Recorded health", record?.health_notes) : field("Price observation", record?.observed_date)}</dl>
      ${asset ? `<h5>Current role</h5>${recordedText(record?.current_role)}<h5>Planned role</h5>${recordedText(record?.planned_role)}` : `<h5>Required checks</h5>${recordedText(record?.required_checks)}<h5>Shipping & returns</h5>${recordedText(record?.shipping_returns)}<h5>Recorded notes & cost assumptions</h5>${recordedText(record?.notes)}<p class="agent-batch-note">Quoted prices, planning amounts and gates have their recorded scope. Tax, shipping, upgrades and quantity may change the delivered total.</p>`}
      <div class="agent-record-links">${record ? recordLink(row.register ?? "", record) : ""}${rankingLink(row)}${asset ? "" : externalSource(record?.url)}</div>
    </details>
  </article>`;
}

export function decisionsMarkup(context: AgentContext, portfolio: string): string {
  const rows = scopedRecommendations(context, portfolio);
  const counts = rows.reduce(
    (counts, row) => {
      const kind = decisionKind(row);
      counts[kind] += 1;
      return counts;
    },
    { reuse: 0, wait: 0, resolve: 0, compare: 0 },
  );
  return `<div class="agent-section-heading"><div><h3 id="agent-review-heading">What the plan recommends</h3><p>Recorded first choices, with the full reasoning one click away. Reuse can still require checks; recommendations do not authorize purchases.</p></div></div>
    ${
      rows.length
        ? `<div class="agent-review-summary">${Object.entries(counts)
            .filter(([, count]) => count)
            .map(
              ([kind, count]) =>
                `<span><strong>${count}</strong> ${DECISION_LABELS[kind as keyof typeof DECISION_LABELS]}</span>`,
            )
            .join("")}</div>
    <div class="agent-review-controls"><p>${rows.length} use cases · rank 1 only</p><button type="button" class="agent-text-button" data-expand-decisions="true">Expand all details</button><button type="button" class="agent-text-button" data-expand-decisions="false">Collapse all</button></div>
    <div class="agent-review-grid">${rows.map((row) => decisionCard(context, row)).join("")}</div>`
        : '<p class="agent-empty">No rank 1 recommendations recorded in this scope. Ask the agent to compare the available options.</p>'
    }
    <p class="agent-review-footer"><a href="${sourceRoute("docs/value-rankings.md")}">Compare all candidates in the value guide →</a></p>`;
}

export function budgetsMarkup(context: AgentContext, portfolio: string): string {
  const budgets = scopedRecords(context, "purchases.csv", portfolio).filter(
    (row) => row.record_type === "budget",
  );
  const purchases = scopedRecords(context, "purchases.csv", portfolio).filter(
    (row) => row.record_type === "purchase",
  );
  const organizations = scopedRecords(context, "organizations.csv", portfolio);
  return `<div class="agent-section-heading"><div><h3 id="agent-review-heading">Budgets, scope & open decisions</h3><p>Recorded envelopes and facts from the planner chat. Caps, reserves and sub-budgets can overlap; they are not added together. Portfolio labels do not establish legal ownership.</p></div></div>
    <div class="agent-review-grid">${budgets.map((row) => `<article class="agent-review-card"><div class="agent-card-top"><span class="agent-eyebrow">${portfolioName(context, row.portfolio_id)}</span><span class="agent-budget-amount">${usd(row.budget_usd)}</span></div><h4>${unknown(row.role || row.item_or_spec)}</h4><p>${unknown(row.item_or_spec)}</p><p class="agent-card-meta">${escapeHtml(humanStatus(row.status))} · ${escapeHtml(humanStatus(row.phase))}</p><details><summary>Scope, conditions & recorded notes</summary>${recordedText(row.notes)}<h5>Required checks</h5>${recordedText(row.required_checks)}${recordLink("purchases.csv", row)}</details></article>`).join("") || '<p class="agent-empty">No budget envelopes recorded in this scope.</p>'}</div>
    <h4 class="agent-subheading">Recorded purchases</h4><p class="agent-batch-note">Historical amounts stay with their purchase portfolio, even when equipment is used elsewhere. These unit amounts are not a new-spending total.</p>
    <div class="agent-review-grid">${purchases.map((row) => `<article class="agent-review-card"><span class="agent-eyebrow">${portfolioName(context, row.portfolio_id)}</span><h4>${unknown(row.item_or_spec)}</h4><dl class="agent-facts">${moneyField("Recorded unit amount", row.unit_price_usd)}${field("Quantity", row.quantity)}${field("Purchase status", humanStatus(row.status))}</dl><details><summary>Purchase context</summary>${recordedText(row.notes)}${recordLink("purchases.csv", row)}</details></article>`).join("") || '<p class="agent-empty">No purchase records in this scope.</p>'}</div>
    <h4 class="agent-subheading">Known facts & remaining questions</h4><p class="agent-batch-note">These are recorded questions, not a checklist you must finish. The agent should resolve what it can from existing evidence.</p>
    <div class="agent-review-grid">${organizations.map((row) => `<article class="agent-review-card"><h4>${portfolioName(context, row.portfolio_id)}</h4><h5>Planning scope</h5>${recordedText(row.planning_scope)}<h5>Remaining questions</h5>${recordedText(row.open_questions)}<details><summary>Known needs & ownership context</summary>${recordedText(row.known_needs)}<dl class="agent-facts">${field("Budget owner / payer", row.budget_owner)}${field("Legal ownership guidance", row.legal_owner_default)}</dl>${recordLink("organizations.csv", row, "Inspect portfolio")}</details></article>`).join("")}</div>`;
}

export function hardwareMarkup(context: AgentContext, portfolio: string): string {
  const records = scopedRecords(context, "assets.csv", portfolio);
  const assets = records.filter((row) => ["system", "component"].includes(row.record_type ?? ""));
  const notes = records.filter((row) => !assets.includes(row));
  return `<div class="agent-section-heading"><div><h3 id="agent-review-heading">Existing hardware & assigned roles</h3><p>See where equipment is used before considering another purchase. Health notes preserve user reports and unknown checks.</p></div></div>
    <div class="agent-review-grid">${assets.map((row) => `<article class="agent-review-card"><span class="agent-eyebrow">${portfolioName(context, row.portfolio_id)}</span><h4>${unknown(row.manufacturer_model || row.cpu_or_component || row.record_id)}</h4><h5>Current role</h5>${recordedText(row.current_role)}<dl class="agent-facts">${field("OS", row.os)}${field("RAM", row.memory)}${field("Storage", row.storage)}${field("Legal owner", row.current_legal_owner)}</dl><details><summary>Health, planned role & recorded actions</summary><h5>Recorded health</h5>${recordedText(row.health_notes)}<h5>Planned role</h5>${recordedText(row.planned_role)}<h5>Recorded action</h5>${recordedText(row.record_action)}<dl class="agent-facts">${field("CPU / component", row.cpu_or_component)}${field("GPU", row.gpu)}${field("Business use", row.business_use_status)}</dl>${recordLink("assets.csv", row)}</details></article>`).join("") || '<p class="agent-empty">No systems or components recorded in this scope.</p>'}</div>
    ${notes.length ? `<h4 class="agent-subheading">Additional inventory context</h4><div class="agent-review-grid">${notes.map((row) => `<article class="agent-review-card"><span class="agent-eyebrow">${portfolioName(context, row.portfolio_id)}</span><h4>${unknown(row.current_role || row.record_id)}</h4>${recordedText(row.business_use_status)}<details><summary>Ownership context & recorded actions</summary><dl class="agent-facts">${field("Legal owner", row.current_legal_owner)}</dl>${recordedText(row.record_action)}${recordLink("assets.csv", row)}</details></article>`).join("")}</div>` : ""}`;
}

export function evidenceMarkup(context: AgentContext, portfolio: string, showAll: boolean): string {
  const evidence = scopedEvidence(context, portfolio);
  const visible = showAll ? evidence : evidence.slice(0, 8);
  return `<div class="agent-section-heading"><div><h3 id="agent-review-heading">Latest recorded market evidence</h3><p>Dated observations, newest first. An observation is evidence from that date, not a live availability check or an agent action log.${portfolio ? " This scope includes observations whose exact source URL appears in a purchase record for this portfolio; unmapped evidence remains in All portfolios." : " Unmapped and historical observations are included."}</p></div></div>
    <p class="agent-batch-note">Showing ${visible.length} of ${evidence.length} observations. Listed price, recorded shipping and recorded delivered price retain their original meaning; taxes and extras may be unknown.</p>
    <div class="agent-evidence-list">${
      visible
        .map((row) => {
          const date = row.observation_date ?? "";
          const dateNote = !validEvidenceDate(date)
            ? "Date missing or invalid"
            : date > context.as_of
              ? "Future date — verify"
              : date;
          return `<article class="agent-review-card"><div class="agent-card-top"><span class="agent-eyebrow">${escapeHtml(dateNote)} · ${unknown(row.marketplace)}</span><span class="agent-evidence-status">${escapeHtml(humanStatus(row.market_status))}</span></div><h4>${unknown(row.item)}</h4><p>${unknown(row.configuration)}</p><dl class="agent-facts">${moneyField("Listed price", row.listed_price_usd)}${moneyField("Recorded shipping", row.shipping_usd)}${moneyField("Recorded delivered price", row.delivered_price_usd)}</dl><div class="agent-evidence-notes">${recordedText(row.notes)}</div><details><summary>Condition & coverage</summary>${recordedText(row.condition_coverage)}</details><div class="agent-record-links">${externalSource(row.source_url)}</div></article>`;
        })
        .join("") ||
      '<p class="agent-empty">No market observations matched this scope. See All portfolios for shared or unmapped evidence.</p>'
    }</div>
    ${evidence.length > 8 ? `<button class="action-button secondary" type="button" data-show-evidence="${!showAll}">${showAll ? "Show latest 8 observations" : `Show all ${evidence.length} observations`}</button>` : ""}
    <p class="agent-review-footer"><a href="${sourceRoute("docs/market-trends.md")}">Explore the market chart →</a> · <a href="${sourceRoute("local/market-observations.csv")}">Inspect the evidence register</a></p>`;
}
