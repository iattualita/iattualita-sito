// domenica (23/12/2026, Nicola): «La settimana in 5 notizie».
// Il sabato sera sceglie e scrive le cinque notizie e il numero della settimana, salva in public.domenica e manda
// alla redazione la mail con il link per cambiarle (iattualita.it/domenica.html). La domenica alle 8 la spedisce il
// sito (netlify/functions/digest-cron.mjs): se nessuno tocca niente parte così.
//   POST {azione:"prepara", prova?}  x-meteo-cron. prova: la settimana in corso, mail con [Prova], non parte mai.
//   POST {azione:"leggi"|"salva"|"scrivi", sessione?|chiave?, id?, …}  dalla pagina. Sessione: la stessa di redazione.html.
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ORIGINI = ["https://iattualita.it", "https://www.iattualita.it"];
const MODELLO = "claude-sonnet-5-6";
const CASELLA = Deno.env.get("SITO_DESTINATARIO") ?? "";
const ora = () => new Date().toISOString();
const nuovo = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, "-").replace(/\//g, "_");
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const esc = (t: unknown) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const riga = (x: unknown) => String(x ?? "").replace(/\s+/g, " ").trim();
class No extends Error { stato: number; constructor(m: string, stato = 400) { super(m); this.stato = stato; } }

function roma(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { giorno: p.weekday, ora: Number(p.hour), minuto: Number(p.minute), data: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(d) };
}
function prossimaDomenica() {
  const d = new Date(roma().data + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}

// ---------- articoli ----------
const testo = (h: unknown) => String(h ?? "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|h\d|li|div|blockquote)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&agrave;/g, "à").replace(/&egrave;/g, "è").replace(/&eacute;/g, "é").replace(/&igrave;/g, "ì").replace(/&ograve;/g, "ò").replace(/&ugrave;/g, "ù").replace(/&Egrave;/g, "È").replace(/&laquo;/g, "«").replace(/&raquo;/g, "»").replace(/&euro;/g, "€").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
// dalla newsletter prima, non oltre 8 giorni; TG e meteo hanno la loro mail e il loro appuntamento
async function articoli(prima?: string) {
  const da = new Date(Math.max(Date.now() - 8 * 864e5, prima ? Date.parse(prima) : 0)).toISOString();
  const { data, error } = await db.from("news").select("id,title,subtitle,category,serie,image,created_at").gt("created_at", da).order("created_at", { ascending: false }).limit(120);
  if (error) throw new Error("articoli: " + error.message);
  return (data ?? []).filter((a: any) => !["TG", "Meteo"].includes(a.serie ?? ""));
}
async function interi(ids: string[]) {
  const { data, error } = await db.from("news").select("id,title,subtitle,category,image,body,summary").in("id", ids);
  if (error) throw new Error("articoli: " + error.message);
  return new Map((data ?? []).map((a: any) => [a.id, { ...a, testo: testo(a.body || a.summary) }]));
}

// ---------- Claude ----------
async function claude(system: string, user: string, strumento: any, riferimento: string | null) {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) throw new Error("manca ANTHROPIC_API_KEY");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    // questo modello non accetta tool_choice forzato: lo strumento è l'unico e le istruzioni chiedono di usarlo
    body: JSON.stringify({ model: MODELLO, max_tokens: 12000, output_config: { effort: "low" }, system, tools: [strumento], messages: [{ role: "user", content: user }] }),
    signal: AbortSignal.timeout(110_000),
  });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Claude ${r.status}: ${JSON.stringify(d?.error ?? d).slice(0, 300)}`);
  const u = d.usage ?? {}, cent = Math.ceil(((u.input_tokens ?? 0) * 2 + (u.output_tokens ?? 0) * 10) / 1e4);
  // ruolo «proposte»: il costo è già scritto qui, la manutenzione dell'agente del sito non lo va a cercare
  await db.from("sito_sessioni").insert({ sessione_id: d.id ?? `domenica-${Date.now()}`, ruolo: "proposte", riferimento, cent, aggiornato_il: ora() });
  const x = d.content?.find((c: any) => c.type === "tool_use")?.input;
  if (!x) throw new Error(`risposta senza dati (${d.stop_reason ?? "?"})`);
  return x;
}
const SCEGLI = {
  name: "scegli", description: "Consegna le cinque notizie scelte, in ordine di importanza.",
  input_schema: { type: "object", properties: { ids: { type: "array", items: { type: "string" }, description: "5 id, dal più importante" } }, required: ["ids"] },
};
const SCRIVI = {
  name: "scrivi", description: "Consegna i testi della newsletter.",
  input_schema: { type: "object", properties: {
    notizie: { type: "array", items: { type: "object", properties: { id: { type: "string" }, titolo: { type: "string" }, riga: { type: "string" } }, required: ["id", "titolo", "riga"] } },
    numero: { type: "object", properties: { id: { type: "string", description: "articolo da cui viene" }, cifra: { type: "string", description: "la cifra com'è scritta nell'articolo, corta (es. 4.587, 1,91 miliardi)" }, testo: { type: "string" }, fonte: { type: "string", description: "l'ente o il documento da cui viene la cifra, com'è scritto nell'articolo" } }, required: ["id", "cifra", "testo", "fonte"] },
  }, required: ["notizie"] },
};
const SISTEMA_SCEGLI = `Sei il caporedattore di IAttualità, testata italiana indipendente che verifica le notizie con i dati. Scegli le CINQUE notizie della settimana per la newsletter della domenica, tra gli articoli già pubblicati che ti vengono elencati.
Criteri: prima le notizie che contano di più per chi vive in Italia e quelle di cui si è parlato di più; almeno tre categorie diverse; non due articoli sullo stesso fatto (se ce ne sono, il più recente); al massimo due notizie di morti, violenza o processi; l'ultima, se c'è, più leggera o curiosa. Nessuna preferenza politica: se scegli una notizia su un partito o un governo, è perché è importante, non perché fa comodo a qualcuno.
Rispondi usando lo strumento «scegli», con gli id copiati esatti.`;
const SISTEMA_SCRIVI = `Scrivi i testi della newsletter della domenica di IAttualità, «La settimana in 5 notizie», partendo SOLO dagli articoli che ricevi. Chi legge è sul telefono e ha tre minuti.
Per ogni notizia:
- titolo: massimo 60 caratteri, dice il fatto. Niente due punti con seconda frase, niente domande, niente punto finale.
- riga: due frasi brevi, 110-190 caratteri in tutto. Non ripete il titolo: aggiunge il dato che conta e che cosa vuol dire (tanto o poco? cosa cambia? cosa non si sa ancora?).
Il numero della settimana: la cifra più sorprendente o utile tra i cinque articoli, con l'ente che la fornisce. testo: una o due frasi, massimo 170 caratteri, che completano la cifra (iniziano in minuscolo, la cifra è scritta sopra in grande) e danno un confronto. Mai un numero di morti o feriti. Se nessuna cifra ha una fonte chiara nell'articolo, non mettere il numero.
Regole che valgono sempre: ogni cifra, nome e fatto deve essere scritto nell'articolo, niente a memoria e niente calcoli tuoi. Condizionale e presunzione d'innocenza per i procedimenti aperti; mai i nomi di privati cittadini nella cronaca nera. Italiano semplice, frasi corte, niente emoji, niente trattini lunghi, niente domande al lettore, niente giudizi politici, niente parole come «shock» o «clamoroso».
Rispondi usando lo strumento «scrivi», con gli id copiati esatti.`;

// ogni cifra del testo deve esserci nell'articolo
const cifre = (t: string) => (t.match(/\d+(?:[.,]\d+)*/g) ?? []).map((x) => x.replace(/\.(?=\d{3}\b)/g, ""));
function inventate(t: string, a: any) {
  const si = new Set(cifre([a.title, a.subtitle, a.testo].join(" ")));
  return cifre(t).filter((x) => !si.has(x));
}
const accorcia = (t: string, n: number) => (t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, "") + "…");
const diRiserva = (a: any) => ({ id: a.id, titolo: accorcia(riga(a.title), 110), riga: accorcia(riga(a.subtitle) || a.testo, 200) });

async function scriviTesti(ids: string[], conNumero: boolean, rif: string | null) {
  const art = await interi(ids);
  const messaggio = ids.map((id) => { const a: any = art.get(id); return `### id ${id}\nCategoria: ${a.category}\nTitolo: ${a.title}\nSommario: ${a.subtitle ?? ""}\n${a.testo.slice(0, 9000)}`; }).join("\n\n");
  let note = "", ottimi = new Map<string, any>(), numero: any = null;
  for (let giro = 0; giro < 2; giro++) {
    let x: any;
    try { x = await claude(SISTEMA_SCRIVI, messaggio + (conNumero ? "" : "\n\nQuesta volta niente numero della settimana.") + note, SCRIVI, rif); }
    catch (e) { console.error("scrivi:", e); if (giro) break; continue; }
    const male: string[] = [];
    for (const n of x.notizie ?? []) {
      const a: any = art.get(n.id); if (!a || ottimi.has(n.id)) continue;
      const v = { id: n.id, titolo: riga(n.titolo).replace(/\.$/, ""), riga: riga(n.riga) }, no = inventate(v.titolo + " " + v.riga, a);
      if (no.length) male.push(`«${v.titolo}»: ${no.join(", ")} non c'è nell'articolo`);
      else if (!v.titolo || v.titolo.length > 90 || v.riga.length < 40 || v.riga.length > 260) male.push(`«${v.titolo}»: lunghezze non rispettate`);
      else ottimi.set(n.id, v);
    }
    const m = x.numero, am: any = m && art.get(m.id);
    if (conNumero && !numero && am) {
      const no = inventate(m.cifra + " " + m.testo, am), fonte = riga(m.fonte);
      const nota = [am.subtitle, am.testo].join(" ").toLowerCase().includes(fonte.toLowerCase().split(/[,(]/)[0].trim());
      if (no.length || !nota || !cifre(m.cifra).length || riga(m.cifra).length > 24 || riga(m.testo).length > 240) male.push(`numero della settimana: ${no.length ? no.join(", ") + " non c'è nell'articolo" : !nota ? `la fonte «${fonte}» non è scritta così nell'articolo` : "cifra o testo troppo lunghi"}`);
      else numero = { id: m.id, cifra: riga(m.cifra), testo: riga(m.testo), fonte };
    }
    if (ottimi.size === ids.length && (!conNumero || numero || !male.length)) break;
    note = "\n\nLa versione di prima aveva questi errori, correggili:\n" + male.join("\n");
  }
  return { notizie: ids.map((id) => ottimi.get(id) ?? diRiserva(art.get(id))), numero };
}

// ---------- la mail del sabato ----------
async function mail(oggetto: string, html: string) {
  const key = Deno.env.get("BREVO-API_KEY") ?? Deno.env.get("BREVO_API_KEY") ?? "";
  if (!key || !CASELLA.includes("@")) throw new Error("posta della redazione non configurata");
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ sender: { name: "IAttualità — redazione", email: "conferma@iattualita.it" }, to: [{ email: CASELLA }], subject: oggetto, htmlContent: html }),
  });
  if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
}
const cornice = (c: string) => `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#F4F2EC"><div style="max-width:560px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#16243F">${c}</div></body></html>`;

