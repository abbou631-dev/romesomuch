// The tour operators' calendar (/operatori/): a month of their experiences
// with a dot per booking, closed days and days with their own start times.
// Tapping a day opens it: the bookings, close or reopen, change the times.
// Below, the weekdays that repeat every week and the list of bookings. API: /api/operatori (server/operators.js).

import { type Row, apiFor, say, esc, eur, day, today, addMonths, month as monthName } from "./ui";

const api = apiFor("/api/operatori", "/operatori/login/");
const view = document.getElementById("view")!;
const WEEK = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];

let me: Row = {};
let slug = "";             // the experience shown; "" = all of them
let shown = "";            // YYYY-MM
let picked = "";           // YYYY-MM-DD
let chosenTime = "";       // "slug|HH:MM": the start time tapped, ready to be removed
let addingTo = "";         // slug whose "Aggiungi orario" box is open
let scope = "upcoming";
let cal: Row = { closures: [], day_times: [], bookings: [] };
let list: Row[] = [];

const tourOf = (s: string) => me.tours.find((t: Row) => t.slug === s);
const mine = (s: string) => !slug || s === slug;
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const longDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("it-IT", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const closed = (s: string, date: string) => cal.closures.some((c: Row) => c.slug === s && c.date === date);
const ownTimes = (s: string, date: string) => cal.day_times.find((c: Row) => c.slug === s && c.date === date)?.times as string[] | undefined;
// A day of the weekly schedule, or a day off opened on purpose (extra day:
// it has its own times, see tour_day_times).
const usualDay = (t: Row, date: string) => t.weekdays.includes(String(weekday(date)));
const extraDay = (t: Row, date: string) => !usualDay(t, date) && ownTimes(t.slug, date) !== undefined;
const runs = (t: Row, date: string) => usualDay(t, date) || extraDay(t, date);
const timesOf = (t: Row, date: string) => ownTimes(t.slug, date) ?? t.times;
// One colour per experience when all are shown together.
const COLORS = ["#b8912f", "#16794a", "#1d5fbf", "#c4271b", "#7a3fb0", "#a15c00"];
const color = (s: string) => COLORS[Math.max(0, me.tours.findIndex((t: Row) => t.slug === s)) % COLORS.length];

function bookingLine(b: Row, withTour: boolean) {
  const wa = b.whatsapp && b.phone ? ` · <a href="https://wa.me/${String(b.phone).replace(/\D/g, "").replace(/^00/, "")}" target="_blank" rel="noopener">WhatsApp</a>` : "";
  const tel = b.phone ? `<a href="tel:${esc(String(b.phone).replace(/\s/g, ""))}">${esc(b.phone)}</a>${wa}` : "";
  return `<li class="op-booking">
    <div class="op-when"><strong>${esc(b.time || "—")}</strong>${withTour ? `<small><i class="op-dot" style="background:${color(b.slug)}"></i>${esc(b.title)}</small>` : ""}</div>
    <div class="op-who">
      <strong>${esc(b.name)}</strong> · ${b.guests} ${b.guests === 1 ? "ospite" : "ospiti"}${b.status === "requested" ? ' <span class="badge b-pausa">da confermare</span>' : ""}<br />
      <small>${tel}${tel ? " · " : ""}<a href="mailto:${esc(b.email)}">${esc(b.email)}</a></small>
      ${b.extras.length ? `<br /><small><strong>Extra:</strong> ${b.extras.map(esc).join(", ")}</small>` : ""}
      ${b.participants ? `<br /><small><strong>Partecipanti:</strong> ${esc(b.participants).replace(/\n/g, ", ")}</small>` : ""}
      ${b.notes ? `<br /><small><strong>Note:</strong> ${esc(b.notes)}</small>` : ""}
      <br /><small class="mute">${esc(b.code)}${b.to_collect ? ` · <strong class="op-collect">da incassare ${eur(b.to_collect)}</strong>` : b.to_collect === 0 ? " · tutto pagato online" : ""}</small>
    </div>
  </li>`;
}

function calendar() {
  const [y, m] = shown.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (weekday(`${shown}-01`) + 6) % 7; // Monday first
  const now = today();
  const tours = me.tours.filter((t: Row) => mine(t.slug));
  const cells: string[] = Array.from({ length: lead }, () => '<span class="op-cell blank"></span>');
  for (let d = 1; d <= days; d++) {
    const date = `${shown}-${String(d).padStart(2, "0")}`;
    const dayBookings = cal.bookings.filter((b: Row) => b.date === date && mine(b.slug));
    const working = tours.filter((t: Row) => runs(t, date));
    const shut = working.length > 0 && working.every((t: Row) => closed(t.slug, date));
    const special = tours.some((t: Row) => usualDay(t, date) && ownTimes(t.slug, date));
    const extra = tours.some((t: Row) => extraDay(t, date));
    const cls = [
      "op-cell",
      date < now ? "past" : "",
      date === now ? "today" : "",
      date === picked ? "on" : "",
      !working.length ? "off" : "",
      shut ? "shut" : "",
    ].filter(Boolean).join(" ");
    const dots = dayBookings.slice(0, 6).map((b: Row) => `<i class="op-dot" style="background:${slug ? "var(--ink)" : color(b.slug)}"></i>`).join("");
    const more = dayBookings.length > 6 ? `<small>+${dayBookings.length - 6}</small>` : "";
    const label = `${longDay(date)}: ${dayBookings.length} prenotazioni${shut ? ", chiuso" : ""}${special ? ", orari cambiati" : ""}${extra ? ", giorno extra" : ""}`;
    cells.push(`<button type="button" class="${cls}" data-day="${date}" aria-label="${esc(label)}">
      <span class="op-num">${d}</span>${special ? '<span class="op-flag" title="Orari cambiati">⏱</span>' : extra ? '<span class="op-flag extra" title="Giorno extra">+</span>' : ""}${shut ? '<span class="op-shut">chiuso</span>' : ""}
      <span class="op-dots">${dots}${more}</span>
    </button>`);
  }
  return `<div class="op-cal">
    <div class="op-cal-head">
      <button type="button" class="btn" data-month="-1" ${shown <= now.slice(0, 7) ? "disabled" : ""} aria-label="Mese prima">‹</button>
      <h2>${esc(monthName(shown))}</h2>
      <button type="button" class="btn" data-month="1" aria-label="Mese dopo">›</button>
    </div>
    <div class="op-grid">${WEEK.map((w) => `<span class="op-wd">${w}</span>`).join("")}${cells.join("")}</div>
    <p class="op-legend mute"><span><i class="op-dot" style="background:var(--ink)"></i> una prenotazione</span><span class="op-legend-shut">chiuso</span><span>⏱ orari cambiati</span><span><b class="op-flag-key">+</b> giorno extra</span></p>
  </div>`;
}

// The start times of the picked day as buttons: tap one to remove it (only
// that day), "Aggiungi orario" to add one. Each change is saved at once.
// A booked time can be closed too: the guests still come, nobody else can
// book it. It stays on screen as "chiuso" with its bookings, to reopen.
const who = (list: Row[]) => list.map((b) => `${esc(b.name)} (${b.guests} ${b.guests === 1 ? "ospite" : "ospiti"})`).join(", ");
function timesEditor(t: Row, bookings: Row[], own?: string[], extra = false) {
  const times = timesOf(t, picked);
  const chosen = chosenTime.startsWith(`${t.slug}|`) ? chosenTime.split("|")[1] : "";
  const at = (time: string) => bookings.filter((b) => b.time === time);
  const shown = [...new Set([...times, ...bookings.map((b) => b.time).filter((x) => /^\d{2}:\d{2}$/.test(x))])].sort();
  const chips = shown.map((time: string) => {
    const open = times.includes(time);
    return `<button type="button" class="op-chip${time === chosen ? " on" : ""}${open ? "" : " closed"}" data-pick-time="${esc(t.slug)}|${esc(time)}" aria-pressed="${time === chosen}">
      ${esc(time)}${open ? "" : "<em>chiuso</em>"}${at(time).length ? `<small>${at(time).length} pren.</small>` : ""}</button>`;
  }).join("");
  let below = "";
  if (chosen && !times.includes(chosen)) {
    below = `<p class="op-note">Alle ${esc(chosen)} ${at(chosen).length === 1 ? "c'è" : "ci sono"} ${who(at(chosen))}: ${at(chosen).length === 1 ? "la prenotazione resta valida" : "le prenotazioni restano valide"}. L'orario è chiuso: nessun altro può prenotarlo sul sito.</p>
      <button type="button" class="btn" data-reopen-time="${esc(t.slug)}|${esc(chosen)}">Riapri questo orario per questo giorno</button>`;
  } else if (chosen) {
    const here = at(chosen);
    const remove = `<button type="button" class="btn danger" data-remove-time="${esc(t.slug)}|${esc(chosen)}">${here.length ? "Chiudi" : "Rimuovi"} questo orario per questo giorno</button>`;
    below = times.length === 1
      ? `<p class="op-note">È l'unico orario aperto di questo giorno: per non lavorare usa «Chiudi il giorno».</p>`
      : here.length
        ? `<p class="op-note">Attenzione: alle ${esc(chosen)} ${here.length === 1 ? "c'è già" : "ci sono già"} ${who(here)}. Se chiudi l'orario ${here.length === 1 ? "la prenotazione resta valida" : "le prenotazioni restano valide"}, ma nessun altro potrà prenotarlo sul sito.</p>${remove}`
        : remove;
  } else if (addingTo === t.slug) {
    below = `<form class="op-add" data-add-time="${esc(t.slug)}">
      <label>Nuovo orario<input type="time" name="time" step="300" required /></label>
      <button class="btn primary" type="submit">Aggiungi</button>
      <button type="button" class="link" data-cancel-add>Annulla</button>
    </form>`;
  } else {
    below = `<button type="button" class="btn" data-adding="${esc(t.slug)}">+ Aggiungi orario</button>`;
  }
  return `<div class="op-times">
    <span class="op-times-label">Orari di partenza di questo giorno <small>(tocca un orario per chiuderlo o riaprirlo)</small></span>
    <div class="op-chips">${chips}</div>
    ${below}
    ${own && !extra ? `<button type="button" class="link" data-usual="${esc(t.slug)}">Torna agli orari di sempre (${esc(t.times.join(", "))})</button>` : ""}
  </div>`;
}

const saveTimes = (s: string, times: string[], done: string) =>
  act(() => api("day-times", { method: "PUT", data: { slug: s, date: picked, times } }), done);

// The picked day: one block per experience that day.
function dayPanel() {
  if (!picked) return `<section class="panel op-day"><p class="mute">Tocca un giorno per vedere le prenotazioni, chiuderlo, cambiare gli orari o aprire un giorno in cui di solito non lavori.</p></section>`;
  const past = picked < today();
  const blocks = me.tours.filter((t: Row) => mine(t.slug)).map((t: Row) => {
    const bookings = cal.bookings.filter((b: Row) => b.date === picked && b.slug === t.slug);
    const shut = closed(t.slug, picked);
    const working = runs(t, picked);
    const extra = extraDay(t, picked);
    const own = ownTimes(t.slug, picked);
    const state = shut ? '<span class="badge b-scaduto">Chiuso</span>'
      : !working ? '<span class="badge">Di solito non lavori</span>'
      : extra ? '<span class="badge b-attivo">Aperto · giorno extra</span>' : '<span class="badge b-attivo">Aperto</span>';
    const people = bookings.reduce((a: number, b: Row) => a + b.guests, 0);
    let actions = "";
    if (!past && !working) {
      actions = `<p class="op-note mute-note">Di solito ${esc(t.title)} non si fa questo giorno. Se vuoi lavorare, aprilo: si potrà prenotare sul sito${t.free_time ? "" : " agli orari che scegli"}.</p>
        <button type="button" class="btn primary" data-open-extra="${esc(t.slug)}">+ Apri questo giorno</button>`;
    } else if (!past) {
      actions = shut
        ? `<button type="button" class="btn" data-reopen="${esc(t.slug)}">Riapri il giorno</button>`
        : extra
          ? `<button type="button" class="btn" data-unopen="${esc(t.slug)}">Chiudi il giorno</button>`
          : `<button type="button" class="btn" data-close="${esc(t.slug)}">Chiudi il giorno</button>`;
      if (!shut && !t.free_time) actions += timesEditor(t, bookings, own, extra);
    }
    return `<div class="op-tour">
      <div class="panel-head"><h3><i class="op-dot" style="background:${color(t.slug)}"></i>${esc(t.title)}</h3>${state}</div>
      <p class="mute">${t.free_time ? "Orario scelto dal cliente" : !working ? "Nessun orario" : `Orari: ${esc(timesOf(t, picked).join(" · "))}${own && !extra ? " <strong>(cambiati per questo giorno)</strong>" : ""}`}
        · ${bookings.length ? `${bookings.length} ${bookings.length === 1 ? "prenotazione" : "prenotazioni"}, ${people} ${people === 1 ? "ospite" : "ospiti"}` : "nessuna prenotazione"}</p>
      ${bookings.length ? `<ul class="op-bookings">${bookings.map((b: Row) => bookingLine(b, false)).join("")}</ul>` : ""}
      ${actions ? `<div class="op-actions">${actions}</div>` : ""}
    </div>`;
  });
  return `<section class="panel op-day"><h2>${esc(longDay(picked))}</h2>${blocks.join("") || '<p class="mute">Niente.</p>'}</section>`;
}

// The weekdays each experience runs, every week. Tapping a day only marks it;
// "Salva" applies them all together.
const DAYS = [["1", "Lun"], ["2", "Mar"], ["3", "Mer"], ["4", "Gio"], ["5", "Ven"], ["6", "Sab"], ["0", "Dom"]];
const DAY_NAMES = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
function weekPanel() {
  const tours = me.tours.filter((t: Row) => mine(t.slug));
  return `<section class="panel"><h2>Giorni fissi della settimana</h2>
    <p class="mute op-week-intro">I giorni in cui l'esperienza si fa ogni settimana, senza scadenza. Tocca i giorni e salva: valgono da subito sul sito${tours.some((t: Row) => !t.free_time) ? ", agli orari di sempre" : ""}.</p>
    ${tours.map((t: Row) => `<form class="op-week" data-week="${esc(t.slug)}">
      <fieldset><legend><i class="op-dot" style="background:${color(t.slug)}"></i>${esc(t.title)}${t.free_time ? "" : ` <small>${esc(t.times.join(" · "))}</small>`}</legend>
        <div class="op-chips">${DAYS.map(([k, l]) => `<label class="op-weekday"><input type="checkbox" name="d" value="${k}" aria-label="${DAY_NAMES[Number(k)]}"${t.weekdays.includes(k) ? " checked" : ""} /><span>${l}</span></label>`).join("")}</div>
      </fieldset>
      <button class="btn primary" type="submit">Salva i giorni</button>
    </form>`).join("")}
    <small class="mute">Per un giorno solo, aprilo o chiudilo dal calendario. I giorni che hai già chiuso restano chiusi.</small>
  </section>`;
}

async function saveWeek(t: Row, weekdays: string) {
  const removed = [...t.weekdays].filter((d) => !weekdays.includes(d));
  if (removed.length) {
    const upcoming = await api<Row[]>("bookings?scope=upcoming");
    const here = upcoming.filter((b) => b.slug === t.slug && removed.includes(String(weekday(b.date))));
    const warn = here.length ? `\n\nAttenzione: in quei giorni ${here.length === 1 ? "c'è già 1 prenotazione" : `ci sono già ${here.length} prenotazioni`} (${here.slice(0, 5).map((b) => `${day(b.date)} ${b.name}`).join(", ")}${here.length > 5 ? "…" : ""}): ${here.length === 1 ? "resta valida, il cliente viene" : "restano valide, i clienti vengono"} comunque.` : "";
    if (!confirm(`${t.title}: togliere ${removed.map((d) => DAY_NAMES[Number(d)]).join(", ")} da ogni settimana? Si chiudono anche i singoli giorni con orari cambiati.${warn}`)) return;
  }
  await act(async () => {
    t.weekdays = (await api<Row>("weekdays", { method: "PUT", data: { slug: t.slug, weekdays } })).weekdays;
  }, "Giorni fissi salvati: valgono ogni settimana");
}

function closeRange() {
  const tours = me.tours.filter((t: Row) => mine(t.slug));
  return `<section class="panel"><h2>Chiudi più giorni</h2>
    <form class="filters" data-range style="margin:0">
      ${tours.length > 1 ? `<label>Esperienza<select name="slug">${tours.map((t: Row) => `<option value="${esc(t.slug)}">${esc(t.title)}</option>`).join("")}</select></label>` : `<input type="hidden" name="slug" value="${esc(tours[0]?.slug ?? "")}" />`}
      <label>Dal<input type="date" name="from" min="${today()}" required /></label>
      <label>Fino al<input type="date" name="to" min="${today()}" /></label>
      <button class="btn" type="submit">Chiudi</button>
    </form>
    <small class="mute">Ferie, festività, lavori: nessuno potrà prenotare quei giorni sul sito. Se in quei giorni c'è già qualcuno, la sua prenotazione resta valida.</small>
  </section>`;
}

function listPanel() {
  const rows = list.filter((b) => mine(b.slug));
  const byDay = new Map<string, Row[]>();
  for (const b of rows) byDay.set(b.date, [...(byDay.get(b.date) ?? []), b]);
  return `<section class="panel"><div class="panel-head"><h2>Prenotazioni</h2></div>
    <nav class="months" aria-label="Elenco">${[["upcoming", "Prossime"], ["past", "Passate"]].map(([k, l]) =>
      `<button type="button" data-scope="${k}" class="${k === scope ? "on" : ""}">${l}</button>`).join("")}</nav>
    ${rows.length ? [...byDay].map(([date, items]) => `<div class="op-day-group">
      <h3 class="op-list-day">${esc(longDay(date))}<small>${items.length} ${items.length === 1 ? "prenotazione" : "prenotazioni"} · ${items.reduce((a, b) => a + b.guests, 0)} ospiti</small></h3>
      <ul class="op-bookings">${items.map((b) => bookingLine(b, me.tours.length > 1 && !slug)).join("")}</ul>
    </div>`).join("")
      : `<p class="empty">${scope === "upcoming" ? "Nessuna prenotazione in arrivo." : "Nessuna prenotazione passata."}</p>`}
  </section>`;
}

function draw() {
  const tabs = me.tours.length > 1
    ? `<nav class="months" aria-label="Esperienza"><button type="button" data-tour="" class="${slug ? "" : "on"}">Tutte</button>${me.tours.map((t: Row) =>
      `<button type="button" data-tour="${esc(t.slug)}" class="${t.slug === slug ? "on" : ""}"><i class="op-dot" style="background:${color(t.slug)}"></i>${esc(t.title)}</button>`).join("")}</nav>`
    : "";
  view.innerHTML = `<div class="head"><div><h1>Calendario</h1><p class="sub">Le modifiche valgono subito sul sito. Accesso valido fino al ${esc(day(me.access_until))}.</p></div></div>
    ${me.tours.length ? `${tabs}<div class="op-layout">${calendar()}${dayPanel()}</div>${weekPanel()}${closeRange()}${listPanel()}` : '<p class="empty">Non hai ancora esperienze assegnate: scrivi a RomeSoMuch.</p>'}`;
}

async function loadMonth() {
  cal = await api<Row>(`calendar?month=${shown}`);
}
async function loadList() {
  list = await api<Row[]>(`bookings?scope=${scope}`);
}

async function act(work: () => Promise<unknown>, done: string) {
  try {
    await work();
    say(done);
    await Promise.all([loadMonth(), loadList()]);
    draw();
  } catch (error) {
    say((error as Error).message, true);
  }
}

view.addEventListener("click", async (event) => {
  const el = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!el || el.type === "submit") return;
  const d = el.dataset;
  try {
    if (d.day) { picked = d.day; chosenTime = ""; addingTo = ""; draw(); view.querySelector(".op-day")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
    else if (d.month) { shown = addMonths(shown, Number(d.month)); picked = ""; await loadMonth(); draw(); }
    else if ("tour" in d) { slug = d.tour!; draw(); }
    else if (d.scope) { scope = d.scope; await loadList(); draw(); }
    else if (d.close) {
      const t = tourOf(d.close);
      const here = cal.bookings.filter((b: Row) => b.slug === d.close && b.date === picked);
      const warn = here.length ? `\n\nAttenzione: ci sono già ${here.length} ${here.length === 1 ? "prenotazione" : "prenotazioni"} (${here.map((b: Row) => `${b.time} ${b.name}`).join(", ")}): ${here.length === 1 ? "resta valida" : "restano valide"}, i clienti vengono comunque.` : "";
      if (confirm(`Chiudere ${t.title} ${longDay(picked)}? Nessun altro potrà prenotarlo sul sito.${warn}`)) {
        act(() => api("closures", { method: "POST", data: { slug: d.close, from: picked } }), "Giorno chiuso");
      }
    } else if (d.openExtra) {
      const t = tourOf(d.openExtra);
      act(() => api("day-times", { method: "PUT", data: { slug: t.slug, date: picked, times: t.free_time ? [] : t.times } }),
        t.free_time ? "Giorno aperto: ora si prenota sul sito" : "Giorno aperto con gli orari di sempre: aggiungi o togli orari qui sotto");
    } else if (d.unopen) {
      const t = tourOf(d.unopen);
      const here = cal.bookings.filter((b: Row) => b.slug === d.unopen && b.date === picked);
      const warn = here.length ? `\n\nAttenzione: ci sono già ${here.length} ${here.length === 1 ? "prenotazione" : "prenotazioni"} (${here.map((b: Row) => `${b.time} ${b.name}`).join(", ")}): ${here.length === 1 ? "resta valida" : "restano valide"}, i clienti vengono comunque.` : "";
      if (confirm(`Chiudere ${t.title} ${longDay(picked)}? È un giorno extra: nessun altro potrà prenotarlo sul sito.${warn}`)) {
        act(() => api(`day-times/${d.unopen}/${picked}`, { method: "DELETE" }), "Giorno chiuso");
      }
    } else if (d.reopen) act(() => api(`closures/${d.reopen}/${picked}`, { method: "DELETE" }), "Giorno riaperto");
    else if (d.pickTime) { chosenTime = chosenTime === d.pickTime ? "" : d.pickTime; addingTo = ""; draw(); }
    else if (d.adding) { addingTo = d.adding; chosenTime = ""; draw(); view.querySelector<HTMLInputElement>("form[data-add-time] input")?.focus(); }
    else if ("cancelAdd" in d) { addingTo = ""; draw(); }
    else if (d.removeTime) {
      const [s, time] = d.removeTime.split("|");
      chosenTime = "";
      const booked = cal.bookings.some((b: Row) => b.slug === s && b.date === picked && b.time === time);
      saveTimes(s, timesOf(tourOf(s), picked).filter((x: string) => x !== time), booked ? `Orario delle ${time} chiuso: la prenotazione resta, nessun altro può prenotare` : `Tolto l'orario delle ${time} per questo giorno`);
    }
    else if (d.reopenTime) {
      const [s, time] = d.reopenTime.split("|");
      chosenTime = "";
      saveTimes(s, [...timesOf(tourOf(s), picked), time], `Orario delle ${time} riaperto`);
    }
    else if (d.usual) act(() => api(`day-times/${d.usual}/${picked}`, { method: "DELETE" }), "Tornati gli orari di sempre");
  } catch (error) {
    say((error as Error).message, true);
  }
});

view.addEventListener("submit", (event) => {
  const f = event.target as HTMLFormElement;
  if (f.dataset.addTime) {
    event.preventDefault();
    const s = f.dataset.addTime;
    const time = (f.elements.namedItem("time") as HTMLInputElement).value.slice(0, 5);
    const times = timesOf(tourOf(s), picked);
    if (times.includes(time)) { say(`Le ${time} ci sono già`, true); return; }
    addingTo = "";
    saveTimes(s, [...times, time], `Aggiunto l'orario delle ${time} per questo giorno`);
  } else if (f.dataset.week) {
    event.preventDefault();
    const t = tourOf(f.dataset.week);
    const weekdays = new FormData(f).getAll("d").map(String).sort().join("");
    if (!weekdays) { say("Scegli almeno un giorno", true); return; }
    if (weekdays === t.weekdays) { say("Nessun giorno cambiato"); return; }
    saveWeek(t, weekdays).catch((error) => say((error as Error).message, true));
  } else if ("range" in f.dataset) {
    event.preventDefault();
    const v = (name: string) => (f.elements.namedItem(name) as HTMLInputElement).value;
    const from = v("from");
    const to = v("to") || from;
    if (to < from) { say("La data finale viene prima di quella iniziale", true); return; }
    act(() => api("closures", { method: "POST", data: { slug: v("slug"), from, to } }), from === to ? "Giorno chiuso" : "Giorni chiusi");
  }
});

export async function start() {
  try {
    me = await api<Row>("me");
    document.getElementById("who")!.textContent = me.name;
    if (me.preview) {
      // The owner looking through the operator's eyes; changes are real.
      const bar = document.createElement("div");
      bar.className = "preview-bar";
      bar.innerHTML = `<span>Anteprima: stai vedendo il calendario di <strong>${esc(me.name)}</strong> come lo vede l'operatore. Le modifiche che fai qui valgono davvero sul sito.${me.access_until < me.today ? " <strong>Il suo accesso è scaduto:</strong> lui ora non può entrare." : ""}</span>
        <form method="post" action="/api/operatori/logout"><button type="submit" class="link">Torna al CRM</button></form>`;
      document.body.prepend(bar);
    }
    shown = me.today.slice(0, 7);
    if (me.tours.length === 1) slug = me.tours[0].slug;
    await Promise.all([loadMonth(), loadList()]);
    draw();
  } catch (error) {
    view.innerHTML = `<p class="empty">Impossibile caricare: ${esc((error as Error).message)}</p>`;
  }
}
