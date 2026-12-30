// netlify/edge-functions/prerender.js
//
// SOSTITUISCE la Edge Function OG attuale.
// (Cancella la vecchia, altrimenti girano entrambe sullo stesso path.)
//
// Cosa fa:
//  1. Riscrive il blocco OG_START/OG_END con i meta dell'articolo (come prima)
//  2. Inietta il CORPO dell'articolo nell'HTML grezzo, dentro #root
//  3. Aggiunge JSON-LD NewsArticle
//  4. Restituisce un vero 404 se l'articolo non esiste
//  5. In home, inietta i link ai 30 articoli piu' recenti (link crawlabili)
//
// React sovrascrive il contenuto di #root al mount: l'utente non vede
// differenza, il crawler riceve il testo gia' pronto.
//
// ARTICOLI RISERVATI AI LETTORI REGISTRATI
// Chi non ha fatto l'accesso vede l'anteprima e il blocco "continua a
// leggere"; il testo integrale lo riceve solo un crawler di Google o Bing
// VERIFICATO (user-agent + IP negli intervalli ufficiali, shared/crawler.js).
// Le pagine lo dichiarano con isAccessibleForFree=false e la sezione
// .paywall, come chiede Google per i contenuti riservati: cosi' non e'
// cloaking. Il testo sta in Supabase dietro la service_role (migrazione 006):
// questa funzione lo chiede solo per il crawler verificato.

import { METEO_REGIONI, regioneDaSlug, giornoDaUrl, urlDaGiorno, cittaDaSlug, urlCitta } from "../../shared/meteo-geo.js";
import { tuttiAperti } from "../../shared/apertura.js";
import { slugify, SERIE_ALIAS, SOCIALS, STATIC_PAGES as PAGES, RUBRICHE, isRubrica, youtubeId, PRODUZIONI, mailtoProduzioni, fmtMigliaia, AUTORI, autoreDaFirma, autorePath } from "../../shared/site-pages.js";
import { safeBody } from "../../shared/safe-body.js";
import { paragrafiAnteprima } from "../../shared/anteprima.js";
import { crawlerVerificato } from "../../shared/crawler.js";

const SUPABASE_URL = "https://wzkshpgakvasqwrrgkgd.supabase.co";
const SUPABASE_KEY = "sb_publishable_I3s4phA5Be9qnV4pLbWQMQ_8-IGUE-b";
const SITE = "https://iattualita.it";
const OG_DEFAULT = SITE + "/og-default.jpg?v=2";
// Anteprima dei link a /produzioni: il logo ProduzionIAttualità, non quello
// della testata, perche' quel link lo riceve un editore su WhatsApp o in mail.
const OG_PRODUZIONI = SITE + "/og-produzioni.jpg";

// Se le anteprime social si rompessero, metti false e rideploya: si torna
// a servire og:image direttamente da Supabase, senza toccare altro codice.
const OG_VIA_CDN = true;

// ---------- Netlify Image CDN ----------
// Senza questo, l'HTML pre-renderizzato faceva scaricare al browser la cover
// ORIGINALE da Supabase a OGNI apertura di articolo: imgCDN() di app.jsx entra
// in gioco solo dopo il mount di React, troppo tardi per evitare il download.
// Il dominio Supabase e' gia' in allowlist nel blocco [images] di netlify.toml.
// w=900 e' lo stesso valore usato da ArticlePage in app.jsx: stessa variante,
// una sola richiesta di origine verso Supabase invece di due.
const cdn = (u, w) =>
  !u || !/^https?:\/\//.test(u)
    ? u || ""
    : "/.netlify/images?url=" + encodeURIComponent(u) + "&w=" + w + "&q=72&fm=webp";

// Variante assoluta per gli scraper social, che non hanno una <base> e non
// rispettano la cache del browser: ogni condivisione riscarica l'immagine.
// fm=jpg perche' non tutti gli scraper leggono il webp.
const cdnAbs = (u, w) =>
  OG_VIA_CDN && /^https?:\/\//.test(u || "") && u.indexOf(SITE) !== 0
    ? SITE + "/.netlify/images?url=" + encodeURIComponent(u) + "&w=" + w + "&q=80&fm=jpg"
    : u;

// ---------- utility ----------

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const stripTags = (html) =>
  String(html ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

// Taglia a ~155 caratteri senza spezzare le parole
function clip(text, max = 155) {
  const t = stripTags(text);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return (sp > 60 ? cut.slice(0, sp) : cut).replace(/[,;:.\-\s]+$/, "") + "…";
}

// La sanificazione del corpo sta in shared/safe-body.js, condivisa con la
// pagina riservata agli iscritti.

// Data in formato ISO 8601 con orario: Google News vuole il timestamp
function isoDate(d, created) {
  const raw = d || created;
  if (!raw) return "";
  const dt = new Date(raw);
  if (isNaN(dt.getTime())) return "";
  return dt.toISOString();
}

const fmtDateIt = (d) => {
  try {
    return new Date(d).toLocaleDateString("it-IT", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  } catch {
    return "";
  }
};

async function sb(path) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    headers: { apikey: SUPABASE_KEY },
  });
  if (!res.ok) throw new Error("supabase " + res.status);
  return res.json();
}

// Colonne dell'articolo leggibili con la chiave pubblica. body e summary non
// ci sono: dopo la migrazione 006 il pubblico non li puo' leggere.
const ARTICOLO_COLS =
  "id,title,subtitle,category,serie,date,created_at,updated_at,image,og_image,video,link,author_name,anteprima";

// Il testo integrale, solo per il crawler verificato. Usa la chiave segreta
// (variabile d'ambiente, mai nel codice). Se manca, il crawler riceve
// l'anteprima come tutti: meglio meno SEO che il testo esposto.
async function sbTestoIntegrale(id) {
  const key = (globalThis.Netlify && Netlify.env.get("SUPABASE_SERVICE_ROLE_KEY")) || "";
  if (!key) {
    console.warn("prerender: SUPABASE_SERVICE_ROLE_KEY non disponibile alle edge function, il crawler riceve l'anteprima");
    return null;
  }
  const h = { apikey: key };
  if (key.indexOf("eyJ") === 0) h.Authorization = "Bearer " + key;
  try {
    const r = await fetch(SUPABASE_URL + "/rest/v1/news?id=eq." + encodeURIComponent(id) + "&select=body,summary&limit=1", { headers: h });
    if (!r.ok) return null;
    return (await r.json())[0] || null;
  } catch {
    return null;
  }
}



