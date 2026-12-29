// netlify/functions/speciali-cron.mjs
// Invii speciali programmati, in qualunque giorno (30/12/2026): guide nuove e messaggi agli iscritti.
// Parte la bozza di «Invio speciale» che ha un orario in programmato_il, ed e' senza video. Senza orario resta manuale.
// Passa ogni 15 minuti, dalle 6-7 di mattina alle 20:45-21:45 italiane. Se un passaggio salta, la mail parte al successivo,
// fino a 3 ore dopo l'orario: poi non parte piu' da sola. Chi l'ha gia' ricevuta non la riceve due volte.
// La domenica dalle 21 si ferma: a quell'ora lavora anteprima-meteo-cron.mjs.
import S from "./_speciali-lib.js";
import L from "./_newsletter-lib.js";
import { inItalia } from "./anteprima-meteo-cron.mjs";

const REDAZIONE = process.env.AVVISI_EMAIL || "redazione@iattualita.it";
const MIN = 60 * 1000;

export async function giro(adesso) {
  const t = inItalia(adesso), ora = adesso.getTime();
  if (t.giorno === "Sun" && t.ora >= 21) return { esito: "fuori_orario" };
  const out = await S.runScheduled({ now: ora, senzaVideo: true });
  // Un solo avviso, al terzo passaggio: i primi due servono a riprendere un invio interrotto.
  const ritardo = ora - Date.parse(out.programmato_il || "");
  if (out.esito === "incompleto" && ritardo >= 30 * MIN && ritardo < 45 * MIN) {
    const perche = out.motivo || ("l'invio si e' fermato: " + (out.inviate || 0) + " mail partite, " + (out.fallite || 0) + " fallite");
    await L.brevoSend(REDAZIONE, "Invio programmato NON completato",
      "<p>L'invio speciale «" + S.esc(out.oggetto) + "» non e' stato completato.</p><p><b>Motivo:</b> " + S.esc(perche) + "</p><p>Si puo' riprendere a mano dal sito, in redazione: Invio speciale. Chi l'ha gia' ricevuto viene saltato.</p>",
      null, { name: "IAttualità — avvisi", email: L.config.CONFIRM_SENDER_EMAIL || "conferma@iattualita.it" });
    out.avviso = true;
  }
  return out;
}

export default async () => {
  const out = await giro(new Date());
  if (out.esito !== "niente") console.log("speciali-cron:", JSON.stringify(out));
  return new Response(JSON.stringify(out), { status: 200 });
};

export const config = { schedule: "*/15 5-19 * * *" };
