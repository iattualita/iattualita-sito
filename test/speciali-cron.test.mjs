// Invii speciali programmati (guide, messaggi senza video): finto server, nessuna mail esce davvero.
process.env.SUPABASE_URL = "https://finto.supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_finta";
process.env.BREVO_API_KEY = "finta";
const { giro } = await import("../netlify/functions/speciali-cron.mjs");
const REST = "https://finto.supabase.test/rest/v1";
const ID = "11111111-2222-4333-8444-555555555555";
let righe, consegne, mail, brevoGiu;
const j = (d) => ({ ok: true, status: 200, json: async () => d, text: async () => JSON.stringify(d) });
global.fetch = async (url, o = {}) => {
  const u = decodeURIComponent(String(url)), m = o.method || "GET";
  if (u.includes("api.brevo.com")) { const b = JSON.parse(o.body); if (brevoGiu && /esempio/.test(b.to[0].email)) return { ok: false, status: 500, text: async () => "giu" }; mail.push(b); return j({}); }
  if (u.startsWith(REST + "/newsletter_specials?id=eq.")) { const r = righe.find((x) => u.includes(x.id)); if (m === "PATCH") Object.assign(r, JSON.parse(o.body)); return j(r ? [r] : []); }
  if (u.startsWith(REST + "/newsletter_specials?status=eq.sent")) { const da = u.match(/sent_at=gte\.([^&]+)/)[1]; return j(righe.filter((x) => x.status === "sent" && x.video_path && x.sent_at >= da)); }
  if (u.startsWith(REST + "/newsletter_specials?status=in.")) { const a = u.match(/programmato_il=lte\.([^&]+)/)[1], da = u.match(/programmato_il=gte\.([^&]+)/)[1]; return j(righe.filter((x) => x.status !== "sent" && x.programmato_il && x.programmato_il <= a && x.programmato_il >= da && !(u.includes("video_path=is.null") && x.video_path))); }
  if (u.startsWith(REST + "/subscribers?status=eq.confirmed")) return j([1, 2, 3].map((n) => ({ id: "s" + n, email: "l" + n + "@esempio.it", token: "t" + n })));
  if (u.startsWith(REST + "/newsletter_special_deliveries")) { if (m === "POST") consegne.push(JSON.parse(o.body).subscriber_id); return j(consegne.map((subscriber_id) => ({ subscriber_id }))); }
  throw new Error("chiamata non prevista: " + m + " " + u);
};
let male = 0;
const check = (n, c, x) => { if (!c) male++; console.log((c ? "  PASS  " : "> FAIL <") + n + (c ? "" : " " + JSON.stringify(x))); };
const reset = (r) => { righe = r; consegne = []; mail = []; brevoGiu = false; };
const riga = (x) => ({ id: ID, subject: "La guida", intro: "Ciao", video_path: null, status: "draft", programmato_il: "2026-12-30T07:30:00.000Z", ...x });
const alle = (h) => new Date("2026-12-30T" + h + ":20Z");

reset([riga()]); let r = await giro(alle("07:15"));
check("un quarto d'ora prima: non parte", r.esito === "niente" && !mail.length && righe[0].status === "draft", r);
r = await giro(alle("07:30"));
check("mercoledi' alle 8:30: spedita ai 3 iscritti", r.esito === "inviato" && mail.length === 3 && righe[0].status === "sent" && righe[0].recipients === 3, r);
r = await giro(alle("07:45"));
check("al passaggio dopo non riparte", r.esito === "niente" && mail.length === 3, r);
reset([riga({ programmato_il: null })]); r = await giro(alle("07:30"));
check("bozza senza orario: non si tocca", r.esito === "niente" && righe[0].status === "draft", r);
reset([riga({ video_path: "speciali/a.mp4" })]); r = await giro(alle("07:30"));
check("anteprima con video: la lascia all'altra funzione", r.esito === "niente" && righe[0].status === "draft", r);
reset([riga(), riga({ id: ID.replace("1111", "9999"), video_path: "speciali/b.mp4", status: "sent", sent_at: "2026-12-30T06:00:00.000Z" })]); r = await giro(alle("07:30"));
check("un video mandato poche ore prima non la blocca", r.esito === "inviato" && mail.length === 3, r);
reset([riga()]); r = await giro(alle("10:45"));
check("oltre 3 ore dopo: non parte piu'", r.esito === "niente" && !mail.length, r);
reset([riga({ programmato_il: "2026-12-27T20:00:00.000Z" })]); r = await giro(new Date("2026-12-27T20:30:20Z"));
check("la domenica dalle 21 si ferma", r.esito === "fuori_orario" && !mail.length, r);
reset([riga()]); brevoGiu = true; r = await giro(alle("07:30"));
check("Brevo giu': nessuno servito, nessun avviso subito", r.esito === "incompleto" && !r.avviso && righe[0].status === "sending", r);
r = await giro(alle("08:00"));
check("  ^ dopo mezz'ora un avviso alla redazione", r.avviso && mail.length === 1 && mail[0].to[0].email === "redazione@iattualita.it", mail);
r = await giro(alle("08:15"));
check("  ^ e uno solo", !r.avviso && mail.length === 1, r);
brevoGiu = false; r = await giro(alle("08:30"));
check("  ^ poi riprende e completa", r.esito === "inviato" && mail.length === 4 && consegne.length === 3, r);
process.exit(male ? 1 : 0);
