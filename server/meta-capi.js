// Meta Conversions API: a confirmed booking is reported from the server too,
// so ads learn from bookings the browser pixel misses (blocked scripts, a
// payment that ended on another page, a tab closed before the thank-you).
// Only for guests who accepted advertising cookies on the site: the booking
// box sends `ads` only then (window.rsmAds in src/components/Consent.astro),
// and hold() keeps it in the Stripe payment's metadata until the payment
// succeeds. event_id is the booking code, the same eventID the browser's
// Purchase carries, so Meta counts the booking once.
//
// Needs the Pages secret META_CAPI_TOKEN (Events Manager → dataset
// RSM NEW WEBSITE → Settings → Conversions API → Generate access token).
// Without it nothing is sent.

import site from "../src/data/site.json";

const GRAPH = "https://graph.facebook.com/v24.0";

const sha256 = async (value) => {
  const clean = String(value ?? "").trim().toLowerCase();
  if (!clean) return undefined;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clean));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

// What hold() stores on the payment: short keys, Stripe allows 500 characters a value.
export function adsMetadata(body, request) {
  const ads = body?.ads;
  if (!ads || typeof ads !== "object") return {};
  const clip = (v, n) => String(v ?? "").slice(0, n) || undefined;
  return {
    ads: "1",
    fbp: /^fb\.\d\.\d+\.\d+$/.test(ads.fbp ?? "") ? ads.fbp : undefined,
    fbc: /^fb\.\d\.\d+\.[\w-]+$/.test(ads.fbc ?? "") ? clip(ads.fbc, 400) : undefined,
    ip: clip(request?.headers.get("CF-Connecting-IP"), 64),
    ua: clip(request?.headers.get("User-Agent"), 480),
  };
}

// The booking as Meta's Purchase event. Phone is sent as digits with the
// country code, as Meta asks.
async function purchaseEvent(booking, meta, origin) {
  const [first, ...rest] = String(booking.name ?? "").trim().split(/\s+/);
  const user = {
    em: [await sha256(booking.email)].filter(Boolean),
    ph: [await sha256(String(booking.phone ?? "").replace(/\D/g, ""))].filter(Boolean),
    fn: [await sha256(first)].filter(Boolean),
    ln: [await sha256(rest.join(" "))].filter(Boolean),
    external_id: [await sha256(booking.email)].filter(Boolean),
    client_ip_address: meta.ip,
    client_user_agent: meta.ua,
    fbp: meta.fbp,
    fbc: meta.fbc,
  };
  return {
    event_name: "Purchase",
    event_time: Math.floor(Date.now() / 1000),
    event_id: booking.code,
    action_source: "website",
    event_source_url: `${origin}/experience/${booking.slug}/`,
    user_data: Object.fromEntries(Object.entries(user).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))),
    custom_data: {
      currency: "EUR",
      value: booking.total_cents / 100,
      content_type: "product",
      content_ids: [booking.slug],
      order_id: booking.code,
      num_items: booking.guests,
    },
  };
}

// Never throws: a booking is confirmed whether or not Meta hears about it.
export async function reportPurchase(env, booking, intent, origin) {
  const meta = intent?.metadata ?? {};
  if (!env.META_CAPI_TOKEN || meta.ads !== "1" || !site.metaPixelId) return false;
  try {
    const response = await fetch(`${GRAPH}/${site.metaPixelId}/events?access_token=${encodeURIComponent(env.META_CAPI_TOKEN)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: [await purchaseEvent(booking, meta, origin)] }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) console.log("meta capi", response.status, (await response.text()).slice(0, 300));
    return response.ok;
  } catch (error) {
    console.log("meta capi", error?.message);
    return false;
  }
}
