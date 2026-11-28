import { escapeHtml } from "../lib/html.js";
import {
  customDropdownMarkup,
  customDropdownValue,
  installCustomDropdowns,
  setCustomDropdownValue,
} from "../lib/custom-dropdown.js";
import {
  buildValueRows,
  hasValueItem,
  humanStatus,
  isAllValueRow,
  isRoleValueRow,
  portfolioLabel,
  portfolioLabels,
  ramAmount,
  rowRecommendation,
  shortValueTitle,
  trackedPrice,
  useCaseLabels,
  valueItem,
} from "./value-guide-model.js";
import type {
  AllValueRow,
  RoleValueRow,
  ScoredValueRow,
  SortState,
  ValueDataset,
  ValueItem,
} from "./value-guide-model.js";

function shortValueText(value = "", limit = 150): string {
  const text = String(value).replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}

function tierClass(tier = ""): string {
  if (tier.startsWith("A")) return "tier-strong";
  if (tier.startsWith("B")) return "tier-promising";
  if (tier.startsWith("C")) return "tier-risk";
  if (tier === "Requirement") return "tier-requirement";
  if (/Reuse/i.test(tier)) return "tier-reuse";
  return "tier-neutral";
}

function matrixMeter(value: number, maximum: number): string {
  if (value === 0) return "meter-0";
  const percent = Math.min(100, Math.max(10, Math.ceil((value / maximum) * 10) * 10));
  return `meter-${percent}`;
}

function matrixItemSpecs(item: ValueItem): string {
  if (item.isAsset) {
    return [item.cpu_or_component, item.gpu, item.storage].filter(Boolean).join(" · ");
  }
  const parts = String(item.item_or_spec || "")
    .split(";")
    .slice(1)
    .map((part) => part.trim());
  return parts
    .filter((part) => part && !/^\d+\s*GB$/i.test(part) && !/\bRAM\b/i.test(part))
    .slice(0, 3)
    .join(" · ");
}

function matrixSortHeader(label: string, key: string, sortState: SortState | undefined): string {
  const active = sortState?.key === key;
  const direction = active ? (sortState?.direction ?? 0) : 0;
  const ariaSort = active ? ` aria-sort="${direction > 0 ? "ascending" : "descending"}"` : "";
  const indicator = active ? (direction > 0 ? "↑" : "↓") : "↕";
  return `<th scope="col"${ariaSort}><button type="button" class="matrix-sort" data-matrix-sort="${key}"><span>${label}</span><span class="sort-indicator" aria-hidden="true">${indicator}</span></button></th>`;
}

