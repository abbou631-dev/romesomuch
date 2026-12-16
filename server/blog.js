// Journal articles written from the CRM (#/blog, src/lib/crm/blog.ts).
// Anyone in the team gives an Instagram caption and a few photos; Claude writes
// the article, checking addresses and hours on the web; the author asks for a
// review; the owner publishes it. Publishing commits the article and its photos
// to a journal/<slug> branch and opens a PR: .github/workflows/journal-pr.yml
// builds it and merges it, and Pages deploys main as usual.
import Anthropic from "@anthropic-ai/sdk";
import { Invalid, json } from "./common.js";
import { mail } from "./access.js";

const MODEL = "claude-opus-5-5";
const MAX_IMAGES = 10;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const REPO = (env) => env.GITHUB_REPO ?? "abbou631-dev/romesomuch";
const notifyTo = (env) => env.CRM_NOTIFY ?? "romesomuch@gmail.com";

export const STATUS = new Set(["bozza", "revisione", "modifiche", "pubblicazione", "pubblicato"]);
// What the author may still change: a post sent for publishing belongs to GitHub.
const editable = (post) => ["bozza", "revisione", "modifiche"].includes(post.status);
const FIELDS = ["topic", "caption", "post_url", "notes", "slug", "title", "seo_title", "seo_description", "excerpt", "body", "experiences", "sources"];
const LIMITS = { topic: 200, title: 200, seo_title: 60, seo_description: 160, excerpt: 400, slug: 80, body: 60000, caption: 5000, notes: 5000, sources: 20000 };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const by = (session) => (session.role === "team" ? session.name || session.email : "owner");

async function load(env, id) {
  const db = env.CRM_DB;
  const post = await db.prepare("SELECT * FROM blog_posts WHERE id = ?").bind(id).first();
  if (!post) return null;
  const { results } = await db.prepare("SELECT id, position, alt, credit, mime FROM blog_images WHERE post_id = ? ORDER BY position").bind(id).all();
  return { ...post, images: results };
}

function clean(body) {
  const row = {};
  for (const key of FIELDS) {
    if (!(key in (body ?? {}))) continue;
    const text = body[key] == null ? "" : String(body[key]).trim();
    if (LIMITS[key] && text.length > LIMITS[key]) throw new Invalid(`${key}: massimo ${LIMITS[key]} caratteri.`);
    row[key] = text || null;
  }
  if (row.slug && !SLUG.test(row.slug)) throw new Invalid("Slug: solo lettere minuscole, numeri e trattini (es. best-pizza-trastevere).");
  if (row.post_url && !/^https?:\/\/\S+$/i.test(row.post_url)) throw new Invalid("Link del post non valido.");
  return row;
}

// ---- images ------------------------------------------------------------------------

async function addImages(env, postId, request) {
  const form = await request.formData();
  const files = form.getAll("file").filter((f) => f instanceof File && f.size);
  // The browser also sends a small copy of each photo, in the same order: Claude
  // reads that one (fewer tokens), the site gets the full one.
  const smalls = form.getAll("small");
  if (!files.length) throw new Invalid("Nessuna foto.");
  const db = env.CRM_DB;
  const { n, top } = await db.prepare("SELECT count(*) AS n, coalesce(max(position), 0) AS top FROM blog_images WHERE post_id = ?").bind(postId).first();
  if (n + files.length > MAX_IMAGES) throw new Invalid(`Massimo ${MAX_IMAGES} foto per articolo.`);
  let position = top;
  for (const [i, file] of files.entries()) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Invalid("Solo foto JPEG, PNG o WebP.");
    if (file.size > MAX_IMAGE_BYTES) throw new Invalid("Una foto supera 4 MB.");
    const key = `blog/${crypto.randomUUID()}`;
    await env.CRM_FILES.put(key, file.stream());
    const small = smalls[i];
    if (small instanceof File && small.type === "image/jpeg" && small.size && small.size < 1024 * 1024) await env.CRM_FILES.put(`${key}.small`, small.stream());
    position += 1;
    await db.prepare("INSERT INTO blog_images (post_id, position, file_key, mime) VALUES (?, ?, ?, ?)").bind(postId, position, key, file.type).run();
  }
  await renumber(env, postId);
}

