export type CsvRecord = Record<string, string>;
export type ParsedCsv<T extends CsvRecord = CsvRecord> = {
  headers: string[];
  records: T[];
};

const FILTER_PRIORITY = [
  "status",
  "record_type",
  "phase",
  "recommendation",
  "priority",
  "condition",
  "marketplace",
  "tax_planning_class",
  "portfolio_id",
  "current_legal_owner",
  "current_role",
];

export function parseCsv(text: string): ParsedCsv;
export function parseCsv<T extends CsvRecord>(
  text: string,
  requiredHeaders: readonly (keyof T & string)[],
): ParsedCsv<T>;
export function parseCsv<T extends CsvRecord = CsvRecord>(
  text: string,
  requiredHeaders?: readonly string[],
): ParsedCsv<T> {
  text = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let afterQuote = false;
  let atFieldStart = true;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
        afterQuote = true;
      } else {
        cell += char;
      }
      continue;
    }

    if (afterQuote && char !== "," && char !== "\n" && char !== "\r") {
      throw new Error(`Unexpected character after closing quote at position ${index}`);
    }

    if (char === '"') {
      if (!atFieldStart) {
        throw new Error(`Unexpected quote in unquoted field at position ${index}`);
      }
      quoted = true;
      atFieldStart = false;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
      afterQuote = false;
      atFieldStart = true;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell);
      if (rows.length === 0 || row.some((value) => value !== "")) rows.push(row);
      row = [];
      cell = "";
      afterQuote = false;
      atFieldStart = true;
    } else {
      cell += char;
      atFieldStart = false;
    }
  }

  if (quoted) throw new Error("CSV ends inside a quoted field");
  if (cell || row.length || afterQuote) {
    row.push(cell);
    if (rows.length === 0 || row.some((value) => value !== "")) rows.push(row);
  }

  const headers = rows.shift() ?? [];
  if (!headers.length) throw new Error("CSV is missing a header");
  if (headers.some((header) => !header.trim())) throw new Error("CSV has an empty column name");
  if (new Set(headers).size !== headers.length) throw new Error("CSV has duplicate column names");
  const missingHeaders = requiredHeaders?.filter((header) => !headers.includes(header)) ?? [];
  if (missingHeaders.length > 0)
    throw new Error(`CSV is missing required headers: ${missingHeaders.join(", ")}`);
  const records = rows.map((values, rowIndex) => {
    if (values.length !== headers.length)
      throw new Error(
        `CSV record ${rowIndex + 1} has ${values.length} fields; expected ${headers.length}`,
      );
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])) as T;
  });
  return { headers, records };
}

export function significantColumns(csv: ParsedCsv): string[] {
  return csv.headers.filter((header) =>
    csv.records.some((record) => (record[header] ?? "").trim() !== ""),
  );
}

export function uniqueValues(csv: ParsedCsv, header: string): string[] {
  return [...new Set(csv.records.map((record) => record[header] ?? "").filter(Boolean))].sort(
    (a, b) => a.localeCompare(b, undefined, { numeric: true }),
  );
}

export function csvFilterColumns(csv: ParsedCsv): string[] {
  return FILTER_PRIORITY.filter((header) => csv.headers.includes(header))
    .filter((header) => {
      const count = uniqueValues(csv, header).length;
      return count > 1 && count <= 20;
    })
    .slice(0, 3);
}

export function humanizeHeader(header: string): string {
  return header.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
