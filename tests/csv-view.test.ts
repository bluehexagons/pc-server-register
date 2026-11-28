import assert from "node:assert/strict";
import test from "node:test";
import { csvSummaryCards, valueMarkup } from "../web/components/csv-view.js";
import { parseCsv } from "../web/lib/csv.js";

test("priced-record summary excludes empty and invalid prices while counting zero", () => {
  const csv = parseCsv("id,unit_price_usd\n1,\n2,   \n3,NaN\n4,Infinity\n5,0\n6,12.50\n");
  assert.match(csvSummaryCards(csv), /Priced records<\/span><strong>2<\/strong>/);
});

test("record value links validate URLs and escape source text", () => {
  assert.match(valueMarkup("https://example.test/source?a=1&b=2", "source_url"), /a=1&amp;b=2/);
  assert.doesNotMatch(valueMarkup("https://", "source_url"), /<a\b/);
  assert.doesNotMatch(valueMarkup("javascript:alert(1)", "source_url"), /<a\b/);
  assert.equal(valueMarkup("<script>test</script>", "note"), "&lt;script&gt;test&lt;/script&gt;");
});
