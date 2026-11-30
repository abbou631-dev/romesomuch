// /w/<subscriber>/<page>?c=<message>: the links the WhatsApp bot sends
// (server/bot.js trackedLink). Records the tap for the CRM's numbers, then
// moves on to the experience page (or the guides) with the usual UTM tags.

const UTM = (campaign) => `utm_source=whatsapp&utm_medium=bot&utm_campaign=${encodeURIComponent(campaign)}`;
// WhatsApp and Facebook fetch every link to draw its preview: not a tap.
const PREVIEW = /whatsapp|facebookexternalhit|facebot|bot|crawler|spider|preview/i;

export async function onRequestGet({ request, env, params, waitUntil }) {
  const [subscriber = "", target = ""] = [].concat(params.path ?? []);
  const url = new URL(request.url);
  const campaign = (url.searchParams.get("c") ?? "chat").replace(/[^\w-]/g, "").slice(0, 30) || "chat";
  if (!/^[a-z0-9-]{1,80}$/.test(target)) return Response.redirect(`${url.origin}/`, 302);
  const to = target === "guides" ? `${url.origin}/guides/?${UTM(campaign)}`
    : target === "all" ? `${url.origin}/experiences/all/?${UTM(campaign)}`
    : `${url.origin}/experience/${target}/?${UTM(campaign)}`;
  if (/^[\w-]{1,64}$/.test(subscriber) && !PREVIEW.test(request.headers.get("User-Agent") ?? "")) {
    waitUntil(env.CRM_DB.prepare("INSERT INTO bot_clicks (subscriber_id, target, campaign) VALUES (?, ?, ?)")
      .bind(subscriber, target, campaign).run().catch((e) => console.log("click not saved", e)));
  }
  return Response.redirect(to, 302);
}
