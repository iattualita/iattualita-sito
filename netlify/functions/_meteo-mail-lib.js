// netlify/functions/_meteo-mail-lib.js
// Il meteo del comune via mail, ogni mattina (23/12/2026, Nicola).
// Tabella meteo_mail (migrazione 019), separata dagli iscritti della domenica.
// Usata da accesso-verifica.js (iscrizione), meteo-mail.js (cambia/ferma), meteo-mail-cron.mjs (invio), prova-mail.js.
const L = require("./_newsletter-lib");
const M = require("./_mail-meteo-lib");

const H = (extra) => L.sbHeaders(extra);
const REDAZIONE = process.env.AVVISI_EMAIL || "redazione@iattualita.it";
const MITTENTE = { name: "Il meteo di IAttualità", email: process.env.NEWSLETTER_SENDER_EMAIL || "newsletter@iattualita.it" };
// Brevo gratis: 300 mail al giorno in tutto. Il meteo si ferma prima, per lasciare posto ai codici e alla redazione.
const MASSIMO = Number(process.env.METEO_MAIL_MAX) || 230;
const AVVISA_DA = 150;

const oggiRoma = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(d || new Date());
function oraRoma(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d || new Date()).map((x) => [x.type, x.value]));
  return { giorno: p.weekday, min: Number(p.hour) * 60 + Number(p.minute) };
}
const SLUG = /^[a-z0-9-]{1,80}$/;

async function leggi(q) {
  const r = await fetch(L.REST + q, { headers: H() });
  if (!r.ok) throw await L.sbError("meteo-mail leggi", r);
  return r.json();
}
async function cambiaRighe(q, patch) {
  const r = await fetch(L.REST + "/meteo_mail?" + q, { method: "PATCH", headers: H({ Prefer: "return=representation" }), body: JSON.stringify(patch) });
  if (!r.ok) throw await L.sbError("meteo-mail aggiorna", r);
  return r.json();
}

// Il comune deve esistere: nome e indirizzo si prendono dal database, mai dal browser.
async function comune(c) {
  if (!c || !SLUG.test(String(c.regione)) || !SLUG.test(String(c.slug))) return null;
  return (await leggi("/meteo_comuni?select=regione,slug,nome,prov&regione=eq." + c.regione + "&slug=eq." + c.slug))[0] || null;
}
const slugDi = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
async function cercaComuni(testo) {
  const s = slugDi(testo);
  if (s.length < 2) return [];
  const a = await leggi("/meteo_comuni?select=regione,slug,nome,prov&slug=like." + s + "*&order=pop.desc&limit=12");
  const esatti = a.filter((x) => x.slug === s || x.slug.startsWith(s + "-" + x.prov.toLowerCase()));
  if (esatti.length) return esatti.concat(a.filter((x) => !esatti.includes(x)));
  // «Aosta» o un nome che nel database ha due lingue («Bolzano/Bozen»): si prova anche in mezzo
  return a.length ? a : leggi("/meteo_comuni?select=regione,slug,nome,prov&slug=like.*" + s + "*&order=pop.desc&limit=12");
}

async function iscrivi(email, c, fonte) {
  const vero = await comune(c);
  if (!vero) return null;
  const r = await fetch(L.REST + "/meteo_mail?on_conflict=email", {
    method: "POST", headers: H({ Prefer: "resolution=merge-duplicates,return=representation" }),
    body: JSON.stringify({ email, regione: vero.regione, slug: vero.slug, nome: vero.nome, stato: "attivo", fermato_il: null, ...(fonte ? { fonte } : {}) })
  });
  if (!r.ok) throw await L.sbError("meteo-mail iscrivi", r);
  return (await r.json())[0] || null;
}
async function perToken(t) {
  if (!/^[0-9a-f-]{36}$/i.test(String(t || ""))) return null;
  return (await leggi("/meteo_mail?select=id,email,token,regione,slug,nome,stato,ultimo_invio&token=eq." + t))[0] || null;
}
const ferma = (id) => cambiaRighe("id=eq." + id, { stato: "fermo", fermato_il: new Date().toISOString() });
async function cambia(id, c) {
  const vero = await comune(c);
  if (!vero) return null;
  await cambiaRighe("id=eq." + id, { regione: vero.regione, slug: vero.slug, nome: vero.nome, stato: "attivo", fermato_il: null });
  return vero;
}

// ---------- le previsioni ----------
const chiave = (x) => x.regione + "/" + x.slug;
const buono = (d, g) => d && d.min != null && d.max != null && d.giorno === g && Array.isArray(d.fasce) && d.fasce.length === 3;

