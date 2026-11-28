import assert from "node:assert/strict";
import test from "node:test";
import {
  buildValueRows,
  isAllValueRow,
  isRoleValueRow,
  ramAmount,
  rowRecommendation,
  portfolioLabel,
  trackedPrice,
} from "../web/components/value-guide-model.js";
import type {
  AssetRecord,
  Organization,
  PurchaseRecord,
  Recommendation,
  UseCase,
  ValueDataset,
  ValueItem,
} from "../web/components/value-guide-model.js";

const purchases: PurchaseRecord[] = [
  {
    record_id: "P1",
    record_type: "listing",
    item_or_spec: "Dell Latitude; 32 GB RAM; 512 GB SSD",
    status: "watch",
    portfolio_id: "BIZ-A",
    unit_price_usd: "200",
  },
  {
    record_id: "P2",
    record_type: "listing",
    item_or_spec: "Lenovo ThinkPad; 16 GB RAM; 256 GB SSD",
    status: "leading",
    portfolio_id: "BIZ-B",
    unit_price_usd: "100",
  },
  {
    record_id: "P3",
    record_type: "listing",
    item_or_spec: "Acer TravelMate; RAM unknown",
    status: "research",
    portfolio_id: "",
    unit_price_usd: "",
  },
  {
    record_id: "REQ1",
    record_type: "requirement",
    item_or_spec: "Portfolio desktop publishing laptop",
    status: "scoped",
    portfolio_id: "BIZ-B",
    unit_price_usd: "",
  },
  {
    record_id: "NOTE1",
    record_type: "note",
    item_or_spec: "Internal note",
    status: "current",
    portfolio_id: "BIZ-A",
    unit_price_usd: "",
  },
];

const assets: AssetRecord[] = [
  {
    record_id: "SYS1",
    record_type: "system",
    memory: "32 GB",
    manufacturer_model: "HP EliteDesk",
    current_role: "Proxmox node",
    cpu_or_component: "Ryzen 5 PRO",
    gpu: "Radeon Vega 6",
    storage: "NVMe",
    portfolio_id: "BIZ-A",
  },
];

const recommendations: Recommendation[] = [
  {
    item_id: "P1",
    use_case_id: "office",
    rank: "2",
    tier: "B+",
    recommendation: "Good candidate",
    reason: "Good memory capacity",
    conditions: "Check battery",
  },
  {
    item_id: "P2",
    use_case_id: "office",
    rank: "1",
    tier: "A",
    recommendation: "Best value",
    reason: "Good for desktop publishing",
    conditions: "Verify charger",
  },
  {
    item_id: "SYS1",
    use_case_id: "server",
    rank: "1",
    tier: "A-",
    recommendation: "Reuse existing node",
    reason: "Useful for virtualization",
    conditions: "Check thermals",
  },
  {
    item_id: "MISSING",
    use_case_id: "office",
    rank: "3",
    tier: "C",
    recommendation: "Orphaned recommendation",
    reason: "No linked item",
    conditions: "Repair link",
  },
];

const dataset: ValueDataset = {
  recommendations,
  purchases,
  assets,
  organizations: [
    { portfolio_id: "BIZ-A", display_name: "Business A", short_label: "Biz A" },
    { portfolio_id: "BIZ-B", display_name: "Business B", short_label: "Biz B" },
  ] satisfies Organization[],
  useCases: [
    { use_case_id: "office", display_name: "Office laptop", sort_order: "1" },
    { use_case_id: "server", display_name: "Proxmox node", sort_order: "2" },
  ] satisfies UseCase[],
};

test("role views filter by use case, portfolio, and searchable recommendation context", () => {
  const officeRows = buildValueRows(dataset, {
    useCase: "office",
    portfolio: "all",
    search: "",
    sortState: undefined,
  });

  assert.ok(officeRows.every(isRoleValueRow));
  assert.deepEqual(
    officeRows.map((row) => row.item.record_id),
    ["P2", "P1"],
  );

  const filteredRows = buildValueRows(dataset, {
    useCase: "compare",
    portfolio: "BIZ-B",
    search: "desktop publishing",
    sortState: undefined,
  });
  assert.deepEqual(
    filteredRows.map((row) => row.item.record_id),
    ["P2"],
  );
});

