// Anteprima del meteo, la domenica alle 21:30: finto server, nessuna mail esce davvero.
process.env.SUPABASE_URL = "https://finto.supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_finta";
process.env.BREVO_API_KEY = "finta";
const { giro } = await import("../netlify/functions/anteprima-meteo-cron.mjs");
const REST = "https://finto.supabase.test/rest/v1";
const ID = "11111111-2222-4333-8444-555555555555";
let righe, consegne, mail, brevoGiu;
const j = (d) => ({ ok: true, status: 200, json: async () => d, text: async () => JSON.stringify(d) });
global.fetch = async (url, o = {}) => {
  const u = decodeURIComponent(String(url)), m = o.method || "GET";
  if (u.includes("api.brevo.com")) { const b = JSON.parse(o.body); if (brevoGiu && /esempio/.test(b.to[0].email)) return { ok: false, status: 500, text: async () => "giu" }; mail.push(b); return j({}); }
  if (u.startsWith(REST + "/newsletter_specials?id=eq.")) { const r = righe.find((x) => u.includes(x.id)); if (m === "PATCH") Object.assign(r, JSON.parse(o.body)); return j(r ? [r] : []); }
  if (u.startsWith(REST + "/newsletter_specials?status=eq.sent")) { const da = u.match(/sent_at=gte\.([^&]+)/)[1]; return j(righe.filter((x) => x.status === "sent" && x.video_path && x.sent_at >= da)); }
  if (u.startsWith(REST + "/newsletter_specials?status=in.")) { const a = u.match(/programmato_il=lte\.([^&]+)/)[1], da = u.match(/programmato_il=gte\.([^&]+)/)[1]; return j(righe.filter((x) => x.status !== "sent" && x.programmato_il && x.programmato_il <= a && x.programmato_il >= da)); }
  if (u.startsWith(REST + "/subscribers?status=eq.confirmed")) return j([1, 2, 3].map((n) => ({ id: "s" + n, email: "l" + n + "@esempio.it", token: "t" + n })));
  if (u.startsWith(REST + "/newsletter_special_deliveries")) { if (m === "POST") consegne.push(JSON.parse(o.body).subscriber_id); return j(consegne.map((subscriber_id) => ({ subscriber_id }))); }
  throw new Error("chiamata non prevista: " + m + " " + u);
};
let male = 0;
const check = (n, c, x) => { if (!c) male++; console.log((c ? "  PASS  " : "> FAIL <") + n + (c ? "" : " " + JSON.stringify(x))); };
const reset = (r) => { righe = r; consegne = []; mail = []; brevoGiu = false; };
const riga = (x) => ({ id: ID, subject: "Meteo", intro: "Ciao", video_path: "speciali/a.mp4", status: "draft", programmato_il: "2026-12-27T20:30:00.000Z", ...x });
const INV = new Date("2026-12-27T20:30:20Z"), INV2 = new Date("2026-12-27T20:45:20Z");

reset([riga()]); let r = await giro(INV);
check("domenica alle 21:30: spedita ai 3 iscritti", r.esito === "inviato" && mail.length === 3 && righe[0].status === "sent", r);
righe[0].sent_at = "2026-12-27T20:30:25.000Z"; r = await giro(INV2);
check("alle 21:45 non riparte e non avvisa", r.esito === "gia_inviato" && mail.length === 3, r);
reset([riga()]); r = await giro(new Date("2026-12-27T19:30:20Z"));
check("alle 20:30 italiane non parte", r.esito === "fuori_orario" && !mail.length, r);
reset([riga({ programmato_il: "2027-06-27T19:30:00.000Z" })]); r = await giro(new Date("2027-06-27T19:30:20Z"));
check("d'estate parte alle 21:30 con l'ora legale", r.esito === "inviato", r);
reset([riga()]); r = await giro(new Date("2026-12-28T20:30:20Z"));
check("il lunedi' non parte", r.esito === "fuori_orario", r);
reset([]); r = await giro(INV);
check("niente di pronto alle 21:30: silenzio", r.esito === "niente" && !mail.length, r);
r = await giro(INV2);
check("niente di pronto alle 21:45: un avviso alla redazione, nessun iscritto", r.avviso && mail.length === 1 && mail[0].to[0].email === "redazione@iattualita.it", mail);
reset([riga({ programmato_il: "2026-12-20T20:30:00.000Z" })]); r = await giro(INV);
check("anteprima della settimana prima: non parte", r.esito === "niente" && !mail.length, r);
reset([riga({ programmato_il: null })]); r = await giro(INV);
check("bozza manuale senza orario: non si tocca", r.esito === "niente" && righe[0].status === "draft", r);
reset([riga(), riga({ id: ID.replace("1111", "9999"), status: "sent", sent_at: "2026-12-27T19:00:00.000Z" })]); r = await giro(INV);
check("gia' mandata a mano la sera stessa: niente doppione", r.esito === "gia_inviato" && !mail.length, r);
reset([riga()]); brevoGiu = true; r = await giro(INV); check("Brevo giu' alle 21:30: nessuno servito", r.esito === "incompleto" && righe[0].status === "sending", r);
brevoGiu = false; r = await giro(INV2); check("  ^ alle 21:45 riprende e completa", r.esito === "inviato" && mail.length === 3, r);
process.exit(male ? 1 : 0);
