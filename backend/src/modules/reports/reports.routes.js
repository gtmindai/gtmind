import { sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db/client.js";
import { daysAgo } from "../../lib/dates.js";

export const reportsRouter = Router();

const pagesQuery = z.object({
  days: z.coerce.number().int().min(1).max(486).default(28),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});

// Search and traffic side by side for each page, joined on (host, path).
reportsRouter.get("/pages", async (req, res) => {
  const { days, limit } = pagesQuery.parse(req.query);
  const since = daysAgo(days);

  const { rows } = await db.execute(sql`
    with search as (
      select host, path,
             sum(clicks)::int as clicks,
             sum(impressions)::int as impressions,
             round((sum(position * impressions) / nullif(sum(impressions), 0))::numeric, 1)::float as avg_position
      from gsc_page_daily
      where organization_id = ${req.orgId} and date >= ${since}
      group by host, path
    ),
    traffic as (
      select host, path,
             sum(sessions)::int as sessions,
             sum(sessions) filter (where channel_group = 'Organic Search')::int as organic_sessions,
             sum(engaged_sessions)::int as engaged_sessions,
             round(sum(key_events)::numeric, 1)::float as key_events
      from ga4_landing_daily
      where organization_id = ${req.orgId} and date >= ${since}
      group by host, path
    )
    select coalesce(s.host, t.host) as host,
           coalesce(s.path, t.path) as path,
           coalesce(s.clicks, 0) as clicks,
           coalesce(s.impressions, 0) as impressions,
           case when s.impressions > 0 then round((s.clicks::numeric / s.impressions) * 100, 2)::float else 0 end as ctr_pct,
           s.avg_position,
           coalesce(t.sessions, 0) as sessions,
           coalesce(t.organic_sessions, 0) as organic_sessions,
           coalesce(t.engaged_sessions, 0) as engaged_sessions,
           coalesce(t.key_events, 0) as key_events
    from search s
    full outer join traffic t on t.host = s.host and t.path = s.path
    order by coalesce(s.clicks, 0) desc, coalesce(t.sessions, 0) desc
    limit ${limit}
  `);

  res.json({ since, days, rows });
});
