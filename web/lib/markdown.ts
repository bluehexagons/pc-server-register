import { escapeHtml } from "./html.js";
import {
  hasControlCharacters,
  httpUrl,
  sourcePath as validSourcePath,
  sourceRoute,
  stagedRegisterPath,
} from "./links.js";

type MarkdownHeading = { level: number; id: string; label: string };
type MarkdownResult = { html: string; headings: MarkdownHeading[] };

function normalizeLocalLink(href: string, sourcePath: string, appBaseUrl: URL): URL | null {
  try {
    const resolved = new URL(href, new URL(sourcePath, appBaseUrl));
    if (
      resolved.origin !== appBaseUrl.origin ||
      !resolved.pathname.startsWith(appBaseUrl.pathname) ||
      !["http:", "https:"].includes(resolved.protocol)
    )
      return null;
    return resolved;
  } catch {
    return null;
  }
}

function inlineMarkdown(input: string, sourcePath: string, appBaseUrl: URL): string {
  const tokens: string[] = [];
  const stash = (html: string): string => {
    const token = `\u0000TOKEN${tokens.length}\u0000`;
    tokens.push(html);
    return token;
  };

  let text = String(input);
  text = text.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${escapeHtml(code)}</code>`));
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, rawHref) => {
    const href = rawHref.trim();
    const safeLabel = escapeHtml(label);
    const external = httpUrl(href);
    if (external || (/^mailto:/i.test(href) && !hasControlCharacters(href))) {
      return stash(
        `<a href="${escapeHtml(external ?? href)}" target="_blank" rel="noopener noreferrer">${safeLabel}</a>`,
      );
    }
    if (href.startsWith("#")) {
      return stash(`<a href="${escapeHtml(href)}" data-section-link>${safeLabel}</a>`);
    }
    if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.includes("\\") || hasControlCharacters(href))
      return stash(safeLabel);
    const resolved = normalizeLocalLink(href, sourcePath, appBaseUrl);
    if (!resolved) return stash(safeLabel);
    let path: string;
    let fragment: string;
    try {
      path = decodeURIComponent(resolved.pathname.slice(appBaseUrl.pathname.length));
      fragment = decodeURIComponent(resolved.hash.slice(1));
    } catch {
      return stash(safeLabel);
    }
    const isAppSource = /\.(md|csv)$/i.test(path);
    if (isAppSource && (resolved.search || validSourcePath(path) !== path)) return stash(safeLabel);
    const stagedPath = stagedRegisterPath(path);
    const target = isAppSource ? sourceRoute(stagedPath, fragment) : resolved.href;
    const attrs = isAppSource
      ? ` data-app-path="${escapeHtml(stagedPath)}"`
      : ' target="_blank" rel="noopener"';
    return stash(`<a href="${escapeHtml(target)}"${attrs}>${safeLabel}</a>`);
  });

  text = escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|\s)\*([^*]+)\*(?=\s|[.,;:!?)]|$)/g, "$1<em>$2</em>");

  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    text = text.replace(`\u0000TOKEN${index}\u0000`, tokens[index] ?? "");
  }
  return text;
}

function slugify(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .replace(/<[^>]+>/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "section";
  let slug = base;
  let suffix = 2;
  while (used.has(slug)) slug = `${base}-${suffix++}`;
  used.add(slug);
  return slug;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function codeFence(line: string): { indent: number; marker: string; language: string } | null {
  const match = line.match(/^( {0,3})(`{3,}|~{3,})(.*)$/);
  if (!match) return null;
  const marker = match[2] ?? "";
  const language = match[3]?.trim() ?? "";
  if (marker.startsWith("`") && language.includes("`")) return null;
  return { indent: match[1]?.length ?? 0, marker, language };
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? "";
  return (
    !line.trim() ||
    /^#{1,6}\s/.test(line) ||
    codeFence(line) !== null ||
    /^>\s?/.test(line) ||
    /^\s*[-*+]\s+/.test(line) ||
    /^\s*\d+\.\s+/.test(line) ||
    /^---+$/.test(line.trim()) ||
    (line.includes("|") && isTableSeparator(lines[index + 1] ?? ""))
  );
}

function listInfo(
  line: string,
): { indent: number; ordered: boolean; start: number; content: string } | null {
  const match = line.match(/^(\s*)([-*+]|\d+\.)\s+(.+)$/);
  if (!match) return null;
  const [, indentation, marker, content] = match;
  if (indentation === undefined || marker === undefined || content === undefined) return null;
  const parsedStart = Number.parseInt(marker, 10);
  return {
    indent: indentation.replaceAll("\t", "    ").length,
    ordered: /\d+\./.test(marker),
    start: Number.isSafeInteger(parsedStart) ? parsedStart : 1,
    content,
  };
}

