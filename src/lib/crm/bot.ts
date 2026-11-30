// CRM Tour → "Lead WhatsApp" and "Bot": the followers who got the Rome guide
// through ManyChat, the messages the daily sequence sent them, what the bot
// answered, and its settings. Over /api/crm/bot (server/bot.js), owner only.

import { type Field, type Row, apiFor, say, form, esc, eur, day, today, head, kpi, table, badge } from "./ui";

const api = apiFor("/api/crm", "/crm/login/");

const SCOPES: Record<string, string> = { upcoming: "Prossimi arrivi", nodate: "Senza data", booked: "Hanno prenotato", past: "Passati", all: "Tutti" };
const STEP_LABEL: Record<string, string> = { d21: "21 giorni prima", d7: "7 giorni prima", d2: "2 giorni prima", arrival: "Giorno di arrivo", after: "Dopo il viaggio" };
const STEP_SHORT: Record<string, string> = { d21: "−21", d7: "−7", d2: "−2", arrival: "Arrivo", after: "Dopo" };
const INTEREST: Record<string, string> = { food: "Cibo", vespa: "Vespa e panorami", art: "Arte e storia", hands_on: "Laboratori", local: "Vive a Roma" };
const PARTY: Record<string, string> = { couple: "Coppia", friends: "Amici", family: "Famiglia", solo: "Da solo" };
const STATUS: Record<string, [string, string]> = { active: ["attivo", "In sequenza"], booked: ["pagato", "Ha prenotato"], stopped: ["scaduto", "Fermato"] };

