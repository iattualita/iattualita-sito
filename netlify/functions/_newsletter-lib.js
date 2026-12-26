// netlify/functions/_newsletter-lib.js
// Utilità condivise dalle tre funzioni della newsletter.
// Nessun segreto qui dentro: le chiavi arrivano dalle variabili d'ambiente Netlify.
const crypto = require("crypto");

const SUPABASE_URL   = process.env.SUPABASE_URL || "https://wzkshpgakvasqwrrgkgd.supabase.co";
const SERVICE_ROLE   = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const BREVO_API_KEY  = process.env.BREVO_API_KEY || "";
const SENDER_EMAIL   = process.env.NEWSLETTER_SENDER_EMAIL || "newsletter@iattualita.it";
const SENDER_NAME    = process.env.NEWSLETTER_SENDER_NAME  || "Iattualità";
// Le risposte dei lettori arrivano alla redazione, non alla casella del
// mittente (Andre', 25/12/2026): con "Verificalo per me" chi riceve la mail
// risponde per segnalare una notizia da controllare, e qualcuno deve leggerla.
const REPLY_TO_EMAIL = process.env.NEWSLETTER_REPLY_TO || "redazione@iattualita.it";
// Mittente separato per la sola email di conferma (double opt-in):
// un indirizzo "newsletter@" e' un marcatore promozionale per Gmail e spinge
// il messaggio nella scheda Promozioni, dove l'opt-in rischia di non essere visto.
const CONFIRM_SENDER_EMAIL = process.env.CONFIRM_SENDER_EMAIL || "conferma@iattualita.it";
const CONFIRM_SENDER_NAME  = process.env.CONFIRM_SENDER_NAME  || "Redazione Iattualità";
const SITE_URL       = process.env.SITE_URL || "https://iattualita.it";
const FN = SITE_URL + "/.netlify/functions";

// ================== LINK TRACCIATI (UTM) ==================
// Ogni link di una nostra mail che porta al sito dice alle statistiche
// (Umami) da dove arriva chi clicca. Senza, le visite dalla newsletter
// finiscono tutte tra le "dirette": le mail non passano il referrer, e
// entra.js lo toglie apposta. Due etichette, sempre minuscole (regola in
// claude/utm_link_iattualita.md, 7/12/2026). La coda va prima dell'ancora
// (#...), e non si mette due volte.
const UTM_NEWSLETTER = "utm_source=newsletter&utm_medium=email";
function conUtm(url){
  const s = String(url || "");
  if(!s || /[?&]utm_source=/.test(s)) return s;
  const i = s.indexOf("#");
  const base = i < 0 ? s : s.slice(0, i);
  const ancora = i < 0 ? "" : s.slice(i);
  return base + (base.includes("?") ? "&" : "?") + UTM_NEWSLETTER + ancora;
}

const REST = SUPABASE_URL + "/rest/v1";
// Supporta entrambi i formati di chiave Supabase:
//  - classica "service_role" (JWT, inizia con eyJ): vuole anche l'header Authorization
//  - nuova "sb_secret_...": NON e' un JWT; va inviata solo come apikey,
//    perche' un Bearer non-JWT viene rifiutato dal gateway con 401.
const sbHeaders = (extra) => {
  const h = { apikey: SERVICE_ROLE, "Content-Type": "application/json" };
  if (SERVICE_ROLE.indexOf("eyJ") === 0) h.Authorization = "Bearer " + SERVICE_ROLE;
  return Object.assign(h, extra || {});
};

// --- Supabase (service_role: scavalca la RLS in modo sicuro, lato server) ---
// Errore leggibile: numero + messaggio di Supabase + formato chiave rilevato
// (mai la chiave stessa). Trasforma "db select 403" in una diagnosi.
async function sbError(prefix, r){
  let t=""; try{ t = await r.text(); }catch(e){}
  const kind = !SERVICE_ROLE ? "assente" : (SERVICE_ROLE.indexOf("eyJ")===0 ? "legacy-jwt" : (SERVICE_ROLE.indexOf("sb_secret")===0 ? "sb_secret" : "sconosciuto"));
  return new Error(prefix + " " + r.status + (t ? " — " + t.slice(0,300) : "") + " [chiave: " + kind + "]");
}
async function sbSelectByEmail(email){
  const r = await fetch(REST + "/subscribers?email=eq." + encodeURIComponent(email) + "&select=id,status,token", { headers: sbHeaders() });
  if(!r.ok) throw await sbError("db select", r);
  const a = await r.json();
  return a[0] || null;
}
async function sbSelectByToken(token){
  const r = await fetch(REST + "/subscribers?token=eq." + encodeURIComponent(token) + "&select=id,status,email", { headers: sbHeaders() });
  if(!r.ok) throw await sbError("db select", r);
  const a = await r.json();
  return a[0] || null;
}
async function sbInsert(email, token){
  const r = await fetch(REST + "/subscribers", { method:"POST", headers: sbHeaders({Prefer:"return=minimal"}),
    body: JSON.stringify({ email, status:"pending", token }) });
  if(!r.ok) throw await sbError("db insert", r);
}
async function sbPatch(id, patch){
  const r = await fetch(REST + "/subscribers?id=eq." + id, { method:"PATCH", headers: sbHeaders({Prefer:"return=minimal"}),
    body: JSON.stringify(patch) });
  if(!r.ok) throw await sbError("db patch", r);
}

