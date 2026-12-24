// Guest reviews collected on the site. The review email (server/tour-emails.js,
// kind "review") links /review/?b=<code>&k=<ticket_token>; the guest gives
// stars, a few words, the name to show and whether we may publish it.
// Nothing appears on the site until the owner presses Pubblica in
// CRM Tour → Recensioni, and only reviews the guest agreed to publish can be.
// The owner publishes or hides; the text is never edited, and a low rating
// the guest agreed to share is published like any other.

import { Invalid, json, same, today } from "./common.js";
import { mail } from "./access.js";
import { bookingBy } from "./tours.js";
import { SITE } from "./tour-emails.js";

export { reviewUrl } from "./tour-emails.js";

const CODE = /^[A-Z0-9-]{4,40}$/;
const KEY = /^[0-9a-f]{32}$/;

// The booking a review link belongs to, or nothing.
async function bookingFor(env, code, key) {
  if (!CODE.test(code ?? "") || !KEY.test(key ?? "")) return null;
  const b = await bookingBy(env, "code", code);
  if (!b || !b.ticket_token || b.status !== "confirmed" || !(await same(key, b.ticket_token))) return null;
  return b;
}

// "Anna Lee Smith" → "Anna S.", what the site shows when the guest leaves the name field as it is.
const shortName = (full) => {
  const [first, ...rest] = String(full ?? "").trim().split(/\s+/);
  const last = rest.pop();
  return last ? `${first} ${last[0].toUpperCase()}.` : first || "Guest";
};

const clean = (v, n) => String(v ?? "").replace(/\s+\n/g, "\n").trim().slice(0, n);

// GET: what the review page needs to greet the guest. POST: the review.
export async function guestReview(request, env) {
  const url = new URL(request.url);
  const body = request.method === "POST" ? await request.json() : {};
  const b = await bookingFor(env, body.b ?? url.searchParams.get("b"), body.k ?? url.searchParams.get("k"));
  if (!b) return json({ error: "not_found" }, 404);
  const existing = await env.CRM_DB.prepare("SELECT rating, body, name, country, publish, status FROM tour_reviews WHERE booking_id = ?").bind(b.id).first();
  if (request.method === "GET") {
    return json({ title: b.title, date: b.date, name: shortName(b.name), done: b.date <= today(), review: existing ?? null });
  }
  if (b.date > today()) throw new Invalid("too_early");
  // Once published, a review stays as the guest wrote it.
  if (existing && existing.status !== "new") throw new Invalid("already_published");
  const rating = Number(body.rating);
  const text = clean(body.body, 2000);
  const name = clean(body.name, 60) || shortName(b.name);
  const country = clean(body.country, 60) || null;
  const publish = body.publish ? 1 : 0;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Invalid("rating");
  if (text.length < 10) throw new Invalid("too_short");
  await env.CRM_DB.prepare(
    `INSERT INTO tour_reviews (booking_id, slug, name, country, rating, body, publish) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (booking_id) DO UPDATE SET name = excluded.name, country = excluded.country, rating = excluded.rating, body = excluded.body, publish = excluded.publish, created_at = datetime('now')`,
  ).bind(b.id, b.slug, name, country, rating, text, publish).run();
  await mail(env, {
    to: env.CRM_NOTIFY ?? "romesomuch@gmail.com",
    subject: `Nuova recensione ${"★".repeat(rating)}: ${b.title}`,
    text: [
      `${b.name} (${b.code}, ${b.date}) ha lasciato una recensione su ${b.title}.`,
      "",
      `${"★".repeat(rating)}${"☆".repeat(5 - rating)}`,
      text,
      "",
      `Nome da mostrare: ${name}${country ? `, ${country}` : ""}`,
      publish ? "Il cliente acconsente a pubblicarla sul sito." : "Il cliente NON vuole che sia pubblicata.",
      "",
      `Pubblica o nascondi: ${SITE}/crm/tour/#/recensioni`,
    ].join("\n"),
  }).catch((e) => console.log("review notify", e?.message));
  return json({ ok: true });
}

// What an experience page shows: published reviews, newest first.
export async function publicReviews(env, slug) {
  const { results } = await env.CRM_DB.prepare(
    `SELECT r.name, r.country, r.rating, r.body, b.date FROM tour_reviews r JOIN tour_bookings b ON b.id = r.booking_id
     WHERE r.slug = ? AND r.status = 'published' AND r.publish = 1 ORDER BY b.date DESC, r.id DESC LIMIT 30`,
  ).bind(slug).all();
  const count = results.length;
  const average = count ? Math.round((results.reduce((s, r) => s + r.rating, 0) / count) * 10) / 10 : null;
  return Response.json(
    { count, average, reviews: results.map((r) => ({ ...r, month: r.date.slice(0, 7), date: undefined })) },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}

// CRM Tour → Recensioni: every review, and Pubblica / Nascondi.
export async function crmReviews(request, env, id) {
  if (!id && request.method === "GET") {
    const { results } = await env.CRM_DB.prepare(
      `SELECT r.*, b.code, b.date, b.name AS guest, b.email, t.title FROM tour_reviews r
       JOIN tour_bookings b ON b.id = r.booking_id LEFT JOIN tours t ON t.slug = r.slug ORDER BY r.created_at DESC`,
    ).all();
    return json(results);
  }
  if (id && request.method === "PATCH") {
    const { status } = await request.json();
    if (!["published", "hidden", "new"].includes(status)) throw new Invalid("Stato non valido.");
    const r = await env.CRM_DB.prepare("SELECT publish FROM tour_reviews WHERE id = ?").bind(Number(id)).first();
    if (!r) return json({ error: "Non trovato." }, 404);
    if (status === "published" && !r.publish) throw new Invalid("Il cliente non ha dato il permesso di pubblicarla.");
    await env.CRM_DB.prepare(`UPDATE tour_reviews SET status = ?, published_at = ${status === "published" ? "datetime('now')" : "NULL"} WHERE id = ?`)
      .bind(status, Number(id)).run();
    return json({ ok: true });
  }
  return json({ error: "Non trovato." }, 404);
}
