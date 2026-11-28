import assert from "node:assert/strict";
import test from "node:test";
import { agentRequest, scopedTasks } from "../web/components/agent-dashboard-model.js";
import type { AgentContext } from "../web/components/agent-dashboard-model.js";

const context: AgentContext = {
  format: "pc-hardware-plan-agent-context",
  version: 1,
  as_of: "2026-10-08",
  source: "local",
  freshness_days: 30,
  registers: {},
  recorded_recommendations: [],
  tasks: [
    {
      id: "refresh-listings",
      title: "Refresh listing evidence",
      description: "Recheck the sources.",
      entries: ["TEAM", "PERSONAL"].map((portfolio_id) => ({
        register: "purchases.csv",
        key: { record_id: `LISTING-${portfolio_id}` },
        portfolio_id,
        title: "Synthetic PC",
        status: "recheck",
        reasons: ["Old observation."],
      })),
    },
    {
      id: "review-scope",
      title: "Resolve planning scope",
      description: "Check scope.",
      entries: [],
    },
  ],
};

test("a portfolio task includes only matching stable keys and requests fresh data", () => {
  const request = agentRequest(context, "TEAM", "refresh-listings");
  assert.match(request, /LISTING-TEAM/);
  assert.doesNotMatch(request, /LISTING-PERSONAL/);
  assert.match(request, /agent:context -- --json --portfolio 'TEAM'/);
  assert.match(request, /Read AGENTS\.md and agent\/workflow\.md/);
  assert.match(request, /dashboard may be older/);
  assert.match(request, /Do not buy equipment or claim physical checks were completed/);
  assert.match(request, /validated data:apply patch/);
});

test("a general review stays concise and prioritizes decisions without dumping every record", () => {
  const tasks = scopedTasks(context, "TEAM");
  assert.equal(tasks[0]?.entries.length, 1);
  assert.equal(context.tasks[0]?.entries.length, 2);
  const request = agentRequest(context, "");
  assert.doesNotMatch(request, /LISTING-TEAM|LISTING-PERSONAL/);
  assert.match(request, /Planning scope: all portfolios/);
  assert.match(request, /reuse existing hardware, buy, or wait/);
  assert.match(request, /decision-blocking questions/);
  const largeContext = {
    ...context,
    tasks: context.tasks.map((task) => ({
      ...task,
      entries: task.entries.length ? Array(500).fill(task.entries[0]) : [],
    })),
  };
  assert.equal(agentRequest(largeContext, ""), request);
});
