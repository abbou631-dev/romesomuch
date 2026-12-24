// /api/tours/*: the site's booking box (availability, hold, confirm), Stripe's
// webhook, and the reminders and review requests run by workers/report-reminder.
// The logic lives in server/tours.js.

import { json, guarded, sameOrigin, same } from "../../../server/common.js";
import { siteApi, webhook, sendReminders, sendReviews } from "../../../server/tours.js";
import { guestReview, publicReviews } from "../../../server/tour-reviews.js";

export async function onRequest({ request, env, params }) {
  const path = [].concat(params.path ?? []);
  // Stripe calls from its own servers, signed with the webhook secret.
  if (path[0] === "stripe" && request.method === "POST") return guarded(() => webhook(request, env));
  if ((path[0] === "reminders" || path[0] === "reviews") && request.method === "POST") {
    if (!env.CRON_KEY || !(await same(request.headers.get("X-Cron-Key") ?? "", env.CRON_KEY))) {
      return json({ error: "Accesso richiesto." }, 401);
    }
    const run = path[0] === "reviews" ? sendReviews : sendReminders;
    return guarded(async () => json(await run(env, new URL(request.url).origin)));
  }
  // Published reviews for an experience page: public and cacheable.
  if (path[0] === "reviews" && request.method === "GET") {
    return guarded(() => publicReviews(env, new URL(request.url).searchParams.get("tour") ?? ""));
  }
  if (!sameOrigin(request)) return json({ error: "Origine non consentita." }, 403);
  // A guest's review, from the link in the review email.
  if (path[0] === "review" && ["GET", "POST"].includes(request.method)) return guarded(() => guestReview(request, env));
  return guarded(() => siteApi(request, env, path));
}