let scope = "upcoming";
let query = "";
let leads: Row[] = [];

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");
const waLink = (phone?: string | null) => {
  const digits = String(phone ?? "").replace(/\D/g, "").replace(/^00/, "");
  return digits ? `<a href="https://wa.me/${digits}" target="_blank" rel="noopener">${esc(phone)}</a>` : "";
};
function untilArrival(date?: string | null) {
  if (!date) return "";
  const n = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today()}T12:00:00Z`)) / 864e5);
  if (n > 1) return `tra ${n} giorni`;
  if (n === 1) return "domani";
  if (n === 0) return "oggi";
  return `${-n} giorni fa`;
}

// ---- Lead WhatsApp ------------------------------------------------------------------

function leadRow(l: Row) {
  const steps = (l.steps as Row[]).map((s) =>
    `<span class="step-chip${s.error ? " bad" : ""}" title="${esc(STEP_LABEL[s.step] ?? s.step)} · ${esc(day(s.sent_at))}${s.error ? ` · errore: ${esc(s.error)}` : ""}">${esc(STEP_SHORT[s.step] ?? s.step)}${s.error ? " ✗" : " ✓"}</span>`).join("");
  const [tone, label] = l.status === "active" && !l.marketing_consent ? ["concluso", "Solo la guida"] : STATUS[l.status] ?? ["", l.status];
  const trip = [PARTY[l.party] ?? l.party, INTEREST[l.interest] ?? l.interest].filter(Boolean).map((x) => esc(x)).join(" · ");
  const booking = l.booking_code ? `<br /><small>${esc(l.booking_title)} · ${esc(l.booking_code)} · ${eur(l.booking_total)}</small>` : "";
  const toggle = l.status === "stopped"
    ? `<button class="btn small" data-lead-status="${l.id}|active">Riattiva</button>`
    : l.status === "active" && l.marketing_consent ? `<button class="btn small" data-lead-status="${l.id}|stopped">Ferma</button>` : "";
  return `<tr>
    <td><strong>${esc(l.name ?? "Senza nome")}</strong><br /><small class="mute">${[waLink(l.phone), esc(l.email ?? "")].filter(Boolean).join(" · ")}</small></td>
    <td>${l.arrival_date ? `${day(l.arrival_date)}${l.nights ? ` · ${l.nights} notti` : ""}<br /><small class="mute">${untilArrival(l.arrival_date)}</small>` : '<span class="mute">—</span>'}</td>
    <td>${trip || '<span class="mute">—</span>'}</td>
    <td>${l.marketing_consent ? steps || '<small class="mute">ancora nulla</small>' : '<small class="mute">non vuole messaggi</small>'}${l.chats ? `<br /><small class="mute">${l.chats} ${l.chats === 1 ? "domanda" : "domande"} al bot${l.clicks ? ` · ${l.clicks} clic sui link` : ""}</small>` : ""}</td>
    <td>${badge(tone, label)}${booking}</td>
    <td class="row-actions">${toggle}</td>
  </tr>`;
}

export async function leadsView(view: HTMLElement) {
  const params = new URLSearchParams({ scope, ...(query ? { q: query } : {}) });
  const [sum, list] = await Promise.all([api<Row>("bot/summary"), api<Row[]>(`bot/leads?${params}`)]);
  leads = list;
  const booked = sum.total?.booked ?? 0;
  view.innerHTML = `${head("Lead WhatsApp", "", "Chi ha preso la guida da Instagram. Il bot gli scrive prima e durante il viaggio finché non prenota; chi prenota sul sito con la stessa email o lo stesso numero esce da solo dalla sequenza.")}
    <div class="kpis">
      ${kpi("Lead questo mese", String(sum.leads ?? 0), `${pct(sum.with_date ?? 0, sum.leads ?? 0)} con data di arrivo`)}
      ${kpi("Vogliono i messaggi", pct(sum.consent ?? 0, sum.leads ?? 0), "consenso dato nel flusso, questo mese")}
      ${kpi("Arrivano nei prossimi 30 giorni", String(sum.next30 ?? 0), "tra i lead di questo mese")}
      ${kpi("Hanno prenotato", String(booked), `${pct(booked, sum.total?.leads ?? 0)} di tutti i lead`, "good")}
      ${kpi("Valore dei tour prenotati", eur(sum.bookings?.total), `${sum.bookings?.n ?? 0} ${sum.bookings?.n === 1 ? "prenotazione" : "prenotazioni"} dopo la guida · depositi ${eur(sum.bookings?.paid)}`, "good")}
    </div>
    <nav class="months" aria-label="Elenco">${Object.entries(SCOPES).map(([k, l]) =>
      `<button type="button" data-lead-scope="${k}" class="${k === scope ? "on" : ""}">${l}</button>`).join("")}</nav>
    <div class="filters"><label>Cerca<input type="search" data-lead-q value="${esc(query)}" placeholder="Nome, telefono, email" /></label></div>
    <section class="panel">${table(["Lead", "Arrivo", "Viaggio", "Messaggi mandati", "Stato", ""], list.map(leadRow),
      scope === "upcoming" ? "Nessun arrivo in programma. I lead arrivano dal flusso ManyChat." : "Niente qui.")}</section>`;
}

// ---- Bot ----------------------------------------------------------------------------

const check = (ok: boolean, label: string, fix: string) =>
  `<li class="${ok ? "ok" : "ko"}">${ok ? "✓" : "✗"} ${esc(label)}${ok ? "" : ` <small class="mute">${esc(fix)}</small>`}</li>`;

function previewRows(items: Row[]) {
  return items.map((i) => `<tr><td>${esc(i.name ?? "—")}</td><td>${day(i.arrival_date)}</td><td>${esc(STEP_LABEL[i.step] ?? i.step)}</td>
    <td>${esc(i.tour)}${i.availability ? `<br /><small class="mute">${esc(i.availability)}</small>` : ""}</td>
    <td>${i.skipped ? `<small class="mute">${esc(i.skipped)}</small>` : badge("attivo", "parte")}</td></tr>`);
}

function messageRow(m: Row) {
  return `<tr>
    <td><small>${esc(day(m.created_at))}<br />${esc(String(m.created_at).slice(11, 16))}</small></td>
    <td>${esc(m.name ?? "—")}<br /><small class="mute">${waLink(m.phone)}</small></td>
    <td>${esc(m.question)}</td>
    <td>${esc(m.answer)}${m.tour_slug ? `<br /><small class="mute">link: ${esc(m.tour_slug)}</small>` : ""}</td>
    <td>${m.handoff ? badge("da_pagare", "a te") : ""}${m.clicks ? ` ${badge("attivo", m.clicks > 1 ? `${m.clicks} clic` : "cliccato")}` : ""}</td>
  </tr>`;
}

const PAGE_LABEL: Record<string, string> = { guides: "Guide gratuite" };
const MESSAGE_LABEL: Record<string, string> = {
  chat: "Risposte del bot", followup: "Follow-up dopo 3 ore", welcome: "Benvenuto",
  d21: "21 giorni prima", d7: "7 giorni prima", d2: "2 giorni prima", arrival: "Arrivo", after: "Dopo il viaggio",
};
const PERIODS: [number, string][] = [[7, "7 giorni"], [30, "30 giorni"], [90, "90 giorni"]];
let period = 30;

// How the chats turn into bookings: one funnel, then where the taps go.
function performancePanel(p: Row) {
  const n = (v: unknown) => Number(v ?? 0);
  const rows = (list: Row[], labels: Record<string, string>, fallback: (k: string) => string) =>
    list.map((r) => `<tr><td>${esc(labels[r.target ?? r.campaign] ?? fallback(r.target ?? r.campaign))}</td><td>${n(r.people)}</td><td>${n(r.clicks)}</td></tr>`);
  return `<section class="panel">
    <div class="panel-head"><h2>Come vanno le chat</h2>
      <nav class="months" aria-label="Periodo">${PERIODS.map(([d, l]) =>
        `<button type="button" data-bot-period="${d}" class="${d === period ? "on" : ""}">${l}</button>`).join("")}</nav></div>
    <div class="kpis">
      ${kpi("Persone che hanno scritto", String(n(p.contacts)), `${n(p.messages)} messaggi · ${n(p.handoffs)} passati a te`)}
      ${kpi("Guida mandata", String(n(p.guides)), `${pct(n(p.with_date), n(p.leads))} ha dato la data · ${pct(n(p.consent), n(p.leads))} vuole i messaggi`)}
      ${kpi("Hanno cliccato un link", String(n(p.clickers)), `${pct(n(p.clickers), n(p.contacts))} di chi ha scritto · ${n(p.clicks)} clic`)}
      ${kpi("Follow-up mandati", String(n(p.followups)), `${pct(n(p.followup_replies), n(p.followups))} ha risposto dopo`)}
      ${kpi("Hanno prenotato", String(n(p.bookings?.n)), `${pct(n(p.bookings?.n), n(p.leads))} dei lead · ${eur(p.bookings?.total)}`, "good")}
    </div>
    <div class="grid2">
      ${table(["Pagina aperta", "Persone", "Clic"], rows(p.pages ?? [], PAGE_LABEL, (k) => k.replace(/-/g, " ")), "Ancora nessun clic.")}
      ${table(["Da quale messaggio", "Persone", "Clic"], rows(p.messages_tapped ?? [], MESSAGE_LABEL, (k) => k), "Ancora nessun clic.")}
    </div>
    <p class="mute"><small>I clic contano chi apre i link mandati dal bot. Le prenotazioni sono quelle fatte sul sito con la stessa email o lo stesso numero del lead.</small></p>
  </section>`;
}

// What the nightly review learned from the chats (server/bot.js reviewChats).
function lessonsPanel(l: Row) {
  const list = (l.lessons ?? []) as string[];
  return `<section class="panel">
    <div class="panel-head"><h2>Cosa ha imparato dalle chat <small class="mute">${l.updated_at ? `aggiornato ${esc(day(l.updated_at))} alle ${esc(String(l.updated_at).slice(11, 16))} · ${l.chats} chat rilette` : "ogni notte alle 3 rilegge le chat del giorno"}</small></h2></div>
    ${l.summary ? `<p>${esc(l.summary)}</p>` : ""}
    ${list.length ? `<ol class="lessons">${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : '<p class="mute">Ancora niente: la prima revisione parte stanotte.</p>'}
  </section>`;
}

