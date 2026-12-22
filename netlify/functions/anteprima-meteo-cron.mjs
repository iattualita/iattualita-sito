// netlify/functions/anteprima-meteo-cron.mjs
// Anteprima del meteo della settimana agli iscritti: la domenica alle 21:30, ora italiana, da sola (22/12/2026).
// Secondo passaggio alle 21:45: completa un invio rimasto a meta' e, se l'anteprima non c'e', avvisa la redazione.
// Gli orari di Netlify sono in UTC: si provano le due ore possibili e parte solo quella che in Italia e' le 21.
import S from "./_speciali-lib.js";
import L from "./_newsletter-lib.js";

const REDAZIONE = process.env.AVVISI_EMAIL || "redazione@iattualita.it";

export const inItalia = (d) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { giorno: p.weekday, ora: Number(p.hour), minuto: Number(p.minute) };
};

export async function giro(adesso) {
  const t = inItalia(adesso);
  if (t.giorno !== "Sun" || t.ora !== 21) return { esito: "fuori_orario" };
  let out;
  try { out = await S.runScheduled({ now: adesso.getTime() }); }
  catch (e) { out = { esito: "errore", motivo: String((e && e.message) || e) }; }
  const male = out.esito === "niente" || out.esito === "incompleto" || out.esito === "errore";
  if (male && t.minuto >= 40) {
    const perche = out.esito === "niente" ? "non trovo un'anteprima pronta: il video del meteo della settimana non e' stato preparato"
      : out.motivo || ("l'invio si e' fermato: " + (out.inviate || 0) + " mail partite, " + (out.fallite || 0) + " fallite");
    await L.brevoSend(REDAZIONE, "Anteprima del meteo NON partita",
      "<p>Alle 21:45 l'anteprima del meteo agli iscritti non risulta partita.</p><p><b>Motivo:</b> " + S.esc(perche) + "</p><p>Si puo' ancora mandare a mano dal sito, in redazione: Invio speciale.</p>",
      null, { name: "IAttualità — avvisi", email: L.config.CONFIRM_SENDER_EMAIL || "conferma@iattualita.it" });
    out.avviso = true;
  }
  return out;
}

export default async () => {
  const out = await giro(new Date());
  console.log("anteprima-meteo-cron:", JSON.stringify(out));
  return new Response(JSON.stringify(out), { status: 200 });
};

export const config = { schedule: "30,45 19,20 * * 0" };
