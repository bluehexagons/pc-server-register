import { escapeHtml } from "../lib/html.js";
import { httpUrl } from "../lib/links.js";
import {
  customDropdownMarkup,
  customDropdownValue,
  installCustomDropdowns,
  setCustomDropdownValue,
} from "../lib/custom-dropdown.js";
import { csvFilterColumns, humanizeHeader, significantColumns, uniqueValues } from "../lib/csv.js";
import type { CsvRecord, ParsedCsv } from "../lib/csv.js";
import { matchesRecordKey } from "../lib/record-links.js";
import type { RecordKey } from "../lib/record-links.js";

const cellCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

type CsvViewState = {
  search: string;
  filters: Record<string, string>;
  sort: { column: string | null; direction: number };
};

type IndexedRecord = {
  record: CsvRecord;
  index: number;
  searchValues?: string[];
  element?: HTMLTableRowElement;
};

export function valueMarkup(value: string, header: string): string {
  if (!value) return '<span class="subtle">—</span>';
  const url = httpUrl(value);
  if (url)
    return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Open link</a>`;
  if (["status", "recommendation", "condition", "tax_planning_class"].includes(header)) {
    const tone =
      value
        .toLowerCase()
        .replaceAll("_", "-")
        .split("-")
        .find((part) =>
          [
            "buy",
            "current",
            "completed",
            "watch",
            "research",
            "conditional",
            "review",
            "reject",
            "out",
            "blocked",
          ].includes(part),
        ) ?? "";
    return `<span class="pill${tone ? ` pill-${tone}` : ""}">${escapeHtml(value.replaceAll("_", " "))}</span>`;
  }
  return escapeHtml(value);
}

export function csvSummaryCards(csv: ParsedCsv): string {
  const activeColumns = significantColumns(csv);
  const priceHeader = csv.headers.find(
    (header) =>
      header === "observed_price_usd" || header === "original_cost" || header.endsWith("_usd"),
  );
  const numericPrices = priceHeader
    ? csv.records
        .map((record) => record[priceHeader]?.trim() || "")
        .filter((value) => value !== "" && Number.isFinite(Number(value)))
    : [];
  const statusHeader = csv.headers.find(
    (header) => header === "status" || header === "recommendation",
  );
  const statuses = statusHeader ? uniqueValues(csv, statusHeader).length : 0;
  return `
    <section class="csv-summary" aria-label="Dataset summary">
      <article class="metric-card"><span>Records</span><strong>${csv.records.length}</strong><small>Rows in the source file</small></article>
      <article class="metric-card"><span>Active fields</span><strong>${activeColumns.length}</strong><small>${csv.headers.length} columns defined</small></article>
      <article class="metric-card"><span>${priceHeader ? "Priced records" : "Populated cells"}</span><strong>${priceHeader ? numericPrices.length : csv.records.reduce((count, row) => count + Object.values(row).filter(Boolean).length, 0)}</strong><small>${priceHeader ? humanizeHeader(priceHeader) : "Across active records"}</small></article>
      <article class="metric-card"><span>${statusHeader ? "Distinct states" : "Source format"}</span><strong>${statusHeader ? statuses : "CSV"}</strong><small>${statusHeader ? humanizeHeader(statusHeader) : "Direct browser parse"}</small></article>
    </section>`;
}

type CsvViewOptions = {
  host: HTMLElement;
  csv: ParsedCsv;
  headerHtml: string;
  onOpenRecord: (record: CsvRecord, opener: HTMLTableRowElement) => void;
  recordKey?: RecordKey | null;
  onClearRecordSelection?: () => void;
};

/** Mount a searchable, sortable CSV table into the supplied host. */
export function createCsvView({
  host,
  csv,
  headerHtml,
  onOpenRecord,
  recordKey,
  onClearRecordSelection,
}: CsvViewOptions): void {
  let selection = recordKey;
  const viewState: CsvViewState = {
    search: "",
    filters: {},
    sort: { column: null, direction: 1 },
  };
  const filterColumns = csvFilterColumns(csv);
  const populatedColumns = significantColumns(csv);
  const columns = populatedColumns.length ? populatedColumns : csv.headers;
  const indexedRecords: IndexedRecord[] = csv.records.map((record, index) => ({ record, index }));

  function cellMarkup(record: CsvRecord): string {
    return columns
      .map((header) => {
        const value = record[header] ?? "";
        const className = value.length > 55 ? ' class="cell-long"' : "";
        return `<td${className}>${valueMarkup(value, header)}</td>`;
      })
      .join("");
  }

  function createRow({ record, index }: IndexedRecord): HTMLTableRowElement {
    const element = document.createElement("tr");
    element.dataset.row = String(index);
    element.setAttribute("aria-describedby", "csv-row-action-hint");
    element.tabIndex = -1;
    element.innerHTML = cellMarkup(record);
    return element;
  }

  host.innerHTML = `
    <div class="csv-view">
      ${headerHtml}
      ${csvSummaryCards(csv)}
      <div class="csv-record-selection" ${selection ? "" : "hidden"}>
        <span>Selected record: <strong>${escapeHtml(Object.values(selection ?? {}).join(" / "))}</strong></span>
        <button class="text-button" type="button" data-clear-record>Show all records</button>
      </div>
      <section class="csv-toolbar" aria-label="Table filters">
        <label class="control control-grow">
          <span>Search records</span>
          <input id="csv-search" type="search" placeholder="Search every populated field…" autocomplete="off">
        </label>
        ${filterColumns
          .map((header, index) => {
            const id = `csv-filter-${index}`;
            const labelId = `${id}-label`;
            const options = [
              { value: "", label: "All" },
              ...uniqueValues(csv, header).map((value) => ({
                value,
                label: value.replaceAll("_", " "),
              })),
            ];
            return `<div class="control"><span id="${labelId}">${escapeHtml(humanizeHeader(header))}</span><div class="csv-filter-field" data-filter="${escapeHtml(header)}">${customDropdownMarkup({ id, labelId, value: "", options })}</div></div>`;
          })
          .join("")}
      </section>
      <p class="result-count" role="status" aria-live="polite" aria-atomic="true"></p>
      <div class="data-table-shell" role="region" tabindex="0" aria-label="Scrollable data table">
        <span class="visually-hidden" id="csv-row-action-hint">Activate a row to inspect its full record. Use the Up and Down arrow keys to move between records.</span>
        <table class="data-table"><caption class="visually-hidden">Filtered source records</caption><thead><tr>${columns
          .map(
            (header) =>
              `<th scope="col"><button type="button" data-sort="${escapeHtml(header)}"><span>${escapeHtml(humanizeHeader(header))}</span><span class="csv-sort-indicator" aria-hidden="true"></span></button></th>`,
          )
          .join("")}</tr></thead><tbody></tbody></table>
      </div>
    </div>`;

  const view = host.querySelector<HTMLElement>(".csv-view");
  const tableBody = view?.querySelector("tbody");
  const resultCount = view?.querySelector(".result-count");
  if (!view || !tableBody || !resultCount) return;
  let renderedRows: IndexedRecord[] = [];
  let tabStop: HTMLTableRowElement | null = null;
  let sortedButton: HTMLButtonElement | null = null;

  const renderTable = (animateRows = false) => {
    const search = viewState.search.trim().toLowerCase();
    const filters = Object.entries(viewState.filters).filter(([, selected]) => selected);
    const rows = indexedRecords.filter(
      (row) =>
        (!selection || matchesRecordKey(row.record, selection)) &&
        filters.every(([header, selected]) => row.record[header] === selected) &&
        (!search ||
          (row.searchValues ??= Object.values(row.record).map((value) => value.toLowerCase())).some(
            (value) => value.includes(search),
          )),
    );

    const { column, direction } = viewState.sort;
    if (column) {
      rows.sort(({ record: left }, { record: right }) => {
        const a = left[column] ?? "";
        const b = right[column] ?? "";
        const aNumber = Number(a);
        const bNumber = Number(b);
        const comparison =
          a !== "" && b !== "" && Number.isFinite(aNumber) && Number.isFinite(bNumber)
            ? aNumber - bNumber
            : cellCollator.compare(a, b);
        return comparison * direction;
      });
    }

    const count = `Showing ${rows.length} of ${csv.records.length} records · ${columns.length} ${populatedColumns.length ? "populated" : "defined"} columns`;
    if (resultCount.textContent !== count) resultCount.textContent = count;
    if (
      rows.length &&
      rows.length === renderedRows.length &&
      rows.every((row, index) => row === renderedRows[index])
    )
      return;
    renderedRows = rows;

    if (!rows.length) {
      const currentSelection = selection;
      const message = !csv.records.length
        ? "This file contains column headers only. No records are included in this dataset."
        : currentSelection &&
            !indexedRecords.some(({ record }) => matchesRecordKey(record, currentSelection))
          ? "The linked record is no longer in this register. Select Show all records to inspect the current data."
          : filterColumns.length
            ? "No records match. Clear the search or set filters to All."
            : "No records match. Clear the search to see records again.";
      setTableRowTabStop(null);
      tableBody.innerHTML = `<tr><td class="empty-row" colspan="${columns.length}">${message}</td></tr>`;
      return;
    }
    const rowClass = (index: number) =>
      animateRows && index < 8 ? `row-enter row-enter-delay-${index + 1}` : "";
    if (rows.every((row) => !row.element)) {
      // Parse the first batch together, then retain its nodes for later searches and sorts.
      tableBody.innerHTML = rows
        .map(
          ({ record, index }, visibleIndex) =>
            `<tr data-row="${index}" aria-describedby="csv-row-action-hint" tabindex="-1" class="${rowClass(visibleIndex)}">${cellMarkup(record)}</tr>`,
        )
        .join("");
      Array.from(tableBody.rows).forEach((element, index) => {
        const row = rows[index];
        if (row) row.element = element;
      });
    } else {
      const fragment = document.createDocumentFragment();
      rows.forEach((row, index) => {
        const element = (row.element ??= createRow(row));
        element.className = rowClass(index);
        fragment.append(element);
      });
      tableBody.replaceChildren(fragment);
    }
    setTableRowTabStop(rows[0]?.element ?? null);
  };

  installCustomDropdowns(host);

  view.addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.id !== "csv-search") return;
    viewState.search = event.target.value;
    renderTable();
  });

  view.addEventListener("change", (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches(".custom-dropdown")) return;
    const filter = event.target.closest<HTMLElement>(".csv-filter-field")?.dataset.filter;
    if (!filter) return;
    viewState.filters[filter] = customDropdownValue(view, event.target.id) ?? "";
    renderTable(true);
  });

  view.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || event.target.closest("a")) return;
    if (event.target.closest("[data-clear-record]")) {
      selection = null;
      viewState.search = "";
      viewState.filters = {};
      const searchInput = view.querySelector<HTMLInputElement>("#csv-search");
      if (searchInput) searchInput.value = "";
      view
        .querySelectorAll<HTMLElement>(".custom-dropdown")
        .forEach((dropdown) => setCustomDropdownValue(view, dropdown.id, ""));
      const banner = view.querySelector<HTMLElement>(".csv-record-selection");
      if (banner) banner.hidden = true;
      onClearRecordSelection?.();
      renderTable(true);
      searchInput?.focus();
      return;
    }
    const sortButton = event.target.closest("[data-sort]");
    if (sortButton instanceof HTMLButtonElement) {
      const { sort } = viewState;
      const column = sortButton.dataset.sort;
      if (!column) return;
      if (sort.column === column) sort.direction *= -1;
      else viewState.sort = { column, direction: 1 };
      if (sortedButton && sortedButton !== sortButton) {
        const previousIndicator = sortedButton.querySelector(".csv-sort-indicator");
        if (previousIndicator) previousIndicator.textContent = "";
        sortedButton.parentElement?.removeAttribute("aria-sort");
      }
      const ascending = viewState.sort.direction === 1;
      const indicator = sortButton.querySelector(".csv-sort-indicator");
      if (indicator) indicator.textContent = ascending ? " ↑" : " ↓";
      sortButton.parentElement?.setAttribute("aria-sort", ascending ? "ascending" : "descending");
      sortedButton = sortButton;
      renderTable(true);
      sortButton.focus();
      return;
    }
    const row = event.target.closest("tr[data-row]");
    if (row instanceof HTMLTableRowElement) {
      const record = csv.records[Number(row.dataset.row)];
      if (record) {
        setTableRowTabStop(row);
        row.focus({ preventScroll: true });
        onOpenRecord(record, row);
      }
    }
  });

  view.addEventListener("keydown", (event) => {
    if (!(event.target instanceof HTMLTableRowElement) || !event.target.matches("tr[data-row]"))
      return;
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      const rows = [...view.querySelectorAll<HTMLTableRowElement>("tbody tr[data-row]")];
      const currentIndex = rows.indexOf(event.target);
      const nextIndex =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? rows.length - 1
            : Math.max(
                0,
                Math.min(rows.length - 1, currentIndex + (event.key === "ArrowDown" ? 1 : -1)),
              );
      const nextRow = rows[nextIndex];
      if (!nextRow) return;
      event.preventDefault();
      setTableRowTabStop(nextRow);
      nextRow.focus();
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    const record = csv.records[Number(event.target.dataset.row)];
    if (record) onOpenRecord(record, event.target);
  });

  function setTableRowTabStop(activeRow: HTMLTableRowElement | null): void {
    if (tabStop) tabStop.tabIndex = -1;
    if (activeRow) activeRow.tabIndex = 0;
    tabStop = activeRow;
  }

  renderTable(true);
}