function renderComparisonMatrix(
  rows: RoleValueRow[],
  dataset: ValueDataset,
  sortState: SortState | undefined,
  animateRows: boolean,
): string {
  if (!rows.length)
    return '<p class="empty-value">No recommendations match. Select Reset filters, clear Search, or choose a broader use case or portfolio.</p>';
  const all = dataset.recommendations
    .map((recommendation) => ({ recommendation, item: valueItem(recommendation.item_id, dataset) }))
    .filter(hasValueItem);
  const ramValues = all
    .map(({ item }) => ramAmount(item, item.isAsset))
    .filter((value) => value !== null);
  const prices = all.map(({ item }) => trackedPrice(item)).filter((value) => value !== null);
  const ratios = all
    .map(({ item }) => {
      const ram = ramAmount(item, item.isAsset);
      const price = trackedPrice(item);
      return ram && price ? (ram / price) * 100 : null;
    })
    .filter((value) => value !== null);
  const maxRam = Math.max(64, ...ramValues);
  const maxPrice = Math.max(600, Math.ceil(Math.max(...prices) / 100) * 100);
  const maxRatio = Math.max(30, Math.ceil(Math.max(...ratios)));
  const countsByRole = new Map<string, number>();
  for (const row of all) {
    const key = row.recommendation.use_case_id;
    countsByRole.set(key, (countsByRole.get(key) ?? 0) + 1);
  }
  const labels = useCaseLabels(dataset);
  let previousRole = "";
  const body = rows
    .map(({ item, recommendation }, index) => {
      const role = recommendation.use_case_id;
      const rank = Number(recommendation.rank) || 0;
      const roleCount = countsByRole.get(role) ?? 1;
      const isFirstInRole = role !== previousRole;
      previousRole = role;
      const tier = recommendation.tier || "Unrated";
      const tierStyle = tierClass(tier);
      const rankPercent = rank
        ? Math.min(
            100,
            Math.max(10, Math.ceil((1 - (rank - 1) / Math.max(1, roleCount - 1)) * 10) * 10),
          )
        : 0;
      const ram = ramAmount(item, item.isAsset);
      const price = trackedPrice(item);
      const ratio = ram && price ? (ram / price) * 100 : null;
      const typeText = item.item_type === "asset" ? "Existing system" : humanStatus(item.item_type);
      const candidate = shortValueTitle(item);
      const specs = matrixItemSpecs(item);
      const checks = recommendation.conditions || "No specific check recorded.";
      const isRequirement = item.item_type === "requirement";
      const fit = isRequirement
        ? `<span class="fit-tier ${tierStyle}">${escapeHtml(tier)}</span><small>Need · not a candidate</small>`
        : `<span class="fit-head"><span class="fit-tier ${tierStyle}">${escapeHtml(tier)}</span><strong>#${rank} <small>of ${roleCount}</small></strong></span><span class="matrix-track fit-track" aria-label="Role rank ${rank} of ${roleCount}"><i class="matrix-meter-fill ${tierStyle} meter-${rankPercent}"></i></span>`;
      const ramCell = ram
        ? `<strong>${ram} GB</strong><span class="matrix-track" aria-label="${ram} gigabytes on a 0 to ${maxRam} gigabyte shared scale"><i class="matrix-meter-fill ram-fill ${matrixMeter(ram, maxRam)}"></i></span>`
        : `<strong class="not-recorded">Not specified</strong>`;
      const priceCell =
        price !== null
          ? `<strong>$${price.toFixed(2)}</strong><span class="matrix-track price-track" aria-label="$${price.toFixed(2)} on a 0 to $${maxPrice} shared scale"><i class="matrix-meter-fill price-fill ${matrixMeter(price, maxPrice)}"></i></span><small>per unit · captured</small>`
          : `<strong class="not-recorded">${item.isAsset ? "Owned" : "Not priced"}</strong><small>${item.isAsset ? "no new purchase" : "quote needed"}</small>`;
      const valueCell =
        ratio !== null
          ? `<strong>${ratio.toFixed(1)} <small>GB/$100</small></strong><span class="matrix-track value-track" aria-label="${ratio.toFixed(1)} gigabytes per 100 dollars on a 0 to ${maxRatio} shared scale"><i class="matrix-meter-fill value-fill ${matrixMeter(ratio, maxRatio)}"></i></span>`
          : `<strong class="not-recorded">—</strong><small>${price === 0 ? "requires a positive price" : "needs RAM and price"}</small>`;
      const fullBasis = `<p><strong>Recommendation:</strong> ${escapeHtml(recommendation.recommendation)}</p><p><strong>Why:</strong> ${escapeHtml(recommendation.reason)}</p><p><strong>Checks:</strong> ${escapeHtml(checks)}</p>`;
      return `<tr class="matrix-row ${isFirstInRole ? "role-start" : ""}${animateRows && index < 8 ? ` row-enter row-enter-delay-${index + 1}` : ""}" data-role="${escapeHtml(role)}" data-row-index="${index}">
      <td class="matrix-role"><strong>${escapeHtml(labels[role] ?? humanStatus(role))}</strong><small>${escapeHtml(role)}</small></td>
      <td class="matrix-fit">${fit}</td>
      <td class="matrix-candidate"><strong>${escapeHtml(shortValueText(candidate, 118))}</strong><small>${escapeHtml(specs || item.record_id)}</small><span class="matrix-owner">${escapeHtml(typeText)} · ${escapeHtml(portfolioLabel(item, dataset))}</span></td>
      <td class="matrix-ram">${ramCell}</td>
      <td class="matrix-price">${priceCell}</td>
      <td class="matrix-value">${valueCell}</td>
      <td class="matrix-notes"><strong class="matrix-recommendation">${escapeHtml(shortValueText(recommendation.recommendation, 90))}</strong><p class="matrix-why">${escapeHtml(shortValueText(recommendation.reason, 125))}</p><p class="matrix-check"><strong>Check:</strong> ${escapeHtml(shortValueText(checks, 115))}</p><details><summary>Full basis</summary>${fullBasis}</details></td>
    </tr>`;
    })
    .join("");
  const sharedScales = `RAM bar: 0–${maxRam} GB · price bar: $0–$${maxPrice} · value bar: 0–${maxRatio} GB per recorded $100. Values exclude completion costs.`;
  return `<div class="comparison-table-wrap" role="region" aria-label="Hardware recommendation comparison" tabindex="0"><table class="comparison-table"><caption>${escapeHtml(sharedScales)} Select a column heading to sort. Fit and rank are comparable only within one use case.</caption><thead><tr>${matrixSortHeader("Use case", "role", sortState)}${matrixSortHeader("Fit / rank", "role_rank", sortState)}${matrixSortHeader("Candidate", "candidate", sortState)}${matrixSortHeader("RAM", "ram", sortState)}${matrixSortHeader("Unit price", "price", sortState)}${matrixSortHeader("RAM / $100", "ram_value", sortState)}<th scope="col">Advantage and check</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

function renderAllValueTable(
  rows: AllValueRow[],
  sortState: SortState | undefined,
  dataset: ValueDataset,
  animateRows: boolean,
): string {
  if (!rows.length)
    return '<p class="empty-value">No items match. Select Reset filters, clear Search, or choose a broader portfolio.</p>';
  const requestedKey = sortState?.key ?? "";
  const key = ["candidate", "role", "ram", "price", "ram_value", "portfolio", "status"].includes(
    requestedKey,
  )
    ? requestedKey
    : "candidate";
  const tableSortState = { key, direction: sortState?.direction ?? 1 };
  const labels = useCaseLabels(dataset);
  const body = rows
    .map((row, index) => {
      const { item } = row;
      const best = rowRecommendation(row);
      const ram = ramAmount(item, item.isAsset);
      const price = item.isAsset ? null : trackedPrice(item);
      const ratio = ram && price ? (ram / price) * 100 : null;
      const status = humanStatus(item.status ?? item.record_type);
      return `<tr${animateRows && index < 8 ? ` class="row-enter row-enter-delay-${index + 1}"` : ""}>
      <td><strong>${escapeHtml(shortValueTitle(item))}</strong><small>${escapeHtml(item.record_id)} · ${escapeHtml(item.item_type)}</small></td>
      <td>${best ? `${escapeHtml(labels[best.use_case_id] ?? humanStatus(best.use_case_id))}<small>#${escapeHtml(best.rank)} · ${escapeHtml(best.tier)}</small>` : '<span class="table-muted">Not ranked</span>'}</td>
      <td>${ram ? `${ram} GB` : "—"}</td>
      <td>${price !== null ? `$${price.toFixed(2)}` : "—"}</td>
      <td>${ratio !== null ? `${ratio.toFixed(1)} GB/$100` : "—"}</td>
      <td>${escapeHtml(portfolioLabel(item, dataset))}</td>
      <td><span class="table-status">${escapeHtml(status)}</span></td>
    </tr>`;
    })
    .join("");
  return `<div class="value-table-wrap" role="region" aria-label="Tracked hardware items" tabindex="0"><table class="value-table"><caption class="visually-hidden">Tracked hardware items. Select a column heading to sort.</caption><thead><tr>${matrixSortHeader("Tracked item", "candidate", tableSortState)}${matrixSortHeader("Closest role match", "role", tableSortState)}${matrixSortHeader("RAM", "ram", tableSortState)}${matrixSortHeader("Price", "price", tableSortState)}${matrixSortHeader("RAM/$100", "ram_value", tableSortState)}${matrixSortHeader("Portfolio", "portfolio", tableSortState)}${matrixSortHeader("Record state", "status", tableSortState)}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function useCaseBarRows(rows: RoleValueRow[]): string {
  const scored: ScoredValueRow[] = rows.flatMap(({ recommendation, item }) => {
    const ram = ramAmount(item, item.isAsset);
    const price = item.isAsset ? null : trackedPrice(item);
    if (ram === null || price === null || price <= 0) return [];
    return [
      {
        recommendation,
        item,
        ram,
        price,
        efficiency: (ram / price) * 100,
      },
    ];
  });
  if (scored.length < 2) return "";
  const maximum = Math.max(...scored.map((row) => row.efficiency));
  return `<details class="ram-value-disclosure"><summary>RAM per recorded dollar <span>Quick screen · excludes completion costs</span></summary><section class="ram-value-chart" aria-label="Installed RAM per recorded unit price comparison">
    <div class="ram-value-heading"><div><span class="eyebrow">Quick screen</span><h3>Installed RAM per $100 recorded</h3></div><p>Higher bars mean more listed RAM per dollar before shipping, missing parts, tax, and repair costs.</p></div>
    <div class="ram-value-bars">${scored
      .sort((a, b) => b.efficiency - a.efficiency)
      .map(({ item, ram, price, efficiency }) => {
        const barWidth = Math.max(10, Math.ceil((efficiency / maximum) * 10) * 10);
        return `<div class="ram-value-row"><span title="${escapeHtml(item.item_or_spec)}">${escapeHtml(item.item_or_spec)}</span><div class="ram-value-track"><i class="ram-bar-${barWidth}"></i></div><strong>${ram}GB</strong><small>$${price.toFixed(0)} · ${efficiency.toFixed(1)} GB/$100</small></div>`;
      })
      .join("")}</div>
    <p class="chart-caveat">This compares the recorded per-unit price to installed RAM only. Shipping, tax, missing parts, and completion costs are excluded. It ignores returns, condition, upgradeability, and business ownership.</p>
  </section></details>`;
}

type RenderValueGuideOptions = {
  host: HTMLElement;
  dataset: ValueDataset;
  sortState: SortState | undefined;
  animateRows?: boolean;
};

type ValueScopePreferences = {
  remember: boolean;
  useCase?: string;
  portfolio?: string;
};

const VALUE_SCOPE_PREFERENCES_KEY = "pc-hardware-plan:value-scope:v1";

function readValueScopePreferences(): ValueScopePreferences {
  try {
    const stored = localStorage.getItem(VALUE_SCOPE_PREFERENCES_KEY);
    if (!stored) return { remember: false };
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null || !("remember" in parsed))
      return { remember: false };
    const preferences = parsed as ValueScopePreferences;
    if (preferences.remember !== true) return { remember: false };
    return {
      remember: true,
      ...(typeof preferences.useCase === "string" ? { useCase: preferences.useCase } : {}),
      ...(typeof preferences.portfolio === "string" ? { portfolio: preferences.portfolio } : {}),
    };
  } catch {
    return { remember: false };
  }
}