let settings: Row = {};
export async function botView(view: HTMLElement) {
  const [s, preview, messages, perf, lessons] = await Promise.all([api<Row>("bot/settings"), api<Row>("bot/preview"), api<Row[]>("bot/messages"), api<Row>(`bot/performance?days=${period}`), api<Row>("bot/lessons")]);
  settings = s;
  const flowsSet = Object.values(s.flows as Record<string, string>).filter(Boolean).length;
  view.innerHTML = `${head("Bot WhatsApp", '<button class="btn primary" data-bot-settings>Impostazioni</button>',
    "Risponde da solo alle domande su WhatsApp e manda i messaggi della sequenza. Prezzi, orari e posti li legge dal CRM, il resto dalle pagine del sito e dalle FAQ.")}
    ${performancePanel(perf)}
    ${lessonsPanel(lessons)}
    <section class="panel">
      <div class="panel-head"><h2>Stato</h2></div>
      <ul class="checklist">
        ${check(s.keys.bot, "ManyChat può chiamare il sito (BOT_KEY)", "manca il segreto BOT_KEY su Cloudflare")}
        ${check(s.keys.anthropic, "Il bot può rispondere (ANTHROPIC_API_KEY)", "manca il segreto ANTHROPIC_API_KEY su Cloudflare")}
        ${check(s.keys.manychat, "Il sito può scrivere su WhatsApp (MANYCHAT_API_KEY)", "manca il segreto MANYCHAT_API_KEY su Cloudflare")}
        ${check(flowsSet === 5, `Flussi della sequenza collegati: ${flowsSet} di 5`, "inserisci gli id dei flussi ManyChat in Impostazioni")}
        ${check(Boolean(s.enabled), s.enabled ? "Sequenza accesa: parte ogni giorno alle 17 (ora di Roma)" : "Sequenza spenta", "accendila in Impostazioni quando i flussi sono pronti")}
        ${check(Boolean(String(s.faq).trim()), "FAQ scritte", "aggiungi le risposte che il bot non trova sul sito")}
      </ul>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Prova il bot <small class="mute">non manda niente a nessuno</small></h2></div>
      <form class="bot-test" data-bot-test>
        <label>Messaggio del cliente<textarea name="text" rows="2" required placeholder="Is the sidecar ok for 2 adults and a 10 year old on Saturday?"></textarea></label>
        <label>Come se lo scrivesse<select name="lead_id"><option value="">Uno sconosciuto (senza date)</option>${leads.slice(0, 100).map((l) =>
          `<option value="${l.id}">${esc(l.name ?? "Senza nome")}${l.arrival_date ? ` · arriva ${day(l.arrival_date)}` : ""}</option>`).join("")}</select></label>
        <button class="btn primary">Chiedi</button>
      </form>
      <div class="bot-answer" aria-live="polite"></div>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Oggi alle 17 partirebbero <small class="mute">${preview.due} messaggi</small></h2></div>
      ${table(["Lead", "Arrivo", "Messaggio", "Tour proposto", ""], previewRows(preview.items ?? []), "Nessun messaggio da mandare oggi.")}
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Conversazioni <small class="mute">ultime 200 domande</small></h2></div>
      ${table(["Quando", "Chi", "Ha scritto", "Il bot ha risposto", ""], messages.map(messageRow), "Ancora nessuna domanda.")}
    </section>`;
}

