// /api/bot/*: what ManyChat calls (External Request blocks, header X-Bot-Key)
// and the daily sequence and hourly follow-ups run by workers/report-reminder
// (X-Cron-Key).
// The logic lives in server/bot.js.

import { json, guarded, same } from "../../../server/common.js";
import { saveLead, answer, runSequence, runFollowups, reviewChats, previewNudge, say, fromContact } from "../../../server/bot.js";

const SHAPES = {
  lead: { ok: false, lead_id: 0, has_date: "", tour_title: "", tour_url: "", tour_price: "", availability: "" },
  answer: { reply: "", link: "", link_title: "", handoff: "" },
};

const keyOk = async (request, header, secret) => Boolean(secret) && same(request.headers.get(header) ?? "", secret);

export async function onRequest({ request, env, params }) {
  const [what] = [].concat(params.path ?? []);
  if (request.method !== "POST") return json({ error: "Non trovato." }, 404);
  const origin = new URL(request.url).origin;
  if (what === "sequence") {
    if (!(await keyOk(request, "X-Cron-Key", env.CRON_KEY))) return json({ error: "Accesso richiesto." }, 401);
    return guarded(async () => json(await runSequence(env, origin)));
  }
  if (what === "review" && (await keyOk(request, "X-Cron-Key", env.CRON_KEY))) {
    return guarded(async () => json(await reviewChats(env)));
  }
  if (what === "followup" && (await keyOk(request, "X-Cron-Key", env.CRON_KEY))) {
    return guarded(async () => json(await runFollowups(env, origin)));
  }
  // Without the key: a 401 that still shows the shape of the answer (all
  // empty), so ManyChat's "Test Request" can map the fields before the key
  // is pasted in.
  if (!(await keyOk(request, "X-Bot-Key", env.BOT_KEY))) return json({ error: "Accesso richiesto.", ...SHAPES[what] }, 401);
  const body = fromContact(await request.json().catch(() => ({})));
  if (what === "lead") return guarded(async () => json(await saveLead(env, origin, body)));
  if (what === "answer") return guarded(async () => json(await answer(env, origin, body)));
  // With the bot key: the follow-up for one contact only, to test it.
  if (what === "say" && body.subscriber_id) return guarded(async () => json(await say(env, String(body.subscriber_id), body.text)));
  if (what === "nudge-preview" && body.subscriber_id) return guarded(async () => json(await previewNudge(env, origin, String(body.subscriber_id), body.only)));
  if (what === "followup" && body.subscriber_id) return guarded(async () => json(await runFollowups(env, origin, { only: String(body.subscriber_id) })));
  return json({ error: "Non trovato." }, 404);
}
