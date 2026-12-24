// The emails a guest gets about a booking (server/tours.js sends them):
// confirmed, updated, reminder, cancelled, review. Each goes out as HTML with a plain
// text twin, which mail clients and spam filters both expect. The HTML is
// tables and inline styles only, the one layout every client (Gmail, Outlook,
// Apple Mail) renders the same; the logo is a PNG on the site because Gmail
// drops SVG.

import site from "../src/data/site.json";
import { cancelPolicy } from "./tour-policy.js";

// Images and links must be absolute and public, even when the email is sent
// from a preview or a local server.
export const SITE = "https://romesomuch.com";
export const LOGO = `${SITE}/email/logo.png`;
// Guests' emails come from a bookings address so they can tell them apart.
export const FROM = "RomeSoMuch Bookings <bookings@romesomuch.com>";
// What is left to pay on the day: the total less what was paid online and
// what a gift card covered.
export const dueOnDay = (b) => Math.max(0, b.total_cents - b.paid_cents - (b.gift_cents ?? 0));
// The guest's own ticket page (functions/ticket/[[path]].js): the code plus a
// random key, so codes alone cannot be used to look up other guests' tickets.
export const ticketUrl = (b) => (b.ticket_token ? `${SITE}/ticket/${encodeURIComponent(b.code)}?k=${b.ticket_token}` : null);
// The guest's review form on the site (src/pages/review.astro, server/tour-reviews.js).
export const reviewUrl = (b) => (b.ticket_token ? `${SITE}/review/?b=${encodeURIComponent(b.code)}&k=${b.ticket_token}` : null);

const INK = "#111111";
const MUTE = "#6b6b6b";
const HAIR = "#e7e3da";
const CREAM = "#f7f3ea";
const GOLD = "#e8c547";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

