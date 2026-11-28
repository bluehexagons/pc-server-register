import type { CsvRecord } from "../lib/csv.js";

export type Recommendation = CsvRecord & {
  item_id: string;
  use_case_id: string;
  rank: string;
  tier: string;
  recommendation: string;
  reason: string;
  conditions: string;
};
export type UseCase = { use_case_id: string; display_name: string; sort_order: string };
export type Organization = { portfolio_id: string; display_name: string; short_label: string };
export type PurchaseRecord = CsvRecord & {
  record_id: string;
  record_type: string;
  item_or_spec: string;
  status: string;
  portfolio_id: string;
  unit_price_usd: string;
};
export type AssetRecord = CsvRecord & {
  record_id: string;
  record_type: string;
  memory: string;
  manufacturer_model: string;
  current_role: string;
  cpu_or_component: string;
  gpu: string;
  storage: string;
  portfolio_id: string;
};
export type ValueItem = {
  record_id: string;
  record_type: string;
  item_type: string;
  item_or_spec?: string;
  status?: string;
  current_role?: string;
  role?: string;
  portfolio_id?: string;
  unit_price_usd?: string;
  memory?: string;
  manufacturer_model?: string;
  cpu_or_component?: string;
  gpu?: string;
  storage?: string;
  isAsset: boolean;
};
export type ValueDataset = {
  recommendations: Recommendation[];
  purchases: PurchaseRecord[];
  assets: AssetRecord[];
  organizations: Organization[];
  useCases: UseCase[];
};
export type RoleValueRow = { item: ValueItem; recommendation: Recommendation };
export type AllValueRow = { item: ValueItem; recommendations: Recommendation[] };
export type ValueRow = RoleValueRow | AllValueRow;
export type ScoredValueRow = RoleValueRow & { ram: number; price: number; efficiency: number };
export type SortState = { key: string; direction: number };

export type ValueRowQuery = {
  useCase: string;
  portfolio: string;
  search: string;
  sortState: SortState | undefined;
};

export function hasValueItem<T extends { item: ValueItem | null }>(
  row: T,
): row is T & { item: ValueItem } {
  return row.item !== null;
}

export function isRoleValueRow(row: ValueRow): row is RoleValueRow {
  return "recommendation" in row;
}

export function isAllValueRow(row: ValueRow): row is AllValueRow {
  return "recommendations" in row;
}

export function useCaseLabels(dataset: ValueDataset): Record<string, string> {
  const labels: Record<string, string> = Object.create(null);
  for (const record of [...dataset.useCases].sort(
    (a, b) => Number(a.sort_order) - Number(b.sort_order),
  )) {
    labels[record.use_case_id] = record.display_name;
  }
  return labels;
}

export function portfolioLabels(dataset: ValueDataset): Record<string, string> {
  const labels: Record<string, string> = Object.create(null);
  for (const record of dataset.organizations) {
    labels[record.portfolio_id] = record.short_label || record.display_name;
  }
  return labels;
}

export function ramAmount(record: ValueItem, isAsset: boolean): number | null {
  const value = String((isAsset ? record.memory : record.item_or_spec) ?? "");
  const match = isAsset
    ? value.match(/(?:^|[;,\s])(\d+)\s*GB\b/i)
    : (value.match(/(?:^|[;,\s])(\d+)\s*GB\s*(?:RAM|memory|DDR\d)\b/i) ??
      value.match(/\b(?:RAM|memory)\s*[:=]?\s*(\d+)\s*GB\b/i) ??
      value.match(/(?:^|[;,])\s*(\d+)\s*GB\s*(?=[;,]|$)/i));
  return match ? Number(match[1]) : null;
}

export function trackedPrice(record: ValueItem): number | null {
  if (!record.unit_price_usd?.trim()) return null;
  const unit = Number(record.unit_price_usd);
  if (Number.isFinite(unit) && unit >= 0) return unit;
  return null;
}

export function humanStatus(value = ""): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function shortValueTitle(item: ValueItem): string {
  const title = item.item_or_spec || item.current_role || item.record_id;
  return item.isAsset ? title : (title.split(";")[0]?.trim() ?? title);
}

export function portfolioLabel(item: ValueItem, dataset: ValueDataset): string {
  return portfolioLabels(dataset)[item.portfolio_id ?? ""] ?? "Unassigned / verify";
}

export function rowRecommendation(row: ValueRow): Recommendation | null {
  if ("recommendation" in row) return row.recommendation;
  return [...row.recommendations].sort((a, b) => Number(a.rank) - Number(b.rank))[0] ?? null;
}

function sortBy<Row, Key>(
  rows: Row[],
  keyFor: (row: Row) => Key,
  compare: (left: Key, right: Key) => number,
): Row[] {
  return rows
    .map((row) => ({ row, key: keyFor(row) }))
    .sort((left, right) => compare(left.key, right.key))
    .map(({ row }) => row);
}

const tierScores: Record<string, number> = {
  "A+": 8,
  A: 7,
  "A-": 6,
  "B+": 5,
  B: 4,
  "B-": 3,
  "C+": 2,
  C: 1,
  "C-": 0,
};