// --- Limitazione degli abusi ---
// Si appoggia alla funzione rate_hit() creata da
// supabase/migrations/001_rate_limit.sql.
//
// FAIL-OPEN di proposito: se la migrazione non e' ancora stata eseguita, o se
// Supabase non risponde, la richiesta passa. Un form di iscrizione che blocca
// i lettori veri per un problema di infrastruttura fa piu' danni dello spam
// che dovrebbe fermare. L'errore finisce nei log della function.
//
// Ritorna true = consentito, false = oltre il limite.
async function rateHit(key, windowSeconds, maxHits) {
  try {
    const r = await fetch(REST + "/rpc/rate_hit", {
      method: "POST",
      headers: sbHeaders(),
      body: JSON.stringify({ k: key, window_seconds: windowSeconds, max_hits: maxHits })
    });
    if (!r.ok) {
      console.warn("rateHit non disponibile (" + r.status + "): la migrazione 001_rate_limit.sql e' stata eseguita?");
      return true;
    }
    return (await r.json()) !== false;
  } catch (e) {
    console.warn("rateHit errore:", e && e.message);
    return true;
  }
}

// L'IP di chi chiama, come lo espone Netlify. Se manca si usa una chiave
// unica: senza IP il limite per indirizzo email resta comunque attivo.
function clientIp(event) {
  const h = (event && event.headers) || {};
  return (
    h["x-nf-client-connection-ip"] ||
    h["client-ip"] ||
    String(h["x-forwarded-for"] || "").split(",")[0].trim() ||
    "sconosciuto"
  );
}

// --- Brevo (invio email transazionale) ---
function htmlToText(html){
  return String(html||"")
    .replace(/<style[\s\S]*?<\/style>/gi," ")
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,"$2 ($1)")
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi,"\n")
    .replace(/<br\s*\/?>(?=)/gi,"\n")
    .replace(/<[^>]+>/g," ")
    .replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&agrave;/gi,"à").replace(/&egrave;/gi,"è").replace(/&middot;/gi,"·").replace(/&rarr;/gi,"->")
    .replace(/[ \t]+/g," ").replace(/\n{3,}/g,"\n\n").trim();
}
// sender opzionale: { name, email }. Se assente usa il mittente newsletter.
//
// unsubUrl opzionale: se presente, il messaggio parte con gli header
// List-Unsubscribe e List-Unsubscribe-Post. Dal 2024 Gmail e Yahoo li
// pretendono da chi invia in massa, e chi non li manda si vede peggiorare
// il recapito. In pratica fanno comparire "Annulla iscrizione" accanto al
// mittente: il lettore che non vuole piu' le email usa quello invece del
// pulsante "Spam", che invece danneggia la reputazione del dominio.
//
// List-Unsubscribe-Post dichiara che l'annullamento funziona in un clic
// (RFC 8058): il gestore di posta manda una POST a quell'indirizzo, e
// unsubscribe.js la gestisce senza chiedere conferma.
async function brevoSend(toEmail, subject, html, text, sender, unsubUrl){
  const from = sender && sender.email ? sender : { name: SENDER_NAME, email: SENDER_EMAIL };
  const payload = {
    sender:{ name: from.name, email: from.email },
    replyTo:{ email: REPLY_TO_EMAIL, name: from.name },
    to:[{ email: toEmail }],
    subject,
    htmlContent: html,
    textContent: text || htmlToText(html)
  };
  if(unsubUrl){
    payload.headers = {
      "List-Unsubscribe": "<" + unsubUrl + ">",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
    };
  }
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method:"POST",
    headers:{ "api-key": BREVO_API_KEY, "Content-Type":"application/json", accept:"application/json" },
    body: JSON.stringify(payload)
  });
  if(!r.ok) throw new Error("brevo " + r.status + " " + (await r.text()));
  return true;
}

const newToken = () => crypto.randomUUID();

// --- Email di conferma (double opt-in) ---
// Template volutamente spoglio: niente bottone colorato, niente immagini,
// niente tagline di brand, un solo link visibile come testo. Sono tutti
// marcatori che Gmail usa per classificare un messaggio come promozionale.
function confirmEmailHtml(token){
  const link = FN + "/confirm?token=" + token;
  return `<p>Hai chiesto di ricevere la newsletter di Iattualità.</p>
<p>Per completare l'iscrizione apri questo indirizzo:<br>
<a href="${link}">${link}</a></p>
<p>Se non sei stato tu, ignora questa email: senza conferma non riceverai nulla.</p>`;
}

