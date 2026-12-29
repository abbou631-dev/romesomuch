import site from "../data/site.json";

export type CategorySlug = "all" | "tours" | "food" | "activities" | "day-trips";

export const categories = site.categories as { slug: CategorySlug; name: string; blurb: string }[];
export const topPicks = site.topPicks as string[];
export const cancellationDefault = site.cancellationDefault as string;
export const contactEmail = site.contactEmail as string;
// The brand's own profiles: linked in the footer and given to search engines as sameAs,
// so they know the site and the accounts are one RomeSoMuch.
export const social = site.social as { name: string; url: string }[];
// Who signs the Journal: the byline, the About page and the articles' schema.
export const author = site.author as { name: string; role: string; bio: string; url: string; sameAs: string[] };
export const whatsapp = site.whatsapp as string;
// A pixel id is public by nature: it ships in the page for anyone to read. It
// lives here, not in a secret, and an empty value simply loads no pixel at all.
export const metaPixelId = (site.metaPixelId ?? "") as string;
/** Google Ads conversions by event name, as "AW-<id>/<label>". Empty: no Google tag. */
export const googleAds = (site.googleAds ?? {}) as Record<string, string>;
export const legal = site.legal as unknown as Record<string, LegalDoc>;

export type LegalDoc = { t: string; l: string; u: string; s: [string, string][] };

// Journal dates are written the way they are read — "19 September 2026" — so
// sorting needs them parsed. An unreadable date sorts last rather than throwing,
// because a typo in the CMS should not take the page down.
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

export const postTime = (date: string) => {
  const [day, month, year] = date.trim().split(/\s+/);
  const index = MONTHS.indexOf((month ?? "").toLowerCase());
  if (index < 0 || !Number(day) || !Number(year)) return -Infinity;
  return Date.UTC(Number(year), index, Number(day));
};

export const newestFirst = <T extends { data: { date: string } }>(posts: T[]) =>
  [...posts].sort((a, b) => postTime(b.data.date) - postTime(a.data.date));

// An experience books itself only when the site sells it (liveBooking, set up
// in the CRM's Tour section). Everything else takes a request instead, and the
// page has to say so rather than promising instant confirmation.
export const hasLiveCalendar = (d: { liveBooking?: boolean }) => Boolean(d.liveBooking);

// Country codes for the phone fields on the booking boxes, most frequent visitors first.
export const phoneCodes: [string, string][] = [
  ["+1", "US/CA"], ["+44", "GB"], ["+39", "IT"], ["+61", "AU"], ["+353", "IE"], ["+49", "DE"], ["+33", "FR"],
  ["+34", "ES"], ["+31", "NL"], ["+41", "CH"], ["+43", "AT"], ["+32", "BE"], ["+351", "PT"], ["+46", "SE"],
  ["+47", "NO"], ["+45", "DK"], ["+48", "PL"], ["+55", "BR"], ["+52", "MX"], ["+54", "AR"], ["+57", "CO"],
  ["+64", "NZ"], ["+27", "ZA"], ["+971", "AE"], ["+972", "IL"], ["+91", "IN"], ["+65", "SG"], ["+81", "JP"],
  ["+82", "KR"], ["+86", "CN"],
];
// "US/CA" as flag emoji. Windows has no flag glyphs and shows the letters instead.
export const flags = (regions: string) =>
  regions.replace("/", "").replace(/[A-Z]/g, (l) => String.fromCodePoint(0x1f1e6 + l.charCodeAt(0) - 65));

export const categoryName = (slug: string) =>
  categories.find((c) => c.slug === slug)?.name ?? slug;

// Whole euros stay whole (€90); cents always show two digits (€578.50).
export const money = (n: number) => `€${Number.isInteger(n) ? n : n.toFixed(2)}`;

export const total = (price: number, unit: "person" | "group", guests: number) =>
  unit === "group" ? price : price * guests;

// Nav and category rails only show a category once something is filed under it,
// so an empty catalogue slot never becomes a dead link.
export const liveCategories = (used: Iterable<string>) => {
  const filled = new Set(used);
  return categories.filter((c) => c.slug === "all" || filled.has(c.slug));
};

