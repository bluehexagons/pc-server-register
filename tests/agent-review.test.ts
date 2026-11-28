import assert from "node:assert/strict";
import test from "node:test";
import {
  decisionKind,
  scopedEvidence,
  usd,
  validEvidenceDate,
} from "../web/components/agent-dashboard-model.js";
import type { AgentContext, AgentRecommendation } from "../web/components/agent-dashboard-model.js";
import {
  budgetsMarkup,
  decisionsMarkup,
  evidenceMarkup,
  hardwareMarkup,
} from "../web/components/agent-review.js";

const recommendation: AgentRecommendation = {
  item_id: "DEVICE",
  register: "assets.csv",
  title: "Synthetic laptop",
  portfolio_id: "CLIENT",
  use_case_id: "office",
  use_case_label: "Office endpoint",
  status: "existing asset",
  tier: "Conditional reuse",
  recommendation: "Assess the existing laptop",
  reason: "Reuse before spending",
  conditions: "Battery health unknown; user reports normal use",
};
const context: AgentContext = {
  format: "pc-hardware-plan-agent-context",
  version: 1,
  as_of: "2026-10-08",
  freshness_days: 30,
  source: "local",
  tasks: [],
  recorded_recommendations: [recommendation],
  registers: Object.fromEntries(
    Object.entries({
      "assets.csv": [
        {
          record_id: "DEVICE",
          record_type: "system",
          portfolio_id: "CLIENT",
          manufacturer_model: "Synthetic laptop",
          current_role: "Client office use",
          current_legal_owner: "TBD",
          health_notes: "User reports normal use; formal checks unknown",
        },
      ],
      "purchases.csv": [
        {
          record_id: "SHARED-CAP",
          record_type: "budget",
          portfolio_id: "CLIENT",
          budget_usd: "900",
          item_or_spec: "Both laptop roles together",
          notes: "Future combined cap; do not charge historical purchases again",
        },
        {
          record_id: "OLD-PURCHASE",
          record_type: "purchase",
          portfolio_id: "TEAM",
          unit_price_usd: "200",
          item_or_spec: "Historical laptop",
          quantity: "1",
        },
        {
          record_id: "LEAD",
          record_type: "listing",
          portfolio_id: "CLIENT",
          url: "https://example.test/listing",
        },
      ],
      "organizations.csv": [
        {
          portfolio_id: "CLIENT",
          short_label: "Client portfolio",
          open_questions: "Restore unverified",
        },
      ],
      "market-observations.csv": [
        {
          observation_date: "2026-08-01",
          item: "Old observation",
          source_url: "https://example.test/listing",
          market_status: "historical_asking",
        },
        {
          observation_date: "2026-10-08",
          item: "Fresh observation",
          source_url: "https://example.test/listing",
          market_status: "ended_unavailable",
          listed_price_usd: "100",
          shipping_usd: "0",
          delivered_price_usd: "",
          notes: "Not a confirmed sale",
        },
        {
          observation_date: "2026-10-09",
          item: "Future observation",
          source_url: "https://example.test/listing",
        },
        {
          observation_date: "2026-10-08",
          item: "Unmapped observation",
          source_url: "https://example.test/other",
        },
        {
          observation_date: "2026-10-08",
          item: "Unsafe observation <img>",
          source_url: "javascript:alert(1)",
          notes: "<script>untrusted</script>",
        },
      ],
    }).map(([name, records]) => [
      name,
      { path: `local/${name}`, sha256: "synthetic", headers: [], records },
    ]),
  ),
};

test("portfolio review preserves shared caps, original purchase scope and unknown ownership", () => {
  const budgets = budgetsMarkup(context, "CLIENT");
  assert.match(budgets, /\$900\.00/);
  assert.match(budgets, /Both laptop roles together/);
  assert.doesNotMatch(budgets, /\$200\.00|Historical laptop/);
  const hardware = hardwareMarkup(context, "CLIENT");
  assert.match(hardware, /Legal owner<\/dt><dd>TBD/);
  assert.match(hardware, /formal checks unknown/);
  assert.doesNotMatch(hardware, /passed|verified healthy/i);
  const decisions = decisionsMarkup(context, "CLIENT");
  assert.match(decisions, /Battery health unknown/);
  assert.match(decisions, /Inspect ranking/);
  assert.doesNotMatch(decisions, /Buy now|\$0\.00/);
  assert.doesNotMatch(decisionsMarkup(context, "TEAM"), /Assess the existing laptop/);
});

test("market evidence scopes by exact sources, keeps history and sorts future dates last", () => {
  const before = JSON.stringify(context);
  assert.deepEqual(
    scopedEvidence(context, "CLIENT").map((row) => row.item),
    ["Fresh observation", "Old observation", "Future observation"],
  );
  assert.equal(scopedEvidence(context, "TEAM").length, 0);
  assert.deepEqual(
    scopedEvidence(context, "").map((row) => row.item),
    [
      "Unsafe observation <img>",
      "Unmapped observation",
      "Fresh observation",
      "Old observation",
      "Future observation",
    ],
  );
  assert.equal(JSON.stringify(context), before);
  const markup = evidenceMarkup(context, "CLIENT", true);
  assert.match(markup, /Ended Unavailable/);
  assert.match(markup, /Not a confirmed sale/);
  assert.match(markup, /Future date — verify/);
  assert.match(markup, /Recorded delivered price<\/dt><dd>Unknown/);
  assert.match(markup, /Recorded shipping<\/dt><dd>\$0\.00/);
  assert.doesNotMatch(markup, /Unmapped observation/);
});

test("imported evidence stays escaped and unsafe source URLs remain unlinked", () => {
  const markup = evidenceMarkup(context, "", true);
  assert.match(markup, /Unsafe observation &lt;img&gt;/);
  assert.match(markup, /&lt;script&gt;untrusted&lt;\/script&gt;/);
  assert.doesNotMatch(markup, /javascript:|<script>|<img>/);
  assert.match(markup, /rel="noopener noreferrer"/);
});

test("review amounts distinguish zero from missing values and reject invalid evidence dates", () => {
  for (const value of [undefined, "", " ", "NaN", "Infinity", "-1"])
    assert.equal(usd(value), "Unknown");
  assert.equal(usd("0"), "$0.00");
  assert.equal(usd("189.99"), "$189.99");
  assert.equal(validEvidenceDate("2026-02-30"), false);
  assert.equal(validEvidenceDate("2026-10-08"), true);
  assert.equal(validEvidenceDate("08/10/2026"), false);
  assert.equal(decisionKind(recommendation), "reuse");
  assert.equal(decisionKind({ ...recommendation, tier: "Wait / diagnosis" }), "wait");
  assert.equal(
    decisionKind({ ...recommendation, register: "purchases.csv", tier: "Requirement" }),
    "resolve",
  );
  assert.equal(
    decisionKind({ ...recommendation, register: "purchases.csv", tier: "A+" }),
    "compare",
  );
});
