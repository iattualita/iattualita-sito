// Esegue davvero le edge function con un finto Supabase al posto di quello
// vero. Serve a verificare che dopo l'estrazione dei testi in
// shared/site-pages.js il crawler riceva ancora pagine complete, e che gli
// indirizzi inesistenti rispondano 404 invece di una copia della home.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./_dopo-apertura.cjs"; // blocco acceso: vedi test/apertura.test.mjs per il periodo aperto

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHELL = fs.readFileSync(path.join(REPO, "index.html"), "utf8");

const ARTICOLO = {
  id: 42,
  title: "Titolo dell'articolo",
  subtitle: "Occhiello",
  body: "<p>Corpo con un $& e un apostrofo d'esempio. TESTO-RISERVATO</p><script>alert(1)</script>",
  // Colonna calcolata dal database (migrazione 005): l'unico testo che vede
  // chi non ha fatto l'accesso.
  anteprima: "Inizio dell'articolo con un $& dentro. Seconda frase dell'anteprima che continua",
  category: "Geopolitica",
  author_name: "Lorenzo",
  // Ieri, calcolato: con una data fissa il controllo della news-sitemap
  // (finestra di due giorni) iniziava a fallire da solo dopo 48 ore.
  date: new Date(Date.now() - 864e5).toISOString().slice(0, 10),
  image: "https://wzkshpgakvasqwrrgkgd.supabase.co/x/cover.png"
};

// Finto Supabase: risponde secondo la tabella richiesta.
// Intervalli IP ufficiali di Googlebot (finti): 66.249.64.0/27 e un IPv6.
const GOOGLEBOT_JSON = { prefixes: [{ ipv4Prefix: "66.249.64.0/27" }, { ipv6Prefix: "2001:4860:4801:10::/64" }] };
let chiaviServizio = [];

global.fetch = async (url, opts) => {
  const u = String(url);
  const ok = (d) => new Response(JSON.stringify(d), { status: 200, headers: { "content-type": "application/json" } });
  if (u.includes("googlebot.json")) return ok(GOOGLEBOT_JSON);
  if (u.includes("bingbot.json")) return ok({ prefixes: [] });
  // Il testo integrale si chiede solo con la chiave di servizio.
  if (u.includes("select=body,summary")) {
    chiaviServizio.push(opts && opts.headers && opts.headers.apikey);
    return ok([{ body: ARTICOLO.body, summary: "" }]);
  }
  if (u.includes("/numeri_social")) return ok([
    { piattaforma: "instagram", follower: 38652, visualizzazioni: 1600000, periodo: "ultimi 30 giorni", aggiornato_at: "2026-10-29T03:20:00Z" },
    { piattaforma: "tiktok", follower: 26150, visualizzazioni: null, periodo: null, aggiornato_at: "2026-10-28T10:00:00Z" },
    { piattaforma: "facebook", follower: 3780, visualizzazioni: null, periodo: null, aggiornato_at: "2026-10-28T10:00:00Z" },
    { piattaforma: "youtube", follower: null, visualizzazioni: null, periodo: null, aggiornato_at: null }
  ]);
  if (u.includes("/site_info")) return ok([{ id: 1, email: "redazione@iattualita.it", phone: "+39 000", instagram: "https://instagram.com/iattualita" }]);
  if (u.includes("/news?id=eq.42")) return ok([ARTICOLO]);
  if (u.includes("/news?id=eq.")) return ok([]);                 // articolo inesistente
  if (u.includes("category=eq.Vuota")) return ok([]);            // categoria senza articoli
  if (u.includes("/news")) return ok([ARTICOLO]);
  return ok([]);
};

const prerender = (await import(path.join(REPO, "netlify/edge-functions/prerender.js"))).default;
const sitemap = (await import(path.join(REPO, "netlify/edge-functions/sitemap.js"))).default;
const newsSitemap = (await import(path.join(REPO, "netlify/edge-functions/news-sitemap.js"))).default;

// La risposta originale porta gli header di _headers: il prerender deve
// conservarli, altrimenti le pagine HTML escono senza CSP.
const INTESTAZIONI_ORIGINALI = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'self'",
  "x-frame-options": "SAMEORIGIN",
  "x-content-type-options": "nosniff",
  "content-length": "12345"
};
const contesto = { next: async () => new Response(SHELL, { status: 200, headers: INTESTAZIONI_ORIGINALI }), ip: "93.40.1.1" };
const chiedi = (p, ua, ip) => prerender(
  new Request("https://iattualita.it" + p, { headers: ua ? { "user-agent": ua } : {} }),
  ip ? { ...contesto, ip } : contesto
);
// La chiave di servizio arriva dalle variabili d'ambiente di Netlify.
globalThis.Netlify = { env: { get: (k) => (k === "SUPABASE_SERVICE_ROLE_KEY" ? "sb_secret_prova" : undefined) } };
const UA_GOOGLEBOT = "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

