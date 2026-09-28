import { db } from "../../db/client.js";
import { ga4LandingDaily } from "../../db/schema.js";
import { normalizeHost, normalizePath } from "../../lib/url.js";
import { runAnalyticsReport } from "../google/client.js";
import { groupBy, replaceWindow } from "./write.js";

const PAGE_SIZE = 100_000;

const DIMENSIONS = ["date", "hostName", "landingPage", "sessionDefaultChannelGroup", "sessionSource", "sessionMedium"];
const METRICS = ["sessions", "engagedSessions", "totalUsers", "newUsers", "keyEvents"];

export const analyticsPlan = {
  backfillDays: 486, // matches Search Console so the two line up
  lagDays: 1,
  refetchDays: 3, // GA4 keeps processing the last ~2 days
  windowDays: 30,
  syncWindow,
};

async function fetchAll(token, propertyId, from, to) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const data = await runAnalyticsReport(token, propertyId, {
      dateRanges: [{ startDate: from, endDate: to }],
      dimensions: DIMENSIONS.map((name) => ({ name })),
      metrics: METRICS.map((name) => ({ name })),
      limit: PAGE_SIZE,
      offset,
    });
    rows.push(...(data.rows ?? []));
    if (rows.length >= (data.rowCount ?? 0) || !data.rows?.length) return rows;
  }
}

const isoFromGa = (value) => `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;

async function syncWindow({ token, source, from, to }) {
  const raw = await fetchAll(token, source.externalId, from, to);

  const shaped = raw.map((row) => {
    const [date, host, landingPage, channelGroup, trafficSource, medium] = row.dimensionValues.map((d) => d.value);
    const [sessions, engagedSessions, totalUsers, newUsers, keyEvents] = row.metricValues.map((m) => Number(m.value));
    return {
      date: isoFromGa(date),
      host: normalizeHost(host) || "(not set)",
      path: normalizePath(landingPage),
      channelGroup,
      trafficSource,
      medium,
      sessions,
      engagedSessions,
      totalUsers,
      newUsers,
      keyEvents,
    };
  });

  // Users are summed when two raw rows normalize to the same page, so they
  // can slightly overcount there; sessions and key events stay exact.
  const rows = groupBy(
    shaped,
    (r) => [r.date, r.host, r.path, r.channelGroup, r.trafficSource, r.medium].join("\u0000"),
    (r) => ({
      organizationId: source.organizationId,
      sourceId: source.id,
      date: r.date,
      host: r.host,
      path: r.path,
      channelGroup: r.channelGroup,
      trafficSource: r.trafficSource,
      medium: r.medium,
      sessions: 0,
      engagedSessions: 0,
      totalUsers: 0,
      newUsers: 0,
      keyEvents: 0,
    }),
    (acc, r) => {
      for (const metric of ["sessions", "engagedSessions", "totalUsers", "newUsers", "keyEvents"]) acc[metric] += r[metric];
    },
  );

  return db.transaction((tx) => replaceWindow(tx, ga4LandingDaily, { sourceId: source.id, from, to, rows }));
}
