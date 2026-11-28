import { sourcePath, stagedRegisterPath } from "./links.js";

export type Source = { label: string; path: string; groups: string[] };
export type SourceGroup = {
  key: string;
  label: string;
  sources: Source[];
  children: SourceGroup[];
  count: number;
};

/** README headings define navigation categories; links remain the routing allowlist. */
export function extractRepositoryMap(readme: string): Source[] {
  let inMap = false;
  let fence: { character: string; length: number } | null = null;
  const headings: { level: number; label: string }[] = [];
  const seen = new Set<string>();
  const sources: Source[] = [];
  for (const line of readme.split(/\r?\n/)) {
    const marker = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (
        marker &&
        marker[1]?.[0] === fence.character &&
        marker[1].length >= fence.length &&
        !marker[2]?.trim()
      )
        fence = null;
      continue;
    }
    if (marker) {
      fence = { character: marker[1]?.[0] ?? "`", length: marker[1]?.length ?? 3 };
      continue;
    }
    const heading = line.match(/^(#{1,6})[\t ]+(.+?)\s*$/);
    if (heading) {
      const level = heading[1]?.length ?? 0;
      const label = (heading[2] ?? "").replace(/[\t ]+#+[\t ]*$/, "");
      if (!inMap) {
        inMap = level === 2 && label === "Repository map";
        continue;
      }
      if (level <= 2) break;
      while (headings.length && (headings.at(-1)?.level ?? 0) >= level) headings.pop();
      headings.push({ level, label });
      continue;
    }
    if (!inMap) continue;
    const link = line.match(/^[\t ]*[-*][\t ]+\[([^\]]+)\]\(([^)]+)\)/);
    if (!link) continue;
    const linkedPath = sourcePath(link[2] ?? "");
    const path = linkedPath && stagedRegisterPath(linkedPath);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    sources.push({ label: link[1] ?? "", path, groups: headings.map((heading) => heading.label) });
  }
  return sources;
}

export function sourceMatches(source: Source, query: string): boolean {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const text = `${source.label} ${source.path} ${source.groups.join(" ")}`.toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

export function groupSources(sources: Source[]): SourceGroup[] {
  const roots: SourceGroup[] = [];
  for (const source of sources) {
    const labels = source.groups.length ? source.groups : ["Other documents"];
    let siblings = roots;
    for (let index = 0; index < labels.length; index += 1) {
      const label = labels[index] ?? "";
      let group = siblings.find((group) => group.label === label);
      if (!group) {
        group = {
          key: JSON.stringify(labels.slice(0, index + 1)),
          label,
          sources: [],
          children: [],
          count: 0,
        };
        siblings.push(group);
      }
      group.count += 1;
      if (index === labels.length - 1) group.sources.push(source);
      siblings = group.children;
    }
  }
  return roots;
}
