// One-off: the Tripadvisor review request (the same "review" email the site
// sends the day after each booking) to past guests, from the local list
// ~/Downloads/RomeSoMuch-clienti-per-recensioni.csv (Bokun + CRM, 27 Nov 2026).
// Only guests whose last tour is already done. Every address sent is written
// to a log next to the CSV, so a run stopped by Resend's daily limit resumes
// where it left off.
//
// Dry run (prints who would get it):  node scripts/review-requests.mjs
// Send:  RESEND_API_KEY=re_... node scripts/review-requests.mjs --send
// (run through esbuild, see the bottom of this file, because of the JSON import)

import { readFileSync, appendFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { guestEmail, FROM } from "../server/tour-emails.js";
import site from "../src/data/site.json";

const CSV = `${homedir()}/Downloads/RomeSoMuch-clienti-per-recensioni.csv`;
const LOG = `${homedir()}/Downloads/RomeSoMuch-recensioni-inviate.log`;
const send = process.argv.includes("--send");
const today = new Date().toISOString().slice(0, 10);

// The list keeps Bokun's product names; guests read the site's.
const NAMES = [
  [/sidecar/i, "Vespa Sidecar Tour"],
  [/vespa/i, "Vespa Tour"],
  [/fiat/i, "Fiat 500 Tour"],
  [/golf cart/i, "Golf Cart Tour"],
  [/micromosaic/i, "Micromosaic Jewelry Workshop"],
  [/mosaic/i, "Roman Mosaic Workshop"],
  [/cooking/i, "Pasta Cooking Class"],
  [/cruise/i, "Exclusive Private Cruise on the Tiber"],
  [/vatican/i, "Vatican Museums Tour"],
  [/colosseum/i, "Colosseum Tour"],
];
function title(tours) {
  const names = [...new Set(tours.split(" + ").map((t) => NAMES.find(([re]) => re.test(t))?.[1]).filter(Boolean))];
  return names.length ? names.join(" and ") : null;
}

const [head, ...rows] = readFileSync(CSV, "utf8").replace(/^﻿/, "").trim().split(/\r?\n/).map((l) => l.split(";"));
const col = (name) => head.indexOf(name);
const done = new Set(existsSync(LOG) ? readFileSync(LOG, "utf8").split("\n").filter(Boolean) : []);
const guests = rows
  .map((r) => ({ name: r[col("Nome")] || "there", email: r[col("Email")].trim().toLowerCase(), date: r[col("Data ultimo tour")], title: title(r[col("Tour")]) }))
  .filter((g) => /@/.test(g.email) && g.date < today && !done.has(g.email));

console.log(`${guests.length} guests to ask (${done.size} already sent, tours before ${today} only)`);
if (!send) {
  for (const g of guests) console.log(`${g.date}  ${g.email}  ${g.title ?? "(generic)"}`);
  process.exit(0);
}
if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY missing");

let sent = 0;
for (const g of guests) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [g.email], reply_to: site.contactEmail, ...guestEmail("review", g) }),
  });
  if (!response.ok) {
    console.log(`stopped at ${g.email}: ${response.status} ${await response.text()}`);
    break;
  }
  appendFileSync(LOG, `${g.email}\n`);
  sent++;
  await new Promise((r) => setTimeout(r, 600)); // Resend allows 2 requests a second
}
console.log(`sent ${sent} of ${guests.length}`);

// Run with: npx esbuild scripts/review-requests.mjs --bundle --platform=node --format=esm --outfile=/tmp/rr.mjs && node /tmp/rr.mjs [--send]
