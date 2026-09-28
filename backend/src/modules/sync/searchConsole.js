import { db } from "../../db/client.js";
import { gscPageDaily, gscQueryDaily } from "../../db/schema.js";
import { splitPageUrl } from "../../lib/url.js";
import { querySearchAnalytics } from "../google/client.js";
import { groupBy, replaceWindow } from "./write.js";

const PAGE_SIZE = 25_000;
const MAX_QUERY = 512;

export const searchConsolePlan = {
  backfillDays: 486, // Search Console keeps 16 months
  lagDays: 2, // final data trails by ~2 days
  refetchDays: 4, // recent days are still being revised
  windowDays: 7,
  syncWindow,
};

async function fetchAll(token, siteUrl, body) {
  const rows = [];
  for (let startRow = 0; ; startRow += PAGE_SIZE) {
    const data = await querySearchAnalytics(token, siteUrl, {
      ...body,
      type: "web",
      dataState: "final",
      rowLimit: PAGE_SIZE,
      startRow,
    });
    const page = data.rows ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

// Position is an impression-weighted average, so merged rows are re-weighted.
const toMetrics = ({ weighted, ...row }) => ({ ...row, position: weighted / row.impressions });

function aggregate(rows, organizationId, sourceId, withQuery) {
  const shaped = rows.map((row) => {
    const [date, page, query] = row.keys;
    const { host, path } = splitPageUrl(page);
    return {
      date,
      host,
      path,
      ...(withQuery && { query: query.trim().slice(0, MAX_QUERY) }),
      clicks: row.clicks,
      impressions: row.impressions,
      position: row.position,
    };
  });

  return groupBy(
    shaped,
    (r) => [r.date, r.host, r.path, r.query ?? ""].join("\u0000"),
    (r) => ({
      organizationId,
      sourceId,
      date: r.date,
      host: r.host,
      path: r.path,
      ...(withQuery && { query: r.query }),
      clicks: 0,
      impressions: 0,
      weighted: 0,
    }),
    (acc, r) => {
      acc.clicks += r.clicks;
      acc.impressions += r.impressions;
      acc.weighted += r.position * r.impressions;
    },
  ).map(toMetrics);
}

async function syncWindow({ token, source, from, to }) {
  const range = { startDate: from, endDate: to };
  const [pageRows, queryRows] = await Promise.all([
    fetchAll(token, source.externalId, { ...range, dimensions: ["date", "page"] }),
    fetchAll(token, source.externalId, { ...range, dimensions: ["date", "page", "query"] }),
  ]);

  const pages = aggregate(pageRows, source.organizationId, source.id, false);
  const queries = aggregate(queryRows, source.organizationId, source.id, true);

  return db.transaction(async (tx) => {
    const window = { sourceId: source.id, from, to };
    const written = await replaceWindow(tx, gscPageDaily, { ...window, rows: pages });
    return written + (await replaceWindow(tx, gscQueryDaily, { ...window, rows: queries }));
  });
}
