// Structured data (schema.org) for Journal articles, so search engines and AI
// assistants can read the article, its date and its questions without guessing.
import { author, postTime, social, type City } from "./site";

const SITE = "https://romesomuch.com";

const ORG = { "@type": "Organization", name: "RomeSoMuch", url: "https://romesomuch.com/", sameAs: social.map((s) => s.url) };

const plain = (md: string) =>
  md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links keep their text
    .replace(/[*_`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();

// The "## Good to know" section: every "### question" and the text under it.
export const faqFromBody = (body = ""): { q: string; a: string }[] => {
  const section = body.split(/^## Good to know\s*$/m)[1];
  if (!section) return [];
  const until = section.split(/^## /m)[0];
  return until
    .split(/^### /m)
    .slice(1)
    .map((block) => {
      const [q, ...rest] = block.split("\n");
      return { q: plain(q), a: plain(rest.join("\n")) };
    })
    .filter((item) => item.q && item.a);
};

// The questions as an FAQPage, or nothing when the page has none.
const faqSchema = (faq: { q: string; a: string }[]) =>
  faq.length
    ? [
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
        },
      ]
    : [];

const isoDate = (date: string) => {
  const t = postTime(date);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : undefined;
};

export const articleSchema = (o: {
  title: string;
  excerpt: string;
  date: string;
  updated?: string;
  url: string;
  image?: string;
  authorImage?: string;
  body?: string;
  city: City;
}) => {
  const words = plain(o.body ?? "").split(" ").filter(Boolean).length;
  const out: object[] = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: o.title,
      description: o.excerpt,
      datePublished: isoDate(o.date),
      dateModified: isoDate(o.updated ?? o.date),
      mainEntityOfPage: o.url,
      url: o.url,
      ...(o.image && { image: [o.image] }),
      author: {
        "@type": "Person",
        name: author.name,
        url: author.url,
        jobTitle: author.role,
        description: author.bio,
        worksFor: ORG,
        sameAs: author.sameAs,
        ...(o.authorImage && { image: o.authorImage }),
      },
      publisher: { ...ORG, logo: { "@type": "ImageObject", url: "https://romesomuch.com/favicon-192.png" } },
      inLanguage: "en",
      wordCount: words,
      about: { "@type": "City", name: o.city.name, sameAs: o.city.wikipedia },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: o.city.id === "rome" ? "Home" : o.city.name, item: `${SITE}${o.city.base}/` },
        { "@type": "ListItem", position: 2, name: "Journal", item: `${SITE}${o.city.base}/journal/` },
        { "@type": "ListItem", position: 3, name: o.title, item: o.url },
      ],
    },
  ];
  out.push(...faqSchema(faqFromBody(o.body)));
  return out;
};

// An experience page: the trip itself, its price when we publish one, the
// breadcrumb. No rating: there are no reviews on the site to back one.
export const experienceSchema = (o: {
  title: string;
  blurb: string;
  url: string;
  image?: string;
  price: number | null;
  unit: "person" | "group";
  durationHours: number;
  categoryName: string;
  categoryUrl: string;
  body?: string;
  city: City;
}) => [
  {
    "@context": "https://schema.org",
    "@type": "TouristTrip",
    name: o.title,
    description: o.blurb,
    url: o.url,
    ...(o.image && { image: [o.image] }),
    touristType: `Visitors to ${o.city.name}`,
    provider: ORG,
    itinerary: { "@type": "City", name: o.city.name, sameAs: o.city.wikipedia },
    ...(o.price !== null && {
      offers: {
        "@type": "Offer",
        price: o.price,
        priceCurrency: "EUR",
        url: o.url,
        availability: "https://schema.org/InStock",
        description: `From €${o.price} per ${o.unit}, ${o.durationHours} hours`,
      },
    }),
  },
  {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: o.city.id === "rome" ? "Home" : o.city.name, item: `${SITE}${o.city.base}/` },
      { "@type": "ListItem", position: 2, name: o.categoryName, item: o.categoryUrl },
      { "@type": "ListItem", position: 3, name: o.title, item: o.url },
    ],
  },
  ...faqSchema(faqFromBody(o.body)),
];
