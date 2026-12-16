// Run every minute: the WhatsApp follow-ups and the blog articles Claude is writing; at 2:00 UTC the review of the
// day's WhatsApp chats; every hour, the review requests; every night, fresh metrics for every video; every morning,
// the day-before emails of tour bookings; every afternoon, the WhatsApp
// sequence; on the 1st, the
// reminder "last month's reports are ready, check them and press Manda" (it
// only reminds; the recaps themselves leave from the CRM).

const monthName = (period) =>
  new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${period}-01T00:00:00Z`));

// Every night: fresh metrics for every video. The CRM reads about a dozen
// per request, so it is asked again until nothing is left.
async function refreshMetrics(env) {
  let total = 0;
  for (let round = 0; round < 30; round++) {
    const response = await fetch(`${env.SITE}/api/crm/refresh`, {
      method: "POST",
      headers: { "X-Cron-Key": env.CRON_KEY, Origin: env.SITE, "Content-Type": "application/json" },
      body: "{}",
    });
    if (!response.ok) return console.log("refresh failed", response.status, await response.text());
    const { updated } = await response.json();
    if (!updated) break;
    total += updated;
  }
  console.log("metrics refreshed", total);
}

// Every morning: the day-before email to everyone booked on a tour tomorrow
// (server/tours.js does the work; this only rings the bell).
async function tourReminders(env) {
  const response = await fetch(`${env.SITE}/api/tours/reminders`, {
    method: "POST",
    headers: { "X-Cron-Key": env.CRON_KEY, Origin: env.SITE },
  });
  console.log("tour reminders", response.status, await response.text());
}

// Every hour: the Tripadvisor review request to guests whose experience
// ended 3 hours ago (server/tours.js sendReviews).
async function tourReviews(env) {
  const response = await fetch(`${env.SITE}/api/tours/reviews`, {
    method: "POST",
    headers: { "X-Cron-Key": env.CRON_KEY, Origin: env.SITE },
  });
  console.log("tour reviews", response.status, await response.text());
}

// Every afternoon in Rome (16:00 UTC: 17/18 in Rome, morning in New York and
// California): the WhatsApp messages due today to the followers coming to
// Rome (server/bot.js), a batch per call until none is left.
async function whatsappSequence(env) {
  for (let round = 0; round < 20; round++) {
    const response = await fetch(`${env.SITE}/api/bot/sequence`, {
      method: "POST",
      headers: { "X-Cron-Key": env.CRON_KEY, Origin: env.SITE },
    });
    const text = await response.text();
    console.log("whatsapp sequence", response.status, text.slice(0, 500));
    if (!response.ok || !JSON.parse(text).more) break;
  }
}

// Every minute: takes the blog articles Claude finished writing in the
// Message Batches API and sends the next step (server/blog.js advanceAll).
async function blogBatches(env) {
  const response = await fetch(`${env.SITE}/api/crm/blog-batches`, {
    method: "POST",
    headers: { "X-Cron-Key": env.CRON_KEY, Origin: env.SITE },
  });
  if (!response.ok) console.log("blog batches", response.status, await response.text());
}

// Every hour: one nudge to the WhatsApp followers who stopped answering a
// few hours ago (server/bot.js).
async function whatsappFollowups(env) {
  const response = await fetch(`${env.SITE}/api/bot/followup`, {
    method: "POST",
    headers: { "X-Cron-Key": env.CRON_KEY, Origin: env.SITE },
  });
  console.log("whatsapp followups", response.status, (await response.text()).slice(0, 500));
}

// Every night: Claude rereads the day's WhatsApp chats and updates the
// bot's selling lessons (server/bot.js reviewChats).
async function whatsappReview(env) {
  const response = await fetch(`${env.SITE}/api/bot/review`, {
    method: "POST",
    headers: { "X-Cron-Key": env.CRON_KEY, Origin: env.SITE },
  });
  console.log("whatsapp review", response.status, (await response.text()).slice(0, 500));
}

export default {
  // One cron every minute (the account's cron triggers are limited): the
  // WhatsApp follow-ups every minute, the rest on the hour, picked by the
  // hour in UTC.
  async scheduled(event, env) {
    const at = new Date(event.scheduledTime);
    const hour = at.getUTCHours();
    // A failed follow-up run must not stop the daily jobs.
    await whatsappFollowups(env).catch((e) => console.log("whatsapp followups failed", e));
    await blogBatches(env).catch((e) => console.log("blog batches failed", e));
    if (at.getUTCMinutes() !== 0) return;
    await tourReviews(env).catch((e) => console.log("tour reviews failed", e));
    if (hour === 2) return whatsappReview(env);
    if (hour === 3) return refreshMetrics(env);
    if (hour === 8) return tourReminders(env);
    if (hour === 16) return whatsappSequence(env);
    if (hour !== 7 || at.getUTCDate() !== 1) return;
    const now = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(event.scheduledTime).slice(0, 7);
    const [y, m] = now.split("-").map(Number);
    const period = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
    const { n } = await env.CRM_DB.prepare(
      `SELECT count(*) AS n FROM clients c WHERE c.status = 'attivo'
         AND EXISTS (SELECT 1 FROM client_users WHERE client_id = c.id AND status = 'approvato')
         AND NOT EXISTS (SELECT 1 FROM monthly_reports WHERE client_id = c.id AND period = ?)`,
    ).bind(period).first();
    if (!n) return console.log("no reports due for", period);
    const sent = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "RomeSoMuch CRM <forms@romesomuch.com>",
        to: [env.NOTIFY],
        subject: `Promemoria: manda i report di ${monthName(period)}`,
        text: `Ciao!\n\nOggi è il primo del mese: i report di ${monthName(period)} sono pronti per ${n} ${n === 1 ? "cliente" : "clienti"}.\n\nControlla l'anteprima e premi Manda:\n${env.CRM_URL}?mese=${period}\n\nRomeSoMuch CRM`,
      }),
    });
    console.log("reminder", period, n, sent.status, sent.ok ? "" : await sent.text());
  },
};
