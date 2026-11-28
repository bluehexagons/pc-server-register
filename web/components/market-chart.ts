import { escapeHtml } from "../lib/html.js";
import { httpUrl } from "../lib/links.js";
import { parseCsv } from "../lib/csv.js";
import { localDataNoticeMarkup } from "../lib/local-data-notice.js";
import type { CsvRecord } from "../lib/csv.js";

type PriceObservation = CsvRecord & {
  observation_date: string;
  delivered_price_usd: string;
  category: string;
  item: string;
  market_status: string;
  marketplace: string;
  source_url: string;
};
type PricePoint = PriceObservation & {
  date: Date;
  price: number;
};
type FetchText = (path: string) => Promise<string>;

function monthStart(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

function monthIndex(timestamp: number): number {
  const date = new Date(timestamp);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

function priceScale(maxPrice: number): { maximum: number; ticks: number[] } {
  const targetMaximum = Math.max(maxPrice * 1.08, 1);
  const roughStep = targetMaximum / 7;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const fraction = roughStep / magnitude;
  const step = (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * magnitude;
  const maximum = Math.ceil(targetMaximum / step) * step;
  const tickCount = Math.round(maximum / step);
  const ticks = Array.from({ length: tickCount + 1 }, (_, index) => index * step);
  return { maximum, ticks };
}

export async function renderMarketChart(
  host: HTMLElement | null,
  fetchText: FetchText,
): Promise<void> {
  if (!host) return;
  try {
    const csv = parseCsv<PriceObservation>(await fetchText("local/market-observations.csv"), [
      "observation_date",
      "delivered_price_usd",
      "category",
      "item",
      "market_status",
      "marketplace",
      "source_url",
    ]);
    if (csv.records.length === 0) {
      host.innerHTML = localDataNoticeMarkup();
      return;
    }
    const points = csv.records
      .map((record) => {
        const price = record.delivered_price_usd ?? "";
        return {
          ...record,
          date: new Date(`${record.observation_date}T00:00:00Z`),
          price: price.trim() ? Number(price) : Number.NaN,
        };
      })
      .filter(
        (point): point is PricePoint =>
          Number.isFinite(point.price) &&
          point.price >= 0 &&
          !Number.isNaN(point.date.getTime()) &&
          point.date.toISOString().slice(0, 10) === point.observation_date,
      );
    if (!points.length) {
      host.innerHTML =
        '<p class="empty-value">No valid dated price observations are available.</p>';
      return;
    }

    const width = 860;
    const height = 410;
    const margin = { top: 28, right: 26, bottom: 54, left: 66 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const observedRange = points.reduce(
      (range, point) => {
        const month = monthStart(point.date);
        return {
          firstMonth: Math.min(range.firstMonth, month),
          lastMonth: Math.max(range.lastMonth, month),
          maxPrice: Math.max(range.maxPrice, point.price),
        };
      },
      { firstMonth: Infinity, lastMonth: -Infinity, maxPrice: 0 },
    );
    const { firstMonth: firstObservedMonth, lastMonth: lastObservedMonth } = observedRange;
    const observedMonthCount = monthIndex(lastObservedMonth) - monthIndex(firstObservedMonth) + 1;
    const monthStride = Math.max(1, Math.ceil(observedMonthCount / 5));
    const start = firstObservedMonth;
    const endDate = new Date(lastObservedMonth);
    const end = Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth() + 1, 1);
    const priceAxis = priceScale(observedRange.maxPrice);
    const maxPrice = priceAxis.maximum;
    const x = (date: Date): number =>
      margin.left + ((date.getTime() - start) / (end - start)) * plotWidth;
    const y = (price: number): number => margin.top + plotHeight - (price / maxPrice) * plotHeight;
    const categories = [...new Set(points.map((point) => point.category))];
    const colors: Record<string, string> = {
      desktop: "#8abaff",
      laptop: "#62d6c2",
      storage: "#f2c16d",
    };
    const yTicks = priceAxis.ticks;
    const xTickDates: number[] = [];
    for (let offset = 0; offset <= observedMonthCount; offset += monthStride) {
      const tickDate = new Date(start);
      xTickDates.push(Date.UTC(tickDate.getUTCFullYear(), tickDate.getUTCMonth() + offset, 1));
    }
    if (xTickDates.at(-1) !== end) xTickDates.push(end);
    const monthLabel = new Intl.DateTimeFormat("en-US", {
      month: "short",
      year: "2-digit",
      timeZone: "UTC",
    });
    const grid =
      yTicks
        .map(
          (tick) =>
            `<g><line x1="${margin.left}" y1="${y(tick)}" x2="${width - margin.right}" y2="${y(tick)}" class="chart-grid"/><text x="${margin.left - 12}" y="${y(tick) + 4}" text-anchor="end" class="chart-label">$${tick.toLocaleString("en-US")}</text></g>`,
        )
        .join("") +
      xTickDates
        .map(
          (tick) =>
            `<g><line x1="${x(new Date(tick))}" y1="${margin.top}" x2="${x(new Date(tick))}" y2="${height - margin.bottom}" class="chart-grid chart-grid-vertical"/><text x="${x(new Date(tick))}" y="${height - margin.bottom + 24}" text-anchor="middle" class="chart-label">${monthLabel.format(tick)}</text></g>`,
        )
        .join("");
    const marks = points
      .map((point) => {
        const cx = x(point.date);
        const cy = y(point.price);
        const color = colors[point.category] ?? "#a9b8cc";
        const title = escapeHtml(
          `${point.observation_date} · ${point.item} · ${point.market_status.replaceAll("_", " ")} · $${point.delivered_price_usd} delivered before tax`,
        );
        if (point.market_status === "sold")
          return `<rect x="${cx - 6}" y="${cy - 6}" width="12" height="12" rx="2" fill="${color}" class="chart-mark"><title>${title}</title></rect>`;
        if (point.market_status === "inactive_asking")
          return `<path d="M ${cx} ${cy - 7} L ${cx + 7} ${cy + 6} L ${cx - 7} ${cy + 6} Z" fill="${color}" class="chart-mark"><title>${title}</title></path>`;
        return `<circle cx="${cx}" cy="${cy}" r="6" fill="${color}" class="chart-mark"><title>${title}</title></circle>`;
      })
      .join("");
    const categoryLegend = categories
      .map(
        (category) =>
          `<span><i class="legend-dot legend-${escapeHtml(category)}"></i>${escapeHtml(category)}</span>`,
      )
      .join("");
    const tableRows = points
      .map((point) => {
        const url = httpUrl(point.source_url);
        return `<tr><td>${escapeHtml(point.observation_date)}</td><td>${escapeHtml(point.marketplace)}</td><td>${escapeHtml(point.item)}</td><td>${escapeHtml(point.market_status.replaceAll("_", " "))}</td><td>$${escapeHtml(point.delivered_price_usd)}</td><td>${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Source</a>` : "Source URL unavailable"}</td></tr>`;
      })
      .join("");
    host.innerHTML = `<div class="chart-heading"><div><span class="eyebrow">Price evidence</span><h2>Delivered price observations</h2><p>Asking prices and completed sales are separate markers. There is no connecting line because condition, included parts, and buyer protection differ.</p></div></div>
      <div class="chart-wrap"><svg class="price-scatter" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="price-chart-title price-chart-desc"><title id="price-chart-title">Used hardware delivered price observations</title><desc id="price-chart-desc">Scatter plot of observed asking prices, inactive asking prices, and completed sales. The vertical axis is delivered price before tax, in U.S. dollars. Marker colors distinguish desktop, laptop, and storage categories.</desc>${grid}<line x1="${margin.left}" y1="${margin.top}" x2="${margin.left}" y2="${height - margin.bottom}" class="chart-axis"/><line x1="${margin.left}" y1="${height - margin.bottom}" x2="${width - margin.right}" y2="${height - margin.bottom}" class="chart-axis"/>${marks}<text x="${width / 2}" y="${height - 8}" text-anchor="middle" class="chart-label">Observation or sale date</text></svg></div>
      <div class="chart-legend">${categoryLegend}<span><i class="legend-shape legend-circle"></i>Active asking</span><span><i class="legend-shape legend-square"></i>Completed sale</span><span><i class="legend-shape legend-triangle"></i>Inactive asking</span></div>
      <details class="chart-data"><summary>Accessible observation table and sources</summary><div class="table-wrap" role="region" aria-label="Market observations and sources" tabindex="0"><table><thead><tr><th scope="col">Date</th><th scope="col">Marketplace</th><th scope="col">Configuration</th><th scope="col">Evidence type</th><th scope="col">Delivered before tax</th><th scope="col">Source</th></tr></thead><tbody>${tableRows}</tbody></table></div></details>`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    host.innerHTML = `<p class="error-message">Could not load the price observations. Check <code>local/market-observations.csv</code>, then select Reload source. Details: ${escapeHtml(message)}</p>`;
  }
}
