import { renderAgentDashboard } from "./components/agent-dashboard.js";
import { parseCsv, humanizeHeader } from "./lib/csv.js";
import { renderMarkdown } from "./lib/markdown.js";
import { localDataNoticeMarkup } from "./lib/local-data-notice.js";
import { closeCustomDropdown } from "./lib/custom-dropdown.js";
import { escapeHtml } from "./lib/html.js";
import { sourcePath, sourceRoute } from "./lib/links.js";
import { recordKeyFromFragment } from "./lib/record-links.js";
import { extractRepositoryMap } from "./lib/repository-map.js";
import { createSourceNavigation } from "./components/source-navigation.js";
import type { Source } from "./lib/repository-map.js";
import type { CsvRecord } from "./lib/csv.js";
import type {
  AssetRecord,
  Organization,
  PurchaseRecord,
  Recommendation,
  UseCase,
  ValueDataset,
} from "./components/value-guide-model.js";

const README_PATH = "README.md";

const QUICK_PATHS: [string, string][] = [
  ["Review dashboard", "README.md"],
  ["Compare hardware", "docs/value-rankings.md"],
  ["Work with the agent", "docs/agent-workflow.md"],
];

const state: { sources: Source[]; currentPath: string } = {
  sources: [],
  currentPath: README_PATH,
};

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Required page element is missing: ${selector}`);
  return element;
}

const elements = {
  skipLink: requireElement<HTMLAnchorElement>(".skip-link"),
  appHeader: requireElement<HTMLElement>("#app-header"),
  appShell: requireElement<HTMLElement>(".app-shell"),
  content: requireElement<HTMLElement>("#content"),
  sourceNav: requireElement<HTMLElement>("#source-nav"),
  quickNav: requireElement<HTMLElement>("#quick-nav"),
  sourceSearch: requireElement<HTMLInputElement>("#source-search"),
  sourceSearchStatus: requireElement<HTMLElement>("#source-search-status"),
  rawLink: requireElement<HTMLAnchorElement>("#raw-link"),
  reloadButton: requireElement<HTMLButtonElement>("#reload-button"),
  outline: requireElement<HTMLElement>("#outline"),
  sidebar: requireElement<HTMLElement>("#sidebar"),
  navToggle: requireElement<HTMLButtonElement>("#nav-toggle"),
  navScrim: requireElement<HTMLElement>("#nav-scrim"),
  inspector: requireElement<HTMLElement>("#record-inspector"),
  inspectorTitle: requireElement<HTMLElement>("#inspector-title"),
  inspectorFields: requireElement<HTMLElement>("#inspector-fields"),
  inspectorClose: requireElement<HTMLButtonElement>("#inspector-close"),
  inspectorScrim: requireElement<HTMLElement>("#inspector-scrim"),
  toast: requireElement<HTMLElement>("#toast"),
};

const mobileNavigation = window.matchMedia("(max-width: 780px)");
let toastTimeout: number | undefined;
let navigationSequence = 0;
let inspectorOpener: HTMLElement | null = null;

function playPageEntry(): void {
  elements.content.classList.remove("page-enter");
  void elements.content.offsetWidth;
  elements.content.classList.add("page-enter");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function titleFromPath(path: string): string {
  if (path === README_PATH) return "Plan overview";
  const basename = path.split("/").pop() ?? path;
  return basename
    .replace(/\.(md|csv)$/i, "")
    .replace(/^\d+-/, "")
    .replaceAll("-", " ")
    .replace(/\b\w/g, (letter: string) => letter.toUpperCase());
}

async function fetchSource(path: string): Promise<Response> {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  return response;
}

async function fetchText(path: string): Promise<string> {
  return (await fetchSource(path)).text();
}

const sourceNavigation = createSourceNavigation({
  quickHost: elements.quickNav,
  sourceHost: elements.sourceNav,
  status: elements.sourceSearchStatus,
  shortcuts: QUICK_PATHS,
});

function renderNav(): void {
  sourceNavigation.render(state.sources, state.currentPath);
}

function setActiveNav(path: string): void {
  sourceNavigation.setActive(path);
}

function filterSourceNav(query: string): void {
  sourceNavigation.filter(query);
}

function firstVisibleNavLink(): HTMLAnchorElement | undefined {
  return Array.from(
    elements.sidebar.querySelectorAll<HTMLAnchorElement>(".nav-item:not([hidden])"),
  ).find((link) => link.getClientRects().length > 0);
}

function closeMobileNav(restoreFocus = false): void {
  const wasOpen = elements.sidebar.classList.contains("open");
  elements.sidebar.classList.remove("open");
  elements.navScrim.classList.remove("open");
  elements.navToggle.setAttribute("aria-expanded", "false");
  elements.navToggle.setAttribute("aria-label", "Open document navigation");
  if (restoreFocus && wasOpen) elements.navToggle.focus();
}

function toggleMobileNav(moveFocus = false): void {
  const open = !elements.sidebar.classList.contains("open");
  elements.sidebar.classList.toggle("open", open);
  elements.navScrim.classList.toggle("open", open);
  elements.navToggle.setAttribute("aria-expanded", String(open));
  elements.navToggle.setAttribute(
    "aria-label",
    open ? "Close document navigation" : "Open document navigation",
  );
  if (open && moveFocus) (firstVisibleNavLink() ?? elements.sidebar).focus();
}

function pageHeader(path: string, label: string, kind: "csv" | "markdown"): string {
  return `
    <header class="page-header">
      <div>
        <span class="eyebrow">${kind === "csv" ? "Structured data" : path === README_PATH ? "Planning workspace" : "Planning document"}</span>
        <h1 id="page-title" tabindex="-1">${escapeHtml(label)}</h1>
        <p class="file-path">${escapeHtml(path)}</p>
      </div>
      <span class="source-badge">Source file</span>
    </header>`;
}

function renderOutline(headings: { level: number; id: string; label: string }[]): void {
  elements.appShell.classList.toggle("has-outline", headings.length > 0);
  if (!headings.length) {
    elements.outline.innerHTML = "";
    return;
  }
  elements.outline.innerHTML = `<p>On this page</p>${headings.map(({ level, id, label }) => `<button class="level-${level}" type="button" data-heading="${escapeHtml(id)}">${escapeHtml(label)}</button>`).join("")}`;
}

function renderMarkdownView(path: string, label: string, markdown: string): void {
  const rendered = renderMarkdown(markdown, path, new URL("./", window.location.href), 1);
  elements.content.innerHTML = `
    ${path === README_PATH ? `<h1 id="page-title" class="visually-hidden" tabindex="-1">${escapeHtml(label)}</h1>` : pageHeader(path, label, "markdown")}
    ${path === README_PATH ? '<section class="agent-dashboard" id="agent-dashboard" aria-labelledby="agent-dashboard-heading"><p class="nav-loading">Loading agent tasks and recorded decisions…</p></section>' : ""}
    ${path === "docs/data-transfer.md" ? '<section class="data-transfer-panel" aria-labelledby="data-transfer-heading"><div><h2 id="data-transfer-heading">Export the six site registers</h2><p>The downloaded bundle contains the current CSV records shown by this site.</p></div><button class="action-button" id="export-site-data" type="button">Download data bundle</button><p class="data-transfer-status" id="data-transfer-status" role="status" aria-live="polite"></p></section>' : ""}
    ${path === "docs/market-trends.md" ? '<section class="market-chart" id="market-chart" aria-label="Market price chart"><p class="nav-loading">Loading price observations…</p></section>' : ""}
    ${path === "docs/value-rankings.md" ? '<section class="value-explorer" id="value-explorer" aria-label="Hardware value recommendations"><p class="nav-loading">Loading portfolio and recommendation data…</p></section>' : ""}
    ${path === README_PATH ? `<details class="dashboard-about"><summary>About this workspace & repository map</summary><article class="document">${rendered.html}</article></details>` : `<article class="document">${rendered.html}</article>`}`;
  renderOutline(path === README_PATH ? [] : rendered.headings);
  if (path === README_PATH)
    void renderAgentDashboard(
      elements.content.querySelector<HTMLElement>("#agent-dashboard"),
      fetchText,
    );
  if (path === "docs/data-transfer.md") mountSiteDataExport();
  if (path === "docs/market-trends.md") void mountMarketChart();
  if (path === "docs/value-rankings.md") renderValueExplorer();
}

function mountSiteDataExport(): void {
  const button = document.querySelector<HTMLButtonElement>("#export-site-data");
  const status = document.querySelector<HTMLElement>("#data-transfer-status");
  if (!button || !status) return;

  button.addEventListener("click", async () => {
    if (button.getAttribute("aria-disabled") === "true") return;
    button.setAttribute("aria-disabled", "true");
    status.textContent = "Reading the six registers and preparing checksums…";
    try {
      if (!window.crypto?.subtle) {
        throw new Error(
          "Secure browser cryptography is unavailable. Open the site over HTTPS or localhost.",
        );
      }
      const { createSiteDataBundle } = await import("./lib/site-data.js");
      const bundle = await createSiteDataBundle(fetchSource, window.crypto.subtle);
      const date = new Date().toISOString().slice(0, 10).replaceAll("-", "");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json;charset=utf-8" }),
      );
      const download = document.createElement("a");
      download.href = url;
      download.download = `pc-server-register-site-data-${date}.json`;
      download.hidden = true;
      document.body.append(download);
      download.click();
      download.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent =
        "Bundle downloaded. It contains private site records; keep it in protected storage.";
      showToast("Site data bundle downloaded");
    } catch (error) {
      status.textContent = `Export failed: ${errorMessage(error)}`;
      showToast("Site data export failed");
    } finally {
      button.removeAttribute("aria-disabled");
    }
  });
}

async function mountMarketChart(): Promise<void> {
  const host = document.querySelector<HTMLElement>("#market-chart");
  if (!host) return;
  try {
    const [{ renderMarketChart }, text] = await Promise.all([
      import("./components/market-chart.js"),
      fetchText("local/market-observations.csv"),
    ]);
    if (host.isConnected) await renderMarketChart(host, async () => text);
  } catch (error) {
    host.innerHTML = `<p class="error-message">Could not load the price observations. Select Reload source to retry. Details: ${escapeHtml(errorMessage(error))}</p>`;
  }
}

async function renderValueExplorer(): Promise<void> {
  const host = document.querySelector<HTMLElement>("#value-explorer");
  if (!host) return;
  try {
    const [
      { createValueGuide },
      rankingText,
      purchaseText,
      assetText,
      organizationText,
      useCaseText,
    ] = await Promise.all([
      import("./components/value-guide.js"),
      fetchText("local/value-rankings.csv"),
      fetchText("local/purchases.csv"),
      fetchText("local/assets.csv"),
      fetchText("local/organizations.csv"),
      fetchText("local/use-cases.csv"),
    ]);
    if (!host.isConnected) return;
    const dataset: ValueDataset = {
      recommendations: parseCsv<Recommendation>(rankingText, [
        "item_id",
        "use_case_id",
        "rank",
        "tier",
        "recommendation",
        "reason",
        "conditions",
      ]).records,
      purchases: parseCsv<PurchaseRecord>(purchaseText, [
        "record_id",
        "record_type",
        "item_or_spec",
        "status",
        "portfolio_id",
        "unit_price_usd",
      ]).records,
      assets: parseCsv<AssetRecord>(assetText, [
        "record_id",
        "record_type",
        "memory",
        "manufacturer_model",
        "current_role",
        "cpu_or_component",
        "gpu",
        "storage",
        "portfolio_id",
      ]).records,
      organizations: parseCsv<Organization>(organizationText, [
        "portfolio_id",
        "display_name",
        "short_label",
      ]).records,
      useCases: parseCsv<UseCase>(useCaseText, ["use_case_id", "display_name", "sort_order"])
        .records,
    };
    const localRecordCount =
      dataset.recommendations.length +
      dataset.purchases.length +
      dataset.assets.length +
      dataset.organizations.length +
      dataset.useCases.length;
    if (localRecordCount === 0) {
      host.innerHTML = localDataNoticeMarkup();
      return;
    }
    createValueGuide(host, dataset);
  } catch (error) {
    host.innerHTML = `<p class="error-message">Could not load the comparison data. Check that the registers are available, then select Reload source. Details: ${escapeHtml(errorMessage(error))}</p>`;
  }
}

function showError(path: string, error: unknown): void {
  document.title = "Source unavailable · PC & Server Register";
  elements.content.innerHTML = `<div class="error-state"><div class="error-card"><h1 id="page-title" tabindex="-1">Could not load this source</h1><p>Check your connection, then select <strong>Reload source</strong> above. If the problem continues, verify that the file is present in the project.</p><p class="file-path">${escapeHtml(path)}</p><p class="error-detail">Details: ${escapeHtml(errorMessage(error))}</p></div></div>`;
  elements.content.querySelector<HTMLElement>("#page-title")?.focus({ preventScroll: true });
  renderOutline([]);
}

function currentLabel(path: string): string {
  return (
    state.sources.find((source) => source.path === path)?.label ??
    QUICK_PATHS.find(([, quickPath]) => quickPath === path)?.[0] ??
    titleFromPath(path)
  );
}

function sectionTarget(fragment: string): HTMLElement | null {
  return fragment ? elements.content.querySelector<HTMLElement>(`#${CSS.escape(fragment)}`) : null;
}