export function compareRows<T extends ValueRow>(
  rows: T[],
  sortState: SortState | undefined,
  useCase: string,
  dataset: ValueDataset,
): T[] {
  const key = sortState?.key ?? "role_rank";
  const direction = sortState?.direction ?? 1;
  const compareText = (left: string, right: string) => left.localeCompare(right) * direction;

  if (key === "ram" || key === "price" || key === "ram_value") {
    return sortBy(
      rows,
      ({ item }) => {
        if (key === "price") return trackedPrice(item);
        const ram = ramAmount(item, item.isAsset);
        if (key === "ram") return ram;
        const price = trackedPrice(item);
        return ram && price ? (ram / price) * 100 : null;
      },
      (left, right) => {
        if (left === null) return right === null ? 0 : 1;
        if (right === null) return -1;
        return (left - right) * direction;
      },
    );
  }

  if (key === "role_rank" || key === "role" || key === "rank" || key === "tier") {
    const labels = useCaseLabels(dataset);
    const roleOrder = Object.keys(labels);
    const groupByRole = key === "role_rank" || useCase === "compare";
    return sortBy(
      rows,
      (row) => {
        const recommendation = rowRecommendation(row);
        const role = recommendation?.use_case_id || "";
        const tier = recommendation?.tier || "";
        return {
          label: labels[role] ?? "",
          roleIndex: roleOrder.indexOf(role),
          rank: Number(recommendation?.rank) || 999,
          tier: key === "tier" && Object.hasOwn(tierScores, tier) ? (tierScores[tier] ?? -1) : -1,
        };
      },
      (left, right) => {
        const roleComparison =
          key === "role"
            ? left.label.localeCompare(right.label)
            : groupByRole
              ? left.roleIndex - right.roleIndex
              : 0;
        return (roleComparison || right.tier - left.tier || left.rank - right.rank) * direction;
      },
    );
  }

  if (key === "portfolio") {
    const labels = portfolioLabels(dataset);
    return sortBy(
      rows,
      ({ item }) => labels[item.portfolio_id ?? ""] ?? "Unassigned / verify",
      compareText,
    );
  }
  if (key === "status") {
    return sortBy(rows, ({ item }) => humanStatus(item.status ?? item.record_type), compareText);
  }
  return sortBy(rows, ({ item }) => shortValueTitle(item), compareText);
}

function purchaseValueItem(record: PurchaseRecord): ValueItem {
  return { ...record, item_type: record.record_type, isAsset: false };
}

function assetValueItem(asset: AssetRecord): ValueItem {
  return {
    ...asset,
    item_or_spec: asset.manufacturer_model || asset.current_role,
    status: "existing asset",
    item_type: "asset",
    isAsset: true,
  };
}

export function valueItem(itemId: string, dataset: ValueDataset): ValueItem | null {
  const purchase = dataset.purchases.find((record) => record.record_id === itemId);
  if (purchase) return purchaseValueItem(purchase);
  const asset = dataset.assets.find((record) => record.record_id === itemId);
  return asset ? assetValueItem(asset) : null;
}

function valueItemIndex(dataset: ValueDataset): Map<string, ValueItem> {
  const items = new Map<string, ValueItem>();
  for (const record of dataset.purchases) {
    items.set(record.record_id, purchaseValueItem(record));
  }
  for (const asset of dataset.assets) {
    items.set(asset.record_id, assetValueItem(asset));
  }
  return items;
}

export function buildValueRows(
  dataset: ValueDataset,
  { useCase, portfolio, search, sortState }: ValueRowQuery,
): ValueRow[] {
  const items = valueItemIndex(dataset);
  const rated = dataset.recommendations.flatMap((recommendation) => {
    const item = items.get(recommendation.item_id);
    return item ? [{ recommendation, item }] : [];
  });
  let rows: ValueRow[];

  if (useCase === "all") {
    const rankMap = new Map<string, Recommendation[]>();
    for (const row of rated) {
      const list = rankMap.get(row.recommendation.item_id) ?? [];
      list.push(row.recommendation);
      rankMap.set(row.recommendation.item_id, list);
    }
    const sources: ValueItem[] = [
      ...dataset.purchases
        .filter((record) =>
          ["listing", "purchase", "requirement", "budget"].includes(record.record_type),
        )
        .map(purchaseValueItem),
      ...dataset.assets
        .filter((record) => ["system", "component"].includes(record.record_type))
        .map(assetValueItem),
    ];
    rows = sources.map((item) => ({ item, recommendations: rankMap.get(item.record_id) ?? [] }));
  } else {
    rows = rated.filter(
      (row) => useCase === "compare" || row.recommendation.use_case_id === useCase,
    );
  }

  const normalizedSearch = search.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    const { item } = row;
    const itemPortfolio = item.portfolio_id || "UNASSIGNED";
    if (portfolio !== "all" && itemPortfolio !== portfolio) return false;
    if (!normalizedSearch) return true;
    const recommendations = "recommendation" in row ? [row.recommendation] : row.recommendations;
    const haystack =
      `${item.item_or_spec ?? ""} ${item.role ?? ""} ${item.current_role ?? ""} ${item.record_id} ${item.status ?? ""} ${recommendations.map((record) => `${record.recommendation} ${record.reason} ${record.conditions} ${record.use_case_id}`).join(" ")}`.toLowerCase();
    return haystack.includes(normalizedSearch);
  });

  if (useCase === "all") {
    const requestedKey = sortState?.key ?? "";
    const key = ["candidate", "role", "ram", "price", "ram_value", "portfolio", "status"].includes(
      requestedKey,
    )
      ? requestedKey
      : "candidate";
    return compareRows(filtered, { key, direction: sortState?.direction ?? 1 }, "all", dataset);
  }
  return compareRows(filtered, sortState, useCase, dataset);
}
