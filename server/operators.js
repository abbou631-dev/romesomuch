// Tour operators (migrations/0038_tour_operators.sql): the people who run an
// experience. The owner adds them in CRM Tour → Operatori with their email and
// experiences; they sign in at /operatori/ with an emailed link, no password,
// until `access_until` (6 months by default, renewable). There they see a
// calendar of their experiences with the bookings, choose the weekdays they
// work, close days and change the start times of single days; the site's booking box reads the same tables
// (tour_closures, tour_day_times), so changes are live at once.

import { Invalid, json, redirect, today, setCookie, sign, verify, readCookie, throttled, failed } from "./common.js";
import { mail, randomToken, sha256 } from "./access.js";
import { ownerSignedIn } from "./sessions.js";
import { HOLD, TIME, isDate, getTour, freeTime, closingDays, closeDays, weekday, weekdaysValue, weekdayCleanup } from "./tours.js";

export const OPERATOR_COOKIE = "rsm_op";
// Set by the CRM's "Vedi come operatore": the owner sees one operator's
// calendar exactly as they do, for 2 hours, while signed in to the CRM.
export const OPERATOR_VIEW_COOKIE = "rsm_op_view";
const VIEW_DAYS = 1 / 12;
export const ACCESS_MONTHS = 6;
const INVITE_DAYS = 7;
const LOGIN_MINUTES = 30;
const EMAIL = /^[^@\s]+@[^@\s.]+\.[^@\s]+$/;
const notifyTo = (env) => env.CRM_NOTIFY ?? "romesomuch@gmail.com";