async function navigate(
  path: string,
  {
    replace = false,
    fragment = "",
    initialReadme,
  }: { replace?: boolean; fragment?: string; initialReadme?: string } = {},
): Promise<"loaded" | "failed" | "superseded"> {
  const requestId = ++navigationSequence;
  const cleanPath = sourcePath(path || README_PATH);
  if (
    !cleanPath ||
    (cleanPath !== README_PATH && !state.sources.some((source) => source.path === cleanPath))
  ) {
    closeCustomDropdown();
    closeInspector();
    closeMobileNav();
    setActiveNav("");
    document.querySelector(".app-shell")?.classList.remove("value-guide-layout");
    elements.rawLink.removeAttribute("href");
    showError(path, new Error("Choose a document or register from the repository navigation."));
    return "failed";
  }
  state.currentPath = cleanPath;
  closeCustomDropdown();
  document
    .querySelector(".app-shell")
    ?.classList.toggle("value-guide-layout", cleanPath === "docs/value-rankings.md");
  closeInspector();
  closeMobileNav();
  setActiveNav(cleanPath);
  elements.rawLink.href = cleanPath;
  elements.content.innerHTML = `<div class="loading-state"><span class="spinner" aria-hidden="true"></span>Loading ${escapeHtml(cleanPath)}…</div>`;
  renderOutline([]);

  if (replace) history.replaceState(null, "", routeHash(cleanPath, fragment));
  document.title = `${currentLabel(cleanPath)} · PC & Server Register`;

  try {
    const isCsv = cleanPath.toLowerCase().endsWith(".csv");
    const [text, csvView] = await Promise.all([
      cleanPath === README_PATH && initialReadme !== undefined
        ? initialReadme
        : fetchText(cleanPath),
      isCsv ? import("./components/csv-view.js") : undefined,
    ]);
    if (requestId !== navigationSequence) return "superseded";
    if (cleanPath === README_PATH) {
      state.sources = extractRepositoryMap(text);
      renderNav();
      filterSourceNav(elements.sourceSearch.value);
      if (requestId !== navigationSequence) return "superseded";
    }
    if (csvView) {
      const csv = parseCsv(text);
      const recordKey = recordKeyFromFragment(fragment, csv.headers);
      csvView.createCsvView({
        host: elements.content,
        csv,
        recordKey,
        onClearRecordSelection: () => history.replaceState(null, "", routeHash(cleanPath)),
        headerHtml: pageHeader(cleanPath, currentLabel(cleanPath), "csv"),
        onOpenRecord: (record, opener) => openInspector(record, opener, csvView.valueMarkup),
      });
      if (fragment.startsWith("record=") && !recordKey)
        showToast("The record link is invalid. Showing the register.");
    } else {
      renderMarkdownView(cleanPath, currentLabel(cleanPath), text);
    }
    playPageEntry();
    const focusTarget = isCsv ? null : sectionTarget(fragment);
    if (focusTarget) {
      const about = focusTarget.closest<HTMLDetailsElement>(".dashboard-about");
      if (about) about.open = true;
      focusTarget.tabIndex = -1;
      focusTarget.scrollIntoView({ behavior: "auto", block: "start" });
    } else {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    (
      focusTarget ??
      elements.content.querySelector<HTMLElement>("#page-title") ??
      elements.content
    ).focus({ preventScroll: true });
    return "loaded";
  } catch (error) {
    if (requestId !== navigationSequence) return "superseded";
    showError(cleanPath, error);
    return "failed";
  }
}

function openInspector(
  record: CsvRecord,
  opener: HTMLElement,
  valueMarkup: (value: string, header: string) => string,
): void {
  const preferred = [
    "item",
    "item_or_spec",
    "asset_id",
    "candidate_id",
    "listing_id",
    "record_id",
    "drive_id",
    "guest_id",
  ];
  const titleField = preferred.find((header) => record[header]) ?? Object.keys(record)[0];
  elements.inspectorTitle.textContent =
    (titleField ? record[titleField] : undefined) || "Record details";
  elements.inspectorFields.innerHTML = Object.entries(record)
    .map(
      ([header, value]) => `
    <div>
      <dt>${escapeHtml(humanizeHeader(header))}</dt>
      <dd class="${value ? "" : "empty"}">${valueMarkup(value, header)}</dd>
    </div>`,
    )
    .join("");
  inspectorOpener = opener;
  closeMobileNav();
  document.body.classList.add("inspector-open");
  elements.inspector.inert = false;
  elements.inspector.classList.add("open");
  elements.inspectorScrim.classList.add("open");
  elements.inspectorClose.focus();
  elements.appHeader.inert = true;
  elements.appShell.inert = true;
}

function closeInspector(restoreFocus = false): void {
  const opener = inspectorOpener;
  inspectorOpener = null;
  elements.inspector.classList.remove("open");
  elements.inspectorScrim.classList.remove("open");
  elements.inspector.inert = true;
  elements.appHeader.inert = false;
  elements.appShell.inert = false;
  document.body.classList.remove("inspector-open");
  if (restoreFocus && opener?.isConnected) opener.focus({ preventScroll: true });
}

function showToast(message: string): void {
  elements.toast.textContent = message;
  elements.toast.classList.add("show");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => elements.toast.classList.remove("show"), 1800);
}

