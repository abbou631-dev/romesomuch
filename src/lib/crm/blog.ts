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
async function crop(pick: Pick): Promise<Blob> {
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
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Ritaglio non riuscito."))), "image/jpeg", 0.86));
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
  for (const [i, p] of list.entries()) body.append("file", new File([await crop(p)], `foto-${i + 1}.jpeg`, { type: "image/jpeg" }));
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
  return `<article class="blog-preview">
    ${cover ? `<img class="cover" src="${imageUrl(post.id, cover.id)}" alt="${esc(cover.alt ?? "")}" />` : ""}
    <h1>${esc(post.title ?? "")}</h1>
    <p class="excerpt">${esc(post.excerpt ?? "")}</p>
    ${blocks}
  </article>`;
}

// ---- pages ---------------------------------------------------------------------------------

export async function blogList(api: Api) {
  const rows = await api<Row[]>("blog");
  return `${head("Blog", '<a class="btn primary" href="#/blog/nuovo">Nuovo articolo</a>',
    "Dal post Instagram all'articolo sul Journal: incolla la descrizione, aggiungi le foto, Claude scrive. Poi chiedi la revisione.")}
    ${rows.length ? `<div class="blog-list">${rows.map((p) => `<a class="blog-row" href="#/blog/${p.id}">
        ${p.cover_id ? `<img src="${imageUrl(p.id, p.cover_id)}" alt="" loading="lazy" />` : '<span class="ph"></span>'}
        <span class="txt"><strong>${esc(p.title || p.caption.slice(0, 90))}</strong>
          <small class="mute">${esc(p.created_by === "owner" ? "Tu" : p.created_by ?? "")} · ${esc(ago(p.updated_at ?? p.created_at))}${p.error && p.status !== "pubblicato" ? ' · <span class="neg">errore</span>' : ""}</small></span>
        ${badge(`blog-${p.status}`, BLOG_STATUS[p.status] ?? p.status)}
      </a>`).join("")}</div>` : '<p class="empty">Nessun articolo ancora.</p>'}`;
}

let chosen: Pick[] = [];

export function blogNew() {
  chosen = [];
  return `${head("Nuovo articolo", "", '<a href="#/blog">‹ Blog</a>')}
    <form id="blog-new" class="panel blog-form">
      <label>Descrizione del post Instagram *
        <textarea name="caption" rows="7" required minlength="20" maxlength="5000" placeholder="Incolla qui il testo del post, così com'è"></textarea></label>
      <label>Link del post <input type="url" name="post_url" placeholder="https://www.instagram.com/p/…" /></label>
      <label>Note per l'articolo
        <textarea name="notes" rows="3" maxlength="5000" placeholder="Dettagli veri che nel post non ci sono: prezzi, piatti, orari, chi c'era. Facoltativo."></textarea>
        <small>Indirizzi e orari li controlla Claude sui siti ufficiali; quello che non trova lo lascia fuori.</small></label>
      <fieldset class="field"><legend>Foto *</legend>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple data-pick />
        <small class="mute">La prima è la copertina. Sul sito ogni foto è orizzontale 16:9: sposta l'inquadratura con la barra. Meglio le foto originali, senza scritte.</small>
        <div class="blog-picks" id="blog-picks"></div></fieldset>
      <button type="submit" class="btn primary">Crea l'articolo con Claude</button>
    </form>`;
}

function drawPicks() {
  const box = document.getElementById("blog-picks");
  if (box) box.innerHTML = chosen.map(pickCard).join("");
}

// Claude takes a few minutes; the request stays open and the answer is JSON
// after some keep-alive spaces (see slowJson in server/blog.js).
async function generate(postId: number, instruction = "") {
  const response = await fetch(`/api/crm/blog/${postId}/generate`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ instruction }),
  });
  const body = JSON.parse((await response.text()) || "{}");
  if (!response.ok || body.error) throw new Error(body.error ?? `Errore ${response.status}`);
  return body as Row;
}

const field = (name: string, label: string, value: unknown, extra = "", hint = "") =>
  `<label>${label}<input name="${name}" value="${esc(value ?? "")}"${extra} />${hint ? `<small>${hint}</small>` : ""}</label>`;