async function prepara(prova: boolean) {
  const settimana = prossimaDomenica();
  if (!prova) {
    const { data } = await db.from("domenica").select("id").eq("settimana", settimana).eq("prova", false).maybeSingle();
    if (data) return { ok: true, gia_pronta: true };
  }
  const { data: prima } = await db.from("domenica").select("creata_il").eq("prova", false).lt("settimana", settimana).order("settimana", { ascending: false }).limit(1).maybeSingle();
  const lista = await articoli(prima?.creata_il);
  if (lista.length < 5) throw new Error(`solo ${lista.length} articoli questa settimana`);
  const validi = new Set(lista.map((a: any) => a.id));
  const elenco = lista.map((a: any) => `${a.id} | ${a.created_at.slice(0, 10)} | ${a.category} | ${a.title} — ${accorcia(riga(a.subtitle), 160)}`).join("\n");
  let ids: string[] = [];
  try { ids = [...new Set<string>(((await claude(SISTEMA_SCEGLI, elenco, SCEGLI, null)).ids ?? []).map(String))].filter((x) => validi.has(x)).slice(0, 5); }
  catch (e) { console.error("scelta:", e); }
  // se la scelta non arriva, i più recenti di categorie diverse
  for (const passo of [true, false]) for (const a of lista as any[]) {
    if (ids.length >= 5) break;
    if (!ids.includes(a.id) && (!passo || !ids.some((x) => (lista as any[]).find((y) => y.id === x)?.category === a.category))) ids.push(a.id);
  }
  const { notizie, numero } = await scriviTesti(ids, true, null);
  const k = nuovo();
  if (prova) await db.from("domenica").delete().eq("settimana", settimana).eq("prova", true);
  const { data: d, error } = await db.from("domenica").insert({ settimana, prova, notizie, numero, chiave_hash: await sha(k) }).select("id").single();
  if (error) { if (error.code === "23505") return { ok: true, gia_pronta: true }; throw new Error("salvataggio: " + error.message); }
  await mail((prova ? "[Prova] " : "") + "Le 5 notizie di domani: guardale prima delle 8", cornice(
    `<h1 style="font-size:23px;line-height:1.25;margin:0 0 8px">La newsletter di domani è pronta</h1><p style="margin:0 0 18px">Parte da sola domenica alle 8. Se va bene così non devi fare niente.</p>`
    + `<p style="margin:0 0 22px"><a href="https://iattualita.it/domenica.html#d=${d.id}&k=${k}" style="display:block;background:#2C5AA0;color:#fff;text-decoration:none;text-align:center;font-weight:bold;font-size:17px;padding:15px;border-radius:12px">Guarda e cambia</a></p>`
    + notizie.map((n: any, i: number) => `<p style="margin:0 0 14px"><b>${i + 1}. ${esc(n.titolo)}</b><br>${esc(n.riga)}</p>`).join("")
    + (numero ? `<p style="margin:18px 0 0;padding:14px 16px;background:#16243F;color:#fff;border-radius:12px"><b style="font-size:26px">${esc(numero.cifra)}</b><br>${esc(numero.testo)}<br><span style="font-size:13px;color:#B9C4D8">Fonte: ${esc(numero.fonte)}</span></p>` : `<p style="margin:18px 0 0">Questa settimana manca il numero: puoi aggiungerlo tu.</p>`)));
  return { ok: true, id: d.id, notizie, numero, articoli: lista.length };
}