function editSettings(done: () => void) {
  const fields: Field[] = [
    { name: "enabled", label: "Sequenza", type: "select", options: [["0", "Spenta"], ["1", "Accesa: manda i messaggi ogni giorno"]] },
    { name: "faq", label: "FAQ per il bot", type: "textarea", hint: "Quello che il bot deve sapere e non trova sul sito: età minima, pioggia, patente, codici sconto da dare (es. GUIDE10, 10% per 72 ore), cosa non fate. Domanda e risposta, in qualsiasi lingua." },
    ...Object.entries(STEP_LABEL).map(([k, l]): Field => ({ name: `flow_${k}`, label: `Flusso ManyChat: ${l}`, hint: k === "d21" ? "L'id del flusso (Flow ns), lo trovi nell'indirizzo del flusso in ManyChat: content2026…. Vuoto: questo messaggio non parte" : "" })),
  ];
  const values: Row = { enabled: settings.enabled ? "1" : "0", faq: settings.faq };
  for (const k of Object.keys(STEP_LABEL)) values[`flow_${k}`] = settings.flows[k];
  form("Impostazioni del bot", fields, values, (data) => api("bot/settings", {
    method: "PUT",
    data: { enabled: data.enabled === "1", faq: data.faq, flows: Object.fromEntries(Object.keys(STEP_LABEL).map((k) => [k, data[`flow_${k}`]])) },
  }), done);
  // The FAQ needs room.
  document.querySelector<HTMLTextAreaElement>("#dialog textarea[name=faq]")?.setAttribute("rows", "12");
}

