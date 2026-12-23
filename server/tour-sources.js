// "How did you hear about us?" on the site's booking box (TourBooking.astro):
// stored key → the label the CRM and the owner's email show. Shared by
// server/tours.js and src/lib/crm/tours.ts.
// Where the visit came from, read by the site (Base.astro) from the referrer or
// utm_source of the first page of the visit. The AI assistants come first.
export const VISITS = {
  chatgpt: "ChatGPT", perplexity: "Perplexity", gemini: "Gemini", copilot: "Copilot", claude: "Claude",
  googleads: "Google Ads", google: "Google", bing: "Bing", instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook",
  whatsapp: "WhatsApp", youtube: "YouTube", other: "Altro sito", direct: "Diretto",
};
export const AI_VISITS = ["chatgpt", "perplexity", "gemini", "copilot", "claude"];

export const SOURCES = { instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", whatsapp: "WhatsApp", online: "Online (Google, altri siti)", other: "Altro" };
