// Which dates visitors tap in the booking box, closed days included: anonymous
// counts (migration 0040) that show the owner which days to open. The site
// writes them, CRM Tour → Date richieste reads them.

import { today, Invalid } from "./common.js";
import { VISITS } from "./tour-sources.js";
import { MONTHS_AHEAD, TIME, addDays, availability, getTour, isDate } from "./tours.js";

// POST /api/tours/interest { tour, date, time?, guests, visit }
export async function recordInterest(env, body) {
  const tour = await getTour(env, body.tour);
  if (!tour || !tour.active) throw new Invalid("tour_closed");
  const { date } = body;
  const time = body.time ?? "";
  const guests = Number(body.guests);
  if (!isDate(date) || date < today() || date > addDays(today(), MONTHS_AHEAD * 31)) throw new Invalid("slot_closed");
  if (time !== "" && !TIME.test(time)) throw new Invalid("slot_closed");
  if (!Number.isInteger(guests) || guests < 1 || guests > tour.max_guests) throw new Invalid("guests");
  // "googleads|/experience/x/" from the site: only the known key is kept.
  const [key] = String(body.visit ?? "").split("|");
  const visit = VISITS[key] ? key : "direct";
  const seats = tour.unit === "group" ? 1 : guests;
  const slots = (await availability(env, tour, date.slice(0, 7)))[date] ?? [];
  const open = slots.some((s) => s.left >= seats && (time === "" || s.time === time));
  await env.CRM_DB.prepare(`INSERT INTO tour_date_interest (slug, date, time, guests, visit, open) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET n = n + 1`).bind(tour.slug, date, time, guests, visit, open ? 1 : 0).run();
  return { ok: true };
}

// GET /api/crm/tours/interest: one row per experience and day still to come.
export async function listInterest(env) {
  const { results } = await env.CRM_DB.prepare(`SELECT i.*, t.title FROM tour_date_interest i JOIN tours t ON t.slug = i.slug
    WHERE i.date >= ? ORDER BY i.date, i.time`).bind(today()).all();
  const days = new Map();
  for (const r of results) {
    const id = `${r.slug} ${r.date}`;
    if (!days.has(id)) days.set(id, { slug: r.slug, title: r.title, date: r.date, n: 0, closed: 0, guests: {}, times: {}, visits: {} });
    const day = days.get(id);
    // A tap on a start time follows a tap on its day: never counted twice.
    if (r.time) { day.times[r.time] = (day.times[r.time] ?? 0) + r.n; continue; }
    day.n += r.n;
    if (!r.open) day.closed += r.n;
    day.guests[r.guests] = (day.guests[r.guests] ?? 0) + r.n;
    day.visits[r.visit] = (day.visits[r.visit] ?? 0) + r.n;
  }
  return [...days.values()].filter((d) => d.n);
}