const plusMonths = (date, n) => {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
};
const itDate = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("it-IT", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

// ---- sessions -------------------------------------------------------------------

// The cookie lasts until the end of the access's last day; /me renews it, so
// a renewal in the CRM reaches a browser that is already signed in.
async function operatorCookie(env, op) {
  const days = Math.max(0.01, (Date.parse(`${op.access_until}T23:59:59Z`) - Date.now()) / 864e5);
  return setCookie(OPERATOR_COOKIE, await sign(env, "operator", [op.id, op.session_version], days), days);
}

// The owner previewing an operator comes first (even an expired one, to
// check what they would see); otherwise the operator's own cookie.
export async function operatorSession(request, env) {
  const viewing = await verify(env, "opview", readCookie(request, OPERATOR_VIEW_COOKIE));
  let op = null;
  if (viewing && (await ownerSignedIn(request, env))) {
    op = await env.CRM_DB.prepare("SELECT * FROM tour_operators WHERE id = ?").bind(Number(viewing[0])).first();
    if (op) op.preview = true;
  }
  if (!op) {
    const parts = await verify(env, "operator", readCookie(request, OPERATOR_COOKIE));
    if (!parts) return null;
    op = await env.CRM_DB.prepare("SELECT * FROM tour_operators WHERE id = ?").bind(Number(parts[0])).first();
    if (!op || String(op.session_version) !== parts[1] || op.access_until < today()) return null;
  }
  const { results } = await env.CRM_DB.prepare("SELECT slug FROM tour_operator_tours WHERE operator_id = ?").bind(op.id).all();
  return { ...op, slugs: results.map((r) => r.slug) };
}

async function sendLink(env, origin, op, { minutes, intro }) {
  const token = randomToken();
  await env.CRM_DB.batch([
    env.CRM_DB.prepare("DELETE FROM operator_links WHERE expires_at < ?").bind(Date.now()),
    env.CRM_DB.prepare("INSERT INTO operator_links (token_hash, operator_id, expires_at) VALUES (?, ?, ?)")
      .bind(await sha256(token), op.id, Date.now() + minutes * 60e3),
  ]);
  const valid = minutes >= 1440 ? `${Math.round(minutes / 1440)} giorni` : `${minutes} minuti`;
  return mail(env, {
    to: op.email,
    subject: "RomeSoMuch · accesso al calendario operatori",
    replyTo: notifyTo(env),
    text: `Ciao${op.name ? ` ${op.name}` : ""},\n\n${intro}\n\n${origin}/api/operatori/enter?t=${token}\n\nIl link vale ${valid}. Una volta dentro resti collegato su questo dispositivo fino al ${itDate(op.access_until)}: la prossima volta apri ${origin}/operatori/.\nSe non l'hai chiesto tu, ignora questa email.\n\nRomeSoMuch`,
  });
}

// ---- the operator's own API: /api/operatori/* --------------------------------------

// Same answer whether or not the email has access.
async function loginLink(request, env) {
  if (await throttled(env, request)) return redirect("/operatori/login/?e=troppi");
  await failed(env, request);
  const email = String((await request.formData()).get("email") ?? "").trim().toLowerCase();
  if (EMAIL.test(email)) {
    const op = await env.CRM_DB.prepare("SELECT * FROM tour_operators WHERE email = ? AND access_until >= ?").bind(email, today()).first();
    if (op) await sendLink(env, new URL(request.url).origin, op, { minutes: LOGIN_MINUTES, intro: "ecco il link per entrare nel calendario delle tue esperienze RomeSoMuch." });
  }
  return redirect("/operatori/login/?inviata=1");
}

// Works for its whole validity, not once: mail scanners open links first.
async function enter(env, url) {
  const token = url.searchParams.get("t") ?? "";
  const op = token && await env.CRM_DB.prepare(
    "SELECT o.* FROM operator_links l JOIN tour_operators o ON o.id = l.operator_id WHERE l.token_hash = ? AND l.expires_at > ? AND o.access_until >= ?",
  ).bind(await sha256(token), Date.now(), today()).first();
  if (!op) return redirect("/operatori/login/?e=scaduto");
  await env.CRM_DB.prepare("UPDATE tour_operators SET last_seen = datetime('now') WHERE id = ?").bind(op.id).run();
  return redirect("/operatori/", { "Set-Cookie": await operatorCookie(env, op) });
}

// What the operator sees of a booking: who comes, when, and what to collect
// on the day. Never the deposit or the owner's margin.
const BOOKING = `SELECT b.id, b.code, b.slug, t.title, b.date, b.time, b.guests, b.name, b.email, b.phone, b.whatsapp,
  b.notes, b.participants, b.extras, b.status, b.total_cents, b.paid_cents, b.gift_cents
  FROM tour_bookings b JOIN tours t ON t.slug = b.slug`;
const forOperator = ({ total_cents, paid_cents, gift_cents, extras, ...b }) => ({
  ...b,
  extras: extras ? JSON.parse(extras).map((x) => x.name) : [],
  // A request waiting for the owner has nothing paid yet: no balance to show.
  to_collect: b.status === "confirmed" ? Math.max(0, total_cents - paid_cents - (gift_cents ?? 0)) : null,
});
const DAY_NAMES = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
// Monday first, as people read a week.
const daysText = (w) => [..."1234560"].filter((d) => w.includes(d)).map((d) => DAY_NAMES[d]).join(", ");
const inList = (list) => list.map(() => "?").join(", ") || "NULL";

async function tourOf(env, op, slug) {
  if (!op.slugs.includes(slug)) throw new Invalid("Questa esperienza non è tra le tue.");
  const tour = await getTour(env, slug);
  if (!tour) throw new Invalid("Esperienza non trovata.");
  return tour;
}

// Bookings on a day or time the operator closes. They stay valid (the
// guests have paid; only RomeSoMuch moves or cancels them): closing only
// stops new sales. Listed in the owner's email so nobody is forgotten.
async function stranded(env, slug, days, times) {
  const { results } = await env.CRM_DB.prepare(
    `SELECT date, time, name, guests, code FROM tour_bookings WHERE slug = ? AND date IN (${inList(days)}) AND ${HOLD} ORDER BY date, time`,
  ).bind(slug, ...days).all();
  return times ? results.filter((r) => !times.includes(r.time)) : results;
}

const keptText = (busy) => busy.length
  ? `\n\nAttenzione: queste prenotazioni restano valide (il cliente viene comunque):\n${busy.map((r) => `- ${itDate(r.date)} ${r.time} · ${r.name} · ${r.guests} ospiti · ${r.code}`).join("\n")}`
  : "";

// The owner acting in a preview made the change: no email to themselves.
const tell = (env, op, tour, what) => op.preview ? Promise.resolve(false) : mail(env, {
  to: notifyTo(env),
  subject: `RomeSoMuch · ${op.name} ha cambiato il calendario`,
  text: `${op.name} (${op.email}) ha cambiato il calendario di ${tour.title}:\n\n${what}\n\nÈ già così sul sito. Lo vedi anche in CRM Tour → Esperienze → ${tour.title}.`,
});

export async function operatorApi(request, env, path, op) {
  const url = new URL(request.url);
  const method = request.method;
  const [what, a, b] = path;
  const db = env.CRM_DB;

  if (what === "me" && method === "GET") {
    if (!op.preview) await db.prepare("UPDATE tour_operators SET last_seen = datetime('now') WHERE id = ?").bind(op.id).run();
    const { results } = await db.prepare(`SELECT slug, title, unit, capacity, times, weekdays, cutoff_hours, active FROM tours
      WHERE slug IN (${inList(op.slugs)}) ORDER BY position IS NULL, position, title`).bind(...op.slugs).all();
    return new Response(JSON.stringify({
      name: op.name, email: op.email, access_until: op.access_until, today: today(), preview: Boolean(op.preview),
      tours: results.map((t) => ({ ...t, times: JSON.parse(t.times), free_time: JSON.parse(t.times).length === 0 })),
    }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...(op.preview ? {} : { "Set-Cookie": await operatorCookie(env, op) }) } });
  }

  // One month of the calendar: closed days, days with their own times, and
  // the bookings (confirmed and waiting for the owner) of their experiences.
  if (what === "calendar" && method === "GET") {
    const month = url.searchParams.get("month") ?? "";
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Invalid("Mese non valido.");
    const like = `${month}-%`;
    const [{ results: closures }, { results: special }, { results: bookings }] = await db.batch([
      db.prepare(`SELECT slug, date FROM tour_closures WHERE slug IN (${inList(op.slugs)}) AND date LIKE ?`).bind(...op.slugs, like),
      db.prepare(`SELECT slug, date, times FROM tour_day_times WHERE slug IN (${inList(op.slugs)}) AND date LIKE ?`).bind(...op.slugs, like),
      db.prepare(`${BOOKING} WHERE b.slug IN (${inList(op.slugs)}) AND b.date LIKE ? AND b.status IN ('confirmed', 'requested') ORDER BY b.date, b.time`)
        .bind(...op.slugs, like),
    ]);
    return json({
      closures,
      day_times: special.map((r) => ({ slug: r.slug, date: r.date, times: JSON.parse(r.times) })),
      bookings: bookings.map(forOperator),
    });
  }

  if (what === "bookings" && method === "GET") {
    const past = url.searchParams.get("scope") === "past";
    const { results } = await db.prepare(`${BOOKING} WHERE b.slug IN (${inList(op.slugs)}) AND b.status IN ('confirmed', 'requested')
      AND b.date ${past ? "<" : ">="} ? ORDER BY b.date ${past ? "DESC" : ""}, b.time ${past ? "DESC" : ""} LIMIT 300`).bind(...op.slugs, today()).all();
    return json(results.map(forOperator));
  }

  // Close one day or a range: no new bookings on the site. Bookings already
  // there stay valid (see stranded).
  if (what === "closures" && method === "POST") {
    const body = await request.json();
    const tour = await tourOf(env, op, String(body.slug));
    const days = closingDays(body.from, body.to);
    const busy = await stranded(env, tour.slug, days);
    await closeDays(env, tour.slug, days);
    await tell(env, op, tour, `${days.length === 1 ? `Chiuso ${itDate(days[0])}.` : `Chiusi i giorni dal ${itDate(days[0])} al ${itDate(days.at(-1))}.`}${keptText(busy)}`);
    return json({ ok: true, closed: days.length, kept: busy.length });
  }
  if (what === "closures" && a && b && method === "DELETE") {
    const tour = await tourOf(env, op, a);
    if (!isDate(b) || b < today()) throw new Invalid("Data non valida.");
    await db.prepare("DELETE FROM tour_closures WHERE slug = ? AND date = ?").bind(tour.slug, b).run();
    await tell(env, op, tour, `Riaperto ${itDate(b)}.`);
    return json({ ok: true });
  }

  // The weekdays the experience runs, every week (tours.weekdays, the same
  // field the owner edits). Bookings on a weekday taken off stay valid.
  if (what === "weekdays" && method === "PUT") {
    const body = await request.json();
    const tour = await tourOf(env, op, String(body.slug));
    const weekdays = weekdaysValue(body.weekdays);
    if (weekdays === tour.weekdays) return json({ ok: true, weekdays, kept: 0 });
    const removed = [...tour.weekdays].filter((d) => !weekdays.includes(d));
    const { results: busy } = await db.prepare(`SELECT date, time, name, guests, code FROM tour_bookings
      WHERE slug = ? AND date >= ? AND strftime('%w', date) IN (${inList(removed)}) AND ${HOLD} ORDER BY date, time`).bind(tour.slug, today(), ...removed).all();
    await db.batch([
      db.prepare("UPDATE tours SET weekdays = ? WHERE slug = ?").bind(weekdays, tour.slug),
      ...weekdayCleanup(env, tour, weekdays),
    ]);
    await tell(env, op, tour, `Giorni fissi della settimana: ${daysText(weekdays)} (prima: ${daysText(tour.weekdays)}).${keptText(busy)}`);
    return json({ ok: true, weekdays, kept: busy.length });
  }

  // The start times of one day. On a working day the usual ones again drop
  // the row; on a day off (Sunday for a weekday class…) the row opens the
  // day: an extra day, sold on the site like any other.
  if (what === "day-times" && method === "PUT") {
    const body = await request.json();
    const tour = await tourOf(env, op, String(body.slug));
    const date = String(body.date);
    if (!isDate(date) || date < today()) throw new Invalid("Data non valida.");
    const working = tour.weekdays.includes(String(weekday(date)));
    const times = [...new Set([].concat(body.times ?? []).flatMap((t) => String(t).split(/[\s,;]+/)).filter(Boolean)
      .map((t) => t.replace(".", ":").replace(/^(\d):/, "0$1:")))].sort();
    if (freeTime(tour)) {
      // No fixed times: only opening a day off makes sense (an empty list).
      if (working) throw new Invalid("Questa esperienza non ha orari fissi: il cliente sceglie l'orario.");
      times.length = 0;
    } else {
      if (!times.length) throw new Invalid("Scrivi almeno un orario. Per non lavorare quel giorno usa «Chiudi il giorno».");
      if (times.length > 24 || !times.every((t) => TIME.test(t))) throw new Invalid("Orari non validi: scrivili come 09:30, 14:00.");
    }
    // A booked time may be closed too: its booking stays, nobody else books it.
    const busy = await stranded(env, tour.slug, [date], times);
    const usual = working && times.join() === [...tour.times].sort().join();
    await db.batch([
      usual
        ? db.prepare("DELETE FROM tour_day_times WHERE slug = ? AND date = ?").bind(tour.slug, date)
        : db.prepare("INSERT INTO tour_day_times (slug, date, times) VALUES (?, ?, ?) ON CONFLICT (slug, date) DO UPDATE SET times = excluded.times")
          .bind(tour.slug, date, JSON.stringify(times)),
      // Setting the day's times opens it: a closure would hide them.
      db.prepare("DELETE FROM tour_closures WHERE slug = ? AND date = ?").bind(tour.slug, date),
    ]);
    const change = !working
      ? `aperto come giorno extra${times.length ? `, orari ${times.join(", ")}` : ""}`
      : `orari ${times.join(", ")}${usual ? " (quelli di sempre)" : ` invece di ${tour.times.join(", ")}`}`;
    await tell(env, op, tour, `${itDate(date)}: ${change}.${keptText(busy)}`);
    return json({ ok: true, times, kept: busy.length });
  }
  // The row goes: the usual times again, or, on a day off, the day closes.
  if (what === "day-times" && a && b && method === "DELETE") {
    const tour = await tourOf(env, op, a);
    if (!isDate(b) || b < today()) throw new Invalid("Data non valida.");
    const working = tour.weekdays.includes(String(weekday(b)));
    const busy = await stranded(env, tour.slug, [b], working ? tour.times : []);
    await db.prepare("DELETE FROM tour_day_times WHERE slug = ? AND date = ?").bind(tour.slug, b).run();
    await tell(env, op, tour, `${itDate(b)}: ${working ? `tornati gli orari di sempre (${tour.times.join(", ")})` : "giorno extra tolto, non si vende più"}.${keptText(busy)}`);
    return json({ ok: true });
  }
  return json({ error: "Non trovato." }, 404);
}

