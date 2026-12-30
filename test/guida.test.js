// Guide gratuite (26/12/2026): chi lascia la mail su /guida-botti riceve il
// codice con il titolo della guida, e il link al PDF nella mail di benvenuto.
process.env.LETTORI_SECRET = "segreto-di-prova-abbastanza-lungo";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_prova";
process.env.BREVO_API_KEY = "brevo-prova";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), FN = path.join(ROOT, "netlify", "functions");
const L = require(path.join(FN, "_newsletter-lib.js")), A = require(path.join(FN, "_lettori-lib.js"));
const esiti = [];
function check(nome, cond) { esiti.push(!!cond); console.log((cond ? "  PASS  " : "> FAIL <") + nome); }

const inviate = []; let salvato = null, prenotato = false;
const risp = (status, data) => ({ ok: status < 300, status, json: async () => data, text: async () => JSON.stringify(data) });
global.fetch = async (url, opt = {}) => {
  const u = String(url), b = opt.body ? JSON.parse(opt.body) : null;
  if (u.includes("api.brevo.com")) { inviate.push(b); return risp(201, {}); }
  if (u.includes("/rpc/codice_tentativo")) return risp(200, [{ code_hash: salvato.code_hash, newsletter: true, tentativi: 1 }]);
  if (u.includes("/rpc/")) return risp(200, true);
  if (u.includes("/codici_accesso")) { if (opt.method === "POST") { salvato = b; return risp(201, null); } return risp(200, [salvato]); }
  if (u.includes("/lettori")) return risp(201, [{ id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", email: b.email }]);
  if (u.includes("/subscribers")) {
    if (opt.method === "POST") { check("iscrizione confermata, con la fonte della guida", b.status === "confirmed" && b.fonte === "guida-botti:instagram"); return risp(201, null); }
    if (opt.method === "PATCH") { if (prenotato) return risp(200, []); prenotato = true; return risp(200, [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "mamma@esempio.it", token: "t" }]); }
    return risp(200, []);
  }
  throw new Error("chiamata inattesa " + u);
};
const chiama = (f, corpo) => require(path.join(FN, f)).handler({ httpMethod: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: JSON.stringify(corpo) });

(async () => {
  check("la fonte dice quale guida", A.guidaDaFonte("guida-botti").titolo === "Botti senza feriti" && A.guidaDaFonte("guida-botti:facebook") && !A.guidaDaFonte("guida") && !A.guidaDaFonte(null));
  let r = await chiama("accesso-codice.js", { email: "mamma@esempio.it", newsletter: true, website: "", fonte: "guida-botti:instagram" });
  check("codice mandato", r.statusCode === 200 && inviate.length === 1);
  check("  ^ la mail dice che serve per la guida", inviate[0].htmlContent.includes("Botti senza feriti") && !inviate[0].htmlContent.includes("per entrare su"));
  const codice = inviate[0].subject.slice(0, 6);
  r = await chiama("accesso-verifica.js", { email: "mamma@esempio.it", codice });
  check("codice giusto: iscritto", r.statusCode === 200 && JSON.parse(r.body).newsletter === "iscritto");
  check("benvenuto con il link al PDF e la coda UTM", inviate.length === 2 && inviate[1].htmlContent.includes("/guide/botti-senza-feriti.pdf?utm_source=newsletter"));
  check("  ^ e con la disiscrizione in un clic", !!inviate[1].headers["List-Unsubscribe"]);
  check("benvenuto normale: nessuna guida", !L.benvenutoHtml("https://x", "https://y").includes("La tua guida"));
  check("il PDF della mail esiste", fs.existsSync(path.join(ROOT, A.guidaDaFonte("guida-botti").file)));
  const banca = A.guidaDaFonte("guida-banca:instagram");
  check("la guida sulla finta banca ha il suo PDF e tutte le pagine", banca && fs.existsSync(path.join(ROOT, banca.file)) && Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, "0")).every((n) => fs.existsSync(path.join(ROOT, "guide", "banca", n + ".webp"))));
  const hb = fs.readFileSync(path.join(ROOT, "guida-banca.html"), "utf8");
  check("  ^ e la pagina chiede il consenso allo stesso modo", /id="accetto" required>/.test(hb) && hb.includes("prossime guide gratuite") && hb.includes('href="/privacy"') && hb.includes("/guide/finta-banca.pdf"));
  const capo = A.guidaDaFonte("guida-capodanno:instagram");
  check("la guida di Capodanno ha il suo PDF e tutte le pagine", capo && fs.existsSync(path.join(ROOT, capo.file)) && Array.from({ length: 15 }, (_, i) => String(i + 1).padStart(2, "0")).every((n) => fs.existsSync(path.join(ROOT, "guide", "capodanno", n + ".webp"))));
  const hc = fs.readFileSync(path.join(ROOT, "guida-capodanno.html"), "utf8");
  check("  ^ e la pagina chiede il consenso allo stesso modo", /id="accetto" required>/.test(hc) && hc.includes("prossime guide gratuite") && hc.includes('href="/privacy"') && hc.includes("/guide/capodanno-senza-paura.pdf"));
  const mono = A.guidaDaFonte("guida-monossido:instagram");
  check("la guida sul monossido ha il suo PDF e tutte le pagine", mono && fs.existsSync(path.join(ROOT, mono.file)) && Array.from({ length: 9 }, (_, i) => String(i + 1).padStart(2, "0")).every((n) => fs.existsSync(path.join(ROOT, "guide", "monossido", n + ".webp"))));
  const hm = fs.readFileSync(path.join(ROOT, "guida-monossido.html"), "utf8");
  check("  ^ e la pagina chiede il consenso allo stesso modo", /id="accetto" required>/.test(hm) && hm.includes("prossime guide gratuite") && hm.includes('href="/privacy"') && hm.includes("/guide/monossido-il-gas-che-non-si-vede.pdf"));
  const h = fs.readFileSync(path.join(ROOT, "guida-botti.html"), "utf8");
  check("la casella non e' gia' spuntata, e dice newsletter e guide", /id="accetto" required>/.test(h) && h.includes("newsletter") && h.includes("prossime guide gratuite") && h.includes('href="/privacy"'));
  const k = esiti.filter((x) => !x).length;
  console.log("\n" + esiti.length + " controlli, " + k + " falliti"); process.exit(k ? 1 : 0);
})();