// Le previsioni di oggi per i comuni chiesti: Map "regione/slug" -> dati. Chi non ha il dato di OGGI resta fuori:
// meglio una mail che arriva dieci minuti dopo che una con il meteo di ieri.
async function previsioni(righe, g) {
  const out = new Map(), voluti = [...new Map(righe.map((x) => [chiave(x), x])).values()];
  if (!voluti.length) return { dati: out, allerte: null };
  const giorno = (await leggi("/meteo_giorni?select=giorno,punti,allerte&giorno=eq." + g))[0] || null;
  const perNome = new Map(((giorno && giorno.punti) || []).filter((p) => !p.mont).map((p) => [p.regione + "/" + slugDi(p.nome), p]));
  const altri = [];
  for (const c of voluti) {
    const p = perNome.get(chiave(c)), d = p && { ...p, giorno: g };
    if (buono(d, g)) out.set(chiave(c), d); else altri.push(c);
  }
  await L.inPool(altri, 4, async (c) => {
    try {
      let d = (await leggi("/meteo_comuni?select=dati&regione=eq." + c.regione + "&slug=eq." + c.slug))[0];
      d = d && d.dati;
      if (!buono(d, g)) {   // non ancora calcolato stamattina: si chiede adesso, solo per questo comune
        const r = await fetch(L.SUPABASE_URL + "/functions/v1/meteo-comuni", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ comune: { regione: c.regione, slug: c.slug } }) });
        const j = r.ok ? await r.json() : null;
        d = j && j.comune && j.comune.dati;
      }
      if (buono(d, g)) out.set(chiave(c), d);
    } catch (e) { console.warn("meteo-mail, dati di " + chiave(c) + ":", e && e.message); }
  });
  return { dati: out, allerte: giorno && giorno.allerte };
}

const REGIONI = { "valle-daosta": "Valle d'Aosta", "friuli-venezia-giulia": "Friuli Venezia Giulia", "trentino-alto-adige": "Trentino-Alto Adige", "emilia-romagna": "Emilia-Romagna" };
const nomeRegione = (s) => REGIONI[s] || String(s).replace(/(^|-)([a-z])/g, (_, a, b) => (a ? " " : "") + b.toUpperCase());

// Il bollettino della Protezione Civile esce il pomeriggio e vale anche per il giorno dopo: per oggi va bene
// quello di ieri o uno di oggi. Con qualsiasi altra data (o senza) le allerte non si conoscono, e la mail lo dice:
// un'allerta vecchia, o un silenzio che sembra «nessuna allerta», farebbero danni.
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
function allerteDiOggi(allerte, g) {
  const m = /(\d{1,2})\s+([a-z]+)\s+(\d{4})/i.exec(String((allerte && allerte.bollettino) || ""));
  if (!m || (allerte && allerte.errore)) return false;
  const giorni = (Date.parse(g + "T00:00:00Z") - Date.UTC(Number(m[3]), MESI.indexOf(m[2].toLowerCase()), Number(m[1]))) / 864e5;
  return giorni === 0 || giorni === 1;
}

// Chi ha gia' a che fare con la domenica: gli iscritti, e chi se n'e' andato. A nessuno dei due si chiede di iscriversi.
async function conDomenica(email) {
  const r = await leggi("/subscribers?select=email&status=in.(confirmed,unsubscribed)" + (email ? "&email=eq." + encodeURIComponent(email) : "&limit=5000"));
  return new Set(r.map((x) => x.email));
}

function componi(s, dati, allerte, invito) {
  const note = allerteDiOggi(allerte, dati.giorno);
  const a = ((note && allerte.regioni) || []).find((x) => x.slug === s.regione && x.livello && x.livello !== "verde");
  const base = L.FN + "/meteo-mail?t=" + s.token;
  const stop = base;
  return {
    oggetto: M.oggetto(s.nome, dati), stop,
    html: M.meteoMail({
      nome: s.nome, dati, testata: L.emailHeader(""), head: L.emailHead("Il meteo di oggi, " + s.nome),
      allerta: a ? { livello: a.livello, regione: nomeRegione(a.slug), testo: a.testo } : null, allerteIgnote: !note,
      linkComune: L.conUtm(L.SITE_URL + "/meteo/" + s.regione + "/" + s.slug).replace("utm_source=newsletter", "utm_source=meteo-mail"),
      linkCambia: base + "&a=cambia", linkDomenica: invito ? base + "&a=domenica" : null, linkStop: stop
    })
  };
}