// Positions stay 1..n in order, so ![...](foto-N) in the text keeps its meaning
// only while the order does not change: moving a photo rewrites the text too.
async function renumber(env, postId, order) {
  const db = env.CRM_DB;
  const { results } = await db.prepare("SELECT id, position FROM blog_images WHERE post_id = ? ORDER BY position, id").bind(postId).all();
  const ids = order ?? results.map((r) => r.id);
  const before = new Map(results.map((r) => [r.id, r.position]));
  const map = new Map();
  ids.forEach((id, i) => map.set(before.get(id), i + 1));
  await db.batch(ids.map((id, i) => db.prepare("UPDATE blog_images SET position = ? WHERE id = ?").bind(i + 1, id)));
  const post = await db.prepare("SELECT body FROM blog_posts WHERE id = ?").bind(postId).first();
  if (!post?.body) return;
  // A photo that is gone loses its line in the text.
  const body = post.body
    .replace(/^!\[[^\]]*\]\(foto-(\d+)\)\n?(?:\*Photo:[^\n]*\*\n?)?/gm, (line, n) => (map.has(Number(n)) ? line : ""))
    .replace(/\(foto-(\d+)\)/g, (all, n) => (map.has(Number(n)) ? `(foto-${map.get(Number(n))})` : all));
  if (body !== post.body) await db.prepare("UPDATE blog_posts SET body = ? WHERE id = ?").bind(body, postId).run();
}

