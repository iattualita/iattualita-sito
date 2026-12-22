// Articoli aperti a tutti fino alla data di shared/apertura.js (Nicola, 22/12/2026):
// prima della scadenza testo intero per chiunque, dopo torna il blocco da solo.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const SHELL = fs.readFileSync(path.join(REPO, "index.html"), "utf8");

process.env.LETTORI_SECRET = "segreto-di-prova-abbastanza-lungo";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_prova";
globalThis.Netlify = { env: { get: (k) => (k === "SUPABASE_SERVICE_ROLE_KEY" ? "sb_secret_prova" : undefined) } };

const TG_ID = "22222222-2222-4222-8222-222222222222";
const ART_ID = "33333333-3333-4333-8333-333333333333";
const IERI = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const TG = {
  id: TG_ID, title: "TG di venerdì: le cinque notizie", subtitle: "Manovra, Ucraina, scuola",
  category: "Attualità", serie: "TG", date: IERI, author_name: "Lorenzo",
  video: "https://youtube.com/shorts/AbCdEfGhIjK", anteprima: "Buongiorno da Iattualità. Partiamo dalla manovra"
};
const ARTICOLO = { id: ART_ID, title: "Articolo riservato", category: "Economia", serie: null, date: IERI, anteprima: "Inizio" };
const TESTI = {
  [TG_ID]: { id: TG_ID, body: "<p>COPIONE-DEL-TG</p>", summary: "", serie: "TG" },
  [ART_ID]: { id: ART_ID, body: "<p>TESTO-RISERVATO</p>", summary: "", serie: null }
};

const METEO = { giorno: "2026-11-27", titolo: "Arriva la Bora, poi il freddo", sottotitolo: "Bora a Trieste.",
  zone: [{ nome: "Nord", range: "massime da 5 a 15 °C", testo: "Nebbie al mattino." }],
  regioni: { marche: { titolo: "Marche: piogge diffuse in serata", testo: "Piove in tutti i 5 capoluoghi." } },
  punti: [{ nome: "Caserta", regione: "campania", cod: 1, min: 10, max: 17, mm: 0.5, fasce: [{ f: "mattina", cod: 3, t: 13, mm: 0 }] }] };
const ok = (d) => new Response(JSON.stringify(d), { status: 200, headers: { "content-type": "application/json" } });
global.fetch = async (url) => {
  const u = String(url);
  if (u.includes("googlebot.json") || u.includes("bingbot.json")) return ok({ prefixes: [] });
  const id = (u.match(/id=eq\.([0-9a-f-]+)/) || [])[1];
  // Testo integrale: prerender (select=body,summary) e articolo-completo (con serie)
  if (u.includes("select=body,summary") || u.includes("select=id,body,summary")) return ok(TESTI[id] ? [TESTI[id]] : []);
  if (id) return ok(id === TG_ID ? [TG] : id === ART_ID ? [ARTICOLO] : []);
  if (u.includes("meteo_comuni")) return ok(u.includes("slug=eq.maddaloni") ? [{ nome: "Maddaloni", prov: "CE", capoluogo: false, dati: { giorno: "2026-12-07", cod: 0, min: 9, max: 16, mm: 0, raff: 41, neve: 0, fasce: [], tend: [{ d: "2026-12-07", cod: 0, min: 9, max: 16, mm: 0 }, { d: "2026-12-08", cod: 63, min: 8, max: 13, mm: 6.4 }, { d: "2026-12-09", cod: 2, min: 7, max: 14, mm: 0 }] } }] : []);
  if (u.includes("meteo_giorni")) return ok(u.includes("giorno=eq.2026-11-27") || u.includes("order=giorno.desc") ? [METEO] : []);
  if (u.includes("serie=not.is.null")) return ok([{ id: TG_ID, title: TG.title, subtitle: TG.subtitle, serie: "TG" }]);
  if (u.includes("/news")) return ok([TG, ARTICOLO]);
  return ok([]);
};

const risultati = [];
function check(nome, cond, extra) {
  risultati.push(cond);
  console.log((cond ? "  PASS  " : "> FAIL <") + nome);
  if (!cond && extra !== undefined) console.log("          " + String(extra).slice(0, 300));
}

const { APERTO_FINO, tuttiAperti } = await import(path.join(REPO, "shared/apertura.js"));
const A = require(path.join(REPO, "netlify/functions/_lettori-lib.js"));
check("la data e' la stessa in shared/apertura.js e _lettori-lib", APERTO_FINO === A.APERTO_FINO, APERTO_FINO + " / " + A.APERTO_FINO);
const FINE = Date.parse(APERTO_FINO);
check("aperto fino all'ultimo secondo, chiuso dal secondo dopo", tuttiAperti(FINE - 1000) && !tuttiAperti(FINE) && A.tuttiAperti(FINE - 1000) && !A.tuttiAperti(FINE));

const completo = require(path.join(REPO, "netlify/functions/articolo-completo.js")).handler;
const get = (id, cookie) => completo({ httpMethod: "GET", headers: cookie ? { cookie } : {}, queryStringParameters: { id } });
const prerender = (await import(path.join(REPO, "netlify/edge-functions/prerender.js"))).default;
const contesto = { next: async () => new Response(SHELL, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }), ip: "93.40.1.1" };
const chiedi = (p) => prerender(new Request("https://iattualita.it" + p), contesto);
const vero = Date.now;

Date.now = () => FINE - 864e5;
let r = await get(ART_ID);
check("aperto: articolo normale senza accesso, 200 con il testo", r.statusCode === 200 && r.body.includes("TESTO-RISERVATO"), r.statusCode);
r = await get(ART_ID, "iatt_sessione=rotta.x.y.z");
check("aperto: anche con un cookie non valido il testo arriva", r.statusCode === 200, r.statusCode);
r = await get("44444444-4444-4444-8444-444444444444");
check("aperto: articolo inesistente, 404", r.statusCode === 404, r.statusCode);
r = await chiedi("/articolo/" + ART_ID + "/x");
let h = await r.text();
check("aperto: la pagina ha il testo intero e nessun blocco",
  h.includes("TESTO-RISERVATO") && !h.includes("Continua a leggere") && !h.includes('class="paywall"'));
check("aperto: dichiarato libero a Google", h.includes('"isAccessibleForFree":true') && !h.includes('"cssSelector":".paywall"'));
check("aperto: cache condivisa ammessa", (r.headers.get("cache-control") || "").includes("public"));

Date.now = () => FINE + 1000;
r = await get(ART_ID);
check("dopo la scadenza: di nuovo 401", r.statusCode === 401 && !String(r.body).includes("TESTO-RISERVATO"), r.statusCode);
r = await chiedi("/articolo/" + ART_ID + "/x");
h = await r.text();
check("dopo la scadenza: di nuovo anteprima e blocco", !h.includes("TESTO-RISERVATO") && h.includes("Continua a leggere") && h.includes('"isAccessibleForFree":false'));
Date.now = vero;

const ko = risultati.filter((x) => !x).length;
console.log("\n" + (risultati.length - ko) + "/" + risultati.length + " prove superate");
process.exit(ko ? 1 : 0);
