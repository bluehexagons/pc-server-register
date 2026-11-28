import { escapeHtml } from "../lib/html.js";
import { sourceRoute } from "../lib/links.js";
import { recordRoute } from "../lib/record-links.js";
import { localDataNoticeMarkup } from "../lib/local-data-notice.js";
import {
  customDropdownMarkup,
  customDropdownValue,
  installCustomDropdowns,
} from "../lib/custom-dropdown.js";
import { agentRequest, registerRecords, scopedTasks } from "./agent-dashboard-model.js";
import type { AgentContext, AgentEntry } from "./agent-dashboard-model.js";
import {
  REVIEW_VIEWS,
  budgetsMarkup,
  decisionsMarkup,
  evidenceMarkup,
  hardwareMarkup,
} from "./agent-review.js";
import type { ReviewView } from "./agent-review.js";

export async function renderAgentDashboard(
  host: HTMLElement | null,
  fetchText: (path: string) => Promise<string>,
): Promise<void> {
  if (!host) return;
  try {
    const context = JSON.parse(await fetchText("agent-context.json")) as AgentContext;
    if (
      context.format !== "pc-hardware-plan-agent-context" ||
      context.version !== 1 ||
      !Array.isArray(context.tasks) ||
      !context.registers
    ) {
      throw new Error("The dashboard snapshot has an unsupported format.");
    }
    if (!host.isConnected) return;
    createAgentDashboard(host, context);
  } catch (error) {
    if (host.isConnected)
      host.innerHTML = `<h2 id="agent-dashboard-heading">Work with the planner agent</h2><p class="agent-error">${escapeHtml(error instanceof Error ? error.message : String(error))}</p><p>Ask the agent in the planner chat to read the local registers and refresh the dashboard. You can still inspect the documents and data.</p>`;
  }
}

