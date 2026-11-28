import assert from "node:assert/strict";
import test from "node:test";
import { renderMarketChart } from "../web/components/market-chart.js";

const header =
  "observation_date,delivered_price_usd,category,item,market_status,marketplace,source_url\n";

test("market chart leaves unsafe URLs unlinked and validates required fields", async () => {
  const host = { innerHTML: "" } as HTMLElement;
  await renderMarketChart(
    host,
    async () => `${header}2026-10-01,100,laptop,Synthetic laptop,sold,test,javascript:alert\n`,
  );
  assert.match(host.innerHTML, /price-scatter/);
  assert.doesNotMatch(host.innerHTML, /javascript:/);
  assert.match(host.innerHTML, /Source URL unavailable/);
  await renderMarketChart(host, async () => "wrong,headers\n");
  assert.match(host.innerHTML, /CSV is missing required headers/);
});

test("market chart excludes invalid calendar dates and prices", async () => {
  const host = { innerHTML: "" } as HTMLElement;
  await renderMarketChart(
    host,
    async () =>
      `${header}2026-02-30,100,laptop,Invalid date,sold,test,\n2026-10-01,,laptop,Missing price,sold,test,\n2026-10-01,Infinity,laptop,Invalid price,sold,test,\n`,
  );
  assert.match(host.innerHTML, /No valid dated price observations/);
  assert.doesNotMatch(host.innerHTML, /price-scatter/);
});
