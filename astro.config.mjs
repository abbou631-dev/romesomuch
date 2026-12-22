import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import rehypeTrailingSlash from "./src/lib/rehype-trailing-slash.mjs";

// Pages that must not be offered to search engines: the private tools, the
// link-only itinerary page (it carries noindex) and the 404.
const PRIVATE = /^\/(admin|crm|area-clienti|bespoke-itinerary|404)(\/|$)/;

// A city's sections stay out of the sitemap while they are empty: those pages
// carry noindex until the first experience or article is filed under the city.
const filedUnder = (dir, city) =>
  readdirSync(dir).some((f) => f.endsWith(".md") && new RegExp(`^city:\\s*${city}\\s*$`, "m").test(readFileSync(`${dir}/${f}`, "utf8")));
const EMPTY = [];
const hasExperiences = filedUnder("./src/content/experiences", "florence");
const hasArticles = filedUnder("./src/content/journal", "florence");
if (!hasExperiences) EMPTY.push(/^\/florence\/experiences\//);
if (!hasArticles) EMPTY.push(/^\/florence\/journal\/$/);
if (!hasExperiences && !hasArticles) EMPTY.push(/^\/florence\/$/);

export default defineConfig({
  site: "https://romesomuch.com",
  build: { format: "directory" },
  markdown: { rehypePlugins: [rehypeTrailingSlash] },
  integrations: [sitemap({ filter: (page) => {
    const path = new URL(page).pathname;
    return !PRIVATE.test(path) && !EMPTY.some((re) => re.test(path));
  } })],
});