// --- Promemoria di conferma (una volta sola, vedi send-promemoria.js) ---
// Stesso stile spoglio della conferma: e' un messaggio di servizio, non una
// newsletter. Nessun contenuto editoriale, solo il link per confermare.
function promemoriaEmailHtml(token){
  const link = FN + "/confirm?token=" + token;
  return `<p>Ciao,</p>
<p>qualche tempo fa hai chiesto di ricevere la newsletter di Iattualità, ma l'iscrizione non è stata completata.</p>
<p>Se ti interessa ancora, conferma qui. Con la conferma ricevi la newsletter settimanale e puoi leggere gli articoli interi sul sito:<br>
<a href="${link}">${link}</a></p>
<p>Se non ti interessa più, ignora questa email: non ti scriveremo di nuovo.</p>
<p>La redazione di Iattualità</p>`;
}

// ================== MAIL DI BENVENUTO ==================
// Parte una volta sola, la prima volta che un indirizzo diventa iscritto
// confermato: da codice sul sito, da link di conferma, da "Iscrivimi" con un
// clic. benvenuto_at (migrazione 009) lo garantisce: si "prenota" l'invio con
// un aggiornamento che riesce solo se la colonna e' ancora vuota, quindi due
// conferme simultanee non producono due mail.
//
// Non blocca mai chi la chiama: se qualcosa va storto si scrive nei log e
// l'iscrizione resta valida.
// guida (facoltativa): { titolo, file }, per chi si e' iscritto scaricando una guida gratuita.
function benvenutoHtml(entraUrl, unsubUrl, guida){
  const p = (t) => '<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#2A3A57">' + t + '</p>';
  const voce = (titolo, testo) => '<tr><td style="padding:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#2A3A57">'
    + '<b style="color:#16243F">' + titolo + '</b><br>' + testo + '</td></tr>';
  return '<!doctype html><html lang="it">' + emailHead("Benvenuto in IAttualità") + '<body style="margin:0;background:#F4F2EC">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F2EC"><tr><td align="center" style="padding:26px 12px">'
    + '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%">'
    + emailHeader("Benvenuto tra i lettori &middot; non tifiamo per nessuno, verifichiamo")
    + '<tr><td style="padding:0 12px;font-family:Arial,Helvetica,sans-serif">'
    + p('Ciao,')
    + p('grazie per esserti iscritto. Da oggi fai parte dei lettori di IAttualit&agrave;: informazione indipendente, verificata con i dati. Ecco cosa ti arriva.')
    + (guida ? p('<b style="color:#16243F">La tua guida, da tenere:</b> <a href="' + conUtm(SITE_URL + guida.file) + '" style="color:#2C5AA0">' + guida.titolo + ' (PDF)</a>. Le prossime guide gratuite ti arrivano a questo indirizzo.') : '')
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">'
    + voce('Tutti gli articoli interi sul sito', 'Sei gi&agrave; dentro: leggi tutto, senza limiti.')
    + voce('Ogni domenica, la settimana in 5 notizie', 'Verificate con i dati, tre minuti di lettura. I link agli articoli ti fanno entrare sul sito direttamente, senza codice.')
    + voce('Il TG del venerd&igrave; e il meteo del luned&igrave;', 'Due appuntamenti fissi con Lorenzo, in video e per iscritto: <a href="' + conUtm(SITE_URL + '/tg') + '" style="color:#2C5AA0">iattualita.it/tg</a> e <a href="' + conUtm(SITE_URL + '/meteo') + '" style="color:#2C5AA0">iattualita.it/meteo</a>.')
    + '</table>'
    + '<p style="margin:6px 0 22px"><a href="' + entraUrl + '" style="display:inline-block;background:#16243F;color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:13px 22px;border-radius:10px">Vai al sito</a></p>'
    + p('Hai una notizia che vuoi farci verificare? Rispondi a questa email: leggiamo tutto.')
    + p('A presto,<br>la redazione di IAttualit&agrave;')
    + '</td></tr>'
    + '<tr><td style="padding:14px 12px;border-top:1px solid #E3DFD6;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#7A8499;line-height:1.5">'
    + 'Ricevi questa email perch&eacute; ti sei iscritto su iattualita.it. Il pulsante qui sopra ti fa entrare direttamente: meglio non inoltrare questa email.<br>'
    + '<a href="' + unsubUrl + '" style="color:#7A8499">Disiscriviti</a> quando vuoi &middot; IAttualit&agrave; &middot; verificato con i dati'
    + '</td></tr></table></td></tr></table></body></html>';
}