function renderListBlock(
  lines: string[],
  startIndex: number,
  sourcePath: string,
  appBaseUrl: URL,
  baseIndent: number | null = null,
): { html: string; index: number } {
  const first = listInfo(lines[startIndex] ?? "");
  if (!first) return { html: "", index: startIndex };
  const indent = baseIndent ?? first.indent;
  const ordered = first.ordered;
  const items: { content: string; nested: string }[] = [];
  let index = startIndex;

  while (index < lines.length) {
    const info = listInfo(lines[index] ?? "");
    if (!info || info.indent < indent) break;

    if (info.indent > indent) {
      if (!items.length) break;
      const nested = renderListBlock(lines, index, sourcePath, appBaseUrl, info.indent);
      const previous = items.at(-1);
      if (!previous) break;
      previous.nested += nested.html;
      index = nested.index;
      continue;
    }

    if (info.ordered !== ordered) break;
    items.push({ content: info.content, nested: "" });
    index += 1;
  }

  const tag = ordered ? "ol" : "ul";
  const start = ordered && first.start !== 1 ? ` start="${first.start}"` : "";
  return {
    html: `<${tag}${start}>${items.map((item) => `<li>${inlineMarkdown(item.content, sourcePath, appBaseUrl)}${item.nested}</li>`).join("")}</${tag}>`,
    index,
  };
}

export function renderMarkdown(
  markdown: string,
  sourcePath: string,
  appBaseUrl: URL,
  headingOffset = 0,
): MarkdownResult {
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const output: string[] = [];
  const headings: MarkdownHeading[] = [];
  const usedSlugs = new Set<string>();
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (line === undefined) break;
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = codeFence(line);
    if (fence) {
      const { indent, marker, language } = fence;
      const code: string[] = [];
      index += 1;
      while (index < lines.length) {
        const codeLine = lines[index];
        if (codeLine === undefined) break;
        const closing = codeLine.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/)?.[1];
        if (closing && closing[0] === marker[0] && closing.length >= marker.length) break;
        const leadingSpaces = codeLine.match(/^ */)?.[0].length ?? 0;
        code.push(codeLine.slice(Math.min(indent, leadingSpaces)));
        index += 1;
      }
      if (index < lines.length) index += 1;
      output.push(
        `<pre${language ? ` data-language="${escapeHtml(language)}"` : ""}><code>${escapeHtml(code.join("\n"))}</code></pre>`,
      );
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const marks = heading[1] ?? "";
      const headingText = heading[2] ?? "";
      const level = marks.length;
      const rendered = inlineMarkdown(headingText, sourcePath, appBaseUrl);
      const id = slugify(rendered, usedSlugs);
      const documentLevel = Math.min(6, level + headingOffset);
      output.push(`<h${documentLevel} id="${id}">${rendered}</h${documentLevel}>`);
      if (level === 2 || level === 3)
        headings.push({ level, id, label: headingText.replace(/[*_`]/g, "") });
      index += 1;
      continue;
    }

    if (line.includes("|") && isTableSeparator(lines[index + 1] ?? "")) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length) {
        const tableLine = lines[index];
        if (tableLine === undefined || !tableLine.includes("|") || !tableLine.trim()) break;
        rows.push(splitTableRow(tableLine));
        index += 1;
      }
      output.push(
        `<div class="table-wrap" role="region" aria-label="Document table" tabindex="0"><table><thead><tr>${headers.map((cell) => `<th scope="col">${inlineMarkdown(cell, sourcePath, appBaseUrl)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${headers.map((_, cellIndex) => `<td>${inlineMarkdown(row[cellIndex] ?? "", sourcePath, appBaseUrl)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`,
      );
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length) {
        const quoteLine = lines[index];
        if (quoteLine === undefined || !/^>\s?/.test(quoteLine)) break;
        quote.push(quoteLine.replace(/^>\s?/, ""));
        index += 1;
      }
      output.push(
        `<blockquote><p>${inlineMarkdown(quote.join(" "), sourcePath, appBaseUrl)}</p></blockquote>`,
      );
      continue;
    }

    if (listInfo(line)) {
      const list = renderListBlock(lines, index, sourcePath, appBaseUrl);
      output.push(list.html);
      index = list.index;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      output.push("<hr>");
      index += 1;
      continue;
    }

    const paragraph: string[] = [line.trim()];
    index += 1;
    while (index < lines.length && !isBlockStart(lines, index)) {
      const nextLine = lines[index];
      if (nextLine === undefined) break;
      paragraph.push(nextLine.trim());
      index += 1;
    }
    output.push(`<p>${inlineMarkdown(paragraph.join(" "), sourcePath, appBaseUrl)}</p>`);
  }

  return { html: output.join("\n"), headings };
}