const ALIAS_TO_SERIE = Object.fromEntries(
  Object.entries(SERIE_ALIAS).map(([s, p]) => [p.replace(/^\//, ""), s])
);

// ---------- costruzione dei blocchi ----------

function ogBlock(a) {
  const url = SITE + "/articolo/" + a.id + "/" + slugify(a.title);
  const desc = clip(a.subtitle || a.anteprima || "");
  // og_image (orizzontale 1200×630) ha la precedenza sulla cover verticale
  const hasOg = !!a.og_image;
  const img = a.og_image || a.image || OG_DEFAULT;
  const published = isoDate(a.date, a.created_at);
  const modified = isoDate(a.updated_at) || published;

  // Dimensioni dichiarate solo quando le conosciamo davvero: og_image esce
  // sempre da make_og.py (1200×630), e og-default.jpg e' anch'essa 1200×630.
  // Sulla cover caricata a mano non sappiamo la misura: meglio tacere che
  // mentire, altrimenti lo scraper costruisce un'anteprima sbagliata.
  const imgOg = cdnAbs(img, 1200);
  const knownSize = hasOg || img === OG_DEFAULT;
  const imgMeta = knownSize
    ? `<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/jpeg">`
    : "";

  return `<title>${esc(a.title)} · Iattualità</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Iattualità">
<meta property="og:locale" content="it_IT">
<meta property="og:title" content="${esc(a.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(imgOg)}">
<meta property="og:image:secure_url" content="${esc(imgOg)}">
<meta property="og:image:alt" content="${esc(a.title)}">
${imgMeta}
${published ? `<meta property="article:published_time" content="${esc(published)}">` : ""}
${modified ? `<meta property="article:modified_time" content="${esc(modified)}">` : ""}
${a.author_name ? `<meta property="article:author" content="${esc(nomeFirma(a.author_name))}">` : ""}
${a.category ? `<meta property="article:section" content="${esc(a.category)}">` : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(a.title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(imgOg)}">
<script type="application/ld+json">${ld(newsArticleLd(a, url, imgOg, published, modified, desc))}</script>
<script type="application/ld+json">${ld(breadcrumbLd(a, url))}</script>${videoLdTag(a, desc, published)}`;
}

// VideoObject per gli articoli con un video YouTube (le edizioni del TG e del
// meteo, soprattutto): e' cio' che permette a Google di mostrarli anche nei
// risultati Video. uploadDate e' obbligatorio: senza data, niente blocco.
function videoLdTag(a, desc, published) {
  const yt = youtubeId(a.video);
  if (!yt || !published) return "";
  return `
<script type="application/ld+json">${ld({
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: String(a.title || "").slice(0, 110),
    description: desc || a.title,
    thumbnailUrl: ["https://img.youtube.com/vi/" + yt + "/hqdefault.jpg"],
    uploadDate: published,
    embedUrl: "https://www.youtube.com/embed/" + yt,
    inLanguage: "it-IT",
    publisher: { "@type": "NewsMediaOrganization", name: "Iattualità", url: SITE }
  })}</script>`;
}

// JSON-LD serializzato in modo che un "<" nel testo non chiuda lo <script>
const ld = (obj) => JSON.stringify(obj).replace(/</g, "\\u003c");

function breadcrumbLd(a, url) {
  const items = [{ "@type": "ListItem", position: 1, name: "Home", item: SITE }];
  if (a.category)
    items.push({
      "@type": "ListItem",
      position: 2,
      name: a.category,
      item: SITE + "/argomento/" + encodeURIComponent(a.category),
    });
  items.push({
    "@type": "ListItem",
    position: items.length + 1,
    name: a.title,
  });
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items,
  };
}

// ---------- firme ----------
// La firma porta alla pagina dell'autore (shared/site-pages.js, AUTORI). Le
// varianti scritte a mano («Andre'», spazi in piu') si mostrano con il nome
// giusto; una firma che non e' tra gli autori resta testo semplice.
function nomeFirma(firma) {
  const k = autoreDaFirma(firma);
  return k ? AUTORI[k].nome : String(firma || "").trim();
}

function firmaHtml(firma) {
  const k = autoreDaFirma(firma);
  if (!k) return `<span rel="author">${esc(String(firma).trim())}</span>`;
  return `<a href="${autorePath(k)}" rel="author" style="color:#2C5AA0">${esc(AUTORI[k].nome)}</a>`;
}

function autoreLd(firma) {
  const k = autoreDaFirma(firma);
  if (k) return { "@type": AUTORI[k].tipo, name: AUTORI[k].nome, url: SITE + autorePath(k) };
  if (firma && String(firma).trim()) return { "@type": "Person", name: String(firma).trim() };
  return { "@type": "Organization", name: "Iattualità", url: SITE };
}

function newsArticleLd(a, url, img, published, modified, desc) {
  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    headline: String(a.title || "").slice(0, 110),
    description: desc,
    image: [img],
    datePublished: published || undefined,
    dateModified: modified || published || undefined,
    articleSection: a.category || undefined,
    inLanguage: "it-IT",
    // Il testo completo e' riservato ai lettori registrati: lo si
    // dichiara a Google, insieme alla parte della pagina che e' riservata.
    // Le rubriche (TG, meteo) invece sono libere per tutti.
    // Fino alla data di shared/apertura.js lo sono tutti gli articoli.
    ...(isRubrica(a.serie) || tuttiAperti()
      ? { isAccessibleForFree: true }
      : {
          isAccessibleForFree: false,
          hasPart: {
            "@type": "WebPageElement",
            isAccessibleForFree: false,
            cssSelector: ".paywall",
          },
        }),
    author: autoreLd(a.author_name),
    publisher: {
      "@type": "NewsMediaOrganization",
      name: "Iattualità",
      url: SITE,
      logo: {
        "@type": "ImageObject",
        url: SITE + "/favicon-192.png",
        width: 192,
        height: 192,
      },
    },
  };
}

// Il blocco al posto del testo, per chi non ha fatto l'accesso. React lo
// sostituisce con il modulo vero (email e codice): qui serve solo a occupare
// lo stesso spazio e a dire cosa c'e' dopo, anche a chi non esegue script.
const BLOCCO_ACCESSO = `<div class="paywall" style="margin:4px 0 0;background:#FFFFFF;border:1px solid #E3DFD6;border-radius:16px;padding:20px 18px 22px">
<p style="font-family:Anton,sans-serif;font-size:24px;line-height:1.1;color:#16243F;margin:0 0 8px">Continua a leggere</p>
<p style="font-size:15px;line-height:1.5;color:#2A3A57;margin:0">Registrati con la tua email: ti mandiamo un codice di 6 cifre e leggi tutti gli articoli di Iattualità.</p>
</div>`;

function anteprimaHtml(a) {
  const par = paragrafiAnteprima(a.anteprima);
  return par.map((p) => `<p style="margin:0 0 14px">${esc(p)}</p>`).join("") + BLOCCO_ACCESSO;
}

// completo: { body, summary } per il crawler verificato e, per le rubriche
// libere (TG, meteo), per chiunque. Altrimenti null.
function articleHtml(a, completo) {
  const libera = isRubrica(a.serie);          // impaginazione da rubrica (video in alto, link alle edizioni)
  const testoLibero = libera || tuttiAperti(); // il testo si legge senza registrazione
  const body = completo
    ? // data-corpo-completo: app.jsx lo raccoglie prima di montare React, cosi'
      // anche la pagina renderizzata da Google (che esegue JavaScript) mostra
      // il testo invece del blocco. Negli articoli riservati esiste solo
      // nella risposta al crawler; nelle rubriche libere c'e' per tutti, e
      // senza la classe .paywall, perche' non c'e' niente di riservato.
      `<div class="${testoLibero ? "article-body" : "paywall"}" data-corpo-completo data-articolo="${esc(a.id)}">${
        completo.body && completo.body.trim()
          ? safeBody(completo.body)
          : "<p>" + esc(completo.summary || "").replace(/\n/g, "<br>") + "</p>"
      }</div>`
    : testoLibero
    ? // Testo non disponibile (chiave di servizio mancante): l'anteprima, ma
      // senza l'invito a registrarsi, che qui non avrebbe senso.
      paragrafiAnteprima(a.anteprima).map((p) => `<p style="margin:0 0 14px">${esc(p)}</p>`).join("")
    : anteprimaHtml(a);

  // Nelle rubriche il video e' il contenuto principale e prende il posto della
  // copertina. Qui c'e' l'anteprima dello Short con le stesse misure del
  // player verticale di app.jsx (9:16, largo al massimo 340px): quando React
  // monta il player la pagina non salta.
  const yt = libera ? youtubeId(a.video) : null;
  // La cover passa dalla Image CDN: e' la riga che pesava di piu' sull'egress.
  const cover = yt
    ? `<a href="https://www.youtube.com/shorts/${esc(yt)}" style="display:block;width:100%;max-width:340px;aspect-ratio:9/16;margin:0 auto 18px;border-radius:16px;overflow:hidden;background:#000"><img src="https://img.youtube.com/vi/${esc(yt)}/hqdefault.jpg" alt="${esc(a.title)}" decoding="async" style="width:100%;height:100%;object-fit:cover"></a>`
    : a.image
    ? `<img src="${esc(cdn(a.image, 900))}" alt="${esc(a.title)}" width="760" height="428" decoding="async" style="width:100%;height:auto;border-radius:16px;margin:0 0 18px">`
    : "";
  const rubrica = libera
    ? `<p style="margin-top:24px"><a href="${esc(SERIE_ALIAS[a.serie])}" style="color:#2C5AA0;font-weight:700">${esc(RUBRICHE[a.serie].nome)}: tutte le edizioni</a></p>`
    : "";

  return `<article style="max-width:760px;margin:0 auto;padding:18px 16px;font-family:Barlow,system-ui,sans-serif;color:#2A3A57;line-height:1.7">
<p style="font-size:12px;color:#7A8499;margin:0 0 10px">
<a href="/" style="color:#2C5AA0">Iattualità</a>
${a.category ? ` · <a href="/argomento/${encodeURIComponent(a.category)}" style="color:#2C5AA0">${esc(a.category)}</a>` : ""}
${a.author_name ? ` · di ${firmaHtml(a.author_name)}` : ""}
${a.date ? ` · <time datetime="${esc(String(a.date).slice(0, 10))}">${esc(fmtDateIt(a.date))}</time>` : ""}
</p>
<h1 style="font-family:Anton,sans-serif;font-weight:400;font-size:34px;line-height:1.08;color:#16243F;margin:0 0 12px">${esc(a.title)}</h1>
${a.subtitle ? `<p style="font-size:19px;font-weight:700;color:#16243F;margin:0 0 16px">${esc(a.subtitle)}</p>` : ""}
${cover}
<div style="font-size:17px">${body}</div>
${rubrica}
${a.category ? `<p style="margin-top:24px"><a href="/argomento/${encodeURIComponent(a.category)}" style="color:#2C5AA0;font-weight:700">Altri articoli in ${esc(a.category)}</a></p>` : ""}
</article>`;
}

// La home pre-renderizzata deve occupare lo STESSO spazio che occupera'
// React, altrimenti quando React monta la pagina si allunga di colpo e tutto
// cio' che sta sotto salta. Era esattamente il difetto misurato: il
// contenitore passava da 1009 a 6797 pixel a un secondo dal caricamento, per
// un Cumulative Layout Shift di 0,939 (oltre nove volte la soglia di 0,1).
//
// Quindi qui si replica la geometria delle schede di app.jsx: stesso numero
// di articoli (10), stesse proporzioni dell'immagine (16/9 per la scheda
// grande, 16/10 per le altre), stessi caratteri, margini e spaziature.
// aspect-ratio fa il lavoro pesante: lo spazio dell'immagine e' riservato
// prima ancora che l'immagine arrivi, a qualunque larghezza di schermo.
//
// Le proporzioni e i valori qui sotto devono restare allineati a NewsCard in
// app.jsx. Se cambi il taglio delle immagini li', cambialo anche qui,
// altrimenti il salto torna.
function homeHtml(list) {
  const card = (a, grande) => {
    const url = "/articolo/" + esc(a.id) + "/" + slugify(a.title);
    const img = a.image
      ? `<img src="${esc(cdn(a.image, grande ? 900 : 600))}" alt="${esc(a.title)}" ${grande ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" style="width:100%;height:100%;object-fit:cover">`
      : '<div style="width:100%;height:100%;background:linear-gradient(135deg,#16243F,#2C5AA0)"></div>';

    if (grande) {
      // Scheda in evidenza: il titolo sta sopra l'immagine, quindi l'altezza
      // e' quella dell'immagine e basta.
      return `<div style="background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E3DFD6;margin:0 0 16px">
  <div style="position:relative;aspect-ratio:16/9;background:#16243F">${img}
    <div style="position:absolute;inset:0;background:linear-gradient(to top,rgba(14,17,23,.85),transparent 60%)"></div>
    <div style="position:absolute;bottom:14px;left:16px;right:16px">
      <h2 style="font-family:Anton,sans-serif;font-weight:400;font-size:clamp(20px,5vw,30px);margin:0;line-height:1.05">
        <a href="${url}" style="color:#F5F5F5;text-decoration:none">${esc(a.title)}</a>
      </h2>
    </div>
  </div>
</div>`;
    }

    return `<div style="background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #E3DFD6;display:flex;flex-direction:column">
  <div style="position:relative;aspect-ratio:16/10;background:#16243F">${img}</div>
  <div style="padding:12px 14px;flex:1;display:flex;flex-direction:column">
    <h3 style="font-family:Anton,sans-serif;font-weight:400;font-size:18px;margin:0 0 6px;line-height:1.1">
      <a href="${url}" style="color:#16243F;text-decoration:none">${esc(a.title)}</a>
    </h3>
    ${a.subtitle ? `<p style="margin:0 0 10px;font-size:13.5px;color:#2A3A57;line-height:1.4;font-weight:600">${esc(a.subtitle)}</p>` : ""}
    <div style="margin-top:auto;font-size:11.5px;color:#7A8499">${a.category ? esc(a.category) : ""}</div>
  </div>
</div>`;
  };

  const cats = [...new Set(list.map((a) => a.category).filter(Boolean))].sort();
  const catLinks = cats
    .map((c) => `<a href="/argomento/${encodeURIComponent(c)}" style="color:#2C5AA0;margin-right:12px;font-weight:600">${esc(c)}</a>`)
    .join("");

  const [primo, ...altri] = list;

  return `<div style="max-width:980px;margin:0 auto;padding:16px;font-family:Barlow,system-ui,sans-serif">
<h1 style="font-family:Anton,sans-serif;font-weight:400;color:#16243F;font-size:clamp(22px,5vw,30px);margin:0 0 10px">Iattualità — Notizie verificate con i dati</h1>
<nav style="margin:0 0 16px;font-size:14px">${catLinks}</nav>
${primo ? card(primo, true) : ""}
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
${altri.map((a) => card(a, false)).join("\n")}
</div>
<p style="margin:22px 0 0"><a href="/archivio" style="color:#2C5AA0;font-weight:700">Tutti gli articoli</a></p>
</div>`;
}

// ---------- blocchi delle pagine non-articolo ----------

// Blocco <head> generico: titolo, descrizione, canonical, og. Nessun
// article:* perche' queste non sono notizie: sono pagine stabili.
function pageOgBlock(title, desc, url, ldObj, img = OG_DEFAULT) {
  return `<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Iattualità">
<meta property="og:locale" content="it_IT">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(img)}">
${ldObj ? `<script type="application/ld+json">${ld(ldObj)}</script>` : ""}`;
}

const WRAP_OPEN =
  '<div style="max-width:760px;margin:0 auto;padding:18px 16px;font-family:Barlow,system-ui,sans-serif;color:#2A3A57;line-height:1.7">';
const H1 =
  'style="font-family:Anton,sans-serif;font-weight:400;font-size:32px;line-height:1.1;color:#16243F;margin:0 0 12px"';

// Pagina istituzionale: h1, intro, sezioni. Stesso testo che vede il lettore.
function staticPageHtml(p) {
  const blocks = (p.blocks || [])
    .map(
      (b) =>
        `<h2 style="font-family:Anton,sans-serif;font-weight:400;font-size:22px;color:#16243F;margin:22px 0 8px">${esc(
          b.h
        )}</h2>` +
        (b.p || []).map((t) => `<p>${esc(t)}</p>`).join("") +
        (b.links && b.links.length
          ? `<p>${b.links.map((l) => `<a href="${esc(l.href)}" style="color:#2C5AA0;font-weight:700">${esc(l.label)}</a>`).join(" · ")}</p>`
          : "")
    )
    .join("");
  return `${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a></p>
<h1 ${H1}>${esc(p.h1)}</h1>
<p style="font-size:19px;font-weight:700;color:#16243F">${esc(p.intro || "")}</p>
${blocks}
</div>`;
}

// Lista di articoli riusata da /argomento, /serie e /archivio.
function listHtml(title, intro, list, extra) {
  const items = list
    .map(
      (a) =>
        `<li style="margin:0 0 14px"><a href="/articolo/${esc(a.id)}/${slugify(
          a.title
        )}" style="color:#16243F;font-weight:700;text-decoration:none">${esc(a.title)}</a>${
          a.subtitle
            ? `<br><span style="color:#2A3A57;font-size:14px">${esc(a.subtitle)}</span>`
            : ""
        }</li>`
    )
    .join("\n");
  return `${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a></p>
<h1 ${H1}>${esc(title)}</h1>
${intro ? `<p style="font-size:17px;color:#2A3A57">${esc(intro)}</p>` : ""}
<ul style="list-style:none;padding:0;margin:18px 0 0">${items}</ul>
${extra || ""}
</div>`;
}

// CollectionPage con ItemList: dice a Google che la pagina e' un indice,
// non un articolo. Evita che venga valutata come contenuto povero.
function collectionLd(name, url, list) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    url,
    isPartOf: { "@type": "WebSite", name: "Iattualità", url: SITE },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: list.length,
      itemListElement: list.slice(0, 30).map((a, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: SITE + "/articolo/" + a.id + "/" + slugify(a.title),
        name: String(a.title || "").slice(0, 110),
      })),
    },
  };
}