function createAgentDashboard(host: HTMLElement, context: AgentContext): void {
  let portfolio = "";
  let preparedTask: string | null = null;
  let view: ReviewView = "decisions";
  let showAllEvidence = false;
  const organizations = registerRecords(context, "organizations.csv");
  const entryMarkup = (entry: AgentEntry): string => `<li>
    <a href="${escapeHtml(recordRoute(`local/${entry.register}`, entry.key))}">${escapeHtml(entry.title)}</a>
    <span class="agent-record-key">${escapeHtml(Object.values(entry.key).join(" / "))}</span>
    <p>${escapeHtml(entry.reasons.join(" "))}</p>
  </li>`;
  const workMarkup =
    (): string => `<div class="agent-section-heading"><div><h3 id="agent-review-heading">Work to hand back to the agent</h3><p>These batches help the agent triage maintenance against your next decision. Counts overlap and do not measure unfinished work.</p></div></div>
    <div class="agent-task-grid" aria-label="Agent work batches">${scopedTasks(context, portfolio)
      .map(
        (
          task,
        ) => `<article class="agent-task-card"><div class="agent-task-title"><h4>${escapeHtml(task.title)}</h4><span>${task.entries.length}</span></div>
          <p>${escapeHtml(task.description)}</p>
          ${task.entries.length ? `<button class="action-button secondary" type="button" data-agent-request="${escapeHtml(task.id)}">Prepare agent task</button><details><summary>Review ${task.entries.length} ${task.entries.length === 1 ? "record" : "records"}</summary><ul class="agent-record-list">${task.entries.map(entryMarkup).join("")}</ul></details>` : '<p class="agent-empty">No records flagged in this scope.</p>'}
        </article>`,
      )
      .join("")}</div>`;
  function renderReview(): void {
    const panel = host.querySelector<HTMLElement>("#agent-review-panel");
    if (!panel) return;
    panel.innerHTML =
      view === "budgets"
        ? budgetsMarkup(context, portfolio)
        : view === "hardware"
          ? hardwareMarkup(context, portfolio)
          : view === "evidence"
            ? evidenceMarkup(context, portfolio, showAllEvidence)
            : view === "work"
              ? workMarkup()
              : decisionsMarkup(context, portfolio);
    host.querySelectorAll<HTMLButtonElement>("[data-review-view]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.reviewView === view));
    });
  }
  function render(): void {
    const hasRecords = Object.values(context.registers).some((register) => register.records.length);
    host.innerHTML = `
      <div class="agent-intro"><div><span class="agent-eyebrow">Agent maintained planning</span>
        <h2 id="agent-dashboard-heading">Review your hardware plan</h2>
        <p>Decisions, budgets, hardware roles and evidence from the maintained records. Use the planner chat to request research or update the plan.</p>
      </div><button class="action-button" type="button" data-agent-request="">Prepare a plan review</button></div>
      <div class="agent-toolbar">
        <div><span id="agent-portfolio-label" class="filter-label">Planning portfolio</span>
          ${customDropdownMarkup({ id: "agent-portfolio", labelId: "agent-portfolio-label", value: portfolio, options: [{ value: "", label: "All portfolios" }, ...organizations.map((row) => ({ value: row.portfolio_id ?? "", label: row.display_name || row.portfolio_id || "Unnamed portfolio" }))] })}
        </div><p>Snapshot: <strong>${escapeHtml(context.as_of)}</strong> · ${context.source === "local" ? "Local records" : "Header-only preview"}. <a href="${sourceRoute("docs/agent-workflow.md")}">How to review this plan</a></p>
      </div>
      ${hasRecords ? "" : localDataNoticeMarkup()}
      <section class="agent-handoff" ${preparedTask === null ? "hidden" : ""} aria-labelledby="agent-request-heading">
        <h3 id="agent-request-heading">Request for the planner chat</h3><p>Copy this request into the existing chat, or describe your goal in your own words. The request follows the selected portfolio.</p>
        <label for="agent-request-text">Agent request</label><textarea id="agent-request-text" readonly rows="8">${preparedTask === null ? "" : escapeHtml(agentRequest(context, portfolio, preparedTask))}</textarea>
        <button class="action-button" type="button" id="copy-agent-request">Copy request</button>
        <p id="agent-copy-status" role="status" aria-live="polite">${preparedTask === null ? "" : "Ready to copy into the planner chat."}</p>
        <button class="agent-text-button" type="button" id="close-agent-request">Close request</button>
      </section>
      <nav class="agent-review-nav" aria-label="Plan review sections">${REVIEW_VIEWS.map(([id, label]) => `<button type="button" data-review-view="${id}" aria-pressed="${view === id}" aria-controls="agent-review-panel">${label}</button>`).join("")}</nav>
      <section id="agent-review-panel" aria-labelledby="agent-review-heading"></section>`;
    renderReview();
  }
  installCustomDropdowns(host);
  host.addEventListener("change", (event) => {
    if (!(event.target instanceof Element) || event.target.id !== "agent-portfolio") return;
    portfolio = customDropdownValue(host, "agent-portfolio") ?? "";
    render();
    host.querySelector<HTMLButtonElement>("#agent-portfolio-trigger")?.focus();
  });
  host.addEventListener("click", async (event) => {
    if (!(event.target instanceof Element)) return;
    const viewButton = event.target.closest<HTMLButtonElement>("[data-review-view]");
    if (viewButton) {
      view = REVIEW_VIEWS.find(([id]) => id === viewButton.dataset.reviewView)?.[0] ?? "decisions";
      renderReview();
      return;
    }
    const expand = event.target.closest<HTMLButtonElement>("[data-expand-decisions]");
    if (expand) {
      host.querySelectorAll<HTMLDetailsElement>(".agent-decision-detail").forEach((detail) => {
        detail.open = expand.dataset.expandDecisions === "true";
      });
      return;
    }
    const evidence = event.target.closest<HTMLButtonElement>("[data-show-evidence]");
    if (evidence) {
      showAllEvidence = evidence.dataset.showEvidence === "true";
      renderReview();
      host.querySelector<HTMLButtonElement>("[data-show-evidence]")?.focus({ preventScroll: true });
      return;
    }
    const prepare = event.target.closest<HTMLButtonElement>("[data-agent-request]");
    const textarea = host.querySelector<HTMLTextAreaElement>("#agent-request-text");
    const panel = host.querySelector<HTMLElement>(".agent-handoff");
    const status = host.querySelector<HTMLElement>("#agent-copy-status");
    if (!textarea || !panel || !status) return;
    if (prepare) {
      preparedTask = prepare.dataset.agentRequest ?? "";
      textarea.value = agentRequest(context, portfolio, preparedTask);
      panel.hidden = false;
      status.textContent = "Ready to copy into the planner chat.";
      textarea.focus();
      textarea.select();
    } else if (event.target.closest("#close-agent-request")) {
      preparedTask = null;
      panel.hidden = true;
      host
        .querySelector<HTMLButtonElement>('[data-agent-request=""]')
        ?.focus({ preventScroll: true });
    } else if (event.target.closest("#copy-agent-request")) {
      try {
        await navigator.clipboard.writeText(textarea.value);
        if (status.isConnected)
          status.textContent = "Copied. Paste the request into the planner chat.";
      } catch {
        if (textarea.isConnected) {
          textarea.focus();
          textarea.select();
          status.textContent =
            "Select and copy the request above; clipboard access is unavailable.";
        }
      }
    }
  });
  render();
}
