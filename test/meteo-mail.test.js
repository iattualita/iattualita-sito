// Il meteo del comune via mail e la domenica in 5 notizie, con Supabase e Brevo finti: non esce nessuna mail.
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_prova"; process.env.BREVO_API_KEY = "x"; process.env.LETTORI_SECRET = "segreto-di-prova-abbastanza-lungo";
const D = require("path").join(__dirname, "..", "netlify/functions/");
const L = require(D + "_newsletter-lib"), W = require(D + "_meteo-mail-lib"), M = require(D + "_mail-meteo-lib"), A = require(D + "_lettori-lib");
const codiceFn = require(D + "accesso-codice"), verificaFn = require(D + "accesso-verifica"), mailFn = require(D + "meteo-mail");
let male = 0; const ok = (n, c, x) => { console.log((c ? "  PASS  " : "> FAIL <") + n + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) { male++; process.exitCode = 1; } };
const uid = () => require("crypto").randomUUID();
const oggi = W.oggiRoma(new Date("2026-12-23T06:00:00Z"));
const giornata = (g, x) => ({ giorno: g, cod: 0, min: 11.2, max: 16, mm: 0, neve: 0, raff: 39, dir: 20, fasce: ["mattina", "pomeriggio", "sera"].map((f) => ({ f, cod: 0, t: 12, mm: 0 })), tend: [1, 2, 3, 4, 5, 6].map((i) => ({ d: "2026-12-" + (23 + i), cod: 1, min: 3, max: 12, mm: 0 })), ...x });
const COMUNI = [["campania", "napoli", "Napoli", "NA"], ["valle-daosta", "aosta", "Aosta", "AO"], ["campania", "casoria", "Casoria", "NA"], ["lazio", "sora", "Sora", "FR"]].map(([regione, slug, nome, prov]) => ({ regione, slug, nome, prov }));
let db, mail, brevoGiu, chiestoFresco;
function reset() {
  db = { mm: [], subs: [], codici: new Map(), lettori: [], log: [], domenica: null, giorno: oggi, dati: { sora: giornata("2026-12-22"), casoria: giornata(oggi, { cod: 63, mm: 9, fasce: [{ f: "mattina", cod: 63, t: 9, mm: 4 }, { f: "pomeriggio", cod: 3, t: 12, mm: 0 }, { f: "sera", cod: 61, t: 10, mm: 1 }] }) } };
  mail = []; brevoGiu = false; chiestoFresco = 0;
}
const ris = (s, d) => ({ ok: s < 300, status: s, json: async () => d, text: async () => JSON.stringify(d) });
const eq = (u, k) => { const m = u.match(new RegExp("[?&]" + k + "=eq\\.([^&]+)")); return m ? decodeURIComponent(m[1]) : null; };
const NEWS = [1, 2, 3, 4, 5].map((i) => ({ id: "0000000" + i + "-0000-4000-8000-000000000000", title: "Titolo lungo " + i, category: "Cronaca", image: "https://x/i.jpg" }));
global.fetch = async (url, o = {}) => {
  const u = String(url), met = o.method || "GET", b = o.body ? JSON.parse(o.body) : null;
  if (u.includes("api.brevo.com")) { if (brevoGiu) return ris(402, {}); mail.push(b); return ris(201, {}); }
  if (u.includes("/rpc/rate_hit")) return ris(200, true);
  if (u.includes("/rpc/codice_tentativo")) { const c = db.codici.get(b.e); if (!c) return ris(200, []); c.tentativi++; return ris(200, [c]); }
  if (u.includes("/functions/v1/meteo-comuni")) { chiestoFresco++; return ris(200, { comune: { dati: giornata(oggi) } }); }
  if (u.includes("/codici_accesso")) { if (met === "POST") { db.codici.set(b.email, { ...b }); return ris(201, null); } if (met === "DELETE") { const e = eq(u, "email"), c = db.codici.get(e); if (c) db.codici.delete(e); return ris(200, c ? [c] : []); } }
  if (u.includes("/meteo_giorni")) return ris(200, eq(u, "giorno") === db.giorno ? [{ giorno: oggi, punti: [{ nome: "Napoli", regione: "campania", ...giornata(null) }, { nome: "Aosta", regione: "valle-daosta", ...giornata(null) }], allerte: { bollettino: db.bollettino || "Bollettino del 22 dicembre 2026 ore 14:22", regioni: [{ slug: "campania", livello: "gialla", testo: "Allerta gialla per rischio idraulico." }] } }] : []);
  if (u.includes("/meteo_comuni")) {
    if (u.includes("select=dati")) return ris(200, [{ dati: db.dati[eq(u, "slug")] || null }]);
    const like = (u.match(/slug=like\.([^&]+)/) || [])[1];
    return ris(200, like ? COMUNI.filter((c) => new RegExp("^" + like.replace(/\*/g, ".*") + "$").test(c.slug)) : COMUNI.filter((c) => c.regione === eq(u, "regione") && c.slug === eq(u, "slug")));
  }
  if (u.includes("/meteo_mail")) {
    if (met === "POST") { let r = db.mm.find((x) => x.email === b.email); if (r) Object.assign(r, b); else db.mm.push(r = { id: uid(), token: uid(), ultimo_invio: null, ...b }); return ris(201, [r]); }
    const lt = (u.match(/ultimo_invio\.lt\.([\d-]+)/) || [])[1];
    const v = db.mm.filter((x) => ["id", "token", "stato"].every((k) => !eq(u, k) || eq(u, k) === x[k]) && (!lt || !x.ultimo_invio || x.ultimo_invio < lt));
    if (met === "PATCH") v.forEach((x) => Object.assign(x, b));
    return ris(200, v.map((x) => ({ ...x })));
  }
  if (u.includes("/lettori")) { const r = { id: uid(), email: b.email }; db.lettori.push(r); return ris(200, [r]); }
  if (u.includes("/subscribers")) {
    if (met === "POST") { db.subs.push({ id: uid(), ...b }); return ris(201, null); }
    if (u.includes("status=in.")) return ris(200, db.subs.filter((x) => x.status !== "pending" && (!eq(u, "email") || eq(u, "email") === x.email)));
    const v = db.subs.filter((x) => ["id", "email", "status"].every((k) => !eq(u, k) || eq(u, k) === x[k]) && (!u.includes("benvenuto_at=is.null") || !x.benvenuto_at));
    if (met === "PATCH") v.forEach((x) => Object.assign(x, b)); return ris(200, v);
  }
  if (u.includes("/newsletter_log")) { if (met === "POST") { db.log.push(b); return ris(201, null); } return ris(200, [{ sent_at: "2026-12-20T07:00:00Z" }]); }
  if (u.includes("/domenica")) { if (met === "PATCH") { Object.assign(db.domenica, b); return ris(200, null); } return ris(200, db.domenica && !db.domenica.inviata_il ? [db.domenica] : []); }
  if (u.includes("/news?")) return ris(200, u.includes("id=in.") ? NEWS.filter((n) => u.includes(n.id)) : [{ id: NEWS[0].id, title: "Vecchio stile", category: "Cronaca" }]);
  throw new Error("chiamata non prevista: " + met + " " + u);
};
const iscritto = (slug, x) => { const c = COMUNI.find((y) => y.slug === slug); const r = { id: uid(), token: uid(), email: slug + "@esempio.it", regione: c.regione, slug, nome: c.nome, stato: "attivo", ultimo_invio: null, ...x }; db.mm.push(r); return r; };
const ALLE = (h) => new Date("2026-12-23T" + h + ":00Z");   // UTC: in Italia un'ora dopo
const dalSito = (b) => ({ httpMethod: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: JSON.stringify(b) });

