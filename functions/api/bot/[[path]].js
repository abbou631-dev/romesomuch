// /api/bot/*: what ManyChat calls (External Request blocks, header X-Bot-Key)
// and the morning sequence run by workers/report-reminder (X-Cron-Key).
// The logic lives in server/bot.js.

import { json, guarded, same } from "../../../server/common.js";
import { saveLead, answer, runSequence } from "../../../server/bot.js";

const keyOk = async (request, header, secret) => Boolean(secret) && same(request.headers.get(header) ?? "", secret);

export async function onRequest({ request, env, params }) {
  const [what] = [].concat(params.path ?? []);
  if (request.method !== "POST") return json({ error: "Non trovato." }, 404);
  const origin = new URL(request.url).origin;
  if (what === "sequence") {
    if (!(await keyOk(request, "X-Cron-Key", env.CRON_KEY))) return json({ error: "Accesso richiesto." }, 401);
    return guarded(async () => json(await runSequence(env, origin)));
  }
  if (!(await keyOk(request, "X-Bot-Key", env.BOT_KEY))) return json({ error: "Accesso richiesto." }, 401);
  const body = await request.json().catch(() => ({}));
  if (what === "lead") return guarded(async () => json(await saveLead(env, origin, body)));
  if (what === "answer") return guarded(async () => json(await answer(env, origin, body)));
  return json({ error: "Non trovato." }, 404);
}
