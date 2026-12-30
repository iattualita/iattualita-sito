// netlify/edge-functions/sitemap.js
// Sitemap dinamica: le categorie vengono lette dal database, non da una lista fissa.
// Aggiungendo una nuova categoria alle news, la sitemap si aggiorna da sola.
//
// Dall'8/12/2026 /sitemap.xml e' un indice con tre sitemap (deciso con Andre'
// dopo aver visto Search Console: 11 pagine indicizzate su 8.310 inviate):
//   /sitemap-articoli.xml  gli articoli
//   /sitemap-pagine.xml    home, pagine istituzionali, autori, argomenti, serie
//   /sitemap-meteo.xml     /meteo, le 20 regioni, i capoluoghi e i giorni
// I ~7.800 comuni non capoluogo restano online e raggiungibili dalle pagine
// delle regioni, ma fuori dalla sitemap: su un sito giovane tante pagine fatte
// con lo stesso schema rallentano Google sugli articoli. In Search Console
// basta l'indice gia' inviato; i conteggi escono divisi per sitemap.

import { seriePath, slugify, STATIC_PAGES, AUTORI, autoreDaFirma, autorePath } from "../../shared/site-pages.js";
import { METEO_REGIONI, urlDaGiorno, urlCitta } from "../../shared/meteo-geo.js";

