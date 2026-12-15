import type { APIRoute } from "astro";
import { entityById, loadEvents } from "../lib/data.ts";
import { siteBase } from "../lib/site.ts";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function isoWeekKey(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  const thursday = new Date(d.getTime() - (day - 3) * 86_400_000);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export const GET: APIRoute = ({ site }) => {
  const base = (site?.origin ?? "") + siteBase;
  const events = loadEvents();
  const byWeek = new Map<string, typeof events>();
  for (const e of events) {
    const wk = isoWeekKey(e.date);
    const list = byWeek.get(wk) ?? [];
    list.push(e);
    byWeek.set(wk, list);
  }

  const weeks = Array.from(byWeek.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 16);

  const items = weeks.map(([week, evs]) => {
    const newestDate = evs[0]?.date ?? "2026-01-01";
    const pubDate = new Date(`${newestDate}T12:00:00Z`).toUTCString();
    const lines = evs.slice(0, 15).map((e) => {
      const name = entityById(e.entity)?.name ?? e.entity;
      return `• [${e.date}] ${e.type.replaceAll("_", " ")} — ${name}: ${e.summary}`;
    });
    const url = `${base}/changes#${week}`;
    return `    <item>
      <title>${esc(`ai-tracker Weekly Digest — ${week} (${evs.length} events)`)}</title>
      <link>${esc(url)}</link>
      <guid isPermaLink="false">${esc(`ai-tracker:weekly:${week}`)}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${esc(lines.join("\n"))}</description>
    </item>`;
  }).join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>ai-tracker — weekly changes digest</title>
    <link>${esc(base)}/changes</link>
    <description>Weekly grouped digest of AI model releases, pricing changes, benchmark shifts, and ecosystem updates.</description>
    <language>en</language>
    <atom:link href="${esc(base)}/changes.rss" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;
  return new Response(xml, {
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
};