function saveValueScopePreferences(host: HTMLElement): void {
  const remember = host.querySelector<HTMLInputElement>("#remember-value-scope")?.checked ?? false;
  if (!remember) {
    try {
      localStorage.removeItem(VALUE_SCOPE_PREFERENCES_KEY);
    } catch {
      // The guide still works when browser storage is unavailable.
    }
    return;
  }
  const preferences: ValueScopePreferences = {
    remember: true,
    useCase: customDropdownValue(host, "value-use-case") ?? "compare",
    portfolio: customDropdownValue(host, "value-portfolio") ?? "all",
  };
  try {
    localStorage.setItem(VALUE_SCOPE_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // The guide still works when browser storage is unavailable.
  }
}

export function renderValueGuideBody({
  host,
  dataset,
  sortState,
  animateRows = false,
}: RenderValueGuideOptions): void {
  const useCases = useCaseLabels(dataset);
  const portfolios = portfolioLabels(dataset);
  const preferences = readValueScopePreferences();
  const savedUseCase =
    preferences.useCase &&
    (["all", "compare"].includes(preferences.useCase) ||
      Object.hasOwn(useCases, preferences.useCase))
      ? preferences.useCase
      : "compare";
  const savedPortfolio =
    preferences.portfolio && Object.hasOwn(portfolios, preferences.portfolio)
      ? preferences.portfolio
      : "all";
  const useCase =
    customDropdownValue(host, "value-use-case") ??
    (preferences.remember ? savedUseCase : "compare");
  const portfolio =
    customDropdownValue(host, "value-portfolio") ?? (preferences.remember ? savedPortfolio : "all");
  const rememberScope =
    host.querySelector<HTMLInputElement>("#remember-value-scope")?.checked ?? preferences.remember;
  const searchRaw = host.querySelector<HTMLInputElement>("#value-search")?.value || "";
  const search = searchRaw.trim().toLowerCase();
  const orderedRows = buildValueRows(dataset, { useCase, portfolio, search, sortState });
  const selectedLabel =
    useCase === "compare"
      ? "Compare recommendations"
      : useCase === "all"
        ? "All tracked items"
        : (useCases[useCase] ?? humanStatus(useCase));
  const shownLabel = useCase === "all" ? "tracked items shown" : "role recommendations shown";
  const roleRows = orderedRows.filter(isRoleValueRow);
  const allRows = orderedRows.filter(isAllValueRow);
  const roleContent =
    useCase === "all"
      ? renderAllValueTable(allRows, sortState, dataset, animateRows)
      : renderComparisonMatrix(roleRows, dataset, sortState, animateRows);
  const chart = useCase !== "all" && useCase !== "compare" ? useCaseBarRows(roleRows) : "";
  const guidance =
    useCase === "compare"
      ? "Choose a use case to compare candidates for the same job, then a portfolio to keep planning scopes separate. Treat RAM/$100 as a quick screen; verify the listing is live and add shipping, tax, adapters, storage, and repairs before bidding."
      : useCase === "all"
        ? "Use this view to reconcile assets, listings, requirements, and ownership scope. Filter by portfolio before reviewing budget or role assignments; captured prices may be stale."
        : `Candidates for ${useCases[useCase] ?? humanStatus(useCase)}. Fit and rank compare only within this use case. Sort by RAM or price, then review each row’s checks and full basis before bidding.`;

  const headingMarkup = `<div><span class="eyebrow">Decision matrix · linked to inventory</span><h2>${escapeHtml(selectedLabel)}</h2><p>${escapeHtml(guidance)}</p></div>
    <div class="value-metrics"><article><strong>${orderedRows.length}</strong><span>${shownLabel}</span></article><article><strong>${Object.keys(useCases).length}</strong><span>use cases</span></article><article><strong>${dataset.purchases.filter((r) => r.record_type === "requirement").length}</strong><span>requirements tracked</span></article></div>`;
  const resultsMarkup = `${roleContent}${chart}`;
  const resultMessage = `${orderedRows.length} ${shownLabel}.`;
  const heading = host.querySelector<HTMLElement>(".value-heading");
  const results = host.querySelector<HTMLElement>(".value-results");
  const status = host.querySelector<HTMLElement>(".value-results-status");
  if (heading && results && status) {
    heading.classList.toggle("scope-change-enter", animateRows);
    heading.innerHTML = headingMarkup;
    results.innerHTML = resultsMarkup;
    if (status.textContent !== resultMessage) status.textContent = resultMessage;
    return;
  }

  const useCaseOptions = [
    { value: "compare", label: "All recommendations" },
    { value: "all", label: "All tracked items" },
    ...Object.entries(useCases).map(([value, label]) => ({ value, label })),
  ];
  const portfolioOptions = [
    { value: "all", label: "All portfolios" },
    ...Object.entries(portfolios).map(([value, label]) => ({ value, label })),
  ];

  host.innerHTML = `<div class="value-heading${animateRows ? " scope-change-enter" : ""}">${headingMarkup}</div>
    <div class="value-controls"><div class="value-select-field"><span id="value-use-case-label">Compare</span>${customDropdownMarkup({ id: "value-use-case", labelId: "value-use-case-label", value: useCase, options: useCaseOptions })}</div><div class="value-select-field"><span id="value-portfolio-label">Portfolio</span>${customDropdownMarkup({ id: "value-portfolio", labelId: "value-portfolio-label", value: portfolio, options: portfolioOptions })}</div><label class="search-control"><span>Search</span><input id="value-search" type="search" value="${escapeHtml(searchRaw)}" placeholder="Model, use case, record ID…"></label><div class="value-preferences"><label class="scope-preference"><input id="remember-value-scope" type="checkbox" ${rememberScope ? "checked" : ""}><span>Remember use case and portfolio on this device</span></label><small>Saved in this browser only.</small><button class="value-reset" id="reset-value-filters" type="button">Reset filters</button></div></div>
    <div class="value-key"><strong>Fit:</strong> A = strong if checks pass · B = promising with a condition to verify · C = higher risk. Plus/minus signs refine a tier. Requirement and reuse describe a decision, not quality. Rank is comparable only within one use case. Recorded price excludes shipping, tax, adapters, storage, and repairs.</div>
    <p class="value-results-status visually-hidden" role="status" aria-atomic="true">${resultMessage}</p>
    <div class="value-results">${resultsMarkup}</div>
    <p class="value-footnote">Recorded prices are not live quotes. Shipping, tax, missing parts, and repairs may be separate. Screenshot-only leads have no captured source URL. <code>portfolio_id</code> is planning scope, not proof of legal ownership.</p>`;
}

export function createValueGuide(host: HTMLElement, dataset: ValueDataset): void {
  let sortState: SortState = { key: "role_rank", direction: 1 };
  const render = (animateRows = false) =>
    renderValueGuideBody({ host, dataset, sortState, animateRows });
  installCustomDropdowns(host);

  host.addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.id !== "value-search") return;
    render(false);
  });

  host.addEventListener("change", (event) => {
    if (
      event.target instanceof Element &&
      event.target.matches("#value-use-case, #value-portfolio, #remember-value-scope")
    ) {
      const changedControl = event.target.id;
      saveValueScopePreferences(host);
      if (changedControl !== "remember-value-scope") render(true);
    }
  });

  host.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest("#reset-value-filters")) {
      setCustomDropdownValue(host, "value-use-case", "compare");
      setCustomDropdownValue(host, "value-portfolio", "all");
      const search = host.querySelector<HTMLInputElement>("#value-search");
      if (search) search.value = "";
      sortState = { key: "role_rank", direction: 1 };
      saveValueScopePreferences(host);
      render(true);
      host.querySelector<HTMLButtonElement>("#reset-value-filters")?.focus();
      return;
    }
    const sortButton = event.target.closest<HTMLButtonElement>("[data-matrix-sort]");
    if (!sortButton) return;
    const key = sortButton.dataset.matrixSort ?? "candidate";
    const defaults: Record<string, number> = {
      role: 1,
      role_rank: 1,
      candidate: 1,
      ram: -1,
      price: 1,
      ram_value: -1,
      portfolio: 1,
      status: 1,
    };
    if (sortState.key === key) sortState = { ...sortState, direction: -sortState.direction };
    else sortState = { key, direction: defaults[key] ?? 1 };
    render(true);
    host
      .querySelectorAll<HTMLButtonElement>("[data-matrix-sort]")
      .forEach((button) => button.dataset.matrixSort === key && button.focus());
  });

  render();
}