(async () => {
  // ---------- il giro del mattino ----------
  reset(); iscritto("napoli"); iscritto("casoria"); iscritto("aosta"); iscritto("sora", { stato: "fermo" });
  ok("prima delle 6:40 non parte", (await W.giro(ALLE("05:30"))).esito === "fuori_orario" && !mail.length);
  ok("dopo le 9:30 non parte", (await W.giro(ALLE("08:30"))).esito === "fuori_orario" && !mail.length);
  let r = await W.giro(ALLE("05:40"));
  ok("alle 6:40 parte a chi è attivo, non a chi l'ha fermato", r.inviate === 3 && !mail.some((m) => m.to[0].email.startsWith("sora")), r);
  ok("secondo giro: nessun doppione", (await W.giro(ALLE("05:50"))).inviate === 0 && mail.length === 3);
  const na = mail.find((m) => m.to[0].email.startsWith("napoli")), ca = mail.find((m) => m.to[0].email.startsWith("casoria")), ao = mail.find((m) => m.to[0].email.startsWith("aosta"));
  ok("tempo incerto: sole e nuvola insieme, di sera solo la nuvola", M.icona(2) === "⛅" && M.icona(2, true) === "☁️" && M.icona(1) === "🌤️" && M.icona(3) === "☁️", [M.icona(2), M.icona(2, true)]);
  ok("l'oggetto dice già tutto", na.subject === "☀️ Napoli, oggi 11°/16°: niente pioggia prevista" && /ombrello: pioggia al mattino e in serata/.test(ca.subject), [na.subject, ca.subject]);
  ok("l'allerta solo a chi sta in quella regione", na.htmlContent.includes("Oggi allerta gialla in Campania") && na.htmlContent.includes("valida per oggi mercoledì 23 dicembre") && !ao.htmlContent.includes("Allerta"));
  ok("il capoluogo prende i dati giusti", ao.subject.includes("Aosta"));
  ok("Gmail può fermare il meteo con un clic", na.headers["List-Unsubscribe"].includes("/meteo-mail?t=" + db.mm[0].token) && na.headers["List-Unsubscribe-Post"]);
  ok("i link sono i suoi", na.htmlContent.includes("/meteo/campania/napoli?utm_source=meteo-mail") && na.htmlContent.includes(db.mm[0].token));

  reset(); iscritto("sora"); r = await W.giro(ALLE("05:40"));
  ok("dato di ieri: si chiede quello di oggi e poi si manda", r.inviate === 1 && chiestoFresco === 1, r);
  reset(); iscritto("napoli"); db.giorno = "2026-12-22"; db.dati.napoli = giornata("2026-12-22"); const vera = global.fetch; global.fetch = async (u, o) => String(u).includes("/functions/v1/") ? ris(200, { comune: { dati: null } }) : vera(u, o);
  r = await W.giro(ALLE("06:30")); global.fetch = vera;
  ok("senza il dato di oggi non parte niente e si riprova", r.inviate === 0 && r.senza_dati === 1 && db.mm[0].ultimo_invio === null, r);
  reset(); iscritto("napoli"); brevoGiu = true; r = await W.giro(ALLE("05:40")); const libero = db.mm[0].ultimo_invio === null; brevoGiu = false;
  ok("Brevo rifiuta: resta in coda e parte al giro dopo", r.fallite === 1 && libero && (await W.giro(ALLE("05:50"))).inviate === 1, r);
  reset(); for (let i = 0; i < 240; i++) iscritto("napoli", { email: "n" + i + "@esempio.it" }); r = await W.giro(ALLE("05:40"), 1e6);
  ok("oltre il tetto si ferma a 230", r.inviate === 230 && r.oltre_il_tetto === 10 && (await W.giro(ALLE("05:50"), 1e6)).inviate === 0, r);

  reset(); iscritto("napoli"); db.bollettino = "Bollettino del 21 dicembre 2026 ore 14:31";
  r = await W.giro(ALLE("05:40")); ok("bollettino vecchio: si aspetta", r.esito === "aspetto_le_allerte" && !mail.length, r);
  await W.giro(ALLE("06:30")); ok("  ^ poi parte senza l'allerta vecchia, e lo dice", mail.length === 1 && !mail[0].htmlContent.includes("allerta gialla") && mail[0].htmlContent.includes("non abbiamo ancora il bollettino"));
  ok("il bollettino vale il giorno dopo, anche a capodanno", W.allerteDiOggi({ bollettino: "Bollettino del 31 dicembre 2026 ore 14:00" }, "2027-01-01") && !W.allerteDiOggi({ bollettino: "Bollettino del 24 dicembre 2026 ore 14:00" }, "2026-12-26") && !W.allerteDiOggi(null, "2026-12-23"));

  // ---------- iscriversi ----------
  reset(); const cod = () => mail[mail.length - 1].subject.slice(0, 6);
  let x = await codiceFn.handler(dalSito({ email: "a@b.it", meteo: { regione: "campania", slug: "casoria" }, newsletter: false, fonte: "meteo-comune:Instagram" }));
  ok("il codice parte e dice che è per il meteo", x.statusCode === 200 && /meteo del tuo comune/.test(mail[0].htmlContent));
  ok("comune inventato: rifiutato", (await codiceFn.handler(dalSito({ email: "a@b.it", meteo: { regione: "campania", slug: "atlantide" } }))).statusCode === 400);
  ok("  ^ e anche uno con caratteri strani", (await codiceFn.handler(dalSito({ email: "a@b.it", meteo: { regione: "campania&x=1", slug: "napoli" } }))).statusCode === 400);
  x = await verificaFn.handler(dalSito({ email: "a@b.it", codice: cod() })); let d = JSON.parse(x.body);
  ok("solo meteo: niente domenica, niente account", d.meteo.nome === "Casoria" && db.mm.length === 1 && !db.subs.length && !db.lettori.length && !x.multiValueHeaders, d);
  ok("  ^ e si sa da dove arriva", db.mm[0].fonte === "meteo-comune:instagram", db.mm[0].fonte);
  await codiceFn.handler(dalSito({ email: "a@b.it", meteo: { regione: "lazio", slug: "sora" }, newsletter: true }));
  d = JSON.parse((await verificaFn.handler(dalSito({ email: "a@b.it", codice: cod() }))).body);
  ok("casella spuntata: meteo e domenica", d.newsletter === "iscritto" && db.subs.length === 1 && db.mm.length === 1 && db.mm[0].slug === "sora", d);
  await codiceFn.handler(dalSito({ email: "c@d.it", fonte: "newsletter" }));
  d = JSON.parse((await verificaFn.handler(dalSito({ email: "c@d.it", codice: cod() }))).body);
  ok("dalla pagina newsletter: solo domenica, come prima", d.newsletter === "iscritto" && !d.meteo && db.mm.length === 1 && db.subs[1].fonte === "newsletter", d);
  reset(); const s = iscritto("napoli");
  ok("la prima mail parte subito di giorno", (await W.prima({ ...s }, ALLE("10:00"))) === true && mail.length === 1);
  ok("  ^ e il mattino stesso non ne arriva un'altra", (await W.giro(ALLE("05:40"))).inviate === 0);
  reset(); ok("  ^ ma non la sera", (await W.prima(iscritto("napoli"), ALLE("19:00"))) === false && !mail.length);

  // ---------- fermare e cambiare ----------
  reset(); const f = iscritto("napoli"), q = { t: f.token };
  x = await mailFn.handler({ httpMethod: "GET", queryStringParameters: q });
  ok("aprire il link non ferma niente", x.statusCode === 200 && f.stato === "attivo" && x.body.includes("method=\"post\""));
  x = await mailFn.handler({ httpMethod: "GET", queryStringParameters: { ...q, a: "cambia", q: "Caso" } });
  ok("cambia comune: trova quello giusto", x.body.includes('value="campania/casoria"') && x.body.includes("<b>Napoli</b>"));
  x = await mailFn.handler({ httpMethod: "GET", queryStringParameters: { ...q, a: "cambia", q: "<script>" } });
  ok("  ^ quello che si scrive non diventa codice", !x.body.includes("<script>"));
  await mailFn.handler({ httpMethod: "POST", queryStringParameters: { ...q, a: "cambia" }, body: Buffer.from("c=campania%2Fcasoria").toString("base64"), isBase64Encoded: true });
  ok("  ^ e lo salva", f.slug === "casoria" && f.nome === "Casoria");
  await mailFn.handler({ httpMethod: "POST", queryStringParameters: q });
  ok("il pulsante lo ferma", f.stato === "fermo");
  ok("token sbagliato: pagina di errore", (await mailFn.handler({ httpMethod: "POST", queryStringParameters: { t: uid() } })).statusCode === 404);

  // ---------- «Vuoi anche le 5 notizie?» ----------
  reset(); await codiceFn.handler(dalSito({ email: "a@b.it", meteo: { regione: "lazio", slug: "sora" } }));
  d = JSON.parse((await verificaFn.handler(dalSito({ email: "a@b.it", codice: cod() }))).body);
  ok("solo meteo: si propone la domenica", d.meteo.domenica === false && !!d.meteo.gettone && !db.subs.length, d);
  await mailFn.handler({ httpMethod: "GET", queryStringParameters: { t: d.meteo.gettone, a: "domenica" } }); const prima = db.subs.length;
  x = await mailFn.handler({ httpMethod: "POST", queryStringParameters: { t: d.meteo.gettone, a: "domenica" } });
  ok("  ^ aprire il link non iscrive, il pulsante sì", prima === 0 && x.statusCode === 200 && db.subs.length === 1 && db.subs[0].status === "confirmed" && db.subs[0].fonte === "meteo");
  ok("  ^ e il meteo resta acceso", db.mm[0].stato === "attivo");
  reset(); iscritto("napoli"); iscritto("aosta"); iscritto("casoria"); db.subs = [{ id: uid(), email: "napoli@esempio.it", status: "confirmed" }, { id: uid(), email: "aosta@esempio.it", status: "unsubscribed" }];
  const invitati = () => mail.filter((m) => m.htmlContent.includes("Sì, mandamele")).map((m) => m.to[0].email).join();
  await W.giro(ALLE("05:40")); ok("di mercoledì niente invito", mail.length === 3 && invitati() === "");
  mail = []; db.giorno = "2026-12-24"; db.bollettino = "Bollettino del 23 dicembre 2026 ore 14:00"; db.dati.casoria = giornata("2026-12-24");
  await W.giro(new Date("2026-12-24T05:40:00Z")); ok("di giovedì solo a chi non è iscritto e non se n'è andato", mail.length === 3 && invitati() === "casoria@esempio.it", invitati());

  // ---------- la domenica ----------
  reset(); db.subs = [{ id: uid(), email: "napoli@esempio.it", token: "t1", status: "confirmed", last_digest_at: null }, { id: uid(), email: "z@z.it", token: "t2", status: "confirmed", last_digest_at: null }];
  iscritto("napoli"); db.giorno = W.oggiRoma(); db.dati.napoli = giornata(W.oggiRoma());
  db.domenica = { id: uid(), settimana: "2026-12-27", notizie: NEWS.map((n, i) => ({ id: n.id, titolo: "Corto " + (i + 1), riga: "Riga " + (i + 1) })), numero: { cifra: "4.587", testo: "i casi", fonte: "Ministero" } };
  r = await L.runDigest({ dry: false });
  ok("parte la domenica in 5 notizie", mail.length === 2 && mail[0].subject === "La settimana in 5 notizie: Corto 1" && mail[0].htmlContent.includes("21-27 dicembre"), mail[0] && mail[0].subject);
  ok("  ^ con il suo link di disiscrizione", mail[0].htmlContent.includes("unsubscribe?token=t1") && mail[1].htmlContent.includes("unsubscribe?token=t2"));
  ok("  ^ e segnata come partita", !!db.domenica.inviata_il && db.log.length === 1 && db.log[0].article_ids.length === 5);
  ok("  ^ il meteo a chi l'ha scelto, l'invito agli altri", mail.find((m) => m.to[0].email === "z@z.it").htmlContent.includes("Scegli il comune") && mail.find((m) => m.to[0].email !== "z@z.it").htmlContent.includes("Il tuo meteo: Napoli"));
  reset(); db.subs = [{ id: uid(), email: "z@z.it", token: "t2", status: "confirmed", last_digest_at: null }];
  await L.runDigest({ dry: false });
  ok("se non è pronta parte la newsletter di prima", mail.length === 1 && mail[0].subject.includes("gli articoli della settimana"));
  ok("notizia tolta dal sito: esce dalla mail", (await L.domenicaCompleta({ notizie: [...NEWS.slice(0, 3).map((n) => ({ id: n.id, titolo: "a", riga: "b" })), { id: uid(), titolo: "a", riga: "b" }] })).notizie.length === 3);
  console.log(male ? "\n" + male + " falliti" : "\nTutto a posto.");
})();
