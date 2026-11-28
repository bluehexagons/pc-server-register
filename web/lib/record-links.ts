import { sourceRoute } from "./links.js";
import type { CsvRecord } from "./csv.js";

export type RecordKey = Record<string, string>;

export function recordRoute(path: string, key: RecordKey): string {
  return sourceRoute(path, `record=${JSON.stringify(key)}`);
}

/** Select by the register's stable key, never by a substring in an unrelated field. */
export function recordKeyFromFragment(fragment: string, headers: string[]): RecordKey | null {
  if (!fragment.startsWith("record=")) return null;
  try {
    const key: unknown = JSON.parse(fragment.slice("record=".length));
    if (!key || typeof key !== "object" || Array.isArray(key)) return null;
    const fields = headers.includes("record_id")
      ? ["record_id"]
      : headers.includes("item_id") && headers.includes("use_case_id")
        ? ["item_id", "use_case_id"]
        : headers.includes("portfolio_id")
          ? ["portfolio_id"]
          : headers.includes("use_case_id")
            ? ["use_case_id"]
            : [];
    const entries = Object.entries(key);
    if (
      !fields.length ||
      entries.length !== fields.length ||
      entries.some(
        ([field, value]) => !fields.includes(field) || typeof value !== "string" || !value.trim(),
      )
    )
      return null;
    return key as RecordKey;
  } catch {
    return null;
  }
}

export function matchesRecordKey(record: CsvRecord, key: RecordKey): boolean {
  return Object.entries(key).every(
    ([field, value]) => Object.hasOwn(record, field) && record[field] === value,
  );
}
