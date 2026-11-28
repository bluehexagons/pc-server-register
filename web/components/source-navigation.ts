import { escapeHtml } from "../lib/html.js";
import { sourceRoute } from "../lib/links.js";
import { groupSources, sourceMatches } from "../lib/repository-map.js";
import type { Source, SourceGroup } from "../lib/repository-map.js";

type Options = {
  quickHost: HTMLElement;
  sourceHost: HTMLElement;
  status: HTMLElement;
  shortcuts: [string, string][];
};

export function createSourceNavigation({ quickHost, sourceHost, status, shortcuts }: Options): {
  render: (sources: Source[], currentPath: string) => void;
  setActive: (path: string) => void;
  filter: (query: string) => void;
} {
  let sources: Source[] = [];
  let currentPath = "";
  let query = "";
  const collapsedGroups = new Set<string>();
  let indexedSources = new Map<string, Source>();

  const makeLink = (source: Source): string =>
    `<a class="nav-item${source.path === currentPath ? " active" : ""}" href="${escapeHtml(sourceRoute(source.path))}" data-path="${escapeHtml(source.path)}"${source.path === currentPath ? ' aria-current="page"' : ""}><span>${escapeHtml(source.label)}</span></a>`;
  const makeGroup = (group: SourceGroup): string =>
    `<details class="nav-group" data-nav-group="${escapeHtml(group.key)}"${collapsedGroups.has(group.key) ? "" : " open"}><summary><span class="nav-group-label">${escapeHtml(group.label)}</span><span class="nav-group-count" aria-hidden="true">${group.count}</span></summary><div class="nav-group-children">${group.sources.map(makeLink).join("")}${group.children.map(makeGroup).join("")}</div></details>`;
  const links = (): HTMLAnchorElement[] => [
    ...quickHost.querySelectorAll<HTMLAnchorElement>(".nav-item"),
    ...sourceHost.querySelectorAll<HTMLAnchorElement>(".nav-item"),
  ];
  const groups = (): HTMLDetailsElement[] => [
    ...sourceHost.querySelectorAll<HTMLDetailsElement>("details[data-nav-group]"),
  ];

  function revealActive(): void {
    sourceHost
      .querySelectorAll<HTMLAnchorElement>('.nav-item[aria-current="page"]')
      .forEach((link) => {
        let group = link.closest<HTMLDetailsElement>("details[data-nav-group]");
        while (group && sourceHost.contains(group)) {
          group.open = true;
          group =
            group.parentElement?.closest<HTMLDetailsElement>("details[data-nav-group]") ?? null;
        }
      });
  }

  function filter(value: string): void {
    query = value.trim();
    const matches = new Set<string>();
    for (const link of links()) {
      const path = link.dataset.path ?? "";
      const source = indexedSources.get(path);
      // Shortcut labels are also searchable, even when the map uses another title.
      const match =
        !!source &&
        sourceMatches({ ...source, label: `${source.label} ${link.textContent}` }, query) &&
        !(query && quickHost.contains(link) && sources.some((source) => source.path === path));
      link.hidden = !match;
      if (match) matches.add(path);
    }
    for (const group of groups().reverse()) {
      const visible = [...group.querySelectorAll<HTMLAnchorElement>(".nav-item")].filter(
        (link) => !link.hidden,
      ).length;
      group.hidden = visible === 0;
      group.classList.toggle("contains-current", !!group.querySelector('[aria-current="page"]'));
      const count = group.querySelector<HTMLElement>(":scope > summary .nav-group-count");
      if (count) count.textContent = String(visible);
      group.open = query ? visible > 0 : !collapsedGroups.has(group.dataset.navGroup ?? "");
    }
    if (!query) revealActive();
    status.hidden = !query;
    status.textContent = query
      ? matches.size
        ? `${matches.size} ${matches.size === 1 ? "page or register" : "pages and registers"} found.`
        : "No matching pages or registers."
      : "";
    quickHost.hidden = !quickHost.querySelector(".nav-item:not([hidden])");
  }

  function setActive(path: string): void {
    currentPath = path;
    links().forEach((link) => {
      const active = link.dataset.path === path;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    groups().forEach((group) =>
      group.classList.toggle("contains-current", !!group.querySelector('[aria-current="page"]')),
    );
    revealActive();
  }

  sourceHost.addEventListener(
    "toggle",
    (event) => {
      if (
        query ||
        !(event.target instanceof HTMLDetailsElement) ||
        !sourceHost.contains(event.target)
      )
        return;
      const key = event.target.dataset.navGroup;
      if (!key) return;
      if (event.target.open) collapsedGroups.delete(key);
      else collapsedGroups.add(key);
    },
    true,
  );

  function render(value: Source[], path: string): void {
    sources = value;
    currentPath = path;
    indexedSources = new Map(sources.map((source) => [source.path, source]));
    const quick = shortcuts
      .filter(([, path]) => path === "README.md" || indexedSources.has(path))
      .map(([label, path]) => ({ label, path, groups: indexedSources.get(path)?.groups ?? [] }));
    for (const shortcut of quick) {
      const source = indexedSources.get(shortcut.path);
      indexedSources.set(
        shortcut.path,
        source ? { ...source, label: `${source.label} ${shortcut.label}` } : shortcut,
      );
    }
    quickHost.innerHTML = quick.map(makeLink).join("");
    sourceHost.innerHTML = groupSources(sources).map(makeGroup).join("");
    filter(query);
  }

  return { render, setActive, filter };
}