// ---------- la pagina ----------
async function chi(b: any): Promise<{ nome: string; solo?: string }> {
  const s = String(b.sessione ?? ""), k = String(b.chiave ?? "");
  if (s.length >= 20) {
    const { data } = await db.from("redazione_accessi").select("nome").eq("tipo", "sessione").eq("hash", await sha(s)).gt("scade_il", ora()).maybeSingle();
    if (data) return { nome: data.nome ?? "redazione" };
  }
  if (k.length >= 20) {
    const { data } = await db.from("domenica").select("id").eq("chiave_hash", await sha(k)).gt("creata_il", new Date(Date.now() - 8 * 864e5).toISOString()).maybeSingle();
    if (data) return { nome: "qualcuno dalla mail", solo: data.id };
  }
  throw new No("Devi entrare di nuovo.", 401);
}
async function esegui(b: any): Promise<any> {
  const io = await chi(b);
  let q = db.from("domenica").select("id,settimana,prova,notizie,numero,creata_il,modificata_il,modificata_da,inviata_il");
  const id = io.solo ?? (/^[0-9a-f-]{36}$/.test(String(b.id ?? "")) ? b.id : null);
  q = id ? q.eq("id", id) : q.eq("prova", false).order("settimana", { ascending: false }).limit(1);
  const { data: d } = await q.maybeSingle();
  if (!d) { if (b.azione === "leggi") return { ok: true, domenica: null }; throw new No("La newsletter non è ancora pronta.", 404); }
  if (b.azione === "leggi") {
    const { data: prima } = await db.from("domenica").select("creata_il").eq("prova", false).lt("settimana", d.settimana).order("settimana", { ascending: false }).limit(1).maybeSingle();
    const lista = await articoli(prima?.creata_il);
    const manca = d.notizie.map((n: any) => n.id).filter((x: string) => !lista.some((a: any) => a.id === x));
    if (manca.length) { const { data: altri } = await db.from("news").select("id,title,subtitle,category,serie,image,created_at").in("id", manca); lista.push(...(altri ?? [])); }
    return { ok: true, nome: io.nome, domenica: d, articoli: lista.map((a: any) => ({ id: a.id, titolo: a.title, categoria: a.category, image: a.image })) };
  }
  if (d.inviata_il) throw new No("Questa newsletter è già partita: non si può più cambiare.", 409);
  if (b.azione === "scrivi") {
    // tetto: una notizia cambiata costa circa un centesimo, ma nessuno deve poterlo fare all'infinito
    const { count } = await db.from("sito_sessioni").select("sessione_id", { count: "exact", head: true }).eq("riferimento", d.id);
    const a: any = (await interi([String(b.articolo)])).get(String(b.articolo));
    if (!a) throw new No("Articolo non trovato.", 404);
    return { ok: true, notizia: (count ?? 0) >= 40 ? diRiserva(a) : (await scriviTesti([a.id], false, d.id)).notizie[0] };
  }
  if (b.azione === "salva") {
    const notizie = (Array.isArray(b.notizie) ? b.notizie : []).slice(0, 5).map((n: any) => ({ id: String(n.id), titolo: riga(n.titolo), riga: riga(n.riga) }));
    if (notizie.length < 3) throw new No("Servono almeno tre notizie.");
    if (new Set(notizie.map((n: any) => n.id)).size !== notizie.length) throw new No("C'è due volte la stessa notizia.");
    if (notizie.some((n: any) => !n.titolo || !n.riga || n.titolo.length > 140 || n.riga.length > 500)) throw new No("Un titolo o un testo manca, o è troppo lungo.");
    const { data: ci } = await db.from("news").select("id").in("id", notizie.map((n: any) => n.id));
    if ((ci ?? []).length !== notizie.length) throw new No("Una delle notizie non è più sul sito: cambiala.");
    const x = b.numero ?? {}, numero = { cifra: riga(x.cifra), testo: riga(x.testo), fonte: riga(x.fonte) };
    if (numero.cifra && (!numero.testo || !numero.fonte)) throw new No("Al numero manca la spiegazione o la fonte.");
    if (numero.cifra.length > 24 || numero.testo.length > 400 || numero.fonte.length > 160) throw new No("Il numero della settimana è troppo lungo.");
    let u = db.from("domenica").update({ notizie, numero: numero.cifra ? numero : null, modificata_il: ora(), modificata_da: io.nome }).eq("id", d.id).is("inviata_il", null);
    u = b.visto ? u.eq("modificata_il", b.visto) : u.is("modificata_il", null);
    const { data, error } = await u.select("modificata_il");
    if (error) throw new No("Salvataggio non riuscito.", 500);
    if (!data?.length) throw new No(`Intanto l'ha cambiata ${d.modificata_da ?? "qualcun altro"}: ricarica la pagina.`, 409);
    return { ok: true, modificata_il: data[0].modificata_il };
  }
  throw new No("Azione sconosciuta.");
}