async function imageFile(env, imageId) {
  const image = await env.CRM_DB.prepare("SELECT * FROM blog_images WHERE id = ?").bind(imageId).first();
  if (!image) return json({ error: "Non trovato." }, 404);
  const body = await env.CRM_FILES.get(image.file_key, "stream");
  if (!body) return json({ error: "File non trovato." }, 404);
  return new Response(body, { headers: { "Content-Type": image.mime, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}

const base64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

// ---- writing -------------------------------------------------------------------------

const SYSTEM = `You write articles for the Journal of RomeSoMuch (romesomuch.com), a Rome travel brand that runs its own tours, food experiences and classes and posts short videos about places in Rome on Instagram and TikTok.

You get one of our social posts: its caption, sometimes extra notes from the team, and the photos we will publish with the article. Write the Journal article that post deserves, in English.

How a Journal article reads
- A short scene-setting intro (two short paragraphs): where this is, who it is for, what we checked. No "In this article", no "Whether you are...".
- Then one "## " section per place the post is about (a single-place post gets a few "## " sections about it instead: what to order, when to go, how it works).
- Every place section ends with its address line exactly in this shape: **Via Example 12, 00186 Rome** · [Website](official url)
- When useful, end with "## Good to know" followed by "### " questions a visitor would search, each answered in two or three sentences, facts only.
- Voice: concrete, dry, useful. Short sentences. No superlatives the facts do not earn, no exclamation marks, no emoji, no hashtags. The caption is the brief, not the text: expand it, never paste it or its slang.
- Length: as long as the facts allow, usually 600 to 1,200 words. Do not pad.

Facts
- Every address, opening day, opening hour, price and website must come from the place's official website or its Google Maps / official listing. Use web search to check each one. The caption and the photos are not sources for addresses or hours.
- Anything you cannot verify is left out, not softened ("reportedly", "it is said").
- Never invent proof: no ratings, review quotes, visitor numbers or awards unless a source you read states them, and then say whose.
- Prices and hours change: when you give them, they are what the official source says today.

Photos
- The first photo is the article's cover, shown above the text. Do not put it in the body.
- Place each other photo once in the body, where it fits, on its own line as ![alt text](foto-N) with N its number (2, 3...). Look at each one to write the alt text (what it shows, with the place's name) and to decide where it goes. Do not write photo credits: they are added separately.
- A photo that shows nothing related to the article can stay out of the body.

Links
- Link to one or two of our own pages only when it genuinely helps the reader (a Journal article on the same area or topic, or one of our experiences), with a relative link like [our Vespa tour](/experience/vespa-tour/) or [where to eat near the Pantheon](/journal/where-to-eat-near-the-pantheon/). Use only pages listed in the site map you are given.

When you are done, call save_article once with the finished article. Put in "sources" a plain list of what you checked and where (one line per fact or place, with the URL), and on its own lines anything from the caption you left out because it could not be verified.`;

const TOOL = (experienceIds) => ({
  name: "save_article",
  description: "Save the finished Journal article. Call it once, at the end.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["slug", "title", "seo_title", "seo_description", "excerpt", "body", "experiences", "image_alts", "sources"],
    properties: {
      slug: { type: "string", description: "URL slug, lowercase words joined by hyphens, short and descriptive, like the searches people type (e.g. best-carbonara-in-trastevere). It becomes /journal/<slug>/." },
      title: { type: "string", description: "The page heading. Plain, specific, no clickbait." },
      seo_title: { type: "string", description: "Title for Google, at most 60 characters. Same as the title when the title fits in 60." },
      seo_description: { type: "string", description: "Google snippet, at most 160 characters." },
      excerpt: { type: "string", description: "One sentence shown on the Journal cards." },
      body: { type: "string", description: "The article in Markdown, without frontmatter and without the title, photos as ![alt](foto-N)." },
      experiences: {
        type: "array", items: experienceIds.length ? { type: "string", enum: experienceIds } : { type: "string" },
        description: "Up to 3 of our experience ids that suit a reader of this article, best fit first. Empty if none fits.",
      },
      image_alts: { type: "array", items: { type: "string" }, description: "Alt text for every photo, in order, starting with the cover." },
      sources: { type: "string", description: "What was checked and where (URLs), then what was left out and why." },
    },
  },
});

const todayLong = () => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" }).format(new Date());

// The site map: our articles and experiences, as /llms.txt lists them.
async function siteMap(origin) {
  const text = await fetch(`${origin}/llms.txt`).then((r) => (r.ok ? r.text() : "")).catch(() => "");
  const experienceIds = [...text.matchAll(/\/experience\/([a-z0-9-]+)\//g)].map((m) => m[1]);
  const journalSlugs = [...text.matchAll(/\/journal\/([a-z0-9-]+)\//g)].map((m) => m[1]);
  return { text, experienceIds: [...new Set(experienceIds)], journalSlugs };
}

// US dollars at list prices for Claude Opus 5.5 through the Message Batches API:
// half of $4 / $20 per million tokens in / out (cache writes 1.25x, cache reads
// $0.20, before the discount); web searches $10 per 1,000 at full price; fetches free.
const cost = (s) => Math.round((s.input * 4 + s.cacheWrite * 5 + s.cacheRead * 0.2 + s.output * 20) / 2e4 + s.searches) / 100;
const MAX_ROUNDS = 6;
// The conversation with Claude between batches, kept 3 days.
const runKey = (id) => `blog-run/${id}`;

const anthropic = (env) => {
  if (!env.ANTHROPIC_API_KEY) throw new Invalid("Manca la chiave ANTHROPIC_API_KEY sul server.");
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1 });
};

const tools = (experienceIds) => [
  { type: "web_search_20260318", name: "web_search", max_uses: 15 },
  // An official page's hours and address fit in far less; a huge page would
  // otherwise be paid for at every step that follows.
  { type: "web_fetch_20260318", name: "web_fetch", max_uses: 15, max_content_tokens: 10000 },
  TOOL(experienceIds),
];

// The first message: photos (the small copy made for Claude when there is one),
// the site map and the post; for a rewrite, the draft and what to change.
async function firstMessage(env, origin, post, instruction) {
  const { results: images } = await env.CRM_DB.prepare("SELECT * FROM blog_images WHERE post_id = ? ORDER BY position").bind(post.id).all();
  if (!images.length) throw new Invalid("Carica almeno una foto (la prima è la copertina).");
  const site = await siteMap(origin);

  // A rewrite whose photos already have alt texts sends those texts instead of
  // the photos: the draft already places them, and photos are the heaviest input.
  const rewrite = Boolean(post.body && (instruction || post.review_note));
  const described = rewrite && images.every((image) => image.alt);
  const content = [];
  for (const image of images) {
    const label = image.position === 1 ? "Photo 1 (cover)" : `Photo ${image.position}`;
    if (described) {
      content.push({ type: "text", text: `${label}: ${image.alt}` });
      continue;
    }
    const small = await env.CRM_FILES.get(`${image.file_key}.small`, "arrayBuffer");
    const buffer = small ?? await env.CRM_FILES.get(image.file_key, "arrayBuffer");
    if (!buffer) continue;
    content.push({ type: "text", text: `${label}:` });
    content.push({ type: "image", source: { type: "base64", media_type: small ? "image/jpeg" : image.mime, data: base64(buffer) } });
  }
  const brief = [
    `Today is ${todayLong()}.`,
    "",
    "# Our site map (romesomuch.com/llms.txt)",
    site.text || "(not available)",
    "",
    "# The post",
    post.topic ? `Title or subject given by the team (in their words, maybe Italian; it is the subject, you choose the final English title): ${post.topic}` : "",
    post.post_url ? `Link: ${post.post_url}` : "",
    "Description (often the Instagram caption, maybe in Italian):",
    post.caption,
    post.notes ? `\nNotes from the team (they were there, these are facts):\n${post.notes}` : "",
  ];
  // A rewrite: the current draft and what to change. The review note from the
  // owner, if any, comes along.
  if (rewrite) {
    brief.push("", "# The current draft", `Title: ${post.title ?? ""}`, "", post.body, "",
      "# What to change", [post.review_note, instruction].filter(Boolean).join("\n"),
      "", "Keep what is right, change what is asked, check any new fact the same way.");
  }
  content.push({ type: "text", text: brief.filter((l) => l !== null).join("\n") });
  return { messages: [{ role: "user", content }], experienceIds: site.experienceIds, journalSlugs: site.journalSlugs };
}

// One step of the writing goes to the Message Batches API (half price, done in
// minutes, at worst hours). The cron (workers/report-reminder) and the open
// post page call advance(), which takes the result and sends the next step.
async function submit(env, id, run) {
  await env.CRM_FILES.put(runKey(id), JSON.stringify(run), { expirationTtl: 3 * 86400 });
  const batch = await anthropic(env).messages.batches.create({
    requests: [{
      custom_id: `blog-${id}-${run.round}`,
      params: {
        model: MODEL,
        max_tokens: 64000,
        output_config: { effort: "high" },
        // Every search step re-reads the photos, the site map and what was found
        // so far: cached, those cost a twentieth of the input price.
        cache_control: { type: "ephemeral" },
        ...(run.container ? { container: run.container } : {}),
        system: SYSTEM,
        tools: tools(run.experienceIds),
        messages: run.messages,
      },
    }],
  });
  await env.CRM_DB.prepare("UPDATE blog_posts SET batch_id = ?, error = NULL WHERE id = ?").bind(batch.id, id).run();
}

async function generate(env, origin, id, instruction) {
  const post = await load(env, id);
  if (!post) throw new Invalid("Articolo non trovato.");
  if (!editable(post)) throw new Invalid("L'articolo è già stato mandato al sito.");
  if (post.batch_id) throw new Invalid("Claude sta già scrivendo questo articolo.");
  try {
    const first = await firstMessage(env, origin, post, instruction);
    await submit(env, id, {
      ...first, origin, round: 0, container: null,
      keepAlts: Boolean(instruction || post.review_note),
      spent: { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, searches: 0 },
    });
  } catch (error) {
    await env.CRM_DB.prepare("UPDATE blog_posts SET error = ? WHERE id = ?").bind(String(error?.message ?? error).slice(0, 500), id).run();
    throw error;
  }
  return load(env, id);
}

// Takes a finished batch: saves the article, or sends the next step. Returns
// true when the post changed.
export async function advance(env, post) {
  if (!post.batch_id) return false;
  const client = anthropic(env);
  const batch = await client.messages.batches.retrieve(post.batch_id);
  if (batch.processing_status !== "ended") return false;
  const db = env.CRM_DB;
  // Claim it: the cron and an open page may both get here. The error set now
  // stays only if this run is cut off before it ends (Pages stops a function
  // past its CPU limit, with no catch), so the page never just goes quiet.
  const claimed = await db.prepare("UPDATE blog_posts SET batch_id = NULL, error = ? WHERE id = ? AND batch_id = ?")
    .bind(`Il CRM si è interrotto mentre ritirava l'articolo da Claude (${post.batch_id}). Premi di nuovo Genera.`, post.id, post.batch_id).run();
  if (!claimed.meta.changes) return false;
  let run = null;
  try {
    run = await env.CRM_FILES.get(runKey(post.id), "json");
    if (!run) throw new Error("Il lavoro di Claude è scaduto: premi di nuovo Genera.");
    // One request per batch: the results file is one JSON line, often several
    // megabytes (search results). The SDK's streaming line decoder spends seconds
    // of CPU on a line that long and Pages kills the function, so read it whole.
    const file = await fetch(batch.results_url, { headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" } });
    if (!file.ok) throw new Error(`Claude: risultati non disponibili (${file.status}).`);
    const line = (await file.text()).split("\n").find((l) => l.trim());
    const result = line ? JSON.parse(line).result : null;
    if (result?.type === "errored") throw new Error(`Claude: ${result.error?.error?.message ?? "errore"}`);
    if (result?.type === "expired") throw new Error("Claude non ha finito entro 24 ore: premi di nuovo Genera.");
    if (result?.type !== "succeeded") throw new Error("Generazione annullata: premi di nuovo Genera.");
    const response = result.message;
    const u = response.usage ?? {};
    run.spent.input += u.input_tokens ?? 0;
    run.spent.cacheWrite += u.cache_creation_input_tokens ?? 0;
    run.spent.cacheRead += u.cache_read_input_tokens ?? 0;
    run.spent.output += u.output_tokens ?? 0;
    run.spent.searches += u.server_tool_use?.web_search_requests ?? 0;
    run.container = response.container?.id ?? run.container;
    if (response.stop_reason === "refusal") throw new Error("Claude non ha voluto scrivere questo articolo. Cambia la descrizione e riprova.");
    if (response.stop_reason === "max_tokens") throw new Error("Articolo troppo lungo: riprova con meno posti.");
    const save = response.content.find((b) => b.type === "tool_use" && b.name === "save_article");
    if (save) {
      await saveArticle(env, post, run, save.input);
      await env.CRM_FILES.delete(runKey(post.id));
      return true;
    }
    if (++run.round >= MAX_ROUNDS) throw new Error("Claude non ha salvato l'articolo: premi di nuovo Genera.");
    run.messages.push({ role: "assistant", content: response.content });
    // pause_turn: the server's search loop stopped; sending it back resumes it.
    if (response.stop_reason !== "pause_turn") {
      run.messages.push({ role: "user", content: "Now call save_article with the finished article." });
    }
    await submit(env, post.id, run);
  } catch (error) {
    console.log("blog batch error", error?.stack ?? error);
    // What was spent before the failure still counts.
    await db.prepare("UPDATE blog_posts SET error = ?, cost_total_usd = coalesce(cost_total_usd, 0) + ? WHERE id = ?")
      .bind(String(error?.message ?? error).slice(0, 500), run ? cost(run.spent) : 0, post.id).run();
    await env.CRM_FILES.delete(runKey(post.id));
  }
  return true;
}

// The cron's call: every article Claude is writing.
export async function advanceAll(env) {
  const { results } = await env.CRM_DB.prepare("SELECT id FROM blog_posts WHERE batch_id IS NOT NULL").all();
  let changed = 0;
  for (const row of results) {
    const post = await load(env, row.id);
    if (post && await advance(env, post).catch((e) => console.log("blog advance failed", e))) changed++;
  }
  return { open: results.length, changed };
}

async function saveArticle(env, post, run, article) {
  const db = env.CRM_DB;
  const a = checked(article, post.images.length);
  // A new slug must not take an existing article's address.
  let slug = post.slug ?? a.slug;
  if (!post.slug) for (let i = 2; run.journalSlugs.includes(slug); i++) slug = `${a.slug}-${i}`;
  const spent = cost(run.spent);
  await db.batch([
    db.prepare(`UPDATE blog_posts SET slug = ?, title = ?, seo_title = ?, seo_description = ?, excerpt = ?, body = ?, experiences = ?,
      sources = ?, cost_usd = ?, cost_total_usd = coalesce(cost_total_usd, 0) + ?, error = NULL,
      generated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?`)
      .bind(slug, a.title, a.seo_title, a.seo_description, a.excerpt, a.body, a.experiences, a.sources, spent, spent, post.id),
    ...post.images.map((img, i) => db.prepare("UPDATE blog_images SET alt = ? WHERE id = ? AND (alt IS NULL OR ?)")
      .bind(a.alts[i] ?? img.alt, img.id, run.keepAlts ? 0 : 1)),
  ]);
  await mail(env, {
    to: notifyTo(env),
    subject: `Articolo pronto: ${a.title}`,
    text: `Claude ha scritto l'articolo «${a.title}». Rileggilo nel CRM: ${run.origin}/crm/b2b/#/blog/${post.id}\n`,
  }).catch((e) => console.log("blog ready mail failed", e));
}

function checked(article, imageCount) {
  const ok = typeof article?.body === "string" && article.body.length > 200 && typeof article.title === "string"
    && typeof article.slug === "string" && Array.isArray(article.experiences) && Array.isArray(article.image_alts);
  if (!ok) throw new Error("Claude returned an incomplete article");
  let slug = article.slug.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  if (!slug) slug = "article";
  const body = article.body.replace(/\(foto-(\d+)\)/g, (all, n) => (Number(n) >= 1 && Number(n) <= imageCount ? all : "(foto-missing)"))
    .replace(/^!\[[^\]]*\]\(foto-(?:1|missing)\)\n?/gm, "");
  return {
    slug,
    title: article.title.trim(),
    seo_title: String(article.seo_title ?? "").trim().slice(0, 60) || null,
    seo_description: String(article.seo_description ?? "").trim().slice(0, 160) || null,
    excerpt: String(article.excerpt ?? "").trim(),
    body: body.trim(),
    experiences: article.experiences.slice(0, 3).join(",") || null,
    sources: String(article.sources ?? "").trim() || null,
    alts: article.image_alts.map((a) => String(a).trim().slice(0, 300)),
  };
}

// ---- publishing ----------------------------------------------------------------------

async function github(env, path, init = {}) {
  const response = await fetch(`https://api.github.com/repos/${REPO(env)}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "romesomuch-crm", "Content-Type": "application/json",
    },
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}
async function must(env, path, init) {
  const r = await github(env, path, init);
  if (!r.ok) throw new Error(`GitHub ${r.status}: ${r.body?.message ?? "errore"}`);
  return r.body;
}

const yaml = (text) => JSON.stringify(String(text));
const EXT = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

// The article as the site's Markdown, and its photo files.
export function markdown(post, images) {
  const name = (img) => (img.position === 1 ? `${post.slug}-cover` : `${post.slug}-photo-${img.position}`);
  const byPosition = new Map(images.map((img) => [img.position, img]));
  const front = [
    "---",
    `title: ${yaml(post.title)}`,
    post.seo_title && post.seo_title !== post.title ? `seoTitle: ${yaml(post.seo_title)}` : null,
    post.seo_description ? `seoDescription: ${yaml(post.seo_description)}` : null,
    `date: ${yaml(todayLong())}`,
    `excerpt: ${yaml(post.excerpt)}`,
    `cover: ${yaml(name(byPosition.get(1)))}`,
    ...(post.experiences ? ["experiences:", ...post.experiences.split(",").map((e) => e.trim()).filter(Boolean).map((e) => `  - ${e}`)] : []),
    "---",
  ].filter((l) => l !== null);
  const body = post.body.replace(/!\[([^\]]*)\]\(foto-([a-z0-9]+)\)/g, (line, alt, n) => {
    const img = byPosition.get(Number(n));
    // The cover is shown above the text already: never twice.
    if (!img || img.position === 1) return "";
    const file = `![${(alt || img.alt || "").replace(/[[\]]/g, "")}](../../assets/experiences/${name(img)}.${EXT[img.mime] ?? "jpeg"})`;
    return img.credit ? `${file}\n*${img.credit.replace(/^\*+|\*+$/g, "")}*` : file;
  });
  const cover = byPosition.get(1);
  const coverCredit = cover?.credit ? `\n\n*Cover photo: ${cover.credit.replace(/^\*+|\*+$/g, "").replace(/^Photo:\s*/i, "")}*` : "";
  return {
    text: `${front.join("\n")}\n\n${body.replace(/\n{3,}/g, "\n\n").trim()}${coverCredit}\n`,
    files: images.map((img) => ({ img, path: `src/assets/experiences/${name(img)}.${EXT[img.mime] ?? "jpeg"}` })),
  };
}

async function publish(env, origin, id) {
  if (!env.GITHUB_TOKEN) throw new Invalid("Manca GITHUB_TOKEN sul server: non posso caricare l'articolo sul sito.");
  const post = await load(env, id);
  if (!post) throw new Invalid("Articolo non trovato.");
  if (!editable(post)) throw new Invalid("L'articolo è già stato mandato al sito.");
  for (const [key, label] of [["slug", "lo slug"], ["title", "il titolo"], ["excerpt", "il riassunto"], ["body", "il testo"]]) {
    if (!post[key]) throw new Invalid(`Manca ${label}.`);
  }
  if (!post.images.length) throw new Invalid("Manca la copertina.");
  // An unknown experience id would fail the site's build.
  const { experienceIds } = await siteMap(origin);
  const unknown = String(post.experiences ?? "").split(",").map((e) => e.trim()).filter((e) => e && experienceIds.length && !experienceIds.includes(e));
  if (unknown.length) throw new Invalid(`Esperienze sconosciute: ${unknown.join(", ")}. Usa gli id del sito (es. vespa-tour).`);
  if (String(post.experiences ?? "").split(",").filter((e) => e.trim()).length > 3) throw new Invalid("Al massimo 3 esperienze.");
  const path = `src/content/journal/${post.slug}.md`;
  const exists = await github(env, `/contents/${path}?ref=main`);
  if (exists.ok) throw new Invalid(`Esiste già un articolo con lo slug «${post.slug}»: cambialo.`);

  const { results: images } = await env.CRM_DB.prepare("SELECT * FROM blog_images WHERE post_id = ? ORDER BY position").bind(id).all();
  const { text, files } = markdown(post, images);
  const main = await must(env, "/git/ref/heads/main");
  const head = await must(env, `/git/commits/${main.object.sha}`);
  const tree = [{ path, mode: "100644", type: "blob", content: text }];
  for (const { img, path: filePath } of files) {
    const buffer = await env.CRM_FILES.get(img.file_key, "arrayBuffer");
    if (!buffer) throw new Invalid(`La foto ${img.position} non si trova più: ricaricala.`);
    const blob = await must(env, "/git/blobs", { method: "POST", body: JSON.stringify({ content: base64(buffer), encoding: "base64" }) });
    tree.push({ path: filePath, mode: "100644", type: "blob", sha: blob.sha });
  }
  const newTree = await must(env, "/git/trees", { method: "POST", body: JSON.stringify({ base_tree: head.tree.sha, tree }) });
  const commit = await must(env, "/git/commits", {
    method: "POST", body: JSON.stringify({ message: `Journal: ${post.title}`, tree: newTree.sha, parents: [main.object.sha] }),
  });
  const branch = `journal/${post.slug}`;
  const made = await github(env, "/git/refs", { method: "POST", body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }) });
  if (!made.ok) await must(env, `/git/refs/heads/${branch}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha, force: true }) });
  let pr = await github(env, "/pulls", {
    method: "POST",
    body: JSON.stringify({ title: `Journal: ${post.title}`, head: branch, base: "main", body: `Written in the CRM (#/blog/${id}) by ${post.created_by ?? "the team"}.` }),
  });
  if (!pr.ok) {
    const open = await must(env, `/pulls?head=${REPO(env).split("/")[0]}:${encodeURIComponent(branch)}&state=open`);
    if (!open[0]) throw new Error(`GitHub ${pr.status}: ${pr.body?.message ?? "PR non creata"}`);
    pr = { body: open[0] };
  }
  await env.CRM_DB.prepare(`UPDATE blog_posts SET status = 'pubblicazione', pr_url = ?, error = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?`)
    .bind(pr.body.html_url, id).run();
  return load(env, id);
}

// While the PR is open, each look at the post asks GitHub how it went.
async function followPr(env, post) {
  if (post.status !== "pubblicazione" || !post.pr_url || !env.GITHUB_TOKEN) return post;
  const number = post.pr_url.match(/\/pull\/(\d+)/)?.[1];
  if (!number) return post;
  const pr = await github(env, `/pulls/${number}`);
  if (!pr.ok) return post;
  if (pr.body.merged) {
    await env.CRM_DB.prepare("UPDATE blog_posts SET status = 'pubblicato', published_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(post.id).run();
    return { ...post, status: "pubblicato" };
  }
  if (pr.body.state === "closed") {
    const error = "La PR è stata chiusa senza pubblicare (controllo del sito fallito?). Correggi e ripubblica.";
    await env.CRM_DB.prepare("UPDATE blog_posts SET status = 'revisione', error = ? WHERE id = ?").bind(error, post.id).run();
    return { ...post, status: "revisione", error };
  }
  return post;
}

// ---- routes ----------------------------------------------------------------------------

// /api/crm/blog[/id[/action[/imageId]]]. The team does everything except
// "pubblica" and "modifiche", which are the owner's review.
export async function blogApi(request, env, path, session) {
  const db = env.CRM_DB;
  const method = request.method;
  const origin = new URL(request.url).origin;
  const id = path[1] ? Number(path[1]) : null;
  const action = path[2];
  if (path[1] && !Number.isInteger(id)) return json({ error: "Non trovato." }, 404);
  const owner = session.role !== "team";

  if (!id && method === "GET") {
    const { results } = await db.prepare(
      `SELECT p.id, p.status, p.title, p.topic, p.slug, p.caption, p.created_by, p.created_at, p.updated_at, p.published_at, p.pr_url, p.error,
         (SELECT id FROM blog_images WHERE post_id = p.id ORDER BY position LIMIT 1) AS cover_id
       FROM blog_posts p ORDER BY p.status = 'pubblicato', p.id DESC LIMIT 200`,
    ).all();
    return json(results);
  }
  if (!id && method === "POST") {
    const row = clean(await request.json());
    if (!row.topic) throw new Invalid("Scrivi il titolo o l'argomento.");
    if (!row.caption || row.caption.length < 20) throw new Invalid("Scrivi la descrizione (anche quella del post Instagram).");
    const created = await db.prepare("INSERT INTO blog_posts (topic, caption, post_url, notes, created_by) VALUES (?, ?, ?, ?, ?) RETURNING id")
      .bind(row.topic, row.caption, row.post_url ?? null, row.notes ?? null, by(session)).first();
    return json(await load(env, created.id), 201);
  }
  if (action === "images" && path[3] && method === "GET") return imageFile(env, Number(path[3]));

  let post = await load(env, id);
  if (!post) return json({ error: "Non trovato." }, 404);

  if (!action && method === "GET") {
    // The open page asks every half minute while Claude writes.
    if (post.batch_id && await advance(env, post).catch((e) => console.log("blog advance failed", e))) post = await load(env, id);
    return json(await followPr(env, post));
  }
  if (action === "generate" && method === "POST") {
    const { instruction } = await request.json().catch(() => ({}));
    return json(await generate(env, origin, id, String(instruction ?? "").trim().slice(0, 2000)));
  }
  if (!editable(post) && method !== "GET") throw new Invalid("L'articolo è già stato mandato al sito: non si modifica più da qui.");

  if (!action && method === "PATCH") {
    const row = clean(await request.json());
    const keys = Object.keys(row);
    if (!keys.length) throw new Invalid("Nessun dato.");
    await db.prepare(`UPDATE blog_posts SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?`)
      .bind(...keys.map((k) => row[k]), id).run();
    return json(await load(env, id));
  }
  if (!action && method === "DELETE") {
    const { results } = await db.prepare("SELECT file_key FROM blog_images WHERE post_id = ?").bind(id).all();
    await Promise.all(results.flatMap((r) => [env.CRM_FILES.delete(r.file_key), env.CRM_FILES.delete(`${r.file_key}.small`)]));
    await db.batch([db.prepare("DELETE FROM blog_images WHERE post_id = ?").bind(id), db.prepare("DELETE FROM blog_posts WHERE id = ?").bind(id)]);
    return json({ ok: true });
  }
  if (action === "images" && !path[3] && method === "POST") {
    await addImages(env, id, request);
    return json(await load(env, id));
  }
  if (action === "images" && path[3] && method === "PATCH") {
    const body = await request.json();
    const imageId = Number(path[3]);
    if (!post.images.some((i) => i.id === imageId)) return json({ error: "Non trovato." }, 404);
    if ("move" in body) {
      const ids = post.images.map((i) => i.id);
      const from = ids.indexOf(imageId);
      const to = Math.max(0, Math.min(ids.length - 1, from + Number(body.move)));
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      await renumber(env, id, ids);
    } else {
      await db.prepare("UPDATE blog_images SET alt = ?, credit = ? WHERE id = ?")
        .bind(String(body.alt ?? "").trim().slice(0, 300) || null, String(body.credit ?? "").trim().slice(0, 300) || null, imageId).run();
    }
    return json(await load(env, id));
  }
  if (action === "images" && path[3] && method === "DELETE") {
    const image = await db.prepare("SELECT * FROM blog_images WHERE id = ? AND post_id = ?").bind(Number(path[3]), id).first();
    if (!image) return json({ error: "Non trovato." }, 404);
    await Promise.all([env.CRM_FILES.delete(image.file_key), env.CRM_FILES.delete(`${image.file_key}.small`)]);
    await db.prepare("DELETE FROM blog_images WHERE id = ?").bind(image.id).run();
    await renumber(env, id);
    return json(await load(env, id));
  }
  // The author asks for a review: the owner gets an email.
  if (action === "review" && method === "POST") {
    if (!post.body) throw new Invalid("Prima crea l'articolo.");
    await db.prepare("UPDATE blog_posts SET status = 'revisione', review_note = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(id).run();
    await mail(env, {
      to: notifyTo(env),
      subject: `Blog da rivedere: ${post.title}`,
      text: `${by(session) === "owner" ? "Hai" : `${by(session)} ha`} chiesto la revisione di un articolo del Journal.\n\n${post.title}\n\nAprilo nel CRM: ${origin}/crm/b2b/#/blog/${id}\n`,
    });
    return json(await load(env, id));
  }
  if (!owner) return json({ error: "Solo il titolare pubblica o chiede modifiche." }, 403);
  if (action === "changes" && method === "POST") {
    const { note } = await request.json();
    const text = String(note ?? "").trim().slice(0, 3000);
    if (!text) throw new Invalid("Scrivi cosa cambiare.");
    await db.prepare("UPDATE blog_posts SET status = 'modifiche', review_note = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(text, id).run();
    return json(await load(env, id));
  }
  if (action === "publish" && method === "POST") return json(await publish(env, origin, id));
  return json({ error: "Non trovato." }, 404);
}