async function inviaBenvenuto(email, guida){
  try{
    // Prenotazione atomica: riesce solo per un iscritto confermato che non
    // l'ha ancora ricevuto. Se la colonna non esiste (009 non eseguita)
    // Supabase risponde 400 e il benvenuto si salta, senza errori.
    const r = await fetch(REST + "/subscribers?email=eq." + encodeURIComponent(email) + "&status=eq.confirmed&benvenuto_at=is.null&select=id,email,token", {
      method: "PATCH",
      headers: sbHeaders({ Prefer: "return=representation" }),
      body: JSON.stringify({ benvenuto_at: new Date().toISOString() })
    });
    if(!r.ok){ console.warn("benvenuto: prenotazione non riuscita (" + r.status + "): migrazione 009 eseguita?"); return false; }
    const s = (await r.json())[0];
    if(!s) return false; // gia' accolto, o non confermato
    const unsub = FN + "/unsubscribe?token=" + s.token;
    await brevoSend(s.email, "Benvenuto in IAttualità", benvenutoHtml(linkEntra(s.id, "/"), unsub, guida), null, null, unsub);
    return true;
  }catch(e){
    console.warn("benvenuto: invio non riuscito:", e && e.message);
    return false;
  }
}

// --- Pagine HTML mostrate dopo il click (conferma / disiscrizione) ---
//
// action opzionale: { url, label }. Se c'e', la pagina mostra un pulsante che
// manda una POST a quell'indirizzo invece del solito "Torna al sito".
//
// Serve perche' i filtri antivirus aziendali e i precaricatori dei client di
// posta aprono da soli i link contenuti nelle email, con una GET. Se fosse la
// GET a fare il lavoro, quei programmi confermerebbero iscrizioni che nessuno
// ha voluto (svuotando di senso il doppio consenso su cui poggia la privacy
// policy) e disiscriverebbero lettori che non hanno cliccato niente. Nessuno
// di quei programmi invia POST, quindi spostare l'azione sulla POST li taglia
// fuori chiedendo al lettore un clic in piu'.
function page(title, body, action){
  const btn = action
    ? `<form method="post" action="${action.url}" style="margin:26px 0 0">
         <button type="submit" style="background:#16243F;color:#fff;border:none;font-family:inherit;font-weight:700;font-size:16px;padding:12px 22px;border-radius:11px;cursor:pointer">${action.label}</button>
       </form>
       <a href="${SITE_URL}" style="display:inline-block;margin-top:16px;color:#2C5AA0;font-size:14px">Torna al sito</a>`
    : `<a href="${SITE_URL}" style="display:inline-block;margin-top:26px;background:#16243F;color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:11px">Torna al sito</a>`;
  return `<!doctype html><html lang="it"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Iattualità</title>
  <meta name="robots" content="noindex">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=Barlow:wght@400;600;700&display=swap"></head>
  <body style="margin:0;background:#F4F2EC;font-family:Barlow,Arial,sans-serif;color:#16243F">
    <div style="max-width:520px;margin:0 auto;padding:60px 20px;text-align:center">
      <div style="font-family:Anton;font-size:26px;color:#16243F;margin-bottom:14px">${title}</div>
      <div style="font-size:16px;line-height:1.6;color:#2A3A57">${body}</div>
      ${btn}
    </div>
  </body></html>`;
}
const html = (statusCode, htmlBody) => ({ statusCode, headers:{ "Content-Type":"text/html; charset=utf-8" }, body: htmlBody });
const json = (statusCode, obj) => ({ statusCode, headers:{ "Content-Type":"application/json" }, body: JSON.stringify(obj) });
const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

