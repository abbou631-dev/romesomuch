// CRM → Blog (#/blog): Journal articles from an Instagram post. The author
// pastes the caption and adds photos (cropped here to the site's 16:9),
// Claude writes the article (server/blog.js), the author asks for a review and
// the owner publishes it to the site.
import { type Row, esc, say, badge, head, ago } from "./ui";

type Api = <T = any>(path: string, init?: RequestInit & { data?: unknown }) => Promise<T>;

export const BLOG_STATUS: Record<string, string> = {
  bozza: "Bozza", revisione: "Da rivedere", modifiche: "Modifiche richieste", pubblicazione: "In pubblicazione", pubblicato: "Pubblicato",
};
const editable = (p: Row) => ["bozza", "revisione", "modifiche"].includes(p.status);
const imageUrl = (postId: number, imageId: number) => `/api/crm/blog/${postId}/images/${imageId}`;

// ---- photos: 16:9 crop in the browser --------------------------------------------------

const MAX_WIDTH = 1800;
type Pick = { file: File; url: string; focus: number; width: number; height: number };

const loadImage = (url: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => fail(new Error("Foto non leggibile (usa JPEG, PNG o WebP)."));
  img.src = url;
});

// Full width, height = width × 9/16, the window moved by `focus` (0 top, 100
// bottom); a panorama keeps the full height and is cut in the middle. Never upscaled.
const jpeg = (canvas: HTMLCanvasElement) => new Promise<Blob>((ok, fail) =>
  canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Ritaglio non riuscito."))), "image/jpeg", 0.86));

// Claude reads a 1024-pixel copy: enough to see the photo, about a third of the tokens.
const SMALL_WIDTH = 1024;
function shrink(canvas: HTMLCanvasElement) {
  if (canvas.width <= SMALL_WIDTH) return canvas;
  const small = document.createElement("canvas");
  small.width = SMALL_WIDTH;
  small.height = Math.round((canvas.height * SMALL_WIDTH) / canvas.width);
  small.getContext("2d")!.drawImage(canvas, 0, 0, small.width, small.height);
  return small;
}

async function crop(pick: Pick): Promise<{ full: Blob; small: Blob }> {
  const img = await loadImage(pick.url);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  let sw = w, sh = Math.round((w * 9) / 16), sx = 0, sy = 0;
  if (sh > h) { sh = h; sw = Math.round((h * 16) / 9); sx = Math.round((w - sw) / 2); }
  else sy = Math.round(((h - sh) * pick.focus) / 100);
  const outW = Math.min(MAX_WIDTH, sw);
  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = Math.round((outW * 9) / 16);
  canvas.getContext("2d")!.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return { full: await jpeg(canvas), small: await jpeg(shrink(canvas)) };
}

async function picks(files: FileList | null): Promise<Pick[]> {
  const out: Pick[] = [];
  for (const file of [...(files ?? [])]) {
    if (!/^image\//.test(file.type)) continue;
    const url = URL.createObjectURL(file);
    const img = await loadImage(url).catch(() => null);
    if (img) out.push({ file, url, focus: 50, width: img.naturalWidth, height: img.naturalHeight });
  }
  return out;
}

// One photo with its 16:9 frame: the slider moves the frame up and down.
const pickCard = (p: Pick, i: number) => `<figure class="blog-pick">
    <div class="frame"><img src="${p.url}" alt="" style="object-position:50% ${p.focus}%" /></div>
    <figcaption>${i === 0 ? "<strong>Copertina</strong>" : `Foto ${i + 1}`}
      ${p.height / p.width > 9 / 16 ? `<label class="inline">Inquadratura <input type="range" min="0" max="100" value="${p.focus}" data-focus="${i}" /></label>` : ""}
      <span class="pick-actions">${i ? `<button type="button" class="btn small" data-cover="${i}">Copertina</button>` : ""}
      <button type="button" class="btn small" data-unpick="${i}">Togli</button></span></figcaption>
  </figure>`;

async function uploadPicks(api: Api, postId: number, list: Pick[]) {
  if (!list.length) return;
  const body = new FormData();
  for (const [i, p] of list.entries()) {
    const { full, small } = await crop(p);
    body.append("file", new File([full], `foto-${i + 1}.jpeg`, { type: "image/jpeg" }));
    body.append("small", new File([small], `foto-${i + 1}-small.jpeg`, { type: "image/jpeg" }));
  }
  await api(`blog/${postId}/images`, { method: "POST", body });
}

// ---- a tiny Markdown preview (the site renders the real thing) ---------------------------

function inline(text: string, postId: number, images: Row[]) {
  return esc(text)
    .replace(/!\[([^\]]*)\]\(foto-(\d+)\)/g, (all, alt, n) => {
      const img = images.find((i) => i.position === Number(n));
      return img ? `<img src="${imageUrl(postId, img.id)}" alt="${alt}" />${img.credit ? `<em class="credit">${esc(img.credit)}</em>` : ""}` : `<span class="neg">[foto ${n} mancante]</span>`;
    })
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}
// The article as it will look on romesomuch.com: the site's own stylesheet
// (/admin/preview.css serves global.css) and the article page's markup, in an
// iframe so the CRM's styles do not leak in.
const longDate = () => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" }).format(new Date());
export function preview(post: Row) {
  const images: Row[] = post.images ?? [];
  const blocks = String(post.body ?? "").split(/\n{2,}/).map((block) => {
    const b = block.trim();
    if (!b) return "";
    if (b.startsWith("### ")) return `<h3>${inline(b.slice(4), post.id, images)}</h3>`;
    if (b.startsWith("## ")) return `<h2>${inline(b.slice(3), post.id, images)}</h2>`;
    if (/^[-*] /.test(b)) return `<ul>${b.split("\n").map((l) => `<li>${inline(l.replace(/^[-*] /, ""), post.id, images)}</li>`).join("")}</ul>`;
    if (/^\d+\. /.test(b)) return `<ol>${b.split("\n").map((l) => `<li>${inline(l.replace(/^\d+\. /, ""), post.id, images)}</li>`).join("")}</ol>`;
    return `<p>${inline(b, post.id, images).replace(/\n/g, "<br />")}</p>`;
  }).join("");
  const cover = images.find((i) => i.position === 1);
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><base target="_blank">
    <link rel="stylesheet" href="/admin/preview.css">
    <style>body{margin:0;padding:24px 0 48px}.credit{display:block;font-size:13px;opacity:.7}.shot img,.article img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block}</style></head>
    <body><div class="wrap"><article class="article">
      <p class="crumb" style="opacity:1;color:var(--muted)"><a href="/journal/">← Journal</a></p>
      <h1>${esc(post.title ?? "")}</h1>
      <p class="byline" style="color:var(--muted)">By Younes Abbou · ${esc(longDate())}</p>
      ${cover ? `<div class="shot"><img src="${imageUrl(post.id, cover.id)}" alt="${esc(cover.alt ?? "")}" /></div>` : ""}
      ${blocks}
    </article></div></body></html>`;
  return `<iframe class="blog-frame" title="Anteprima dell'articolo" srcdoc="${esc(page)}"></iframe>`;
}

// How the article shows up in Google's results.
const google = (post: Row) => `<div class="blog-google">
    <small>romesomuch.com › journal › ${esc(post.slug ?? "")}</small>
    <strong>${esc(post.seo_title || post.title || "")}</strong>
    <p>${esc(post.seo_description || post.excerpt || "")}</p>
  </div>`;

// ---- pages ---------------------------------------------------------------------------------

export async function blogList(api: Api) {
  const rows = await api<Row[]>("blog");
  return `${head("Blog", '<a class="btn primary" href="#/blog/nuovo">Nuovo articolo</a>',
    "Scrivi l'argomento e la descrizione, aggiungi le foto: Claude scrive tutto l'articolo. Guardi l'anteprima e lo mandi online.")}
    ${rows.length ? `<div class="blog-list">${rows.map((p) => `<a class="blog-row" href="#/blog/${p.id}">
        ${p.cover_id ? `<img src="${imageUrl(p.id, p.cover_id)}" alt="" loading="lazy" />` : '<span class="ph"></span>'}
        <span class="txt"><strong>${esc(p.title || p.topic || p.caption.slice(0, 90))}</strong>
          <small class="mute">${esc(p.created_by === "owner" ? "Tu" : p.created_by ?? "")} · ${esc(ago(p.updated_at ?? p.created_at))}${p.error && p.status !== "pubblicato" ? ' · <span class="neg">errore</span>' : ""}</small></span>
        ${badge(`blog-${p.status}`, BLOG_STATUS[p.status] ?? p.status)}
      </a>`).join("")}</div>` : '<p class="empty">Nessun articolo ancora.</p>'}`;
}

let chosen: Pick[] = [];

export function blogNew() {
  chosen = [];
  return `${head("Nuovo articolo", "", '<a href="#/blog">‹ Blog</a>')}
    <form id="blog-new" class="panel blog-form">
      <label>Titolo o argomento *
        <input name="topic" required maxlength="200" placeholder="Es. La carbonara di Da Enzo a Trastevere" /></label>
      <label>Descrizione *
        <textarea name="caption" rows="7" required minlength="20" maxlength="5000" placeholder="Incolla la descrizione del post Instagram o scrivi cosa c'è da sapere: il posto, cosa si mangia, prezzi, atmosfera."></textarea>
        <small>Titolo per Google, riassunto, indirizzo della pagina, indirizzi e orari dei posti: li sceglie e li controlla Claude.</small></label>
      <fieldset class="field"><legend>Foto *</legend>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple data-pick />
        <small class="mute">La prima è la copertina. Sul sito le foto sono orizzontali: se serve, sposta l'inquadratura con la barra.</small>
        <div class="blog-picks" id="blog-picks"></div></fieldset>
      <button type="submit" class="btn primary">Genera l'articolo</button>
    </form>`;
}

function drawPicks() {
  const box = document.getElementById("blog-picks");
  if (box) box.innerHTML = chosen.map(pickCard).join("");
}

const field = (name: string, label: string, value: unknown, extra = "", hint = "") =>
  `<label>${label}<input name="${name}" value="${esc(value ?? "")}"${extra} />${hint ? `<small>${hint}</small>` : ""}</label>`;

export function blogPost(post: Row, owner: boolean, writing: boolean) {
  const can = editable(post);
  const ready = Boolean(post.body) && !writing;
  const images: Row[] = post.images ?? [];
  const status = badge(`blog-${post.status}`, BLOG_STATUS[post.status] ?? post.status);
  // The owner sends it online; a team member asks the owner to.
  const actions = can && ready ? (owner
    ? '<button type="button" class="btn primary" data-blog-publish>Pubblica online</button>'
    : post.status === "revisione" ? "" : '<button type="button" class="btn primary" data-blog-review>Manda al titolare</button>') : "";
  return `${head(esc(post.title || post.topic || "Nuovo articolo"), actions, `<a href="#/blog">‹ Blog</a> · ${status}${post.created_by && post.created_by !== "owner" ? ` · di ${esc(post.created_by)}` : ""}`)}
    ${writing ? `<p class="note blog-writing">Claude sta scrivendo l'articolo e controlla indirizzi e orari sul web. Lavora in coda a metà prezzo: di solito 5–30 minuti, a volte qualche ora. Puoi chiudere la pagina: quando è pronto arriva un'email.</p>` : ""}
    ${post.error && !writing && can ? `<p class="note neg">${esc(post.error)}</p>` : ""}
    ${!post.body && !writing && can ? '<p><button type="button" class="btn primary" data-blog-generate>Genera l\'articolo</button></p>' : ""}
    ${post.status === "modifiche" && post.review_note ? `<div class="note blog-changes"><strong>Modifiche richieste:</strong><p>${esc(post.review_note)}</p><small class="mute">Premi «Rigenera»: Claude tiene conto della nota.</small></div>` : ""}
    ${post.status === "revisione" && !owner ? '<p class="note">Mandato al titolare: lo pubblica lui.</p>' : ""}
    ${post.status === "pubblicazione" ? `<p class="note">Sta andando online: il sito si aggiorna in 3–5 minuti.</p>` : ""}
    ${post.status === "pubblicato" && post.slug ? `<p class="note pos">Online: <a href="/journal/${esc(post.slug)}/" target="_blank" rel="noopener">romesomuch.com/journal/${esc(post.slug)}/</a></p>` : ""}
    ${post.body && !writing ? `<section class="blog-show">
        <h2>Su Google</h2>${google(post)}
        <h2>Sul sito</h2>${preview(post)}
      </section>` : ""}
    ${can && ready ? `<section class="panel blog-form">
        <h2>Non va bene?</h2>
        <label>Cosa cambiare (facoltativo)<textarea name="instruction" rows="2" placeholder="Es. più corto, aggiungi il prezzo del menu (85 €), cambia la foto di copertina"></textarea></label>
        <div class="actions"><button type="button" class="btn" data-blog-generate>Rigenera</button>
          ${owner ? '<button type="button" class="btn" data-blog-changes>Rimanda indietro con una nota</button>' : ""}</div>
      </section>` : ""}
    <form id="blog-edit" class="blog-edit" data-id="${post.id}">
      ${can && ready ? `<details class="panel blog-form"><summary><strong>Modifica a mano</strong> <small class="mute">facoltativo</small></summary>
        ${field("title", "Titolo", post.title)}
        ${field("excerpt", "Riassunto (sulle card)", post.excerpt)}
        <div class="two">${field("seo_title", "Titolo su Google (max 60)", post.seo_title, ' maxlength="60"')}
          ${field("slug", "Indirizzo /journal/…", post.slug, ' pattern="[a-z0-9]+(-[a-z0-9]+)*"')}</div>
        ${field("seo_description", "Descrizione su Google (max 160)", post.seo_description, ' maxlength="160"')}
        ${field("experiences", "Esperienze in fondo (id, separati da virgola)", post.experiences)}
        <label>Testo (foto come ![descrizione](foto-2))<textarea name="body" rows="20" class="mono">${esc(post.body ?? "")}</textarea></label>
        <button type="submit" class="btn primary">Salva</button>
      </details>` : ""}
      <details class="panel"${can && !post.body ? " open" : ""}><summary><strong>Foto</strong> <small class="mute">${images.length}</small></summary>
        <div class="panel-head"><p class="mute">La 1 è la copertina. Credito sotto la foto solo se non è nostra (es. «Photo: [Locale](https://…)»).</p>
          ${can ? '<label class="btn small">Aggiungi<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-add-photos hidden /></label>' : ""}</div>
        <div class="blog-images">${images.map((img, i) => `<div class="blog-image" data-image="${img.id}">
            <img src="${imageUrl(post.id, img.id)}" alt="" loading="lazy" />
            <div><strong>${img.position === 1 ? "Foto 1 · copertina" : `Foto ${img.position}`}</strong>
              <label>Credito<input data-credit value="${esc(img.credit ?? "")}" placeholder="vuoto = foto nostra"${can ? "" : " disabled"} /></label>
              <input type="hidden" data-alt value="${esc(img.alt ?? "")}" />
              ${can ? `<span class="pick-actions">${i ? `<button type="button" class="btn small" data-move="-1">↑</button>` : ""}${i < images.length - 1 ? `<button type="button" class="btn small" data-move="1">↓</button>` : ""}
                <button type="button" class="btn small" data-del-image>Elimina</button></span>` : ""}</div>
          </div>`).join("") || '<p class="empty">Nessuna foto.</p>'}</div>
      </details>
      <details class="panel"><summary><strong>Cosa hai scritto</strong></summary>
        ${post.topic ? `<p><strong>${esc(post.topic)}</strong></p>` : ""}<p class="notes">${esc(post.caption)}</p></details>
      ${owner && post.cost_usd != null ? `<p class="mute"><small>Costo Claude: ultima generazione $${Number(post.cost_usd).toFixed(2)} · totale articolo $${Number(post.cost_total_usd ?? post.cost_usd).toFixed(2)}</small></p>` : ""}
      ${post.sources ? `<details class="panel"><summary><strong>Fonti controllate da Claude</strong></summary><p class="notes">${esc(post.sources)}</p></details>` : ""}
      ${can ? '<p><button type="button" class="link neg" data-blog-delete>Elimina articolo</button></p>' : ""}
    </form>`;
}

// ---- events ---------------------------------------------------------------------------------

// `rerender` draws the current route again; `writingId` marks a post Claude
// is writing so the page shows it while the request is open.
export function mountBlog(view: HTMLElement, api: Api, rerender: () => void, state: { writing: Set<number> }) {
  const postId = () => Number(view.querySelector<HTMLFormElement>("#blog-edit")?.dataset.id);

  // Claude works in the Message Batches API: the request only queues it, and
  // the page (see blogView in app.ts) asks again every half minute.
  async function write(id: number, instruction = "") {
    state.writing.add(id);
    rerender();
    try {
      await api(`blog/${id}/generate`, { method: "POST", data: { instruction } });
      say("Claude ha iniziato a scrivere");
    } catch (error) {
      say((error as Error).message, true);
    } finally {
      state.writing.delete(id);
      if (location.hash === `#/blog/${id}`) rerender();
    }
  }

  // The preview iframe grows with the article (photos load after the text).
  view.addEventListener("load", (event) => {
    const frame = event.target as HTMLIFrameElement;
    if (!frame.classList?.contains("blog-frame")) return;
    const body = frame.contentDocument?.body;
    if (!body) return;
    const fit = () => { frame.style.height = `${body.scrollHeight}px`; };
    new ResizeObserver(fit).observe(body);
    fit();
  }, true);

  view.addEventListener("change", async (event) => {
    const el = event.target as HTMLInputElement;
    if ("pick" in el.dataset) {
      chosen = [...chosen, ...(await picks(el.files))].slice(0, 10);
      el.value = "";
      drawPicks();
    } else if ("addPhotos" in el.dataset) {
      const list = await picks(el.files);
      el.value = "";
      if (!list.length) return;
      say("Carico le foto…");
      try {
        await uploadPicks(api, postId(), list);
        say("Foto aggiunte (ritagliate al centro: per un'altra inquadratura usa Nuovo articolo o ritagliala prima)");
        rerender();
      } catch (error) { say((error as Error).message, true); }
    } else if (el.matches("[data-alt], [data-credit]")) {
      const box = el.closest<HTMLElement>("[data-image]")!;
      const alt = box.querySelector<HTMLInputElement>("[data-alt]")!.value;
      const credit = box.querySelector<HTMLInputElement>("[data-credit]")!.value;
      api(`blog/${postId()}/images/${box.dataset.image}`, { method: "PATCH", data: { alt, credit } })
        .then(() => say("Foto salvata"), (error) => say(error.message, true));
    }
  });

  view.addEventListener("input", (event) => {
    const el = event.target as HTMLInputElement;
    if (!("focus" in el.dataset)) return;
    const p = chosen[Number(el.dataset.focus)];
    p.focus = Number(el.value);
    el.closest("figure")!.querySelector("img")!.style.objectPosition = `50% ${p.focus}%`;
  });

  view.addEventListener("click", async (event) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>("button");
    if (!el) return;
    const d = el.dataset;
    if (d.unpick) { chosen.splice(Number(d.unpick), 1); drawPicks(); }
    else if (d.cover) { chosen.unshift(...chosen.splice(Number(d.cover), 1)); drawPicks(); }
    else if (d.move || "delImage" in d) {
      const box = el.closest<HTMLElement>("[data-image]")!;
      if ("delImage" in d && !confirm("Eliminare la foto? Esce anche dal testo.")) return;
      const path = `blog/${postId()}/images/${box.dataset.image}`;
      try {
        await (d.move ? api(path, { method: "PATCH", data: { move: Number(d.move) } }) : api(path, { method: "DELETE" }));
        rerender();
      } catch (error) { say((error as Error).message, true); }
    } else if ("blogGenerate" in d) {
      const instruction = view.querySelector<HTMLTextAreaElement>("[name=instruction]")?.value ?? "";
      write(postId(), instruction);
    } else if ("blogReview" in d) {
      try {
        await api(`blog/${postId()}/review`, { method: "POST", data: {} });
        say("Mandato al titolare: gli arriva un'email");
        rerender();
      } catch (error) { say((error as Error).message, true); }
    } else if ("blogChanges" in d) {
      const note = prompt("Cosa deve cambiare? Chi l'ha scritto vede la nota.");
      if (!note?.trim()) return;
      try {
        await api(`blog/${postId()}/changes`, { method: "POST", data: { note } });
        say("Modifiche chieste");
        rerender();
      } catch (error) { say((error as Error).message, true); }
    } else if ("blogPublish" in d) {
      if (!confirm("Mandare online l'articolo su romesomuch.com? Sarà visibile in 3–5 minuti.")) return;
      el.setAttribute("disabled", "");
      try {
        await api(`blog/${postId()}/publish`, { method: "POST", data: {} });
        say("Mandato al sito");
        rerender();
      } catch (error) { say((error as Error).message, true); el.removeAttribute("disabled"); }
    } else if ("blogDelete" in d) {
      if (!confirm("Eliminare l'articolo e le sue foto?")) return;
      await api(`blog/${postId()}`, { method: "DELETE" }).catch((error) => say(error.message, true));
      location.hash = "#/blog";
    }
  });

  view.addEventListener("submit", async (event) => {
    const el = event.target as HTMLFormElement;
    if (el.id === "blog-new") {
      event.preventDefault();
      if (!chosen.length) return say("Aggiungi almeno una foto (la prima è la copertina).", true);
      const data = Object.fromEntries(new FormData(el));
      const button = el.querySelector<HTMLButtonElement>("button[type=submit]")!;
      button.disabled = true;
      try {
        say("Carico le foto…");
        const post = await api<Row>("blog", { method: "POST", data });
        await uploadPicks(api, post.id, chosen);
        chosen = [];
        location.hash = `#/blog/${post.id}`;
        write(post.id);
      } catch (error) {
        say((error as Error).message, true);
        button.disabled = false;
      }
    } else if (el.id === "blog-edit") {
      event.preventDefault();
      const raw = new FormData(el);
      const data = Object.fromEntries(["title", "excerpt", "seo_title", "slug", "seo_description", "experiences", "body"].map((k) => [k, String(raw.get(k) ?? "")]));
      try {
        await api(`blog/${postId()}`, { method: "PATCH", data });
        say("Salvato");
        rerender();
      } catch (error) { say((error as Error).message, true); }
    }
  });
}