export async function operatorRoutes(request, env, path) {
  const url = new URL(request.url);
  if (path[0] === "login" && request.method === "POST") return loginLink(request, env);
  if (path[0] === "enter" && request.method === "GET") return enter(env, url);
  if (path[0] === "logout" && request.method === "POST") {
    // The owner leaving a preview goes back to the CRM, still signed in there.
    if ((await operatorSession(request, env))?.preview) {
      return redirect("/crm/tour/#/operatori", { "Set-Cookie": setCookie(OPERATOR_VIEW_COOKIE, "", 0) });
    }
    return redirect("/operatori/login/", { "Set-Cookie": setCookie(OPERATOR_COOKIE, "", 0) });
  }
  const op = await operatorSession(request, env);
  if (!op) return json({ error: "Accesso richiesto." }, 401);
  return operatorApi(request, env, path, op);
}

// ---- the owner's side: CRM Tour → Operatori (/api/crm/tours/operators) ----------------

async function operatorValues(env, body, id) {
  const name = String(body.name ?? "").trim().slice(0, 120);
  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 200);
  if (!name) throw new Invalid("Scrivi il nome.");
  if (!EMAIL.test(email)) throw new Invalid("Email non valida.");
  const taken = await env.CRM_DB.prepare("SELECT id FROM tour_operators WHERE email = ? AND id != ?").bind(email, id ?? 0).first();
  if (taken) throw new Invalid("C'è già un operatore con questa email.");
  const slugs = [...new Set([].concat(body.slugs ?? []).map(String))];
  if (!slugs.length) throw new Invalid("Scegli almeno un'esperienza.");
  const { results } = await env.CRM_DB.prepare(`SELECT slug FROM tours WHERE slug IN (${inList(slugs)})`).bind(...slugs).all();
  if (results.length !== slugs.length) throw new Invalid("Esperienza non trovata.");
  const access_until = body.access_until || plusMonths(today(), ACCESS_MONTHS);
  if (!isDate(access_until)) throw new Invalid("Data di fine accesso non valida.");
  return { name, email, slugs, access_until };
}