function webPageLd(name, desc, url) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name,
    description: desc,
    url,
    isPartOf: { "@type": "WebSite", name: "Iattualità", url: SITE },
    publisher: { "@type": "NewsMediaOrganization", name: "Iattualità", url: SITE },
  };
}

// Le risposte costruite qui sostituiscono quella originale, e con essa
// tutti gli header impostati in _headers. Senza questo passaggio le pagine
// HTML uscivano SENZA Content-Security-Policy, X-Frame-Options,
// X-Content-Type-Options e Referrer-Policy: restavano solo sui file statici,
// cioe' esattamente dove non servono. Qui si riparte dagli header originali
// e si sovrascrivono solo i due che ci riguardano.
//
// content-length e content-encoding vanno tolti: descrivono il corpo di
// prima, non quello nuovo.
function intestazioni(res, cacheControl) {
  const h = new Headers(res.headers);
  h.set("content-type", "text/html; charset=utf-8");
  if (cacheControl) h.set("cache-control", cacheControl);
  h.delete("content-length");
  h.delete("content-encoding");
  return h;
}

// Serve la shell non modificata. Serve nei casi di errore del database:
// il corpo della risposta originale e' gia' stato consumato da res.text(),
// quindi restituire "res" non funziona — la richiesta finisce in errore 500.
// E' esattamente cio' che succedeva: un id di articolo malformato mandava
// Supabase in errore e il lettore si prendeva un 500 invece di un 404.
// no-store perche' un guasto momentaneo non va messo in cache.
function shell(res, html) {
  return new Response(html, { status: 200, headers: intestazioni(res, "no-store") });
}

