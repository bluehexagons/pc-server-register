import assert from "node:assert/strict";
import test from "node:test";
import { renderMarkdown } from "../web/lib/markdown.js";

test("repository schema links open the staged register in the dashboard", () => {
  const { html } = renderMarkdown(
    "[Hardware inventory](../templates/local/assets.csv)",
    "docs/inventory.md",
    new URL("https://example.test/nested/site/"),
  );
  assert.match(html, /href="#\/local\/assets\.csv" data-app-path="local\/assets\.csv"/);
});

test("embedded documents preserve anchor IDs and expose table column headers", () => {
  const { html, headings } = renderMarkdown(
    "# Guide\n\n## Sizing\n\n| Item | RAM |\n| --- | --- |\n| Example | 16 GB |",
    "docs/plan.md",
    new URL("https://example.test/site/"),
    1,
  );
  assert.match(html, /<h2 id="guide">Guide<\/h2>/);
  assert.match(html, /<h3 id="sizing">Sizing<\/h3>/);
  assert.deepEqual(headings, [{ level: 2, id: "sizing", label: "Sizing" }]);
  assert.match(html, /role="region" aria-label="Document table" tabindex="0"/);
  assert.match(html, /<th scope="col">RAM<\/th>/);
});

const appBase = new URL("https://example.test/sites/planner/");

test("Markdown renderer routes local source links within a hosted subpath", () => {
  const result = renderMarkdown("[Overview](../README.md#plan)", "docs/plan.md", appBase);

  assert.match(result.html, /href="#\/README\.md#plan"/);
  assert.match(result.html, /data-app-path="README\.md"/);
  assert.match(result.html, />Overview<\/a>/);
});

test("Markdown renderer resolves inline code nested in a local link", () => {
  const result = renderMarkdown(
    "- Add the candidate and price evidence in [`local/purchases.csv`](../local/purchases.csv).",
    "docs/value-rankings.md",
    appBase,
  );

  assert.match(result.html, /href="#\/local\/purchases\.csv"/);
  assert.match(result.html, /<code>local\/purchases\.csv<\/code>/);
  assert.doesNotMatch(result.html, /TOKEN\d+/);
});

test("Markdown renderer marks in-page links for section scrolling", () => {
  const result = renderMarkdown("[Budget](#budget)", "docs/plan.md", appBase);

  assert.match(result.html, /href="#budget" data-section-link/);
});

test("Markdown renderer escapes raw HTML and returns unique outline anchors", () => {
  const result = renderMarkdown(
    "## Repeated\n\n<script>alert(1)</script>\n\n## Repeated",
    "docs/plan.md",
    appBase,
  );

  assert.match(result.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(result.html, /<script>/);
  assert.deepEqual(
    result.headings.map(({ id }) => id),
    ["repeated", "repeated-2"],
  );
});

test("heading IDs remain unique when headings already include numeric suffixes", () => {
  const result = renderMarkdown(
    "## Price\n\n## Price-2\n\n## Price\n\n## Price-2",
    "docs/plan.md",
    appBase,
  );
  assert.deepEqual(
    result.headings.map(({ id }) => id),
    ["price", "price-2", "price-3", "price-2-2"],
  );
});

test("numbered instructions keep their starting step after an intervening code block", () => {
  const result = renderMarkdown(
    "1. Prepare\n2. Restore\n\n```sh\nnpm run data:restore\n```\n\n3. Build\n4. Verify",
    "docs/data-transfer.md",
    appBase,
  );
  assert.match(result.html, /<ol><li>Prepare<\/li><li>Restore<\/li><\/ol>/);
  assert.match(result.html, /<ol start="3"><li>Build<\/li><li>Verify<\/li><\/ol>/);
});

test("indented command fences render as code blocks and preserve extra indentation", () => {
  const result = renderMarkdown(
    "Restore commands:\n   ```sh\n   npm run data:restore\n     echo '<done>'\n   ```\n\n4. Build",
    "docs/data-transfer.md",
    appBase,
  );
  assert.match(
    result.html,
    /<pre data-language="sh"><code>npm run data:restore\n  echo &#039;&lt;done&gt;&#039;<\/code><\/pre>/,
  );
  assert.match(result.html, /<ol start="4">/);
});

test("fenced code requires a matching closing marker of sufficient length", () => {
  for (const marker of ["````", "~~~~"]) {
    const result = renderMarkdown(
      `${marker}text\n## Code heading\n${marker.slice(0, 3)}\n${marker[0] === "`" ? "~~~~" : "````"}\n${marker} trailing text\n${marker}\n## Real heading`,
      "docs/plan.md",
      appBase,
    );
    assert.deepEqual(
      result.headings.map(({ id }) => id),
      ["real-heading"],
    );
    assert.match(result.html, /## Code heading/);
    assert.match(result.html, /trailing text/);
  }
});

test("Markdown links reject unsafe schemes, escaping paths, and malformed encoding", () => {
  for (const href of [
    "javascript:alert",
    "data:text/html,test",
    "../../outside.md",
    "//other.test/data.csv",
    "../docs/test%ZZ.md",
    "../docs/test%252e.md",
  ]) {
    const result = renderMarkdown(`[Visible label](${href})`, "docs/plan.md", appBase);
    assert.match(result.html, /Visible label/);
    assert.doesNotMatch(result.html, /<a\b/, href);
  }
});

test("Markdown asset and encoded heading links keep their hosted paths", () => {
  const asset = renderMarkdown("[Icon](../favicon.svg)", "docs/plan.md", appBase);
  assert.match(asset.html, /href="https:\/\/example.test\/sites\/planner\/favicon.svg"/);
  const heading = renderMarkdown("[Guide](../docs/plan.md#price%20fit)", "README.md", appBase);
  // This path escapes the application root and must not be rewritten into it.
  assert.doesNotMatch(heading.html, /<a\b/);
  const local = renderMarkdown("[Guide](plan.md#price%20fit)", "docs/plan.md", appBase);
  assert.match(local.html, /href="#\/docs\/plan.md#price%20fit"/);
  assert.doesNotMatch(local.html, /%2520/);
});