Deno.serve(async (req) => {
  const o = req.headers.get("origin") ?? "";
  const h: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin" };
  if (ORIGINI.includes(o)) { h["Access-Control-Allow-Origin"] = o; h["Access-Control-Allow-Headers"] = "content-type"; h["Access-Control-Allow-Methods"] = "POST"; }
  const rispondi = (x: unknown, stato = 200) => new Response(JSON.stringify(x), { status: stato, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return rispondi({ errore: "usa POST" }, 405);
  const b: any = await req.json().catch(() => ({}));
  try {
    if (b.azione === "prepara") {
      const k = req.headers.get("x-meteo-cron") ?? "";
      if (k.length < 20 || !(await db.from("meteo_cron").select("hash").eq("hash", await sha(k)).maybeSingle()).data) return rispondi({ errore: "non autorizzato" }, 401);
      const t = roma();
      if (!b.prova && (t.giorno !== "Sat" || t.ora !== 18)) return rispondi({ ok: true, esito: "fuori orario" });
      // lavora dopo aver risposto: pg_net non aspetta due chiamate a Claude
      const lavoro = prepara(!!b.prova).then((x) => console.log("domenica:", JSON.stringify(x).slice(0, 1500))).catch(async (e) => {
        console.error("domenica:", e);
        if (!b.prova && t.minuto < 45) return;   // c'è un secondo tentativo alle 18:50
        await mail("Le 5 notizie di domani NON sono pronte", cornice(`<p>Non sono riuscito a preparare la newsletter di domani.</p><p><b>Motivo:</b> ${esc((e as Error).message)}</p><p>Domenica alle 8 parte la versione di prima, con gli articoli della settimana.</p>`)).catch(() => {});
      });
      // @ts-ignore EdgeRuntime esiste nelle funzioni Supabase
      EdgeRuntime.waitUntil(lavoro);
      return rispondi({ ok: true, avviata: true }, 202);
    }
    return rispondi(await esegui(b));
  } catch (e) {
    const n = e instanceof No;
    if (!n) console.error(e);
    return rispondi({ errore: n ? (e as Error).message : "Qualcosa non ha funzionato, riprova." }, n ? (e as No).stato : 500);
  }
});