// Pagina non esistente: 404 vero + noindex. Senza questo, il rewrite
// "/* -> /index.html 200" di netlify.toml trasforma ogni URL sbagliato
// in una copia della home con stato 200 (soft 404).
function notFound(res, html) {
  const nf =
    "<!--OG_START-->\n<title>Pagina non trovata · Iattualità</title>\n" +
    '<meta name="robots" content="noindex">\n<!--OG_END-->';
  const out = html
    .replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => nf)
    .replace(/<meta name="robots" content="index, follow[^"]*">/, () => "");
  return new Response(out, { status: 404, headers: intestazioni(res, "no-store") });
}

// Codici del tempo (WMO) come li scrive meteo.jsx, in minuscolo.
const DESC_METEO = { 0: "sereno", 1: "poco nuvoloso", 2: "nubi sparse", 3: "coperto", 45: "nebbia", 48: "nebbia gelata", 51: "pioviggine debole", 53: "pioviggine", 55: "pioviggine forte", 56: "pioviggine gelata", 57: "pioviggine gelata", 61: "pioggia debole", 63: "pioggia", 65: "pioggia forte", 66: "pioggia gelata", 67: "pioggia gelata", 71: "neve debole", 73: "neve", 75: "neve forte", 77: "granelli di neve", 80: "rovesci deboli", 81: "rovesci", 82: "rovesci forti", 85: "rovesci di neve", 86: "rovesci di neve", 95: "temporale", 96: "temporale con grandine", 99: "temporale con grandine" };
const GIORNI_IT = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
const MESI_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
// "2026-12-08" -> "Martedì 8 dicembre" (senza Intl: stesso risultato ovunque)
function giornoIt(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || "");
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return GIORNI_IT[dt.getUTCDay()] + " " + +m[3] + " " + MESI_IT[+m[2] - 1];
}

// ---------- handler ----------