// Prenota, manda, e se non parte libera: due giri insieme non mandano mai due mail allo stesso indirizzo.
async function manda(s, dati, allerte, g, invito) {
  const presa = await cambiaRighe("id=eq." + s.id + "&stato=eq.attivo&or=(ultimo_invio.is.null,ultimo_invio.lt." + g + ")", { ultimo_invio: g });
  if (!presa.length) return false;
  try {
    const m = componi(s, dati, allerte, invito);
    await L.brevoSend(s.email, m.oggetto, m.html, null, MITTENTE, m.stop);
    return true;
  } catch (e) {
    await cambiaRighe("id=eq." + s.id, { ultimo_invio: s.ultimo_invio || null }).catch(() => {});
    throw e;
  }
}

// La prima mail parte subito, se è giorno: chi si iscrive vede cosa riceverà. La sera no, il meteo di oggi non serve più.
async function prima(s, adesso) {
  const ora = oraRoma(adesso).min, g = oggiRoma(adesso);
  if (ora < 6 * 60 + 40 || ora >= 16 * 60 || s.ultimo_invio === g) return false;
  const p = await previsioni([s], g), d = p.dati.get(chiave(s));
  return d ? manda(s, d, p.allerte, g) : false;
}

const DALLE = 6 * 60 + 40, ALLE = 9 * 60 + 30;
async function giro(adesso, tempoMs) {
  const t = oraRoma(adesso), g = oggiRoma(adesso), scade = Date.now() + (tempoMs || 20000);
  if (t.min < DALLE || t.min >= ALLE) return { esito: "fuori_orario" };
  const tutti = await leggi("/meteo_mail?select=id,email,token,regione,slug,nome,ultimo_invio&stato=eq.attivo&order=creato_il&limit=1000");
  const serviti = tutti.filter((s) => s.ultimo_invio === g).length;
  const coda = tutti.filter((s) => s.ultimo_invio !== g).slice(0, Math.max(0, MASSIMO - serviti));
  const out = { esito: "fatto", iscritti: tutti.length, serviti, inviate: 0, fallite: 0, senza_dati: 0, oltre_il_tetto: Math.max(0, tutti.length - MASSIMO) };
  // il lunedì, al primo giro, si dice alla redazione che il limite si avvicina
  if (tutti.length >= AVVISA_DA && t.giorno === "Mon" && t.min < DALLE + 10) {
    await L.brevoSend(REDAZIONE, "Meteo via mail: " + tutti.length + " iscritti, ci avviciniamo al limite",
      "<p>Il meteo del mattino ha <b>" + tutti.length + " iscritti</b>. Il piano gratuito di Brevo manda 300 mail al giorno in tutto, e il meteo si ferma da solo a " + MASSIMO + " per lasciare posto ai codici di accesso.</p><p>Prima di arrivarci serve un piano a pagamento di Brevo.</p>", null, L.confirmSender).catch((e) => console.warn("avviso limite:", e && e.message));
  }
  if (!coda.length) return out;
  const p = await previsioni(coda, g);
  // l'invito alla domenica solo da giovedi' a sabato: tutti i giorni stancherebbe
  let gia = null;
  if (["Thu", "Fri", "Sat"].includes(t.giorno)) { try { gia = await conDomenica(); } catch (e) { console.warn("meteo-mail, invito domenica:", e && e.message); } }
  // bollettino in ritardo: si aspetta fino alle 7:20, poi si manda dicendo che manca
  if (!allerteDiOggi(p.allerte, g) && t.min < 7 * 60 + 20) return { ...out, esito: "aspetto_le_allerte" };
  for (let i = 0; i < coda.length; i += 4) {
    if (Date.now() > scade || (out.fallite >= 4 && !out.inviate)) { out.esito = "da_finire"; break; }
    await Promise.all(coda.slice(i, i + 4).map(async (s) => {
      const d = p.dati.get(chiave(s));
      if (!d) { out.senza_dati++; return; }
      try { if (await manda(s, d, p.allerte, g, !!gia && !gia.has(s.email))) out.inviate++; }
      catch (e) { out.fallite++; console.warn("meteo-mail, invio non riuscito:", e && e.message); }
    }));
  }
  return out;
}

// per la mail della domenica: email -> { nome, tend }
async function perDomenica(emails, g) {
  const out = new Map(), vuole = new Set(emails);
  const righe = (await leggi("/meteo_mail?select=email,regione,slug,nome&stato=eq.attivo&limit=1000")).filter((x) => vuole.has(x.email));
  const p = await previsioni(righe, g || oggiRoma());
  for (const r of righe) { const d = p.dati.get(chiave(r)); if (d && (d.tend || []).length >= 5) out.set(r.email, { nome: r.nome, tend: d.tend }); }
  return out;
}

module.exports = { comune, cercaComuni, iscrivi, perToken, ferma, cambia, previsioni, componi, manda, prima, giro, perDomenica, conDomenica, allerteDiOggi, oggiRoma, oraRoma, slugDi, chiave, REDAZIONE, MITTENTE };
