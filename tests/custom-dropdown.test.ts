import assert from "node:assert/strict";
import test from "node:test";
import { customDropdownMarkup } from "../web/lib/custom-dropdown.js";

test("custom dropdown renders a labelled listbox and escapes option content", () => {
  const html = customDropdownMarkup({
    id: "portfolio",
    labelId: "portfolio-label",
    value: "portfolio-b",
    options: [
      { value: "all", label: "All portfolios" },
      { value: "portfolio-b", label: "Portfolio B & partners" },
      { value: '" onfocus="alert(1)', label: "<script>blocked</script>" },
    ],
  });

  assert.match(html, /aria-haspopup="listbox"/);
  assert.match(html, /aria-labelledby="portfolio-label portfolio-value"/);
  assert.match(html, /role="listbox" aria-labelledby="portfolio-label"/);
  assert.match(html, /data-value="portfolio-b" aria-selected="true"/);
  assert.match(html, /Portfolio B &amp; partners/);
  assert.match(html, /&lt;script&gt;blocked&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
