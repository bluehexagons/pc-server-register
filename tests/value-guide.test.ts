import assert from "node:assert/strict";
import test from "node:test";
import { renderValueGuideBody } from "../web/components/value-guide.js";
import type { ValueDataset } from "../web/components/value-guide-model.js";

const dataset: ValueDataset = {
  recommendations: [],
  purchases: [],
  assets: [],
  organizations: [{ portfolio_id: "TEST", display_name: "Test portfolio", short_label: "Test" }],
  useCases: [{ use_case_id: "office", display_name: "Office", sort_order: "1" }],
};

test("value guide restores all-items scope and rejects invalid stored preferences", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    for (const [preferences, expected] of [
      [{ remember: true, useCase: "all", portfolio: "TEST" }, "All tracked items"],
      [{ remember: true, useCase: "office", portfolio: "all" }, "Office"],
      [{ remember: true, useCase: "__proto__", portfolio: "__proto__" }, "Compare recommendations"],
      [{ remember: "true", useCase: "all" }, "Compare recommendations"],
      [{ remember: true, useCase: {}, portfolio: [] }, "Compare recommendations"],
    ] as const) {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: { getItem: () => JSON.stringify(preferences) },
      });
      const host = {
        innerHTML: "",
        querySelector: () => null,
        querySelectorAll: () => [],
      } as unknown as HTMLElement;
      renderValueGuideBody({ host, dataset, sortState: undefined });
      assert.ok(host.innerHTML.includes(`<h2>${expected}</h2>`), JSON.stringify(preferences));
      assert.doesNotMatch(host.innerHTML, /\[object Object\]/);
    }
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("recommendation matrices accept use-case names that match object prototype keys", () => {
  const prototypeName: ValueDataset = {
    ...dataset,
    useCases: [{ use_case_id: "constructor", display_name: "Synthetic use case", sort_order: "1" }],
    purchases: [
      {
        record_id: "P1",
        record_type: "listing",
        item_or_spec: "Synthetic laptop; 16 GB RAM",
        status: "watch",
        portfolio_id: "TEST",
        unit_price_usd: "100",
      },
    ],
    recommendations: [
      {
        item_id: "P1",
        use_case_id: "constructor",
        rank: "1",
        tier: "A",
        recommendation: "Compare",
        reason: "Synthetic example",
        conditions: "Verify",
      },
    ],
  };
  const host = {
    innerHTML: "",
    querySelector: () => null,
    querySelectorAll: () => [],
  } as unknown as HTMLElement;
  renderValueGuideBody({ host, dataset: prototypeName, sortState: undefined });
  assert.match(host.innerHTML, /Synthetic use case/);
  assert.match(host.innerHTML, /Role rank 1 of 1/);
});

test("value views display zero prices without including them in RAM-per-dollar bars", () => {
  const prices: ValueDataset = {
    ...dataset,
    purchases: ["0", "100", "200", ""].map((unit_price_usd, index) => ({
      record_id: `P${index}`,
      record_type: "listing",
      item_or_spec: `Synthetic laptop ${index}; 16 GB RAM`,
      status: "watch",
      portfolio_id: "TEST",
      unit_price_usd,
    })),
    recommendations: [0, 1, 2, 3].map((index) => ({
      item_id: `P${index}`,
      use_case_id: "office",
      rank: String(index + 1),
      tier: "A",
      recommendation: "Compare",
      reason: "Synthetic example",
      conditions: "Verify terms",
    })),
  };
  for (const useCase of ["office", "all"]) {
    const host = {
      innerHTML: "",
      querySelector: () => null,
      querySelectorAll: () => [{ id: "value-use-case", dataset: { value: useCase } }],
    } as unknown as HTMLElement;
    renderValueGuideBody({ host, dataset: prices, sortState: undefined });
    assert.match(host.innerHTML, /\$0\.00/);
    assert.doesNotMatch(host.innerHTML, /Infinity|NaN/);
    if (useCase === "office") {
      assert.match(host.innerHTML, /Not priced/);
      assert.match(host.innerHTML, /price-fill meter-0/);
      assert.match(host.innerHTML, /requires a positive price/);
      const chart = host.innerHTML.slice(host.innerHTML.indexOf('class="ram-value-disclosure"'));
      assert.match(chart, /Synthetic laptop 1/);
      assert.match(chart, /Synthetic laptop 2/);
      assert.doesNotMatch(chart, /Synthetic laptop 0|Synthetic laptop 3/);
    }
  }
});