const SUPABASE_URL = "https://wzkshpgakvasqwrrgkgd.supabase.co";
const SUPABASE_KEY = "sb_publishable_I3s4phA5Be9qnV4pLbWQMQ_8-IGUE-b";
const SITE = "https://iattualita.it";

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function iso(d) {
  if (!d) return "";
  const s = String(d).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

export default async function handler(request) {
  const quale = request && request.url ? new URL(request.url).pathname : "/sitemap.xml";
  const oggi = new Date().toISOString().slice(0, 10);

  // L'indice: tre righe, senza chiedere niente al database.
  if (quale === "/sitemap.xml") {
    const figlie = ["/sitemap-articoli.xml", "/sitemap-pagine.xml", "/sitemap-meteo.xml"];
    const indice =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      figlie.map((f) => "  <sitemap><loc>" + SITE + f + "</loc><lastmod>" + oggi + "</lastmod></sitemap>").join("\n") +
      "\n</sitemapindex>\n";
    return new Response(indice, {
      headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=3600" },
    });
  }

  let news = [], meteo = [];
  if (quale === "/sitemap-meteo.xml") try {
    // niente giorni futuri (salvati in anticipo dal meteo del weekend e della settimana)
    const oggi = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());
    const rm = await fetch(SUPABASE_URL + "/rest/v1/meteo_giorni?select=giorno,aggiornato_il&giorno=lte." + oggi + "&order=giorno.desc&limit=60", { headers: { apikey: SUPABASE_KEY } });
    if (rm.ok) meteo = await rm.json();
  } catch (_) {
    // senza meteo la sitemap esce lo stesso
  }
  if (quale !== "/sitemap-meteo.xml") try {
    const res = await fetch(
      SUPABASE_URL +
        "/rest/v1/news?select=id,title,category,serie,date,created_at,author_name&order=date.desc.nullslast,created_at.desc",
      { headers: { apikey: SUPABASE_KEY } }
    );
    if (res.ok) news = await res.json();
  } catch (_) {
    // in caso di errore si genera comunque una sitemap minima con la home
  }

  const urls = [];

  if (quale === "/sitemap-pagine.xml") {
  // Home
  urls.push({ loc: SITE + "/", changefreq: "hourly", priority: "1.0" });

  // Pagine istituzionali. Sono quelle da cui Google News valuta la testata:
  // chi firma, con quali regole, come si correggono gli errori, come si usa
  // l'IA. Devono stare in sitemap anche se non cambiano quasi mai.
  // La lista arriva da shared/site-pages.js: aggiungerne una la fa comparire
  // qui da sola, senza doversene ricordare.
  for (const p of Object.keys(STATIC_PAGES)) {
    urls.push({ loc: SITE + "/" + p, changefreq: "monthly", priority: "0.5" });
  }
  urls.push({ loc: SITE + "/archivio", changefreq: "daily", priority: "0.6" });
  urls.push({ loc: SITE + "/newsletter", changefreq: "monthly", priority: "0.5" });
  urls.push({ loc: SITE + "/guida-botti", changefreq: "monthly", priority: "0.6" }); // guida gratuita «Botti senza feriti»
  urls.push({ loc: SITE + "/guida-banca", changefreq: "monthly", priority: "0.6" }); // guida gratuita «È davvero la banca?»
  urls.push({ loc: SITE + "/guida-capodanno", changefreq: "monthly", priority: "0.6" }); // guida gratuita «Capodanno senza paura»
  urls.push({ loc: SITE + "/guida-monossido", changefreq: "monthly", priority: "0.6" }); // guida gratuita «Monossido: il gas che non si vede»
  // Contatti conta piu' delle altre: per una testata e' la prova di essere
  // raggiungibile, ed e' tra i segnali che Google News guarda.
  urls.push({ loc: SITE + "/contatti", changefreq: "monthly", priority: "0.6" });
  urls.push({ loc: SITE + "/social", changefreq: "monthly", priority: "0.4" });
  urls.push({ loc: SITE + "/numeri", changefreq: "weekly", priority: "0.5" });
  // La vetrina dei servizi di produzione video per altre testate.
  urls.push({ loc: SITE + "/produzioni", changefreq: "monthly", priority: "0.5" });
  // Le pagine degli autori che hanno almeno un articolo: la firma di ogni
  // articolo porta li', e Google News le usa per sapere chi scrive.
  const autori = new Set(news.map((n) => autoreDaFirma(n.author_name)).filter(Boolean));
  for (const k of Object.keys(AUTORI)) {
    if (autori.has(k)) urls.push({ loc: SITE + autorePath(k), changefreq: "weekly", priority: "0.5" });
  }

  // Pagine argomento — dedotte dalle categorie realmente presenti in archivio
  const cats = [...new Set(news.map((n) => n.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "it")
  );
  for (const c of cats) {
    urls.push({
      loc: SITE + "/argomento/" + encodeURIComponent(c),
      changefreq: "daily",
      priority: "0.7",
    });
  }

  // Pagine serie — dedotte dalle serie realmente presenti in archivio.
  // Gli articoli della serie restano indicizzati anche come articoli: la serie
  // e' un'etichetta trasversale, non un tipo di contenuto separato.
  const series = [...new Set(news.map((n) => n.serie).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "it")
  );

  for (const s of series) {
    if (s === "Meteo") continue; // il suo indirizzo, /meteo, e' l'hub qui sopra
    urls.push({
      loc: SITE + seriePath(s),
      changefreq: "weekly",
      priority: "0.7",
    });
  }

  }

  if (quale === "/sitemap-meteo.xml") {
    // /meteo e' l'hub del meteo giornaliero (non piu' la pagina della serie
    // "Meteo"): si aggiorna ogni mattina, con le 20 pagine regione, i
    // capoluoghi e i giorni. I comuni non capoluogo non entrano (vedi in cima).
    const oggiMeteo = meteo[0] ? iso(meteo[0].aggiornato_il || meteo[0].giorno) : "";
    urls.push({ loc: SITE + "/meteo", lastmod: oggiMeteo, changefreq: "daily", priority: "0.8" });
    for (const r of METEO_REGIONI) urls.push({ loc: SITE + "/meteo/" + r.slug, lastmod: oggiMeteo, changefreq: "daily", priority: "0.6" });
    for (const r of METEO_REGIONI) for (const c of r.citta) urls.push({ loc: SITE + urlCitta(r.slug, c), lastmod: oggiMeteo, changefreq: "daily", priority: "0.6" });
    for (const m of meteo) urls.push({ loc: SITE + urlDaGiorno(m.giorno), lastmod: iso(m.aggiornato_il || m.giorno), changefreq: "monthly", priority: "0.4" });
  }

  // Articoli
  if (quale === "/sitemap-articoli.xml") for (const n of news) {
    if (!n.id || !n.title) continue;
    urls.push({
      loc: SITE + "/articolo/" + n.id + "/" + slugify(n.title),
      lastmod: iso(n.date || n.created_at),
      changefreq: "weekly",
      priority: "0.8",
    });
  }

  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls
      .map(
        (u) =>
          "  <url><loc>" +
          esc(u.loc) +
          "</loc>" +
          (u.lastmod ? "<lastmod>" + u.lastmod + "</lastmod>" : "") +
          "<changefreq>" +
          u.changefreq +
          "</changefreq><priority>" +
          u.priority +
          "</priority></url>"
      )
      .join("\n") +
    "\n</urlset>\n";

  return new Response(body, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      // cache CDN 1 ora, così Google non colpisce Supabase a ogni fetch
      "cache-control": "public, max-age=0, s-maxage=3600",
    },
  });
}

export const config = { path: ["/sitemap.xml", "/sitemap-articoli.xml", "/sitemap-pagine.xml", "/sitemap-meteo.xml"] };