// ================== INTESTAZIONE COMUNE DELLE EMAIL ==================
// Logo rotondo e marchio come in testata sul sito: "IA" in azzurro,
// "ttualita'" in blu scuro, in Anton.
//
// La testata e' UN'IMMAGINE (email-testata.png, servita dal sito) e non
// testo: Gmail e quasi tutte le app di posta non caricano i font web, e il
// marchio uscirebbe in un carattere di sistema qualsiasi. Come immagine e'
// identico ovunque. Se le immagini sono bloccate resta il testo alternativo.
// email-logo.png (solo il cerchio) lo usa la pagina riservata.
const TESTATA_URL = process.env.EMAIL_HEADER_URL || (SITE_URL + "/email-testata.png?v=2");
const LOGO_URL = process.env.EMAIL_LOGO_URL || (SITE_URL + "/email-logo.png");
const BLU_IA = "#1B9CD9";
function emailHead(title){
  return '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>' + String(title||"IAttualità").replace(/[<>&"]/g, "") + '</title></head>';
}
function emailHeader(sottotitolo){
  return '<tr><td style="padding:0 12px 20px;font-family:Arial,Helvetica,sans-serif">'
    + '<a href="' + conUtm(SITE_URL + "/") + '" style="text-decoration:none;color:#16243F;font-size:24px;font-weight:bold">'
    + '<img src="' + TESTATA_URL + '" width="325" height="70" alt="IAttualit&agrave; &middot; Notizie verificate con i dati" style="display:block;width:325px;max-width:100%;height:auto;border:0">'
    + '</a>'
    + (sottotitolo ? '<div style="font-size:13px;font-weight:bold;color:#2A3A57;padding-top:14px">' + sottotitolo + '</div>' : '')
    + '</td></tr>';
}

// ================== DIGEST SETTIMANALE ==================
function slugify(x){ return (x||"").toString().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,60)||"articolo"; }
const articlePath = (a) => "/articolo/" + a.id + "/" + slugify(a.title);
const articleUrl = (a) => SITE_URL + articlePath(a);

// ================== ACCESSO DIRETTO DALLA NEWSLETTER ==================
// Chi riceve la newsletter clicca un articolo ed entra gia' riconosciuto,
// senza codice: i link della mail passano da /.netlify/functions/entra, che
// apre la sessione del lettore e lo porta all'articolo (vedi entra.js).
//
// Il link e' personale e firmato con LETTORI_SECRET: contiene l'id
// dell'iscritto e una scadenza, e chi cambia anche una sola cifra lo rende
// inutile. Scade dopo 60 giorni, perche' una mail vecchia ritrovata o
// inoltrata non apra il sito per sempre. Se l'iscritto si disiscrive, il
// link smette di funzionare subito (entra.js controlla lo stato).
const LETTORI_SECRET = process.env.LETTORI_SECRET || "";
const ENTRA_GIORNI = 60;
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const firmaEntra = (id, exp) => b64url(crypto.createHmac("sha256", LETTORI_SECRET).update("entra:v1:" + id + ":" + exp).digest());

// Senza segreto (o senza id) il link resta quello normale all'articolo,
// con la coda che lo fa riconoscere come arrivato dalla newsletter.
function linkEntra(subId, path, oraS){
  if(!LETTORI_SECRET || !subId) return conUtm(SITE_URL + path);
  const exp = (oraS || Math.floor(Date.now() / 1000)) + ENTRA_GIORNI * 86400;
  return FN + "/entra?s=" + encodeURIComponent(subId) + "&e=" + exp + "&f=" + firmaEntra(subId, exp) + "&a=" + encodeURIComponent(path);
}

function verificaEntra(subId, exp, firma, oraS){
  if(!LETTORI_SECRET || !subId || !firma) return false;
  const e = Number(exp);
  if(!Number.isInteger(e) || e <= (oraS || Math.floor(Date.now() / 1000))) return false;
  const attesa = Buffer.from(firmaEntra(String(subId), e));
  const data = Buffer.from(String(firma));
  return attesa.length === data.length && crypto.timingSafeEqual(attesa, data);
}

async function sbSubscriberById(id){
  if(!/^[0-9a-f-]{36}$/i.test(String(id || ""))) return null;
  const r = await fetch(REST + "/subscribers?id=eq." + id + "&select=id,email,status", { headers: sbHeaders() });
  if(!r.ok) throw await sbError("db select", r);
  return (await r.json())[0] || null;
}

// Legge gli iscritti confermati.
//
// last_digest_at arriva dalla migrazione 002. Se quella non e' ancora stata
// eseguita, chiedere quella colonna farebbe fallire l'intero invio: la
// newsletter smetterebbe di partire per una modifica al database non
// ancora applicata. Quindi si riprova senza, e si torna al comportamento
// di prima — invio in un colpo solo, senza ripartenza — avvisando nei log.
//
// Il fallback e' volutamente rumoroso: funziona, ma dice che manca qualcosa.
async function sbConfirmedSubscribers(){
  let r = await fetch(REST + "/subscribers?status=eq.confirmed&select=id,email,token,last_digest_at", { headers: sbHeaders() });
  if(r.ok) return r.json();

  const testo = await r.text().catch(() => "");
  if(r.status === 400 && /last_digest_at/.test(testo)){
    console.warn(
      "ATTENZIONE: manca la colonna subscribers.last_digest_at. Esegui " +
      "supabase/migrations/002_last_digest_at.sql nel SQL Editor di Supabase. " +
      "Finche' manca, un invio interrotto a meta' ripartira' da capo e " +
      "qualcuno potrebbe ricevere la newsletter due volte."
    );
    r = await fetch(REST + "/subscribers?status=eq.confirmed&select=id,email,token", { headers: sbHeaders() });
    if(!r.ok) throw await sbError("db select", r);
    const righe = await r.json();
    righe.tracciabile = false;   // vedi runDigest: niente invio a blocchi
    return righe;
  }
  throw new Error("db select " + r.status + (testo ? " — " + testo.slice(0,300) : ""));
}
// Segna che a questo iscritto il digest corrente e' partito. Va scritto
// subito dopo l'invio, non in fondo al giro: e' cio' che rende l'invio
// ripartibile se la funzione viene interrotta a meta'.
async function sbMarkDigestSent(id){
  await sbPatch(id, { last_digest_at: new Date().toISOString() });
}

async function sbLastSend(){
  const r = await fetch(REST + "/newsletter_log?select=sent_at&order=sent_at.desc&limit=1", { headers: sbHeaders() });
  if(!r.ok) throw await sbError("db select", r);
  const a = await r.json();
  return a[0] ? a[0].sent_at : null;
}
// Nel digest va l'anteprima (migrazione 005), non summary: summary e' il
// testo integrale, e una mail inoltrata lo regalerebbe a chiunque. Se la
// colonna non esiste ancora (400) si riprova con summary, accorciato.
async function sbNewsSince(iso){
  const q = (cols) => fetch(REST + "/news?select=" + cols + "&created_at=gt." + encodeURIComponent(iso) + "&order=created_at.desc&limit=20", { headers: sbHeaders() });
  let r = await q("id,title,subtitle,anteprima,category,image,date,created_at");
  if(r.status === 400) r = await q("id,title,subtitle,summary,category,image,date,created_at");
  if(!r.ok) throw await sbError("db select", r);
  return (await r.json()).map(a => {
    if(a.anteprima === undefined){ const t = String(a.summary || ""); a.anteprima = t.length > 300 ? t.slice(0, 300).replace(/\s+\S*$/, "") + "…" : t; }
    delete a.summary;
    return a;
  });
}
async function sbLogSend(articleIds, recipients){
  const r = await fetch(REST + "/newsletter_log", { method:"POST", headers: sbHeaders({Prefer:"return=minimal"}),
    body: JSON.stringify({ article_ids: articleIds, recipients }) });
  if(!r.ok) throw await sbError("db insert", r);
}

// Chi sta chiamando, se e' la redazione (token Supabase valido); altrimenti
// null. Serve anche a sapere a quale indirizzo mandare un invio di prova.
async function redazioneUser(bearer){
  if(!bearer) return null;
  try{
    const r = await fetch(SUPABASE_URL + "/auth/v1/user", { headers:{ apikey: SERVICE_ROLE, Authorization: "Bearer " + bearer } });
    if(!r.ok) return null;
    const u = await r.json();
    return (u && u.id) ? u : null;
  }catch(e){ return null; }
}
// Ruolo "giornalista" (app_metadata, scritto solo dalla dashboard Supabase).
function isGiornalista(u){
  return !!(u && u.app_metadata && u.app_metadata.ruolo === "giornalista");
}
// Verifica che chi preme il bottone sia la redazione (token Supabase valido)
async function verifyRedazione(bearer){
  return !!(await redazioneUser(bearer));
}

// link(a): l'indirizzo di ogni articolo. Nel digest vero e' il link
// personale di accesso diretto; senza, quello normale.
function digestHtml(articles, unsubUrl, link){
  const url = link || articleUrl;
  const rows = articles.map(a => {
    const img = a.image ? '<img src="'+a.image+'" alt="" width="536" style="width:100%;max-width:536px;border-radius:10px;display:block;margin:0 0 10px">' : "";
    const sub = String(a.subtitle || a.anteprima || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    return '<td style="padding:0 0 26px">'
      + img
      + '<div style="font-size:11px;font-weight:bold;letter-spacing:.6px;color:#E8A33D;text-transform:uppercase;padding:0 0 6px">' + (a.category||"") + '</div>'
      + '<a href="'+url(a)+'" style="font-size:20px;line-height:1.25;font-weight:bold;color:#16243F;text-decoration:none;display:block">'+ (a.title||"") +'</a>'
      + (sub ? '<div style="font-size:14px;line-height:1.5;color:#2A3A57;padding-top:6px">'+ sub +'</div>' : "")
      + '<a href="'+url(a)+'" style="display:inline-block;margin-top:10px;font-size:13px;font-weight:bold;color:#2C5AA0;text-decoration:none">Leggi l\'articolo &rarr;</a>'
      + '</td>';
  }).map(td => '<tr>'+td+'</tr>').join("");
  return '<!doctype html><html lang="it">' + emailHead("Gli articoli della settimana") + '<body style="margin:0;background:#F4F2EC">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F2EC"><tr><td align="center" style="padding:26px 12px">'
    + '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%">'
    + emailHeader("Gli articoli della settimana &middot; non tifiamo per nessuno, verifichiamo")
    + '<tr><td style="padding:0 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-family:Arial,Helvetica,sans-serif">' + rows + '</table></td></tr>'
    + '<tr><td style="padding:14px 12px;border-top:1px solid #E3DFD6;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#7A8499;line-height:1.5">'
    + 'Ricevi questa email perch&eacute; ti sei iscritto su iattualita.it. '
    + 'I link agli articoli ti fanno entrare direttamente sul sito, senza codice: per questo &egrave; meglio non inoltrare questa email.<br>'
    + '<a href="'+unsubUrl+'" style="color:#7A8499">Disiscriviti</a> quando vuoi &middot; IAttualit&agrave; &middot; verificato con i dati'
    + '</td></tr></table></td></tr></table></body></html>';
}

// Quanti iscritti serve al massimo in una sola chiamata. Una funzione
// serverless sincrona ha una manciata di secondi: 25 invii a 4 alla volta
// stanno larghi, e chi resta viene servito dalla chiamata successiva.
const BATCH = 25;
const CONCURRENCY = 4;

// Esegue task a piccoli gruppi invece che tutti insieme: l'API di Brevo ha
// un tetto di richieste al secondo, e saturarlo farebbe fallire gli invii.
async function inPool(items, size, fn){
  for(let i = 0; i < items.length; i += size){
    await Promise.all(items.slice(i, i + size).map(fn));
  }
}

// ================== LA DOMENICA IN 5 NOTIZIE (23/12/2026) ==================
// La prepara il sabato sera la funzione Supabase «domenica» (tabella domenica, migrazione 019); la redazione
// puo' cambiarla da /domenica.html. Se non c'e', o se qualcosa non va, parte la newsletter di prima.
const M = require("./_mail-meteo-lib");
async function domenicaDaMandare(){
  try{
    const da = new Date(Date.now() - 3*864e5).toISOString();
    const r = await fetch(REST + "/domenica?prova=eq.false&inviata_il=is.null&creata_il=gt." + encodeURIComponent(da) + "&select=id,settimana,notizie,numero&order=creata_il.desc&limit=1", { headers: sbHeaders() });
    if(!r.ok) throw await sbError("db select", r);
    const d = (await r.json())[0];
    return d ? await domenicaCompleta(d) : null;
  }catch(e){ console.warn("domenica: uso la newsletter classica:", e && e.message); return null; }
}
// Aggiunge a ogni notizia categoria e copertina dell'articolo. Un articolo tolto dal sito esce anche da qui.
async function domenicaCompleta(d){
  const ids = (d.notizie || []).map(n => n.id).filter(x => /^[0-9a-f-]{36}$/i.test(String(x)));
  if(ids.length < 3) return null;
  const r = await fetch(REST + "/news?select=id,title,category,image&id=in.(" + ids.join(",") + ")", { headers: sbHeaders() });
  if(!r.ok) throw await sbError("db select", r);
  const art = new Map((await r.json()).map(a => [a.id, a]));
  const notizie = d.notizie.filter(n => art.has(n.id) && n.titolo && n.riga).map(n => ({ ...art.get(n.id), titolo: n.titolo, riga: n.riga }));
  return notizie.length >= 3 ? { id: d.id, settimana: d.settimana, notizie, numero: d.numero && d.numero.cifra ? d.numero : null } : null;
}
function domenicaComponi(d, subId, unsub, meteo){
  const n = d.notizie.length, fine = new Date(d.settimana + "T12:00:00Z"), inizio = new Date(fine.getTime() - 6*864e5);
  const mese = (x) => x.toLocaleDateString("it-IT", { month: "long", timeZone: "UTC" });
  const periodo = inizio.getUTCDate() + (mese(inizio) === mese(fine) ? "" : " " + mese(inizio)) + "-" + fine.getUTCDate() + " " + mese(fine);
  return { oggetto: "La settimana in " + n + " notizie: " + d.notizie[0].titolo, html: M.domenicaMail({
    testata: emailHeader(""), head: emailHead("La settimana in " + n + " notizie"), periodo, numero: d.numero, meteo,
    notizie: d.notizie.map(a => ({ titolo: a.titolo, riga: a.riga, categoria: a.category || "", image: a.image, url: linkEntra(subId, articlePath(a)) })),
    linkTutti: conUtm(SITE_URL + "/"), linkMeteo: conUtm(SITE_URL + "/meteo") + "#ricevi", linkStop: unsub }) };
}

// Cuore dell'invio.
//
//  dry=true  -> conta soltanto, non spedisce niente.
//  dry=false -> spedisce al massimo BATCH iscritti e dice quanti ne restano.
//
// L'invio e' RIPARTIBILE. Il registro newsletter_log viene scritto solo
// quando l'ultimo iscritto e' stato servito, quindi finche' il giro non e'
// completo la data di partenza non si sposta; nel frattempo ogni iscritto
// servito viene marcato con last_digest_at, e chi e' gia' marcato viene
// saltato. Cosi' un'interruzione a meta' (timeout, errore, chiusura del
// browser) non produce mai un doppio invio: basta richiamare la funzione e
// riprende da dove si era fermata.
async function runDigest(opts){
  const dry = !!(opts && opts.dry);
  const limit = (opts && opts.limit) || BATCH;

  const last = await sbLastSend();
  const since = last || new Date(Date.now() - 7*24*3600*1000).toISOString();
  const dom = await domenicaDaMandare();
  const articles = dom ? dom.notizie : await sbNewsSince(since);
  const subs = await sbConfirmedSubscribers();

  // Chi non ha ancora ricevuto QUESTO digest. Il confronto passa da getTime()
  // e non dalle stringhe: Supabase puo' restituire "+00:00" o "Z" a seconda
  // della colonna, e due formati diversi si ordinerebbero a caso.
  const sinceMs = new Date(since).getTime();
  const pending = subs.filter(s => {
    if(!s.last_digest_at) return true;
    const t = new Date(s.last_digest_at).getTime();
    return isNaN(t) || t <= sinceMs;
  });

  if(dry) return { dry:true, since, articles: articles.length, recipients: subs.length, remaining: pending.length };
  if(articles.length === 0) return { sent:false, done:true, reason:"nessun articolo nuovo", since, recipients: subs.length };
  if(subs.length === 0)     return { sent:false, done:true, reason:"nessun iscritto confermato", since, articles: articles.length };

  // Tutti gia' serviti ma il registro non e' stato scritto: e' l'ultimo
  // frammento di un invio interrotto proprio sul finale. Si chiude e basta.
  const chiudi = async () => {
    await sbLogSend(articles.map(a=>a.id), subs.length);
    if(dom){
      const r = await fetch(REST + "/domenica?id=eq." + dom.id, { method:"PATCH", headers: sbHeaders({Prefer:"return=minimal"}), body: JSON.stringify({ inviata_il: new Date().toISOString() }) });
      if(!r.ok) console.warn("domenica: non segnata come inviata (" + r.status + ")");
    }
  };
  if(pending.length === 0){
    await chiudi();
    return { sent:true, done:true, since, articles: articles.length, recipients: subs.length, delivered:0, failed:0, remaining:0 };
  }

  // Senza la colonna last_digest_at non possiamo segnare chi e' gia' stato
  // servito. L'invio a blocchi diventerebbe pericoloso: nessuno risulta
  // marcato, quindi ogni chiamata successiva ripartirebbe dagli stessi
  // indirizzi e continuerebbe a riscrivere alle stesse persone. In quel
  // caso si torna al comportamento precedente: tutti in un colpo solo.
  const tracciabile = subs.tracciabile !== false;
  const batch = tracciabile ? pending.slice(0, limit) : pending;
  let ok = 0, failed = 0;
  let meteo = new Map();
  if(dom){ try{ meteo = await require("./_meteo-mail-lib").perDomenica(batch.map(s => s.email)); }catch(e){ console.warn("domenica, meteo:", e && e.message); } }

  await inPool(batch, CONCURRENCY, async (s) => {
    const unsub = FN + "/unsubscribe?token=" + s.token;
    try{
      // Una mail per iscritto: ogni link agli articoli e' personale.
      const m = dom ? domenicaComponi(dom, s.id, unsub, meteo.get(s.email))
        : { oggetto: "Iattualità — gli articoli della settimana", html: digestHtml(articles, unsub, (a) => linkEntra(s.id, articlePath(a))) };
      await brevoSend(s.email, m.oggetto, m.html, null, null, unsub);
      if(tracciabile) await sbMarkDigestSent(s.id);
      ok++;
    }catch(e){
      // Non marchiamo: chi fallisce resta in coda e ci riprova al giro dopo.
      failed++;
      console.warn("digest, invio fallito per un iscritto:", e && e.message);
    }
  });

  // Senza tracciamento non si puo' ripartire: il giro e' comunque finito,
  // perche' abbiamo appena scritto a tutti.
  const remaining = tracciabile ? pending.length - ok : 0;
  const done = !tracciabile || remaining === 0;
  if(done) await chiudi();

  return { sent:true, done, since, articles: articles.length, recipients: subs.length, delivered: ok, failed, remaining };
}

module.exports = {
  sbSelectByEmail, sbSelectByToken, sbInsert, sbPatch,
  brevoSend, newToken, confirmEmailHtml, promemoriaEmailHtml, page, html, json, validEmail,
  rateHit, clientIp,
  runDigest, verifyRedazione, redazioneUser, isGiornalista,
  linkEntra, verificaEntra, sbSubscriberById, articlePath, digestHtml, conUtm,
  inviaBenvenuto, benvenutoHtml, domenicaCompleta, domenicaComponi,
  // usati anche dagli invii speciali (_speciali-lib.js)
  sbHeaders, sbError, inPool, htmlToText, BATCH, CONCURRENCY,
  SUPABASE_URL, REST, FN, emailHead, emailHeader, LOGO_URL, TESTATA_URL, BLU_IA,
  confirmSender: { name: CONFIRM_SENDER_NAME, email: CONFIRM_SENDER_EMAIL },
  SITE_URL, config: { SERVICE_ROLE, BREVO_API_KEY }
};
