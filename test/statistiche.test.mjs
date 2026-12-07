// Esclusione dei dispositivi della redazione dalle statistiche:
// statistiche.js accende e spegne la voce "umami.disabled", metricool.js la rispetta.
import fs from "node:fs";
import vm from "node:vm";

let n = 0, falliti = 0;
const check = (nome, ok, extra) => { n++; if (!ok) falliti++; console.log((ok ? "  PASS  " : "  FAIL  ") + nome + (ok || extra === undefined ? "" : "  -> " + JSON.stringify(extra))); };

const STAT = fs.readFileSync(new URL("../statistiche.js", import.meta.url), "utf8");
const METR = fs.readFileSync(new URL("../metricool.js", import.meta.url), "utf8");
const HTML = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");

function ambiente(search, hash, iniziale, memoriaRotta, sessione) {
  const mem = { ...(iniziale || {}) };
  const aggiunti = [];
  const localStorage = memoriaRotta
    ? { getItem() { throw new Error("bloccata"); }, setItem() { throw new Error("bloccata"); }, removeItem() { throw new Error("bloccata"); } }
    : { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  const nodo = () => ({ style: {}, setAttribute() {}, parentNode: null });
  const document = {
    body: { appendChild: (x) => aggiunti.push(x) },
    head: { appendChild: (x) => aggiunti.push(x) },
    createElement: nodo,
    addEventListener() {}
  };
  const ses = { ...(sessione || {}) };
  const sessionStorage = { getItem: (k) => (k in ses ? ses[k] : null) };
  const window = { location: { search: search || "", hash: hash || "" }, localStorage, sessionStorage };
  return { mem, aggiunti, ctx: vm.createContext({ window, document, setTimeout: () => 0 }) };
}
const gira = (codice, a) => { vm.runInContext(codice, a.ctx); return a; };

let a = gira(STAT, ambiente("", ""));
check("visita normale: nessuna voce, nessun avviso", !("umami.disabled" in a.mem) && a.aggiunti.length === 0, a.mem);

a = gira(STAT, ambiente("?nonContarmi", ""));
check("?nonContarmi: il dispositivo viene escluso", a.mem["umami.disabled"] === "1", a.mem);
check("  ^ con la conferma a schermo", a.aggiunti.length === 1 && /non vengono pi/.test(a.aggiunti[0].textContent));

a = gira(STAT, ambiente("?utm_source=instagram&utm_medium=bio&nonContarmi", ""));
check("?nonContarmi insieme alla coda UTM: vale lo stesso", a.mem["umami.disabled"] === "1");

a = gira(STAT, ambiente("?admin", ""));
check("?admin (redazione): escluso da solo, senza avviso", a.mem["umami.disabled"] === "1" && a.aggiunti.length === 0);

const APP = fs.readFileSync(new URL("../app.jsx", import.meta.url), "utf8");
const SESSION_KEY = (APP.match(/const SESSION_KEY ?= ?"([^"]+)"/) || [])[1];
check("la chiave della sessione di redazione e' la stessa di app.jsx", !!SESSION_KEY && STAT.includes('"' + SESSION_KEY + '"'), SESSION_KEY);
a = gira(STAT, ambiente("", "", null, false, { [SESSION_KEY]: "{}" }));
check("gia' dentro la redazione, pagina senza ?admin: escluso lo stesso", a.mem["umami.disabled"] === "1" && a.aggiunti.length === 0, a.mem);

a = gira(STAT, ambiente("?contami", "", { "umami.disabled": "1" }));
check("?contami: si torna a contare", !("umami.disabled" in a.mem) && a.aggiunti.length === 1 && /tornano/.test(a.aggiunti[0].textContent), a.mem);

a = gira(STAT, ambiente("?utm_source=facebook&utm_medium=post", ""));
check("una coda UTM qualsiasi non esclude nessuno", !("umami.disabled" in a.mem));

a = gira(STAT, ambiente("?noncontarmifinto=1", ""));
check("un parametro che comincia allo stesso modo non basta", !("umami.disabled" in a.mem));

let errore = null;
try { gira(STAT, ambiente("?nonContarmi", "", null, true)); } catch (e) { errore = e; }
check("memoria del browser bloccata: nessun errore", errore === null, errore && errore.message);

a = gira(METR, ambiente("", ""));
check("Metricool: visita normale, il contatore parte", a.aggiunti.length === 1 && /tracker\.metricool\.com/.test(a.aggiunti[0].src || ""));
a = gira(METR, ambiente("", "", { "umami.disabled": "1" }));
check("Metricool: dispositivo escluso, il contatore non parte", a.aggiunti.length === 0);

const iStat = HTML.indexOf('src="/statistiche.js"'), iUmami = HTML.indexOf("cloud.umami.is/script.js");
check("index.html: statistiche.js viene prima di Umami", iStat > 0 && iStat < iUmami, { iStat, iUmami });
const dist = fs.readFileSync(new URL("../scripts/prepara-dist.mjs", import.meta.url), "utf8");
check("statistiche.js e' tra i file pubblicati", dist.includes('"statistiche.js"'));

console.log("\n" + n + " controlli, " + falliti + " falliti");
process.exit(falliti ? 1 : 0);