// Cards want a still: if the gallery opens on a video, fall through to the first photo
// so the rails keep serving optimised images.
export const cardImage = <T extends object>(images: T[]): T =>
  images.find((i) => "photo" in i) ?? images[0];

// Filter chips are built from the catalogue on the page, not hard-coded: a band with
// nothing in it is dropped, so the bar never offers a filter that returns an empty grid.
export type Band = { value: string; label: string; min: number; max: number };

const priceBands: Band[] = [
  { value: "lt100", label: "Under €100", min: 0, max: 99.99 },
  { value: "100-200", label: "€100–200", min: 100, max: 200 },
  { value: "200-500", label: "€200–500", min: 200.01, max: 500 },
  { value: "gt500", label: "Over €500", min: 500.01, max: Infinity },
];

const lengthBands: Band[] = [
  { value: "lt2", label: "Up to 2h", min: 0, max: 2 },
  { value: "half", label: "Half day", min: 2.01, max: 4 },
  { value: "full", label: "Full day", min: 4.01, max: Infinity },
];

const live = (bands: Band[], values: number[]) =>
  bands.filter((b) => values.some((v) => v >= b.min && v <= b.max));

export const bandsFor = (values: number[], kind: "price" | "length") =>
  live(kind === "price" ? priceBands : lengthBands, values);

// The experiences an article sells, best fit first, at most three: the ones its
// frontmatter names, else the ones its text links to, else the top picks. Only
// ids still in the catalogue survive, so the box never points at a retired tour.
export const experienceIdsFor = (
  post: { body?: string; data: { experiences: { id: string }[] } },
  catalogue: Set<string>,
) => {
  const named = post.data.experiences.map((e) => e.id);
  const linked = [...(post.body ?? "").matchAll(/\]\((?:\/[a-z]+)?\/experience\/([a-z0-9-]+)\/?\)/g)].map((m) => m[1]);
  const pick = (ids: string[]) => [...new Set(ids)].filter((id) => catalogue.has(id)).slice(0, 3);
  return [named, linked, topPicks].map(pick).find((ids) => ids.length > 0) ?? [];
};

// One site, two cities. Rome owns the bare paths it has always had (/, /journal/,
// /experience/<id>/), so no Rome URL ever moves; every other city lives under its
// own prefix (/florence/...). An experience or an article belongs to one city,
// set in its frontmatter, and only ever shows on that city's pages.
export type CityId = "rome" | "florence";

export type City = {
  id: CityId;
  name: string;
  brand: string;
  // The path prefix: "" for Rome, "/florence" for Florence.
  base: string;
  wikipedia: string;
};

export const cities: Record<CityId, City> = {
  rome: { id: "rome", name: "Rome", brand: "RomeSoMuch", base: "", wikipedia: "https://en.wikipedia.org/wiki/Rome" },
  florence: { id: "florence", name: "Florence", brand: "FlorenceSoMuch", base: "/florence", wikipedia: "https://en.wikipedia.org/wiki/Florence" },
};

export const cityList = Object.values(cities);

// The [...city] route parameter: undefined for Rome, "florence" for Florence.
export const cityParam = (c: City) => (c.base ? c.base.slice(1) : undefined);

// Which city a page belongs to, read from its path. Pages shared by both
// cities (About, Contact, Legal…) fall back to Rome.
export const cityOfPath = (path: string) =>
  cityList.find((c) => c.base && (path === c.base || path.startsWith(`${c.base}/`))) ?? cities.rome;

export const paths = (city: CityId) => {
  const b = cities[city].base;
  return {
    home: `${b}/`,
    category: (slug: string) => `${b}/experiences/${slug}/`,
    experience: (id: string) => `${b}/experience/${id}/`,
    journal: `${b}/journal/`,
    article: (id: string) => `${b}/journal/${id}/`,
  };
};

export const inCity = (city: CityId) => (entry: { data: { city: CityId } }) => entry.data.city === city;