export function blogPost(post: Row, owner: boolean, writing: boolean) {
  const can = editable(post);
  const ro = can ? "" : " disabled";
  const images: Row[] = post.images ?? [];
  const status = badge(`blog-${post.status}`, BLOG_STATUS[post.status] ?? post.status);
  const actions = [
    can && post.body ? '<button type="button" class="btn" data-blog-preview>Anteprima</button>' : "",
    can && post.body && post.status !== "revisione" ? '<button type="button" class="btn" data-blog-review>Chiedi revisione</button>' : "",
    owner && can && post.body ? '<button type="button" class="btn" data-blog-changes>Chiedi modifiche</button>' : "",
    owner && can && post.body ? '<button type="button" class="btn primary" data-blog-publish>Pubblica sul sito</button>' : "",
  ].join("");
  return `${head(esc(post.title || "Nuovo articolo"), actions, `<a href="#/blog">‹ Blog</a> · ${status} · di ${esc(post.created_by === "owner" ? "te" : post.created_by ?? "")}`)}
    ${writing ? `<p class="note blog-writing">Claude sta scrivendo l'articolo e controlla indirizzi e orari sul web: di solito 2–5 minuti. Non chiudere questa pagina.</p>` : ""}
    ${post.error && !writing && can ? `<p class="note neg">${esc(post.error)}</p>` : ""}
    ${post.status === "modifiche" && post.review_note ? `<div class="note blog-changes"><strong>Modifiche richieste:</strong><p>${esc(post.review_note)}</p><small class="mute">Correggi a mano o usa «Riscrivi con Claude»: la nota va con la richiesta. Poi chiedi di nuovo la revisione.</small></div>` : ""}
    ${post.status === "revisione" && owner ? '<p class="note">Da rivedere: leggi l\'anteprima, correggi se serve, poi «Pubblica sul sito» o «Chiedi modifiche».</p>' : ""}
    ${post.status === "pubblicazione" ? `<p class="note">Mandato al sito: il controllo automatico costruisce il sito e lo pubblica in 3–5 minuti. ${post.pr_url ? `<a href="${esc(post.pr_url)}" target="_blank" rel="noopener">Vedi su GitHub</a>` : ""}</p>` : ""}
    ${post.status === "pubblicato" && post.slug ? `<p class="note pos">Online: <a href="/journal/${esc(post.slug)}/" target="_blank" rel="noopener">romesomuch.com/journal/${esc(post.slug)}/</a></p>` : ""}
    <div id="blog-preview-box" hidden>${post.body ? preview(post) : ""}</div>
    <form id="blog-edit" class="blog-edit" data-id="${post.id}">
      <section class="panel blog-form">
        <h2>Articolo</h2>
        ${field("title", "Titolo", post.title, ro)}
        ${field("excerpt", "Riassunto (una frase, sulle card)", post.excerpt, ro)}
        <div class="two">${field("seo_title", "Titolo su Google (max 60)", post.seo_title, `${ro} maxlength="60"`)}
          ${field("slug", "Indirizzo /journal/…", post.slug, `${ro} pattern="[a-z0-9]+(-[a-z0-9]+)*"`, "Minuscole e trattini")}</div>
        ${field("seo_description", "Descrizione su Google (max 160)", post.seo_description, `${ro} maxlength="160"`)}
        ${field("experiences", "Esperienze consigliate in fondo (id, separati da virgola)", post.experiences, ro)}
        <label>Testo (Markdown: ## titoli, **grassetto**, foto come ![descrizione](foto-2))
          <textarea name="body" rows="24" class="mono"${ro}>${esc(post.body ?? "")}</textarea></label>
        ${can ? '<button type="submit" class="btn primary">Salva</button>' : ""}
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Foto</h2>${can ? '<label class="btn small">Aggiungi foto<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-add-photos hidden /></label>' : ""}</div>
        <p class="mute">La foto 1 è la copertina. Nel testo una foto è ![descrizione](foto-N). Il credito va sotto la foto (es. «Photo: [Nome locale](https://sito)»), vuoto se la foto è nostra.</p>
        <div class="blog-images">${images.map((img, i) => `<div class="blog-image" data-image="${img.id}">
            <img src="${imageUrl(post.id, img.id)}" alt="" loading="lazy" />
            <div><strong>${img.position === 1 ? "Foto 1 · copertina" : `Foto ${img.position}`}</strong>
              <label>Descrizione (alt)<input data-alt value="${esc(img.alt ?? "")}"${ro} /></label>
              <label>Credito<input data-credit value="${esc(img.credit ?? "")}" placeholder="Photo: [Locale](https://…)"${ro} /></label>
              ${can ? `<span class="pick-actions">${i ? `<button type="button" class="btn small" data-move="-1">↑</button>` : ""}${i < images.length - 1 ? `<button type="button" class="btn small" data-move="1">↓</button>` : ""}
                <button type="button" class="btn small" data-del-image>Elimina</button></span>` : ""}</div>
          </div>`).join("") || '<p class="empty">Nessuna foto.</p>'}</div>
      </section>
      ${can ? `<section class="panel blog-form">
        <h2>${post.body ? "Riscrivi con Claude" : "Scrivi con Claude"}</h2>
        ${post.body ? '<label>Cosa cambiare<textarea name="instruction" rows="3" placeholder="Es. più corto, aggiungi il prezzo del menu degustazione (85 €), togli la sezione sul parcheggio"></textarea><small>Claude riscrive partendo dalla bozza attuale. Salva prima le modifiche fatte a mano.</small></label>' : ""}
        <button type="button" class="btn" data-blog-generate${writing ? " disabled" : ""}>${post.body ? "Riscrivi" : "Crea l'articolo"}</button>
      </section>` : ""}
      <details class="panel"><summary><strong>Il post di partenza</strong></summary>
        <p class="notes">${esc(post.caption)}</p>${post.notes ? `<p class="notes">${esc(post.notes)}</p>` : ""}
        ${post.post_url ? `<p><a href="${esc(post.post_url)}" target="_blank" rel="noopener">${esc(post.post_url)}</a></p>` : ""}</details>
      ${post.sources ? `<details class="panel"><summary><strong>Fonti controllate da Claude</strong></summary><p class="notes">${esc(post.sources)}</p></details>` : ""}
      ${can ? '<p><button type="button" class="link neg" data-blog-delete>Elimina articolo</button></p>' : ""}
    </form>`;
}

// ---- events ---------------------------------------------------------------------------------

// `rerender` draws the current route again; `writingId` marks a post Claude
// is writing so the page shows it while the request is open.
export function mountBlog(view: HTMLElement, api: Api, rerender: () => void, state: { writing: Set<number> }) {
  const postId = () => Number(view.querySelector<HTMLFormElement>("#blog-edit")?.dataset.id);

  async function write(id: number, instruction = "") {
    state.writing.add(id);
    rerender();
    try {
      await generate(id, instruction);
      say("Articolo pronto: rileggilo");
    } catch (error) {
      say((error as Error).message, true);
    } finally {
      state.writing.delete(id);
      if (location.hash === `#/blog/${id}`) rerender();
    }
  }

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
    } else if ("blogPreview" in d) {
      const box = document.getElementById("blog-preview-box")!;
      box.hidden = !box.hidden;
      el.textContent = box.hidden ? "Anteprima" : "Chiudi anteprima";
      if (!box.hidden) box.scrollIntoView({ behavior: "smooth" });
    } else if ("blogGenerate" in d) {
      const instruction = view.querySelector<HTMLTextAreaElement>("[name=instruction]")?.value ?? "";
      write(postId(), instruction);
    } else if ("blogReview" in d) {
      try {
        await api(`blog/${postId()}/review`, { method: "POST", data: {} });
        say("Revisione chiesta: arriva un'email al titolare");
        rerender();
      } catch (error) { say((error as Error).message, true); }
    } else if ("blogChanges" in d) {
      const note = prompt("Cosa deve cambiare?");
      if (!note?.trim()) return;
      try {
        await api(`blog/${postId()}/changes`, { method: "POST", data: { note } });
        say("Modifiche chieste");
        rerender();
      } catch (error) { say((error as Error).message, true); }
    } else if ("blogPublish" in d) {
      if (!confirm("Pubblicare l'articolo su romesomuch.com? Va online in 3–5 minuti e da qui non si modifica più.")) return;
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