const setTours = (env, id, slugs) => [
  env.CRM_DB.prepare("DELETE FROM tour_operator_tours WHERE operator_id = ?").bind(id),
  ...slugs.map((s) => env.CRM_DB.prepare("INSERT INTO tour_operator_tours (operator_id, slug) VALUES (?, ?)").bind(id, s)),
];
const INVITE = "RomeSoMuch ti ha dato accesso al calendario delle esperienze che gestisci: vedi le prenotazioni, scegli i giorni fissi della settimana, chiudi i giorni in cui non lavori e cambi gli orari di partenza. Le modifiche valgono subito sul sito.";

export async function operatorsAdmin(request, env, path) {
  const origin = new URL(request.url).origin;
  const method = request.method;
  const [, , idText, action] = path;
  const db = env.CRM_DB;
  const id = idText ? Number(idText) : null;
  if (idText && !Number.isInteger(id)) return json({ error: "Non trovato." }, 404);

  if (!id && method === "GET") {
    const [{ results: ops }, { results: links }] = await db.batch([
      db.prepare("SELECT id, name, email, access_until, created_at, last_seen FROM tour_operators ORDER BY name COLLATE NOCASE"),
      db.prepare("SELECT operator_id, slug FROM tour_operator_tours"),
    ]);
    return json(ops.map((o) => ({ ...o, slugs: links.filter((l) => l.operator_id === o.id).map((l) => l.slug) })));
  }
  if (!id && method === "POST") {
    const body = await request.json();
    const v = await operatorValues(env, body);
    const row = await db.prepare("INSERT INTO tour_operators (name, email, access_until) VALUES (?, ?, ?) RETURNING *")
      .bind(v.name, v.email, v.access_until).first();
    await db.batch(setTours(env, row.id, v.slugs));
    const emailed = body.send === false ? false : await sendLink(env, origin, row, { minutes: INVITE_DAYS * 1440, intro: INVITE });
    return json({ ...row, slugs: v.slugs, emailed });
  }
  const op = id && await db.prepare("SELECT * FROM tour_operators WHERE id = ?").bind(id).first();
  if (!op) return json({ error: "Non trovato." }, 404);
  if (!action && method === "PATCH") {
    const v = await operatorValues(env, await request.json(), id);
    // A new email signs the old address out.
    await db.batch([
      db.prepare(`UPDATE tour_operators SET name = ?, email = ?, access_until = ?${v.email !== op.email ? ", session_version = session_version + 1" : ""} WHERE id = ?`)
        .bind(v.name, v.email, v.access_until, id),
      ...setTours(env, id, v.slugs),
    ]);
    return json({ ok: true });
  }
  if (action === "view" && method === "POST") {
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Set-Cookie": setCookie(OPERATOR_VIEW_COOKIE, await sign(env, "opview", [id], VIEW_DAYS), VIEW_DAYS) },
    });
  }
  if (action === "link" && method === "POST") {
    if (op.access_until < today()) throw new Invalid("L'accesso è scaduto: rinnovalo prima.");
    return json({ emailed: await sendLink(env, origin, op, { minutes: INVITE_DAYS * 1440, intro: INVITE }) });
  }
  // Six more months, from today or from the current end if it is later.
  if (action === "renew" && method === "POST") {
    const access_until = plusMonths(op.access_until > today() ? op.access_until : today(), ACCESS_MONTHS);
    await db.prepare("UPDATE tour_operators SET access_until = ? WHERE id = ?").bind(access_until, id).run();
    return json({ access_until });
  }
  if (!action && method === "DELETE") {
    await db.batch([
      db.prepare("DELETE FROM operator_links WHERE operator_id = ?").bind(id),
      db.prepare("DELETE FROM tour_operator_tours WHERE operator_id = ?").bind(id),
      db.prepare("DELETE FROM tour_operators WHERE id = ?").bind(id),
    ]);
    return json({ ok: true });
  }
  return json({ error: "Non trovato." }, 404);
}
