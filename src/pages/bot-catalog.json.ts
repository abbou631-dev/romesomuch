// /bot-catalog.json: what the WhatsApp bot (server/bot.js) knows about each
// experience sold on the site — the page's own words, built with the site so
// the bot never drifts from it. Prices, times and seats come live from the CRM.
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { paths } from "../lib/site";

const SITE = "https://romesomuch.com";

export const GET: APIRoute = async () => {
  const experiences = (await getCollection("experiences"))
    .filter((e) => e.data.liveBooking)
    .sort((a, b) => a.data.order - b.data.order)
    .map((e) => ({
      slug: e.id,
      title: e.data.title,
      blurb: e.data.blurb,
      duration: e.data.durationLabel,
      hours: e.data.duration,
      languages: e.data.languages,
      meetingPoint: e.data.meetingPoint,
      included: e.data.included,
      description: (e.body ?? "").trim(),
      url: `${SITE}${paths(e.data.city).experience(e.id)}`,
    }));
  return Response.json(experiences);
};