const results = [];
function check(name, cond, extra) {
  results.push(cond);
  console.log((cond ? "  PASS  " : "> FAIL <") + name);
  if (!cond && extra) console.log("          " + String(extra).slice(0, 300));
}

// ---- home ----
let r = await chiedi("/");
let h = await r.text();
// Il titolo esce con l'apostrofo convertito in entita': e' corretto, ed e'
// anche cio' che impedisce a un titolo contenente virgolette di spezzare
// l'HTML servito al crawler.
check("home: 200 e link agli articoli nell'HTML grezzo",
  r.status === 200 && h.includes('href="/articolo/42/titolo-dell-articolo"'), r.status);
check("  ^ e il titolo e' presente, con l'apostrofo messo in sicurezza",
  h.includes("Titolo dell&#39;articolo") && !h.includes("Titolo dell'articolo"));
// La home pre-renderizzata deve riservare lo spazio delle immagini: senza,
// quando React monta la pagina si allunga di colpo e tutto salta (era un
// Cumulative Layout Shift di 0,939, nove volte oltre la soglia).
check("  ^ e le schede riservano lo spazio dell'immagine con aspect-ratio",
  (h.match(/aspect-ratio:16\/(9|10)/g) || []).length >= 1, h.match(/aspect-ratio[^;"]*/g));
check("  ^ la copertina della prima scheda parte subito (fetchpriority)",
  h.includes('fetchpriority="high"'));
check("  ^ e passa dalla Image CDN invece che da Supabase diretto",
  h.includes("/.netlify/images?url=") || !h.includes("cover.png"));

// ---- pagina istituzionale (il testo ora arriva dal modulo condiviso) ----
r = await chiedi("/chi-siamo");
h = await r.text();
check("chi-siamo: 200, h1 e testo dal modulo condiviso",
  r.status === 200 && h.includes("<h1") && h.includes("La nostra missione") && h.includes("Chi siamo · Iattualità"), r.status);

r = await chiedi("/standard-editoriali");
h = await r.text();
check("standard-editoriali: presunzione di innocenza nel testo servito",
  r.status === 200 && h.includes("Presunzione di innocenza"));

// ---- autori: la firma porta alla pagina di chi scrive ----
r = await chiedi("/chi-siamo");
h = await r.text();
check("chi-siamo: i fondatori con nome e link alle loro pagine, Lorenzo non e' il direttore",
  h.includes("Andrè Renzuto Iodice") && h.includes('href="/autore/andre-renzuto-iodice"') && h.includes('href="/autore/nicola-ferrone"') && !h.includes("responsabilità editoriale di Iattualità sono di Lorenzo"));
r = await chiedi("/autore/redazione");
h = await r.text();
check("autore: 200, ProfilePage e articoli della firma (la vecchia firma Lorenzo porta alla Redazione)",
  r.status === 200 && h.includes('"@type":"ProfilePage"') && h.includes("Redazione IAttualità") && h.includes('href="/articolo/42/titolo-dell-articolo"'), r.status);
r = await chiedi("/autore/andre-renzuto-iodice");
h = await r.text();
check("autore senza articoli nell'archivio: 200 con la scheda, senza elenco vuoto",
  r.status === 200 && h.includes('"@type":"Person"') && h.includes("Co-fondatore ed editore") && !h.includes("Gli articoli</h2>"), r.status);
r = await chiedi("/autore/lorenzo");
check("autore che non esiste: 404 vero", r.status === 404, r.status);

// ---- i nostri numeri ----
r = await chiedi("/numeri");
h = await r.text();
check("numeri: 200, totale e numeri per piattaforma nell'HTML",
  r.status === 200 && h.includes("68.582 persone ci seguono") && h.includes("38.652 follower") && h.includes("1.600.000 visualizzazioni (ultimi 30 giorni)"), r.status);
check("  ^ il punto delle migliaia c'e' anche sui numeri di quattro cifre", h.includes("3.780 follower") && !h.includes("3780"));
check("  ^ la piattaforma senza dati non compare con un numero inventato", !h.includes("YouTube</strong>"));

// ---- contatti e social ----
r = await chiedi("/contatti");
h = await r.text();
check("contatti: 200, recapiti dal database e JSON-LD ContactPage",
  r.status === 200 && h.includes("redazione@iattualita.it") && h.includes('"@type":"ContactPage"'), r.status);
check("  ^ e i canali social finiscono in sameAs", h.includes("instagram.com/iattualita"));

r = await chiedi("/social");
h = await r.text();
check("social: 200 e h1 Seguici", r.status === 200 && h.includes(">Seguici<"), r.status);

// ---- produzioni video ----
r = await chiedi("/produzioni");
h = await r.text();
check("produzioni: 200, titolo, servizi e indirizzo dal modulo condiviso",
  r.status === 200 && h.includes("Le notizie della tua testata, in video") && h.includes("Reel di notizia") && h.includes("produzioni@iattualita.it"), r.status);
check("  ^ con l'anteprima dei link dedicata (og-produzioni.jpg)", h.includes("/og-produzioni.jpg"));
check("  ^ e niente durate scritte nella pagina", !/\d+\s*(secondi|sec)\b/.test(h));
check("  ^ con la prova di 15 giorni nella sezione prezzi", h.includes("Prova di 15 giorni"));
check("  ^ con il montaggio dei filmati del cliente tra i servizi", h.includes("Montaggio video"));

// ---- articolo, visitatore qualunque: anteprima e blocco ----
r = await chiedi("/articolo/42/titolo-dell-articolo");
h = await r.text();
check("articolo: 200, anteprima iniettata e JSON-LD NewsArticle",
  r.status === 200 && h.includes("Inizio dell&#39;articolo") && h.includes('"@type":"NewsArticle"'), r.status);
check("  ^ il testo integrale NON c'e'", !h.includes("TESTO-RISERVATO") && !h.includes("Corpo con un"));
check("  ^ la firma porta alla pagina dell'autore, anche nel JSON-LD",
  h.includes('href="/autore/redazione" rel="author"') && h.includes('"author":{"@type":"Organization","name":"Redazione IAttualità","url":"https://iattualita.it/autore/redazione"}'));
check("  ^ c'e' il blocco 'continua a leggere' con la classe .paywall",
  h.includes('class="paywall"') && h.includes("Continua a leggere"));
check("  ^ l'anteprima si chiude su una parola intera, con i puntini",
  h.includes("Seconda frase dell&#39;anteprima che…</p>") && !h.includes("continua"));
check("  ^ dichiarato a Google: isAccessibleForFree false e cssSelector .paywall",
  h.includes('"isAccessibleForFree":false') && h.includes('"cssSelector":".paywall"'));
check("  ^ il $& del testo non viene interpretato come pattern",
  h.includes("$&"));
check("  ^ la cover passa dalla Image CDN, non da Supabase diretto",
  h.includes("/.netlify/images?url=") && !h.includes('src="https://wzkshpgakvasqwrrgkgd'));
check("  ^ la chiave di servizio non e' stata usata", chiaviServizio.length === 0, chiaviServizio);

// ---- chi si finge Googlebot da un IP qualunque: anteprima come tutti ----
r = await chiedi("/articolo/42/titolo-dell-articolo", UA_GOOGLEBOT, "93.40.1.1");
h = await r.text();
check("finto Googlebot (user-agent giusto, IP sbagliato): niente testo integrale",
  r.status === 200 && !h.includes("TESTO-RISERVATO") && h.includes("Continua a leggere"));

// ---- Googlebot vero: testo integrale ----
r = await chiedi("/articolo/42/titolo-dell-articolo", UA_GOOGLEBOT, "66.249.64.5");
h = await r.text();
check("Googlebot verificato (IPv4): riceve il testo integrale dentro .paywall",
  r.status === 200 && h.includes("TESTO-RISERVATO") && h.includes('class="paywall" data-corpo-completo data-articolo="42"'), r.status);
check("  ^ lo <script> dentro il corpo viene rimosso", !h.includes("alert(1)"));
check("  ^ il $& del testo non viene interpretato come pattern", h.includes("Corpo con un $&"));
check("  ^ e la risposta non finisce in nessuna cache condivisa",
  r.headers.get("cache-control") === "private, no-store", r.headers.get("cache-control"));
check("  ^ il testo e' stato chiesto con la chiave di servizio", chiaviServizio[0] === "sb_secret_prova", chiaviServizio);

r = await chiedi("/articolo/42/titolo-dell-articolo", UA_GOOGLEBOT, "2001:4860:4801:10::2a");
h = await r.text();
check("Googlebot verificato (IPv6): testo integrale", h.includes("TESTO-RISERVATO"));

// IP di Google ma user-agent da browser: e' una persona (es. un dipendente
// Google o un servizio cloud), non il crawler.
r = await chiedi("/articolo/42/titolo-dell-articolo", "Mozilla/5.0 (iPhone) Safari/604.1", "66.249.64.5");
h = await r.text();
check("IP di Google ma browser normale: anteprima", !h.includes("TESTO-RISERVATO"));

// Senza chiave di servizio, anche il crawler vero riceve l'anteprima.
const NetlifyPrima = globalThis.Netlify;
globalThis.Netlify = { env: { get: () => undefined } };
r = await chiedi("/articolo/42/titolo-dell-articolo", UA_GOOGLEBOT, "66.249.64.5");
h = await r.text();
check("chiave di servizio mancante: anche Googlebot riceve l'anteprima (mai il testo per errore)",
  r.status === 200 && !h.includes("TESTO-RISERVATO") && h.includes("Continua a leggere"));
globalThis.Netlify = NetlifyPrima;

// ---- 404 veri ----
r = await chiedi("/articolo/999/inesistente");
check("articolo inesistente: 404 vero, non una home con stato 200", r.status === 404, r.status);
h = await r.text();
check("  ^ e con noindex", h.includes('name="robots" content="noindex"'));

r = await chiedi("/questa-pagina-non-esiste");
check("indirizzo inventato: 404 vero", r.status === 404, r.status);

r = await chiedi("/argomento/Vuota");
check("categoria senza articoli: 404 vero", r.status === 404, r.status);

// ---- gli header di sicurezza sopravvivono al prerender ----
// Il prerender costruisce una risposta nuova: se non ricopia gli header
// originali, tutto cio' che sta in _headers sparisce proprio sulle pagine
// HTML, cioe' dove la CSP serve.
console.log("");
for (const p of ["/", "/chi-siamo", "/contatti", "/articolo/42/x", "/non-esiste"]) {
  const rr = await chiedi(p);
  const csp = rr.headers.get("content-security-policy");
  const xfo = rr.headers.get("x-frame-options");
  check("header di sicurezza conservati su " + p, csp === "default-src 'self'" && xfo === "SAMEORIGIN",
    "csp=" + csp + " xfo=" + xfo);
}
const rLen = await chiedi("/");
check("content-length della risposta originale rimosso (il corpo e' cambiato)",
  rLen.headers.get("content-length") !== "12345");

// ---- errori del database ----
// Prima questi rami facevano "return res" dopo che il corpo era gia' stato
// letto: la richiesta finiva in errore 500.
const fetchBuono = global.fetch;

global.fetch = async (u) => {
  if (String(u).includes("/news")) return new Response("bad uuid", { status: 400 });
  return fetchBuono(u);
};
let rErr = await chiedi("/articolo/999999/x");
check("id di articolo malformato: 404, non 500", rErr.status === 404, "status " + rErr.status);

// Colonna non aperta al pubblico (permesso negato): errore nostro, non un
// articolo inesistente. Un 404 con noindex toglierebbe da Google tutto.
global.fetch = async (u) => {
  if (String(u).includes("/news")) return new Response('{"code":"42501"}', { status: 401 });
  return fetchBuono(u);
};
rErr = await chiedi("/articolo/42/x");
check("permesso negato su una colonna: shell 200 non in cache, mai 404", rErr.status === 200 && (rErr.headers.get("cache-control") || "").includes("no-store"), "status " + rErr.status);

global.fetch = async (u) => {
  if (String(u).includes("/news")) return new Response("boom", { status: 503 });
  return fetchBuono(u);
};
rErr = await chiedi("/articolo/42/x");
check("database giu' su un articolo: shell con 200, non 404 e non 500", rErr.status === 200, "status " + rErr.status);
check("  ^ e non finisce in cache", (rErr.headers.get("cache-control") || "").includes("no-store"));
rErr = await chiedi("/archivio");
check("database giu' sull'archivio: shell con 200, non 500", rErr.status === 200, "status " + rErr.status);
rErr = await chiedi("/argomento/Geopolitica");
check("database giu' su una categoria: shell con 200, non 500", rErr.status === 200, "status " + rErr.status);
rErr = await chiedi("/serie/podcast");
check("database giu' su una serie: shell con 200, non 500", rErr.status === 200, "status " + rErr.status);

global.fetch = fetchBuono;
console.log("");

// ---- sitemap: indice e tre sitemap figlie ----
const smap = async (p) => (await sitemap(new Request("https://iattualita.it" + p))).text();
const indice = await smap("/sitemap.xml");
check("sitemap.xml e' un indice con articoli, pagine e meteo",
  indice.includes("<sitemapindex") && ["/sitemap-articoli.xml", "/sitemap-pagine.xml", "/sitemap-meteo.xml"].every((f) => indice.includes("<loc>https://iattualita.it" + f + "</loc>")));
const xmlPagine = await smap("/sitemap-pagine.xml");
const xmlArticoli = await smap("/sitemap-articoli.xml");
const xmlMeteo = await smap("/sitemap-meteo.xml");
check("sitemap-articoli: solo articoli", xmlArticoli.includes("/articolo/42/") && !xmlArticoli.includes("/chi-siamo") && !xmlArticoli.includes("/meteo"));
check("sitemap-meteo: hub, regioni e capoluoghi, niente comuni piccoli",
  xmlMeteo.includes("<loc>https://iattualita.it/meteo</loc>") && xmlMeteo.includes("<loc>https://iattualita.it/meteo/campania</loc>") && xmlMeteo.includes("<loc>https://iattualita.it/meteo/campania/napoli</loc>") && !xmlMeteo.includes("/meteo/campania/maddaloni") && !xmlMeteo.includes("/articolo/"));
const xml = xmlPagine + xmlArticoli;
for (const p of ["/chi-siamo", "/standard-editoriali", "/rettifiche", "/trasparenza-ia", "/privacy", "/contatti", "/social", "/newsletter", "/archivio", "/numeri", "/produzioni"]) {
  check("sitemap contiene " + p, xml.includes("<loc>https://iattualita.it" + p + "</loc>"));
}
check("sitemap: la pagina dell'autore con articoli c'e', quella senza no",
  xml.includes("<loc>https://iattualita.it/autore/redazione</loc>") && !xml.includes("/autore/nicola-ferrone"));
check("sitemap: l'articolo ha lo stesso slug del link in home",
  xml.includes("<loc>https://iattualita.it/articolo/42/titolo-dell-articolo</loc>"),
  xml.match(/articolo\/42\/[a-z-]+/));

// ---- news sitemap ----
const nxml = await (await newsSitemap()).text();
check("news-sitemap: l'articolo di ieri c'e', con lo stesso slug",
  nxml.includes("/articolo/42/titolo-dell-articolo") && nxml.includes("<news:publication_date>"));

// ---- l'elenco dei file statici serviti ----
// Tutto cio' che non e' elencato in excludedPath passa dal prerender e
// diventa 404. E' la rete che tiene fuori node_modules, i sorgenti e le
// migrazioni finche' Netlify non rispetta la cartella dist/.
const { config } = await import(path.join(REPO, "netlify/edge-functions/prerender.js"));
const esclusi = config.excludedPath;
for (const necessario of ["/app.js", "/vendor/*", "/robots.txt", "/llms.txt", "/*.xml", "/.netlify/*", "/favicon.ico", "/og-default.jpg"]) {
  check("resta servito: " + necessario, esclusi.includes(necessario));
}
for (const pericoloso of ["/*.js", "/*.json", "/*.txt"]) {
  check("non piu' aperto per estensione: " + pericoloso, !esclusi.includes(pericoloso));
}
// Ogni file che la build mette in dist/ deve essere raggiungibile: se uno
// manca dall'elenco, il sito lo servirebbe come 404 senza che nessuno se ne
// accorga finche' non si rompe qualcosa in pagina.
function fileIn(dir, base = "") {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((v) =>
    v.isDirectory() ? fileIn(path.join(dir, v.name), base + v.name + "/") : [base + v.name]
  );
}
const inDist = fileIn(path.join(REPO, "dist"));
const coperto = (f) =>
  f === "_headers" ||            // lo consuma Netlify, non viene servito
  f === "index.html" ||          // e' la pagina, la serve il prerender
  esclusi.some((e) => (e.endsWith("/*") ? ("/" + f).startsWith(e.slice(0, -1)) : e === "/" + f));
const scoperti = inDist.filter((f) => !coperto(f));
check("tutti i " + inDist.length + " file di dist/ sono raggiungibili", scoperti.length === 0, "dimenticati: " + scoperti.join(", "));

const falliti = results.filter((x) => !x).length;
console.log("\n" + results.length + " controlli, " + falliti + " falliti");
process.exit(falliti ? 1 : 0);
