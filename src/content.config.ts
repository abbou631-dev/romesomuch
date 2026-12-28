import { defineCollection, reference, z } from "astro:content";
import { glob } from "astro/loaders";

const picture = z.union([
  z.object({ photo: z.string() }),
  // A vertical clip, served straight from public/media — Astro does not process video.
  z.object({ video: z.string(), videoPoster: z.string().nullable().default(null) }),
  z.object({ poster: z.string(), tone: z.enum(["ink", "blue", "sun"]) }),
]);

const day = z.string().regex(/^([1-9]|[12]\d|3[01]) (January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d$/);

const experiences = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/experiences" }),
  schema: z.object({
    order: z.number().int(),
    // The city the experience happens in. Left out, it is Rome.
    city: z.enum(["rome", "florence"]).default("rome"),
    title: z.string(),
    // The title in Google's results, which cuts at about 60 characters: the
    // words people search first. Left empty, "<title> in <city>" is used.
    seoTitle: z.string().max(60).optional(),
    category: z.enum(["tours", "food", "activities", "day-trips"]),
    blurb: z.string(),
    // Null only on a partner tour (live price) or a request-only tour (price on request).
    price: z.number().positive().nullable().default(null),
    unit: z.enum(["person", "group"]),
    // A private group priced by size: how many guests the "from" price covers,
    // printed until the live price arrives ("€485 for 2 guests").
    priceFor: z.number().int().positive().nullable().default(null),
    duration: z.number().positive(),
    durationLabel: z.string(),
    maxGuests: z.number().int().positive().nullable().default(null),
    // Youngest age allowed; without it the booking box says "all ages".
    minAge: z.number().int().positive().nullable().default(null),
    languages: z.string().nullable().default(null),
    meetingPoint: z.string().nullable().default(null),
    // Coordinates of the meeting point, "lat,lon". Absent where the experience has
    // no fixed spot — a hotel pickup has nothing to put on a map.
    meetingCoords: z.string().regex(/^-?\d+\.\d+,-?\d+\.\d+$/).nullable().default(null),
    // Flags the card while an experience is worth pointing at. Set by hand, and
    // meant to be taken off by hand — nothing stays new on its own.
    isNew: z.boolean().default(false),
    images: z.array(picture).min(1),
    included: z.array(z.string()).min(1),
    cancellationPolicy: z.string().nullable().default(null),
    // Booked and paid (deposit) on the site: the box reads availability and
    // prices from the CRM's Tour section, keyed by this file's name.
    liveBooking: z.boolean().default(false),
    // Golf cart tours sold through the partner's booking box:
    // the id of the tour in the partner's catalogue.
    golfCart: z.enum(["vip", "night", "oneday"]).nullable().default(null),
    // Tours we arrange ourselves: no online payment, the page takes a request
    // (date, guests, WhatsApp) and the price is given when we answer.
    requestOnly: z.boolean().default(false),
    // The public rating of the studio that runs the experience, copied by hand
    // (checked = the day it was read). The provider is never named on the site.
    // Never in the page's structured data, where Google allows only reviews
    // collected by the site itself. reviews: the key of its guests' reviews in
    // src/data/partner-reviews.json.
    partnerRating: z.object({
      reviews: z.string(),
      site: z.string(),
      rating: z.number().min(1).max(5),
      count: z.number().int().positive(),
      checked: day,
    }).nullable().default(null),
    // The texts of the product page (components/ExperienceShowcase.astro). when
    // also fills the comparison table.
    showcase: z.object({
      when: z.string(),
      points: z.array(z.string()).min(1).max(5),
      // Three promises in the band under the gallery, after length and days.
      strip: z.array(z.object({ title: z.string(), text: z.string() })).length(3),
      // First two rows of the comparison: what you make and work with in a
      // class, how you travel and what you see on a tour.
      compare: z.tuple([z.string(), z.string()]),
      // The experiences it is compared with, by file name.
      versus: z.array(z.string()).max(2),
      story: z.array(z.object({ title: z.string(), text: z.string(), photo: z.string(), alt: z.string() })).min(1),
    }),
  }).refine((d) => d.golfCart !== null || d.requestOnly || d.price !== null, {
    message: "price is required unless golfCart or requestOnly is set",
    path: ["price"],
  }),
});


const journal = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/journal" }),
  schema: z.object({
    // The city the article is about: it is listed only in that city's Journal.
    city: z.enum(["rome", "florence"]).default("rome"),
    title: z.string(),
    // The title in Google's results, which cuts at about 60 characters. The page
    // heading keeps the full title. Left empty, the full title is used.
    seoTitle: z.string().max(60).optional(),
    // The snippet under the title in Google's results, which cuts at about 160
    // characters. Left empty, the excerpt is used: it also fills the cards.
    seoDescription: z.string().max(160).optional(),
    // Printed as written, so one shape only: "3 October 2026".
    date: day,
    // Set only when the facts in the article were checked or changed again. It
    // becomes dateModified for search engines and an "Updated" line on the page.
    updated: day.optional(),
    excerpt: z.string(),
    cover: z.string(),
    // The experiences shown under the article, best fit first. An id that is not
    // in the catalogue fails the build, so a retired tour cannot linger here.
    experiences: z.array(reference("experiences")).max(3).default([]),
  }),
});

export const collections = { experiences, journal };