export default async function handler(request, context) {
  const res = await context.next();
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("text/html")) return res;

  const url = new URL(request.url);
  const path = decodeURIComponent(url.pathname);
  let html = await res.text();

  // NB: la replace con stringa interpreta $&, $', $` e $1 come pattern.
  // Il corpo di un articolo puo' contenerli ("costa 5$" seguito da un
  // apostrofo). Si usa sempre una funzione come sostituto.
  const inject = (markup) =>
    html.replace('<div id="root"></div>', () => '<div id="root">' + markup + "</div>");

  // ---- HOME ----
  if (path === "/") {
    try {
      const list = await sb(
        "news?select=id,title,subtitle,category,image&order=date.desc.nullslast,created_at.desc&limit=10"
      );
      if (list.length) html = inject(homeHtml(list));
    } catch {
      /* in caso di errore si serve la shell originale */
    }
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=300") });
  }

  // ---- PRODUZIONI VIDEO ----
  // La pagina dei servizi per altre testate. Il link lo riceve un editore:
  // l'anteprima deve mostrare il logo ProduzionIAttualita' e il crawler deve
  // trovare servizi, passaggi e domande gia' nell'HTML.
  {
    const segP = path.replace(/^\/+|\/+$/g, "");
    if (segP === "produzioni") {
      const p = PRODUZIONI;
      const u = SITE + "/produzioni";
      const blk =
        "<!--OG_START-->\n" +
        pageOgBlock(p.title, p.desc, u, webPageLd("Produzioni video", p.desc, u), OG_PRODUZIONI) +
        "\n<!--OG_END-->";
      html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
      const voci = (arr) => "<ul>" + arr.map((x) => `<li><strong>${esc(x.h)}</strong>: ${esc(x.p)}</li>`).join("") + "</ul>";
      html = inject(`${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a> · Produzioni video</p>
<h1 ${H1}>${esc(p.h1)}</h1>
<p style="font-size:19px;font-weight:700;color:#16243F">${esc(p.intro)}</p>
<h2>Cosa facciamo</h2>
${voci(p.servizi)}
<h2>Come funziona</h2>
<ol>${p.passi.map((x) => `<li><strong>${esc(x.h)}</strong>: ${esc(x.p)}</li>`).join("")}</ol>
<h2>${esc(p.suMisura.h)}</h2>
<p>${esc(p.suMisura.p)}</p>
<h2>${esc(p.perche.h)}</h2>
<p>${esc(p.perche.p)} <a href="/numeri" style="color:#2C5AA0">I nostri numeri</a> · <a href="/tg" style="color:#2C5AA0">Il TG</a></p>
<h2>${esc(p.prezzi.h)}</h2>
<p>${esc(p.prezzi.p)}</p>
${p.prezzi.prova ? `<p><strong>${esc(p.prezzi.prova.h)}</strong>: ${esc(p.prezzi.prova.p)}</p>` : ""}
<h2>Domande frequenti</h2>
${p.faq.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join("")}
<p><a href="${esc(mailtoProduzioni())}" style="color:#2C5AA0;font-weight:700">${esc(p.email)}</a></p>
</div>`);
      return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=3600") });
    }
  }

  // ---- PAGINE ISTITUZIONALI ----
  // Sono le pagine che Google News guarda per capire chi c'e' dietro la
  // testata. Finora arrivavano al crawler come guscio vuoto.
  const segRaw = path.replace(/^\/+|\/+$/g, "");
  if (PAGES[segRaw]) {
    const p = PAGES[segRaw];
    const u = SITE + "/" + segRaw;
    const blk =
      "<!--OG_START-->\n" +
      pageOgBlock(p.title, p.desc, u, webPageLd(p.h1, p.desc, u)) +
      "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    html = inject(staticPageHtml(p));
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=3600") });
  }

  // ---- AUTORE: /autore/<slug> ----
  // La pagina a cui porta la firma: chi e', che ruolo ha, cosa ha scritto.
  // Google News la usa per capire chi scrive gli articoli (ProfilePage).
  const ma = path.match(/^\/autore\/([^/]+)\/?$/);
  if (ma) {
    const k = decodeURIComponent(ma[1]).toLowerCase();
    const au = Object.prototype.hasOwnProperty.call(AUTORI, k) ? AUTORI[k] : null;
    if (!au) return notFound(res, html);
    let tutti = [];
    try {
      tutti = await sb("news?select=id,title,subtitle,author_name&order=date.desc.nullslast,created_at.desc&limit=2000");
    } catch {
      return shell(res, html);
    }
    const list = tutti.filter((a) => autoreDaFirma(a.author_name) === k).slice(0, 60);
    const u = SITE + autorePath(k);
    const t = au.nome + " · " + au.ruolo + " · Iattualità";
    const d = au.bio[0];
    const persona = {
      "@type": au.tipo,
      name: au.nome,
      url: u,
      description: au.bio.join(" "),
      ...(au.tipo === "Person"
        ? { jobTitle: au.ruolo, worksFor: { "@type": "NewsMediaOrganization", name: "Iattualità", url: SITE } }
        : { parentOrganization: { "@type": "NewsMediaOrganization", name: "Iattualità", url: SITE } })
    };
    const ldObj = {
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: u,
      name: au.nome,
      mainEntity: persona,
      isPartOf: { "@type": "WebSite", name: "Iattualità", url: SITE }
    };
    const blk = "<!--OG_START-->\n" + pageOgBlock(t, clip(d), u, ldObj) + "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    const voci = list
      .map((a) => `<li style="margin:0 0 14px"><a href="/articolo/${esc(a.id)}/${slugify(a.title)}" style="color:#16243F;font-weight:700;text-decoration:none">${esc(a.title)}</a>${a.subtitle ? `<br><span style="color:#2A3A57;font-size:14px">${esc(a.subtitle)}</span>` : ""}</li>`)
      .join("\n");
    html = inject(`${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a> / <a href="/chi-siamo" style="color:#2C5AA0">Chi siamo</a></p>
<h1 ${H1}>${esc(au.nome)}</h1>
<p style="font-size:17px;font-weight:700;color:#16243F;margin:0 0 12px">${esc(au.ruolo)}</p>
${au.bio.map((p) => `<p>${esc(p)}</p>`).join("")}
${list.length ? `<h2 style="font-family:Anton,sans-serif;font-weight:400;font-size:22px;color:#16243F;margin:22px 0 8px">Gli articoli</h2>
<ul style="list-style:none;padding:0;margin:12px 0 0">${voci}</ul>` : ""}
<p style="margin-top:22px"><a href="/chi-siamo" style="color:#2C5AA0;font-weight:700">Chi siamo</a> · <a href="/standard-editoriali" style="color:#2C5AA0;font-weight:700">Standard editoriali</a> · <a href="/trasparenza-ia" style="color:#2C5AA0;font-weight:700">Trasparenza sull'IA</a></p>
</div>`);
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=900") });
  }

  // ---- NEWSLETTER ----
  if (segRaw === "newsletter") {
    const u = SITE + "/newsletter";
    const t = "La settimana in 5 notizie · la newsletter di Iattualità";
    const d =
      "La settimana in 5 notizie, verificate con i dati: ogni domenica mattina nella tua email, da una redazione indipendente.";
    const blk = "<!--OG_START-->\n" + pageOgBlock(t, d, u, webPageLd("Newsletter", d, u)) + "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    html = inject(
      `${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a></p>
<h1 ${H1}>La settimana in 5 notizie</h1>
<p style="font-size:19px;font-weight:700;color:#16243F">${esc(d)}</p>
</div>`
    );
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=3600") });
  }

  // ---- I NOSTRI NUMERI ----
  // Pagina da mandare a sponsor e uffici stampa: il crawler (e l'anteprima
  // dei link condivisi) deve trovare i numeri gia' nell'HTML.
  if (segRaw === "numeri") {
    let righe = [];
    try {
      righe = await sb("numeri_social?select=piattaforma,follower,visualizzazioni,periodo,aggiornato_at");
    } catch {
      /* senza numeri la pagina esce comunque, e React riprova */
    }
    const NOMI = { youtube: "YouTube", instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok" };
    const fmt = fmtMigliaia;
    const valide = righe.filter((r) => r.follower != null).sort((a, b) => b.follower - a.follower);
    const totale = valide.reduce((s, r) => s + Number(r.follower), 0);
    const u = SITE + "/numeri";
    const t = "I nostri numeri · Iattualità";
    const d = totale
      ? fmt(totale) + " persone seguono Iattualità sui social. Follower e visualizzazioni di ogni canale, con la data dell'ultimo aggiornamento."
      : "Follower e visualizzazioni dei canali di Iattualità, con la data dell'ultimo aggiornamento.";
    const blk = "<!--OG_START-->\n" + pageOgBlock(t, d, u, webPageLd("I nostri numeri", d, u)) + "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    html = inject(`${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a></p>
<h1 ${H1}>I nostri numeri</h1>
${totale ? `<p style="font-size:19px;font-weight:700;color:#16243F">${esc(fmt(totale))} persone ci seguono sui social</p>` : ""}
<ul>${valide
      .map(
        (r) =>
          `<li><strong>${esc(NOMI[r.piattaforma] || r.piattaforma)}</strong>: ${esc(fmt(r.follower))} ${r.piattaforma === "youtube" ? "iscritti" : "follower"}${
            r.visualizzazioni != null ? `, ${esc(fmt(r.visualizzazioni))} visualizzazioni${r.periodo ? " (" + esc(r.periodo) + ")" : ""}` : ""
          }${r.aggiornato_at ? ` — aggiornato il ${esc(fmtDateIt(r.aggiornato_at))}` : ""}</li>`
      )
      .join("")}</ul>
</div>`);
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=3600") });
  }

  // ---- CONTATTI E SOCIAL ----
  // Per una testata la pagina contatti e' un segnale di affidabilita': dice a
  // chi legge (e a Google News) che dietro il sito c'e' qualcuno di
  // raggiungibile. Finora nessuna delle due aveva un indirizzo proprio.
  if (segRaw === "contatti" || segRaw === "social") {
    let info = {};
    try {
      const rows = await sb("site_info?id=eq.1&select=*");
      info = rows[0] || {};
    } catch {
      /* senza recapiti la pagina esce comunque, solo piu' scarna */
    }
    const social = SOCIALS.filter((s) => info[s.k]);
    const socialHtml = social.length
      ? `<p style="margin-top:18px">${social
          .map(
            (s) =>
              `<a href="${esc(info[s.k])}" rel="noopener" style="color:#2C5AA0;font-weight:700;margin-right:14px">${esc(s.n)}</a>`
          )
          .join("")}</p>`
      : "";

    const isContatti = segRaw === "contatti";
    const u = SITE + "/" + segRaw;
    const t = isContatti ? "Contatti · Iattualità" : "Seguici · Iattualità";
    const d = isContatti
      ? "Come contattare la redazione di Iattualità: segnalazioni, collaborazioni, rettifiche e richieste."
      : "Tutti i canali di Iattualità in un posto solo: TikTok, Instagram, Facebook, YouTube, Threads.";

    const recapiti = isContatti
      ? (info.email ? `<p><strong>Email:</strong> <a href="mailto:${esc(info.email)}" style="color:#2C5AA0">${esc(info.email)}</a></p>` : "") +
        (info.phone ? `<p><strong>Telefono:</strong> ${esc(info.phone)}</p>` : "")
      : "";

    const ldObj = isContatti
      ? {
          "@context": "https://schema.org",
          "@type": "ContactPage",
          name: "Contatti",
          description: d,
          url: u,
          isPartOf: { "@type": "WebSite", name: "Iattualità", url: SITE },
          mainEntity: {
            "@type": "NewsMediaOrganization",
            name: "Iattualità",
            url: SITE,
            email: info.email || undefined,
            telephone: info.phone || undefined,
            sameAs: social.map((s) => info[s.k])
          }
        }
      : webPageLd("Seguici", d, u);

    const blk = "<!--OG_START-->\n" + pageOgBlock(t, d, u, ldObj) + "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    html = inject(`${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a></p>
<h1 ${H1}>${isContatti ? "Contatti" : "Seguici"}</h1>
<p style="font-size:19px;font-weight:700;color:#16243F">${esc(
      isContatti
        ? "Segnalazioni, collaborazioni o richieste: scrivici. Leggiamo tutto."
        : "Tutti i nostri canali in un posto solo. Resta aggiornato dove preferisci."
    )}</p>
${recapiti}
${socialHtml}
</div>`);
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=3600") });
  }

  // ---- ARCHIVIO ----
  if (segRaw === "archivio") {
    let list = [];
    try {
      list = await sb("news?select=id,title,subtitle&order=date.desc.nullslast,created_at.desc&limit=100");
    } catch {
      return shell(res, html); // errore DB: shell originale, mai un 404 inventato
    }
    const u = SITE + "/archivio";
    const t = "Archivio · Iattualità";
    const d = "Tutti gli articoli di Iattualità, dal piu' recente.";
    const blk = "<!--OG_START-->\n" + pageOgBlock(t, d, u, collectionLd("Archivio", u, list)) + "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    html = inject(listHtml("Archivio", d, list));
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=900") });
  }

  // ---- ARGOMENTO ----
  const mc = path.match(/^\/argomento\/([^/]+)/);
  if (mc) {
    const cat = decodeURIComponent(mc[1]);
    let list = [];
    try {
      list = await sb(
        "news?select=id,title,subtitle&category=eq." +
          encodeURIComponent(cat) +
          "&order=date.desc.nullslast,created_at.desc&limit=60"
      );
    } catch {
      return shell(res, html);
    }
    // Categoria senza articoli: non esiste. 404 vero invece di pagina vuota.
    if (!list.length) return notFound(res, html);
    const u = SITE + "/argomento/" + encodeURIComponent(cat);
    const t = cat + " · Iattualità";
    const d = "Tutti gli articoli di Iattualità nella categoria " + cat + ", verificati con i dati.";
    const blk = "<!--OG_START-->\n" + pageOgBlock(t, d, u, collectionLd(cat, u, list)) + "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    html = inject(listHtml(cat, d, list));
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=900") });
  }

  // Vecchio indirizzo della pagina dei reel settimanali: ora c'e' l'hub /meteo.
  if (/^\/serie\/meteo\/?$/i.test(path)) {
    return new Response(null, { status: 301, headers: { Location: SITE + "/meteo", "Cache-Control": "public, max-age=3600" } });
  }

  // ---- METEO: /meteo, /meteo/gg-mm-aa, /meteo/<regione> ----
  // Dal 27/11/2026 /meteo non e' piu' l'elenco della serie "Meteo": e' l'hub
  // che si aggiorna ogni mattina dalla tabella meteo_giorni (edge function
  // Supabase meteo-sito). Viene prima del blocco SERIE, che altrimenti
  // prenderebbe /meteo come alias della serie. Gli articoli della vecchia
  // serie restano ai loro indirizzi /articolo/...
  // /meteo/<regione>/<citta> (dal 27/11/2026): pagina di un capoluogo di provincia
  const mcit = path.match(/^\/meteo\/([^/]+)\/([^/]+)\/?$/);
  const mm = mcit ? [path, mcit[1]] : path.match(/^\/meteo(?:\/([^/]+))?\/?$/);
  if (mm) {
    const seg = mm[1] ? decodeURIComponent(mm[1]).toLowerCase() : "";
    const cs = mcit ? decodeURIComponent(mcit[2]).toLowerCase() : "";
    const citta = mcit ? cittaDaSlug(seg, cs) : null;
    // comune che non e' capoluogo: tabella meteo_comuni (dati calcolati ogni mattina da meteo-comuni)
    if (mcit && !citta) {
      const rg = regioneDaSlug(seg);
      if (!rg || !/^[a-z-]+$/.test(cs)) return notFound(res, html);
      let c;
      try { c = (await sb("meteo_comuni?select=nome,prov,dati,capoluogo&regione=eq." + seg + "&slug=eq." + cs))[0]; } catch { return shell(res, html); }
      if (!c || c.capoluogo) return notFound(res, html);
      const p = c.dati || null;
      const DESC = DESC_METEO;
      const u = SITE + "/meteo/" + seg + "/" + cs;
      const t = "Meteo " + c.nome + " oggi e prossimi giorni · Iattualità";
      const oggi = p ? `${(DESC[p.cod] || "").replace(/^./, (x) => x.toUpperCase())}, minima ${Math.round(p.min)}°, massima ${Math.round(p.max)}°${p.mm >= 0.5 ? ", " + String(p.mm).replace(".", ",") + " mm di pioggia" : ""}. ` : "";
      const d = "Meteo a " + c.nome + " (" + c.prov + ") oggi: " + oggi + "Mattina, pomeriggio e sera, pioggia ora per ora e tendenza dei prossimi giorni.";
      const fasce = p && Array.isArray(p.fasce) ? p.fasce.map((f) => `${f.f}: ${DESC[f.cod] || ""}${f.t != null ? ", " + f.t + "°" : ""}`).join("; ") : "";
      // Vento e neve di oggi, poi i giorni seguenti: sono gia' nei dati della
      // pagina (meteo-comuni), qui finiscono anche nell'HTML che Google legge
      // per primo invece di arrivare solo con React.
      const vento = p && p.raff != null ? "Raffiche di vento fino a " + Math.round(p.raff) + " km/h." : "";
      const nevo = p && p.neve >= 0.1 ? "Neve: " + String(p.neve).replace(".", ",") + " cm." : "";
      const extra = vento || nevo ? `<p>${esc([vento, nevo].filter(Boolean).join(" "))}</p>` : "";
      const prossimi = p && Array.isArray(p.tend)
        ? p.tend
            .filter((g) => g && g.d && (!p.giorno || g.d > p.giorno))
            .slice(0, 6)
            .map((g) => `<li><strong>${esc(giornoIt(g.d))}</strong>: ${esc((DESC[g.cod] || "variabile") + ", minima " + Math.round(g.min) + "°, massima " + Math.round(g.max) + "°" + (g.mm >= 0.5 ? ", " + String(Math.round(g.mm * 10) / 10).replace(".", ",") + " mm di pioggia" : ""))}</li>`)
            .join("")
        : "";
      const blk = "<!--OG_START-->\n" + pageOgBlock(t, clip(d), u, webPageLd("Meteo " + c.nome + " oggi", clip(d), u), OG_DEFAULT) + "\n<!--OG_END-->";
      html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
      html = inject(`${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a> / <a href="/meteo" style="color:#2C5AA0">Meteo</a> / <a href="/meteo/${seg}" style="color:#2C5AA0">${esc(rg.nome)}</a></p>
<h1 ${H1}>${esc("Meteo " + c.nome + " oggi")}</h1>
<p style="font-size:17px">${esc(oggi || d)}</p>${fasce ? `<p>${esc(fasce)}.</p>` : ""}${extra}
${prossimi ? `<h2 style="font-family:Anton,sans-serif;font-weight:400;font-size:22px;color:#16243F;margin:22px 0 8px">${esc("Meteo " + c.nome + " nei prossimi giorni")}</h2>
<ul style="padding-left:18px;margin:0 0 12px">${prossimi}</ul>` : ""}
<p>${esc("Altre previsioni in " + rg.nome)}: <a href="/meteo/${seg}" style="color:#2C5AA0">${esc("Meteo " + rg.nome)}</a> · ${rg.citta.map((x) => `<a href="${urlCitta(rg.slug, x)}" style="color:#2C5AA0">${esc(x)}</a>`).join(", ")} · <a href="/meteo" style="color:#2C5AA0">Meteo Italia</a></p>
<p style="font-size:13px;color:#7A8499">Dati ItaliaMeteo-ARPAE ICON-2I ed ECMWF (CC BY 4.0) via Open-Meteo.</p>
</div>`);
      return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=1800") });
    }
    const giorno = seg && !mcit ? giornoDaUrl(seg) : null;
    const reg = seg && !giorno ? regioneDaSlug(seg) : null;
    if (seg && !giorno && !reg) return notFound(res, html);
    let righe = [];
    try {
      righe = await sb("meteo_giorni?select=giorno,titolo,sottotitolo,zone,kpi,regioni,cover_url" + (citta ? ",punti" : "") + "&" +
        (giorno ? "giorno=eq." + giorno
          // mai un giorno futuro (il meteo del weekend e della settimana li salva in anticipo)
          : "giorno=lte." + new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date()) + "&order=giorno.desc&limit=1"));
    } catch {
      return shell(res, html);
    }
    const r = righe[0];
    if (giorno && !r) return notFound(res, html);
    const dataIt = (g) => new Date(g + "T12:00:00Z").toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Rome" });
    const zone = r && Array.isArray(r.zone) ? r.zone : [];
    let t, d, u, h1, corpo;
    if (citta) {
      const p = (r && Array.isArray(r.punti) ? r.punti : []).find((x) => x.nome === citta && !x.mont) || null;
      const DESC = { 0: "sereno", 1: "poco nuvoloso", 2: "nubi sparse", 3: "coperto", 45: "nebbia", 48: "nebbia", 61: "pioggia debole", 63: "pioggia", 65: "pioggia forte", 71: "neve debole", 73: "neve", 75: "neve forte", 80: "rovesci", 81: "rovesci", 82: "rovesci forti", 95: "temporale" };
      u = SITE + urlCitta(reg.slug, citta);
      t = "Meteo " + citta + " oggi e prossimi giorni · Iattualità";
      const oggi = p ? `${(DESC[p.cod] || "").replace(/^./, (c) => c.toUpperCase())}, minima ${Math.round(p.min)}°, massima ${Math.round(p.max)}°${p.mm >= 0.5 ? ", " + String(p.mm).replace(".", ",") + " mm di pioggia" : ""}. ` : "";
      d = "Meteo a " + citta + " oggi: " + oggi + "Mattina, pomeriggio e sera, pioggia ora per ora, tempo osservato adesso e tendenza dei prossimi giorni.";
      h1 = "Meteo " + citta + " oggi";
      const fasce = p && Array.isArray(p.fasce) ? p.fasce.map((f) => `${f.f}: ${DESC[f.cod] || ""}${f.t != null ? ", " + f.t + "°" : ""}`).join("; ") : "";
      corpo = `<p style="font-size:17px">${esc(oggi || d)}</p>` + (fasce ? `<p>${esc(fasce)}.</p>` : "") +
        `<p><a href="/meteo/${reg.slug}">Meteo ${esc(reg.nome)}</a> · Altre città: ${reg.citta.filter((c) => c !== citta).map((c) => `<a href="${urlCitta(reg.slug, c)}">${esc(c)}</a>`).join(", ")}</p>`;
    } else if (reg) {
      const x = (r && r.regioni && r.regioni[reg.slug]) || {};
      u = SITE + "/meteo/" + reg.slug;
      t = "Meteo " + reg.nome + " oggi · Iattualità";
      d = x.testo || "Le previsioni del giorno per i capoluoghi di provincia della regione " + reg.nome + ": minime, massime, pioggia ora per ora e tendenza.";
      h1 = x.titolo || "Meteo " + reg.nome;
      corpo = `<p style="font-size:17px">${esc(d)}</p><p>Capoluoghi: ${reg.citta.map((c) => `<a href="${urlCitta(reg.slug, c)}">${esc(c)}</a>`).join(", ")}.</p>`;
    } else {
      u = SITE + (giorno ? urlDaGiorno(giorno) : "/meteo");
      const quando = r ? dataIt(r.giorno) : "";
      t = giorno ? "Meteo di " + quando + " · Iattualità" : "Meteo di oggi in Italia · Iattualità";
      d = (r && r.titolo ? r.titolo + ". " : "") + (r && r.sottotitolo ? r.sottotitolo : "Previsioni per tutte le regioni e 110 capoluoghi, con mappa, allerte della Protezione Civile e tendenza dei prossimi giorni. Dati ICON-2I ed ECMWF.");
      h1 = r && r.titolo ? r.titolo : "Il meteo di oggi";
      corpo = (quando ? `<p style="font-weight:700">${esc(quando)}</p>` : "") +
        zone.map((z) => `<h2>${esc(z.nome)}</h2><p>${esc(z.range || "")}. ${esc(z.testo || "")}</p>`).join("") +
        `<p>Meteo per regione: ${METEO_REGIONI.map((x) => `<a href="/meteo/${x.slug}">${esc(x.nome)}</a>`).join(", ")}.</p>`;
    }
    const img = r && r.cover_url && r.cover_url.indexOf(SUPABASE_URL) === 0 ? r.cover_url : OG_DEFAULT;
    const blk = "<!--OG_START-->\n" + pageOgBlock(t, clip(d), u, webPageLd(h1, clip(d), u), img) + "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    html = inject(`${WRAP_OPEN}
<p style="font-size:12px;color:#7A8499;margin:0 0 10px"><a href="/" style="color:#2C5AA0">Iattualità</a> / <a href="/meteo" style="color:#2C5AA0">Meteo</a></p>
<h1 ${H1}>${esc(h1)}</h1>
${corpo}
<p style="font-size:13px;color:#7A8499">Dati ItaliaMeteo-ARPAE ICON-2I ed ECMWF (CC BY 4.0) via Open-Meteo; allerte del Dipartimento della Protezione Civile.</p>
</div>`);
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=600") });
  }

  // ---- SERIE (compreso l'alias /podcast) ----
  const ms = path.match(/^\/serie\/([^/]+)/);
  const serieWanted = ms ? decodeURIComponent(ms[1]) : ALIAS_TO_SERIE[segRaw] ? "" : null;
  if (ms || ALIAS_TO_SERIE[segRaw]) {
    let rows = [];
    try {
      rows = await sb(
        "news?serie=not.is.null&select=id,title,subtitle,serie&order=date.desc.nullslast,created_at.desc&limit=200"
      );
    } catch {
      return shell(res, html);
    }
    const target = ms
      ? (rows.find((r) => slugify(r.serie) === slugify(serieWanted)) || {}).serie
      : ALIAS_TO_SERIE[segRaw];
    const list = target ? rows.filter((r) => r.serie === target) : [];
    // Rubrica (TG, meteo) ancora senza edizioni: la pagina esiste gia', ci
    // porta il menu. Si serve con 200 ma noindex, finche' non c'e' niente da
    // indicizzare; con la prima edizione il noindex sparisce da solo.
    const rbVuota = !list.length && ALIAS_TO_SERIE[segRaw] && RUBRICHE[ALIAS_TO_SERIE[segRaw]];
    if (rbVuota) {
      const u = SITE + "/" + segRaw;
      const blk = "<!--OG_START-->\n" + pageOgBlock(rbVuota.title, rbVuota.desc, u, webPageLd(rbVuota.nome, rbVuota.desc, u)) +
        '\n<meta name="robots" content="noindex">\n<!--OG_END-->';
      html = html
        .replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk)
        .replace(/<meta name="robots" content="index, follow[^"]*">/, () => "");
      html = inject(`${WRAP_OPEN}
<h1 ${H1}>${esc(rbVuota.nome)}</h1>
<p style="font-size:17px">${esc(rbVuota.intro)}</p>
<p style="font-weight:700">La prima edizione è in arrivo. ${esc(rbVuota.giorno)} su Iattualità.</p>
</div>`);
      return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=300") });
    }
    if (!list.length) return notFound(res, html);
    const u = SITE + (SERIE_ALIAS[target] || "/serie/" + slugify(target));
    const rb = RUBRICHE[target];
    const t = rb ? rb.title : target + " · Iattualità";
    const d = rb ? rb.desc : "Tutte le puntate della serie " + target + " di Iattualità.";
    const blk = "<!--OG_START-->\n" + pageOgBlock(t, d, u, collectionLd(target, u, list)) + "\n<!--OG_END-->";
    html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => blk);
    html = inject(listHtml(rb ? rb.nome : target, d, list));
    return new Response(html, { status: 200, headers: intestazioni(res, "public, max-age=0, s-maxage=900") });
  }

  // ---- ARTICOLO ----
  const m = path.match(/^\/articolo\/([^/]+)/);
  if (!m) return notFound(res, html);
  const id = m[1];

  let a = null;
  try {
    a = await sbArticolo(id);
  } catch (e) {
    // Due casi diversi, che prima finivano insieme nello stesso ramo.
    //
    // 4xx = l'id non e' valido per la colonna (gli id sono UUID, quindi
    // "/articolo/999999/x" fa rispondere errore a Supabase). Quell'articolo
    // non esiste e non esistera' mai: e' un 404, non un guasto.
    //
    // Tutto il resto (5xx, rete, timeout) e' un problema temporaneo nostro:
    // li' un 404 sarebbe una bugia a Google, che potrebbe deindicizzare un
    // articolo valido. Si serve la shell e React ritentera'.
    const stato = Number(String(e && e.message).match(/supabase (\d+)/)?.[1] || 0);
    // Solo 400 vuol dire "id non valido". 401/403 sono permessi negati
    // (una colonna non aperta al pubblico, vedi migrazione 006): e' un errore
    // di configurazione nostro, e un 404 con noindex farebbe sparire da Google
    // tutti gli articoli insieme.
    if (stato === 400) return notFound(res, html);
    return shell(res, html);
  }

  // Articolo inesistente: 404 vero, non un 200 con "Articolo non trovato"
  if (!a) {
    const nf =
      "<!--OG_START-->\n<title>Articolo non trovato · Iattualità</title>\n" +
      '<meta name="robots" content="noindex">\n<!--OG_END-->';
    html = html
      .replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => nf)
      .replace(/<meta name="robots" content="index, follow[^"]*">/, () => "");
    return new Response(html, { status: 404, headers: intestazioni(res, "no-store") });
  }

  const block = "<!--OG_START-->\n" + ogBlock(a) + "\n<!--OG_END-->";
  html = html.replace(/<!--OG_START-->[\s\S]*?<!--OG_END-->/, () => block);

  // Testo integrale solo al crawler verificato. Per tutti gli altri, compresi
  // quelli che si spacciano per Googlebot, l'anteprima. Le rubriche libere
  // (TG, meteo) escono complete per chiunque.
  const libera = isRubrica(a.serie) || tuttiAperti();
  let completo = null;
  if (libera || (await crawlerVerificato(request.headers.get("user-agent"), context.ip))) {
    completo = await sbTestoIntegrale(a.id);
  }
  html = inject(articleHtml(a, completo));

  // La versione col testo integrale di un articolo riservato non deve finire
  // in nessuna cache condivisa, dove potrebbe essere servita a un lettore
  // qualsiasi. Quella di una rubrica libera e' uguale per tutti.
  return new Response(html, {
    status: 200,
    headers: intestazioni(res, completo && !libera ? "private, no-store" : "public, max-age=0, s-maxage=600"),
  });
}

// Legge l'articolo con le sole colonne pubbliche. Se la colonna anteprima non
// esiste ancora (migrazione 005 non eseguita) Supabase risponde 400: invece di
// trasformarlo in un 404 si riprova alla vecchia maniera, che funziona finche'
// non e' stata eseguita anche la 006, e l'anteprima si ricava da summary.
async function sbArticolo(id) {
  try {
    const rows = await sb("news?id=eq." + encodeURIComponent(id) + "&select=" + ARTICOLO_COLS + "&limit=1");
    return rows[0] || null;
  } catch (e) {
    if (String(e && e.message) !== "supabase 400") throw e;
    const rows = await sb("news?id=eq." + encodeURIComponent(id) + "&select=*&limit=1");
    const a = rows[0] || null;
    if (!a) return null;
    const t = String(a.summary || "").trim();
    const { body, summary, ...pubblico } = a;
    return { ...pubblico, anteprima: t.slice(0, Math.min(600, Math.max(160, Math.floor(t.length / 3)))) };
  }
}

// path "/*" serve per restituire un 404 vero sugli URL inesistenti: senza,
// il rewrite di netlify.toml li trasforma tutti in una home con stato 200.
// excludedPath tiene la funzione fuori dalle risorse statiche, che non devono
// nemmeno farla partire.
// L'elenco e' volutamente NOMINATIVO e non per estensione.
//
// Prima diceva "salta tutti i .js, tutti i .json, tutti i .txt". Il risultato
// era che qualunque file con quelle estensioni presente nella cartella
// pubblicata veniva servito: verificato sul sito dal vivo che
// /node_modules/esbuild/package.json, /package-lock.json e
// /shared/site-pages.js fossero scaricabili da chiunque.
//
// La cartella pubblicata dovrebbe essere dist/, che contiene solo i file
// qui sotto, ma Netlify continua a pubblicare la radice del repository
// malgrado netlify.toml: /dist/app.js risponde ancora 200. Finche' quella
// impostazione non viene rispettata, l'elenco nominativo e' cio' che tiene
// chiuso il sito: tutto quello che non e' elencato passa dal prerender, che
// non lo riconosce come pagina e risponde 404.
//
// Se aggiungi un file statico al sito, aggiungilo anche qui, altrimenti
// risultera' inesistente.
export const config = {
  path: "/*",
  excludedPath: [
    "/app.js",
    "/metricool.js", // statistiche Metricool, caricato da index.html
    "/statistiche.js", // esclude dalle statistiche i dispositivi della redazione, caricato da index.html
    "/redazione.html", // articoli dell'agente da leggere e pubblicare dal telefono
    "/redazione.js",
    "/domenica.html", // la newsletter della domenica, da guardare e cambiare dal telefono
    "/domenica.js",
    "/guida-botti", // guida gratuita «Botti senza feriti»: pagina statica: mail, codice e poi la guida
    "/guida-botti/",
    "/guida-botti.html",
    "/guida-botti.js",
    "/guida-banca", // guida gratuita «È davvero la banca?»: come /guida-botti
    "/guida-banca/",
    "/guida-banca.html",
    "/guida-banca.js",
    "/guida-capodanno", // guida gratuita «Capodanno senza paura»: come /guida-botti
    "/guida-capodanno/",
    "/guida-capodanno.html",
    "/guida-capodanno.js",
    "/guida-monossido", // guida gratuita «Monossido: il gas che non si vede»: come /guida-botti
    "/guida-monossido/",
    "/guida-monossido.html",
    "/guida-monossido.js",
    "/guide/*",
    "/vendor/*",
    "/favicon.ico",
    "/favicon-192.png",
    "/apple-touch-icon.png",
    "/og-default.jpg",
    "/og-produzioni.jpg",
    "/email-logo.png",
    "/email-testata.png",
    "/meteo-mappe.json", // contorni delle regioni per /meteo
    "/meteo-comuni.json",
    "/meteo-comuni-punti.json",
    "/robots.txt",
    "/llms.txt",
    "/*.xml",        // sitemap.xml, news-sitemap.xml, rss.xml: edge function proprie
    "/.netlify/*",   // Image CDN e funzioni serverless
  ],
};