export const euro = (cents) => `€${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
export const longDate = (date) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const firstName = (name) => String(name).trim().split(/\s+/)[0];
const guestsText = (n) => `${n} ${n === 1 ? "guest" : "guests"}`;
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const whatsappUrl = `https://wa.me/${site.whatsapp.replace(/\D/g, "")}`;
// Tripadvisor's "write a review" form for the RomeSoMuch listing (d32774711).
export const REVIEW_URL = "https://www.tripadvisor.com/UserReviewEdit-g187791-d32774711";
export const mapUrl = (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

// Other experiences the confirmation suggests at the bottom: the private
// guided tours, booked on the site. Photos are 560x360 JPGs in
// public/email (made from src/assets/experiences).
const MORE = [
  { slug: "private-colosseum-tour", title: "Private Colosseum Tour", blurb: "The Colosseum and Ancient Rome, with a guide just for your group.", photo: "colosseum.jpg" },
  { slug: "private-vatican-museums-tour", title: "Private Vatican Museums Tour", blurb: "The Vatican Museums and the Sistine Chapel, with a guide just for your group.", photo: "vatican.jpg" },
];

// What each email says. `details` adds the booking card and the payment split.
const KINDS = {
  confirmed: (b) => ({
    subject: `Booking confirmed: ${b.title}, ${longDate(b.date)}`,
    title: "Your booking is confirmed",
    intro: ["Thank you for booking with us. Everything is set: here is what you need for the day."],
    details: true,
    ticket: true,
    more: true,
  }),
  // A verified tour: the card is authorised, the owner checks availability.
  requested: (b) => ({
    subject: `Request received: ${b.title}, ${longDate(b.date)}`,
    title: "We have your request",
    intro: [
      "Thank you. We are now checking availability for your date and time, and we will confirm by email.",
      b.deposit_cents > 0
        ? `Your card has been authorised for ${euro(b.deposit_cents)} but not charged. It is charged only when we confirm; if the date is not available, the authorisation is released and nothing is charged.`
        : "Your gift card covers it. If the date is not available, the amount goes back on your card.",
    ],
    details: true,
  }),
  declined: (b) => ({
    subject: `Not available: ${b.title}, ${longDate(b.date)}`,
    title: "Sorry, that date is not available",
    intro: [
      `We could not confirm your request ${b.code} (${b.title}, ${longDate(b.date)} at ${b.time}, ${guestsText(b.guests)}).`,
      b.deposit_cents > 0
        ? "Nothing has been charged: the authorisation on your card has been released. Banks usually remove it within a few days. Write to us and we will help you find another date."
        : "Nothing has been charged, and the amount is back on your gift card. Write to us and we will help you find another date.",
    ],
    details: false,
  }),
  updated: (b) => ({
    subject: `Booking updated: ${b.title}, ${longDate(b.date)}`,
    title: "Your booking has been updated",
    intro: ["We have changed your booking. These are the new details, and your ticket is updated too."],
    details: true,
    ticket: true,
  }),
  reminder: (b) => ({
    subject: `See you tomorrow: ${b.title} at ${b.time}`,
    title: "See you tomorrow",
    intro: ["A quick reminder: your experience is tomorrow. Please be at the meeting point a few minutes before the start."],
    details: true,
    ticket: true,
  }),
  // 3 hours after the experience (server/tours.js sendReviews); also sent once
  // to past guests (scripts/review-requests.mjs). "Yes" opens Tripadvisor,
  // "Not really" a private form on the site, which still links Tripadvisor:
  // asking only happy guests to review is against Tripadvisor's rules.
  review: (b) => ({
    subject: b.title ? `Did you enjoy your ${b.title}?` : "Did you enjoy your time with us?",
    title: b.title ? `Did you enjoy your ${b.title}?` : "Did you enjoy your experience?",
    intro: [
      "Thank you for spending part of your time in Rome with us. We would love to know how it went: one tap is enough.",
    ],
    // With a ticket link the first button opens our own review form, which
    // then offers Tripadvisor to everyone, whatever the stars; the old
    // one-off send to past guests (no booking here) keeps the two buttons.
    choices: reviewUrl(b)
      ? [
        { label: "Leave a short review", url: reviewUrl(b), note: "Two minutes: a few stars and a few words. Other travellers read them on our site before they book." },
        { label: "Review us on Tripadvisor", url: REVIEW_URL, note: "We are a small local team: a review on Tripadvisor helps other travellers find us." },
      ]
      : [
        { label: "Yes, I loved it", url: REVIEW_URL, note: "We are a small local team: a review on Tripadvisor helps other travellers find us." },
        { label: "Not really", url: `${SITE}/feedback/${b.title ? `?experience=${encodeURIComponent(b.title)}` : ""}`, note: "Tell us what went wrong. It comes straight to us and we read every word." },
      ],
    signoff: "Grazie mille,",
    details: false,
  }),
  cancelled: (b, refund) => ({
    subject: `Booking cancelled: ${b.title}, ${longDate(b.date)}`,
    title: "Your booking has been cancelled",
    intro: [
      `Your booking ${b.code} (${b.title}, ${longDate(b.date)} at ${b.time}, ${guestsText(b.guests)}) has been cancelled.`,
      refund > 0
        ? `We have refunded ${euro(refund)} to the card you paid with. Banks usually show it within 5 to 10 working days.`
        : "No refund has been issued for this booking.",
    ],
    details: false,
  }),
};

// The booking's facts, as label/value pairs, shared by both versions.
export const facts = (b) => [
  ["Booking code", b.code],
  ["Experience", b.title],
  ["Date", longDate(b.date)],
  [b.status === "requested" ? "Preferred time" : "Time", b.time],
  ["Guests", String(b.guests)],
  ...(b.extras ? [["Extras", JSON.parse(b.extras).map((x) => x.name).join(", ")]] : []),
  ...(b.participants ? [["Participants", b.participants.split(/\n+/).join("; ")]] : []),
  ...(b.meeting_point ? [["Meeting point", b.meeting_point]] : []),
];
export const money = (b) => [
  ...(b.discount_cents > 0 ? [[`Discount${b.promo_code ? ` (${b.promo_code})` : ""}`, `−${euro(b.discount_cents)}`]] : []),
  ["Total", euro(b.total_cents)],
  ...(b.gift_cents > 0 ? [[`Gift card ${b.gift_code}`, `−${euro(b.gift_cents)}`]] : []),
  ...(b.status === "requested"
    ? [["Authorised on your card, not charged yet", euro(b.deposit_cents)]]
    : dueOnDay(b) === 0
      ? [[b.paid_cents > 0 ? "Paid online" : "Left to pay", euro(b.paid_cents)]]
      : [...(b.paid_cents > 0 ? [["Paid online (deposit)", euro(b.paid_cents)]] : []), ["To pay on the day", euro(dueOnDay(b))]]),
];
export const policy = (b) => `${cancelPolicy(b)} To change or cancel, reply to this email or message us on WhatsApp.`;

function text(b, e) {
  const lines = [`Hi ${firstName(b.name)},`, "", ...e.intro.flatMap((p) => [p, ""])];
  if (e.details) {
    lines.push(...facts(b).map(([k, v]) => `${k}: ${v}`), "");
    lines.push(...money(b).map(([k, v]) => `${k}: ${v}`), "");
    if (e.ticket && ticketUrl(b)) lines.push(`Your ticket (show it on the day, or save it as PDF): ${ticketUrl(b)}`, "");
    lines.push(`Details and map: ${SITE}/experience/${b.slug}/`, "", policy(b), "");
  }
  if (e.choices) lines.push(...e.choices.flatMap((c) => [`${c.label}: ${c.url}`, c.note, ""]));
  if (e.more) {
    lines.push("More time in Rome? We also organise private tours:");
    lines.push(...MORE.filter((m) => m.slug !== b.slug).map((m) => `- ${m.title}: ${m.blurb} ${SITE}/experience/${m.slug}/`), "");
  }
  lines.push(`Questions? Reply to this email or write to us on WhatsApp: ${site.whatsapp} (${whatsappUrl}).`, "", e.signoff ?? "See you in Rome,", "RomeSoMuch", SITE);
  return lines.join("\n");
}

const row = ([k, v], strong = false) => `<tr>
  <td style="padding:7px 0;color:${MUTE};font-size:14px;vertical-align:top;width:42%">${esc(k)}</td>
  <td style="padding:7px 0;color:${INK};font-size:14px;text-align:right;font-weight:${strong ? 700 : 500}">${esc(v)}</td></tr>`;

// Two cards side by side; each cell is 50% wide so it holds on a phone too.
function more(b) {
  const cards = MORE.filter((m) => m.slug !== b.slug);
  const cell = (m) => `<td width="50%" valign="top" style="padding:0 6px">
    <a href="${SITE}/experience/${m.slug}/" style="text-decoration:none;color:${INK}">
      <img src="${SITE}/email/${m.photo}" width="240" alt="${esc(m.title)}" style="display:block;width:100%;max-width:240px;height:auto;border:0;border-radius:10px" />
      <p style="margin:10px 0 4px;font-size:15px;font-weight:700;line-height:1.3">${esc(m.title)}</p>
      <p style="margin:0 0 8px;font-size:13px;line-height:1.45;color:${MUTE}">${esc(m.blurb)}</p>
      <p style="margin:0;font-size:13px;font-weight:700;text-decoration:underline">Book online</p>
    </a></td>`;
  return `<tr><td style="padding:28px 32px 0"><div style="height:1px;background:${HAIR}"></div></td></tr>
    <tr><td style="padding:22px 26px 0">
      <p style="margin:0 6px 4px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:${MUTE};font-weight:700">More time in Rome?</p>
      <p style="margin:0 6px 14px;font-size:18px;font-weight:700;color:${INK}">Private tours with our guides</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cards.map(cell).join("")}</tr></table>
    </td></tr>`;
}

function html(b, e) {
  const card = e.details ? `
    <tr><td style="padding:8px 32px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${HAIR};border-radius:12px">
        <tr><td style="padding:16px 20px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${facts(b).map((f) => row(f)).join("")}</table>
          ${b.meeting_point ? `<p style="margin:6px 0 0;text-align:right"><a href="${mapUrl(b.meeting_point)}" style="color:${INK};font-size:13px">Open in Google Maps</a></p>` : ""}
        </td></tr>
      </table>
    </td></tr>
    <tr><td style="padding:14px 32px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};border-radius:12px">
        <tr><td style="padding:14px 20px">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${money(b).map((m, i, all) => row(m, i === all.length - 1)).join("")}</table>
        </td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="padding:24px 32px 0">
      ${e.ticket && ticketUrl(b) ? `<a href="${esc(ticketUrl(b))}" style="display:inline-block;background:${INK};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:999px">View your ticket</a>
      <p style="margin:12px 0 0"><a href="${SITE}/experience/${esc(b.slug)}/" style="color:${INK};font-size:14px;font-weight:600">See the experience and the map</a></p>`
      : `<a href="${SITE}/experience/${esc(b.slug)}/" style="display:inline-block;background:${INK};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:999px">See the experience and the map</a>`}
    </td></tr>
    <tr><td style="padding:20px 32px 0;color:${MUTE};font-size:13px;line-height:1.5">${esc(policy(b))}</td></tr>` : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="color-scheme" content="light only" /><title>${esc(e.subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f2ee">
<div style="display:none;max-height:0;overflow:hidden">${esc(e.intro[0])}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ee;font-family:${FONT}">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px">
      <tr><td align="center" style="padding:32px 32px 8px"><a href="${SITE}"><img src="${LOGO}" width="150" height="53" alt="RomeSoMuch" style="display:block;border:0" /></a></td></tr>
      <tr><td align="center" style="padding:0 32px"><div style="width:40px;height:3px;background:${GOLD};margin:14px auto 0"></div></td></tr>
      <tr><td style="padding:22px 32px 0;color:${INK}">
        <h1 style="margin:0 0 14px;font-size:24px;line-height:1.2;text-align:center">${esc(e.title)}</h1>
        <p style="margin:0 0 10px;font-size:15px;line-height:1.55">Hi ${esc(firstName(b.name))},</p>
        ${e.intro.map((p) => `<p style="margin:0 0 10px;font-size:15px;line-height:1.55">${esc(p)}</p>`).join("")}
      </td></tr>${card}${e.choices ? `
    <tr><td style="padding:14px 32px 0">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${e.choices.map((c, i) => `
        <td width="50%" valign="top" align="center" style="padding:0 6px">
          <a href="${esc(c.url)}" style="display:block;background:${i === 0 ? INK : "#ffffff"};color:${i === 0 ? "#ffffff" : INK};border:2px solid ${INK};text-decoration:none;font-weight:700;font-size:15px;padding:12px 10px;border-radius:999px">${esc(c.label)}</a>
          <p style="margin:10px 0 0;font-size:12px;line-height:1.45;color:${MUTE}">${esc(c.note)}</p>
        </td>`).join("")}</tr></table>
    </td></tr>` : ""}
      ${e.more ? more(b) : ""}
      <tr><td style="padding:22px 32px 30px;color:${INK};font-size:15px;line-height:1.55">
        Questions? Reply to this email or <a href="${whatsappUrl}" style="color:${INK};font-weight:700">write to us on WhatsApp</a>.<br /><br />${esc(e.signoff ?? "See you in Rome,")}<br /><strong>RomeSoMuch</strong>
      </td></tr>
    </table>
    <p style="margin:16px 0 0;color:${MUTE};font-size:12px;font-family:${FONT}"><a href="${SITE}" style="color:${MUTE}">romesomuch.com</a> · ${esc(site.whatsapp)}</p>
  </td></tr>
</table>
</body></html>`;
}

export const EMAIL_KINDS = Object.keys(KINDS);

export function guestEmail(kind, b, ...extra) {
  const e = KINDS[kind](b, ...extra);
  return { subject: e.subject, text: text(b, e), html: html(b, e) };
}