function routeHash(path: string, fragment = ""): string {
  return sourceRoute(path, fragment);
}

function scrollToHeading(fragment: string): void {
  const target = sectionTarget(fragment);
  if (!target) return;
  history.pushState(null, "", routeHash(state.currentPath, fragment));
  target.tabIndex = -1;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  target.focus({ preventScroll: true });
}

function routeFromHash(): { path: string; fragment: string } {
  if (!window.location.hash.startsWith("#/")) return { path: README_PATH, fragment: "" };
  const [path = "", rawFragment = ""] = window.location.hash.slice(2).split("#", 2);
  let fragment = rawFragment;
  try {
    fragment = decodeURIComponent(rawFragment);
  } catch {
    // Keep an invalid fragment literal; it cannot match a rendered heading ID.
  }
  return { path, fragment };
}

function attachEvents(): void {
  elements.skipLink.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    closeMobileNav();
    elements.content.focus({ preventScroll: true });
    elements.content.scrollIntoView({ block: "start", behavior: "instant" });
  });
  window.addEventListener("hashchange", () => {
    const route = routeFromHash();
    void navigate(route.path, { fragment: route.fragment });
  });
  elements.sourceSearch.addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    filterSourceNav(event.target.value);
    if (
      event.target.value.trim() &&
      mobileNavigation.matches &&
      !elements.sidebar.classList.contains("open")
    )
      toggleMobileNav();
  });
  elements.sourceSearch.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || !elements.sourceSearch.value.trim()) return;
    const first = firstVisibleNavLink();
    if (first) {
      event.preventDefault();
      first.click();
    }
  });
  elements.navToggle.addEventListener("click", () => toggleMobileNav(true));
  mobileNavigation.addEventListener("change", () => {
    if (!mobileNavigation.matches) closeMobileNav();
  });
  document.addEventListener("focusin", (event) => {
    if (
      elements.sidebar.classList.contains("open") &&
      event.target instanceof Node &&
      !elements.sidebar.contains(event.target) &&
      !elements.appHeader.contains(event.target)
    )
      closeMobileNav();
  });
  elements.navScrim.addEventListener("click", () => closeMobileNav(true));
  elements.sidebar.addEventListener("click", (event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
      return;
    const link =
      event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a.nav-item");
    if (!link || !elements.sidebar.classList.contains("open")) return;
    closeMobileNav();
    if (link.hash === window.location.hash) elements.content.focus({ preventScroll: true });
  });
  elements.reloadButton.addEventListener("click", async () => {
    const route = routeFromHash();
    const result = await navigate(route.path, { fragment: route.fragment });
    if (result !== "superseded")
      showToast(result === "loaded" ? "Source reloaded" : "Source reload failed");
  });
  elements.inspectorClose.addEventListener("click", () => closeInspector(true));
  elements.inspectorScrim.addEventListener("click", () => closeInspector(true));

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const activeElement = document.activeElement;
    if (elements.inspector.classList.contains("open")) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeInspector(true);
        return;
      }
      if (event.key === "Tab") {
        const focusable = [
          ...elements.inspector.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        ].filter((element) => element.getClientRects().length > 0);
        const first = focusable[0];
        const last = focusable.at(-1);
        if (!first || !last) {
          event.preventDefault();
          elements.inspector.focus();
        } else if (
          event.shiftKey &&
          (activeElement === first || !elements.inspector.contains(activeElement))
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (activeElement === last || !elements.inspector.contains(activeElement))
        ) {
          event.preventDefault();
          first.focus();
        }
      }
      return;
    }
    if (event.key === "Escape") {
      if (document.activeElement === elements.sourceSearch && elements.sourceSearch.value) {
        event.preventDefault();
        elements.sourceSearch.value = "";
        filterSourceNav("");
        return;
      }
      closeMobileNav(true);
      if (document.activeElement === elements.sourceSearch) elements.sourceSearch.blur();
    }
  });

  elements.outline.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("[data-heading]");
    if (button) scrollToHeading(button.dataset.heading ?? "");
  });

  elements.content.addEventListener("click", (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a[data-section-link]");
    if (!link) return;
    const rawFragment = link.getAttribute("href")?.slice(1) ?? "";
    let fragment = rawFragment;
    try {
      fragment = decodeURIComponent(rawFragment);
    } catch {
      // Keep the literal fragment so an invalid link simply remains unmatched.
    }
    const target = sectionTarget(fragment);
    if (!target) return;
    event.preventDefault();
    scrollToHeading(fragment);
  });
}

async function init(): Promise<void> {
  attachEvents();
  try {
    const readme = await fetchText(README_PATH);
    const route = routeFromHash();
    if (route.path !== README_PATH) {
      state.sources = extractRepositoryMap(readme);
      renderNav();
    }
    await navigate(route.path, {
      fragment: route.fragment,
      replace: !window.location.hash.startsWith("#/"),
      initialReadme: readme,
    });
  } catch (error) {
    showError(README_PATH, error);
  }
}

init();
