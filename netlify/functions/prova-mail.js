// netlify/functions/prova-mail.js
// POST { cosa: "domenica" | "meteo", sessione?, chiave?, id?, comune? }: manda una mail di prova, SOLO alla casella della redazione.
// Chi può: chi è entrato in redazione.html o ha il link del sabato. Lo decide la funzione Supabase «domenica».
const L = require("./_newsletter-lib");
const W = require("./_meteo-mail-lib");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return L.json(405, { errore: "usa POST" });
  let b; try { b = JSON.parse(event.body || "{}"); } catch (e) { return L.json(400, { errore: "richiesta non valida" }); }
  try {
    const r = await fetch(L.SUPABASE_URL + "/functions/v1/domenica", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ azione: "leggi", sessione: b.sessione, chiave: b.chiave, id: b.id }) });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) return L.json(401, { errore: d.errore || "Devi entrare di nuovo." });
    if (!(await L.rateHit("prova:mail", 3600, 20))) return L.json(429, { errore: "Troppe prove in un'ora: riprova più tardi." });
    if (b.cosa === "meteo") {
      const c = await W.comune(b.comune || { regione: "campania", slug: "napoli" });
      if (!c) return L.json(400, { errore: "comune sconosciuto" });
      const g = W.oggiRoma(), p = await W.previsioni([c], g), dati = p.dati.get(W.chiave(c));
      if (!dati) return L.json(503, { errore: "le previsioni di oggi non ci sono ancora" });
      const m = W.componi({ ...c, token: "00000000-0000-0000-0000-000000000000" }, dati, p.allerte);
      await L.brevoSend(W.REDAZIONE, "[Prova] " + m.oggetto, m.html, null, W.MITTENTE);
      return L.json(200, { ok: true, oggetto: m.oggetto });
    }
    if (!r.ok || !d.domenica) return L.json(r.ok ? 404 : r.status, { errore: d.errore || "Non trovo la newsletter." });
    const dom = await L.domenicaCompleta(d.domenica);
    if (!dom) return L.json(409, { errore: "Servono almeno tre notizie ancora online." });
    const m = L.domenicaComponi(dom, null, "#", null);
    await L.brevoSend(W.REDAZIONE, "[Prova] " + m.oggetto, m.html, null, null);
    return L.json(200, { ok: true, oggetto: m.oggetto });
  } catch (e) {
    console.error("prova-mail:", e && e.message);
    return L.json(500, { errore: "La prova non è partita, riprova tra un minuto." });
  }
};