async function runTest(el: HTMLFormElement) {
  const out = el.parentElement!.querySelector(".bot-answer")!;
  const data = Object.fromEntries(new FormData(el));
  const button = el.querySelector("button")!;
  button.disabled = true;
  out.innerHTML = '<p class="mute">Il bot sta scrivendo…</p>';
  try {
    const r = await api<Row>("bot/test", { method: "POST", data });
    out.innerHTML = `<div class="wa-bubble">${esc(r.reply).replace(/\n/g, "<br />")}</div>
      ${r.link ? `<p><a class="btn small" href="${esc(r.link)}" target="_blank" rel="noopener">${esc(r.link_title || "Link")}</a></p>` : ""}
      <p class="mute"><small>${r.handoff === "yes" ? "Passerebbe a te la conversazione (ti arriva un'email). " : ""}Risposta in ${(r.ms / 1000).toFixed(1)} s${r.ms > 9000 ? " — troppo lenta per ManyChat (10 s)" : ""}.</small></p>`;
  } catch (error) {
    out.innerHTML = `<p class="form-error">${esc((error as Error).message)}</p>`;
  } finally {
    button.disabled = false;
  }
}

// Clicks and changes inside these two pages; `render` redraws the current page.
export function bindBot(view: HTMLElement, render: () => void) {
  view.addEventListener("click", async (event) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>("button");
    if (!el) return;
    const d = el.dataset;
    if (d.leadScope) { scope = d.leadScope; render(); }
    else if (d.botPeriod) { period = Number(d.botPeriod); render(); }
    else if ("botSettings" in d) editSettings(render);
    else if (d.leadStatus) {
      const [id, status] = d.leadStatus.split("|");
      const lead = leads.find((l) => l.id === Number(id));
      if (status === "stopped" && !confirm(`Fermare i messaggi a ${lead?.name ?? "questo lead"}? Il bot risponde ancora se scrive lui.`)) return;
      try {
        await api(`bot/leads/${id}`, { method: "PATCH", data: { status } });
        say(status === "stopped" ? "Messaggi fermati" : "Di nuovo in sequenza");
        render();
      } catch (error) {
        say((error as Error).message, true);
      }
    }
  });
  view.addEventListener("submit", (event) => {
    const el = event.target as HTMLFormElement;
    if (!("botTest" in el.dataset)) return;
    event.preventDefault();
    runTest(el);
  });
  view.addEventListener("change", (event) => {
    const el = event.target as HTMLInputElement;
    if ("leadQ" in el.dataset) { query = el.value.trim(); render(); }
  });
}

// So the test box can offer the leads even when the Bot page opens first.
export async function loadLeadsForTest() {
  if (!leads.length) leads = await api<Row[]>("bot/leads?scope=upcoming").catch(() => []);
}