test("all-items view includes unranked candidates and requirements, but omits notes", () => {
  const rows = buildValueRows(dataset, {
    useCase: "all",
    portfolio: "all",
    search: "",
    sortState: undefined,
  });

  assert.ok(rows.every(isAllValueRow));
  assert.deepEqual(rows.map((row) => row.item.record_id).sort(), [
    "P1",
    "P2",
    "P3",
    "REQ1",
    "SYS1",
  ]);
  const unranked = rows.find((row) => row.item.record_id === "P3");
  const requirement = rows.find((row) => row.item.record_id === "REQ1");
  const asset = rows.find((row) => row.item.record_id === "SYS1");
  assert.ok(unranked && isAllValueRow(unranked));
  assert.ok(requirement && isAllValueRow(requirement));
  assert.ok(asset && isAllValueRow(asset));
  assert.deepEqual(unranked.recommendations, []);
  assert.equal(requirement.item.item_type, "requirement");
  assert.equal(asset.item.item_type, "asset");
});

test("RAM-per-price sorting ranks measurable candidates and keeps missing values last", () => {
  const rows = buildValueRows(dataset, {
    useCase: "all",
    portfolio: "all",
    search: "",
    sortState: { key: "ram_value", direction: -1 },
  });

  assert.deepEqual(
    rows.map((row) => row.item.record_id),
    ["P1", "P2", "P3", "REQ1", "SYS1"],
  );
});

test("RAM comparisons use memory capacities rather than storage or GPU capacities", () => {
  const item = (item_or_spec: string): ValueItem => ({
    record_id: "synthetic",
    record_type: "listing",
    item_type: "listing",
    isAsset: false,
    item_or_spec,
  });
  assert.equal(ramAmount(item("Laptop; 512 GB SSD; 16 GB RAM"), false), 16);
  assert.equal(ramAmount(item("Desktop; 8 GB GDDR6 VRAM; 32 GB DDR4"), false), 32);
  assert.equal(ramAmount(item("Laptop; RAM: 16 GB; 256 GB SSD"), false), 16);
  assert.equal(ramAmount(item("Laptop; 32 GB; 512 GB SSD"), false), 32);
  assert.equal(ramAmount(item("Drive; 512 GB SSD"), false), null);
  assert.equal(ramAmount(item("GPU; 8 GB GDDR6 VRAM"), false), null);
  assert.equal(ramAmount({ ...item("Owned laptop"), memory: "64 GB", isAsset: true }, true), 64);
});

test("recorded zero prices stay known and sort separately from unknown prices", () => {
  const item: ValueItem = {
    record_id: "FREE",
    record_type: "listing",
    item_type: "listing",
    isAsset: false,
    unit_price_usd: "0",
  };
  assert.equal(trackedPrice(item), 0);
  assert.equal(trackedPrice({ ...item, unit_price_usd: "12.50" }), 12.5);
  for (const unit_price_usd of ["", " ", "NaN", "Infinity", "-1", "unknown"]) {
    assert.equal(trackedPrice({ ...item, unit_price_usd }), null, unit_price_usd);
  }

  const prices: ValueDataset = {
    ...dataset,
    assets: [],
    purchases: [
      { ...purchases[0]!, record_id: "UNKNOWN", unit_price_usd: "" },
      { ...purchases[0]!, record_id: "PAID", unit_price_usd: "100" },
      { ...purchases[0]!, record_id: "FREE", unit_price_usd: "0" },
    ],
  };
  for (const direction of [1, -1]) {
    const rows = buildValueRows(prices, {
      useCase: "all",
      portfolio: "all",
      search: "",
      sortState: { key: "price", direction },
    });
    assert.deepEqual(
      rows.map((row) => row.item.record_id),
      direction === 1 ? ["FREE", "PAID", "UNKNOWN"] : ["PAID", "FREE", "UNKNOWN"],
    );
  }
});

test("all-items role sorting follows the recommendation actually shown in the table", () => {
  const multipleRoles: ValueDataset = {
    ...dataset,
    assets: [],
    purchases: purchases.slice(0, 2),
    recommendations: [
      recommendations[0]!,
      recommendations[1]!,
      {
        ...recommendations[0]!,
        item_id: "P1",
        use_case_id: "server",
        rank: "1",
      },
    ],
    useCases: [
      { use_case_id: "office", display_name: "Z Office", sort_order: "1" },
      { use_case_id: "server", display_name: "A Server", sort_order: "2" },
    ],
  };
  const rows = buildValueRows(multipleRoles, {
    useCase: "all",
    portfolio: "all",
    search: "",
    sortState: { key: "role", direction: 1 },
  });
  assert.deepEqual(
    rows.map((row) => row.item.record_id),
    ["P1", "P2"],
  );
  assert.equal(rowRecommendation(rows[0]!)?.use_case_id, "server");
});

test("unknown portfolio identifiers do not inherit object prototype labels", () => {
  const item: ValueItem = {
    record_id: "P",
    record_type: "listing",
    item_type: "listing",
    isAsset: false,
    portfolio_id: "constructor",
  };
  assert.equal(portfolioLabel(item, dataset), "Unassigned / verify");
});
