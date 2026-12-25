// automatico.ts (24/12/2026): quello che alla pagina /meteo arrivava dal meteo giornaliero, ora che i video
// automatici sono fermi. Due cose:
//   1) le allerte, lette dal bollettino della Protezione Civile a ogni aggiornamento;
//   2) titolo, sottotitolo e testi di Nord, Centro e Sud, scritti dai dati quando nessuno li passa.
// Qui non si importa niente da Deno o da jsr: cosi' il file si prova anche fuori, con Node.

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const piuGiorni = (d: string, n: number) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
// "20 dicembre 2026" -> "2026-12-20"
function dataNelTesto(s: unknown): string | null {
  const m = /(\d{1,2})\s+([a-z]+)\s+(20\d{2})/i.exec(String(s ?? ""));
  const mese = m ? MESI.indexOf(m[2].toLowerCase()) : -1;
  return m && mese >= 0 ? `${m[3]}-${String(mese + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}

// ---------- 1) allerte ----------
// Bollettino nazionale di criticita', GitHub pcm-dpc, CC BY 4.0. Esce ogni giorno verso le 14-15 e ha due parti, «oggi»
// e «domani»: la mattina vale la parte «domani» di quello di ieri, dal pomeriggio la parte «oggi» di quello nuovo.
// Con le allerte piu' gravi ne escono anche di notte (1 e 2 aprile 2026, allerta rossa, ore 6:14 e 0:16), e li' «oggi» e'
// ancora il giorno prima: percio' la parte giusta si sceglie dalla data scritta nel testo, mai dal nome del file.
const DPC = "https://raw.githubusercontent.com/pcm-dpc/DPC-Bollettini-Criticita-Idrogeologica-Idraulica/master/files/";
const DPC_API = "https://api.github.com/repos/pcm-dpc/DPC-Bollettini-Criticita-Idrogeologica-Idraulica/";   // riserva, se la prima strada non risponde
export type Bollettino = { bollettino: string | null; testo: string; regioni: string[]; errore?: string };
const prendi = (u: string, h: Record<string, string> = {}) => fetch(u, { headers: h, signal: AbortSignal.timeout(20000) });

// Nome dell'ultimo bollettino (AAAAMMGG_HHMM): sta nei primi byte di latest_all.zip, che e' sempre la copia dell'ultimo.
// Se da li' non si legge, si chiede l'elenco dei file a GitHub.
export async function ultimoNome(): Promise<string> {
  try {
    const r = await prendi(DPC + "all/latest_all.zip", { Range: "bytes=0-400" });
    if (r.status === 206) {
      const m = /(20\d{6}_\d{4})/.exec(new TextDecoder("latin1").decode(await r.arrayBuffer()));
      if (m) return m[1];
    } else await r.body?.cancel();
  } catch { /* si prova con l'elenco */ }
  const r = await prendi(DPC_API + "git/trees/master:files", { "User-Agent": "iattualita.it", Accept: "application/vnd.github+json" });
  if (!r.ok) { await r.body?.cancel(); throw new Error("elenco dei bollettini: HTTP " + r.status); }
  const nomi = ((await r.json()).tree ?? []).map((x: any) => /^(20\d{6}_\d{4})\.json$/.exec(String(x?.path))?.[1]).filter(Boolean).sort();
  if (!nomi.length) throw new Error("elenco dei bollettini vuoto");
  return nomi[nomi.length - 1];
}

const ENTITA: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", agrave: "à", egrave: "è", eacute: "é", igrave: "ì", ograve: "ò", ugrave: "ù", Agrave: "À", Egrave: "È", Eacute: "É" };
const testoPulito = (h: unknown) => String(h ?? "").replace(/<br\s*\/?>/gi, "\n")
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (t, e) => e[0] === "#" ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITA[e] ?? t))
  .replace(/<[^>]+>/g, "").replace(/\u00a0/g, " ").trim();
const CON_ALLERTE = /ALLERTA\s+(GIALLA|ARANCIONE|ROSSA)/i;

async function scaricaBollettino(nome: string): Promise<any> {
  for (const [u, h] of [[DPC + nome + ".json", {}], [DPC_API + "contents/files/" + nome + ".json", { "User-Agent": "iattualita.it", Accept: "application/vnd.github.raw+json" }]] as [string, Record<string, string>][]) {
    try {
      const r = await prendi(u, h);
      if (r.ok) return JSON.parse(await r.text());
      await r.body?.cancel();
    } catch { /* si prova l'altra strada */ }
  }
  throw new Error(`il bollettino ${nome} non si scarica`);
}

// La parte del bollettino che parla di `giorno`. Ci si fida solo se il testo dice o «ALLERTA GIALLA/ARANCIONE/ROSSA» o
// «NESSUNA ALLERTA»: un testo vuoto o cambiato non diventa mai «nessuna allerta».
export function parteDelGiorno(b: any, nome: string, giorno: string): Bollettino {
  const testo = ["today", "tomorrow"].map((k) => testoPulito(b?.[k]?.html_descrition)).find((t) => dataNelTesto(t) === giorno);
  if (testo === undefined) throw new Error(`il bollettino ${nome} non vale per il ${giorno}`);
  if (!CON_ALLERTE.test(testo) && !/NESSUNA\s+ALLERTA/i.test(testo)) throw new Error(`testo del bollettino ${nome} non riconosciuto`);
  const regioni = [...new Set([...testo.matchAll(/^([A-Z][A-Za-z' -]+):/gm)].map((m) => m[1].trim()))].sort();
  return { bollettino: String(b?.name ?? "") || null, testo, regioni };
}

export async function allerteDelGiorno(giorno: string): Promise<Bollettino> {
  let errore = "";
  for (let t = 0; t < 3; t++) {
    try {
      const nome = await ultimoNome();
      return parteDelGiorno(await scaricaBollettino(nome), nome, giorno);
    } catch (e) {
      errore = String((e as Error)?.message ?? e);
      if (/non vale per/.test(errore)) break;   // e' solo vecchio, riprovare subito non serve
      if (t < 2) await new Promise((ok) => setTimeout(ok, 3000 * (t + 1)));
    }
  }
  return { bollettino: null, testo: "", regioni: [], errore };
}
export const haAllerte = (testo: string) => CON_ALLERTE.test(testo);

// Le allerte gia' salvate valgono per `giorno` se il bollettino e' di quel giorno o di quello prima.
export function allerteValide(al: any, giorno: string): boolean {
  if (!al || al.errore) return false;
  const d = dataNelTesto(al.bollettino);
  return d === giorno || d === piuGiorni(giorno, -1);
}

// ---------- 2) testi dai dati ----------
type P = { nome: string; zona: string; cod: number | null; min: number | null; max: number | null; mm: number; neve: number; raff: number | null; ore: (number | null)[]; fasce: { f: string; cod: number | null }[] };
type Regione = { regione: string; livello?: string; rischi?: string[] };
const meno = (s: string) => s.replace("-", "−");
const virg = (x: number) => meno(String(Math.round(x * 10) / 10).replace(".", ","));
const gradi = (x: number) => meno(String(Math.round(x) || 0)) + " °C";
const a = (n: string) => n.startsWith("L'") ? "all'" + n.slice(2) : n.startsWith("La ") ? "alla " + n.slice(3) : (/^A/i.test(n) ? "ad " : "a ") + n;
const inReg = (n: string) => n === "Lazio" ? "nel Lazio" : n === "Marche" ? "nelle Marche" : "in " + n;
const elenco = (v: string[]) => v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + (/^e/i.test(v[v.length - 1]) ? " ed " : " e ") + v[v.length - 1];
const maiuscola = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const minuscola = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
// Quando se ne nominano due o tre, prima le citta' piu' grandi.
const GRANDI = ["Roma", "Milano", "Napoli", "Torino", "Palermo", "Genova", "Bologna", "Firenze", "Bari", "Catania", "Venezia", "Verona", "Messina", "Padova", "Trieste", "Brescia", "Parma", "Prato", "Taranto", "Modena", "Reggio Calabria", "Reggio Emilia", "Perugia", "Ravenna", "Livorno", "Cagliari", "Rimini", "Foggia", "Salerno", "Ferrara", "Latina", "Siracusa", "Pescara", "Bergamo", "Trento", "Vicenza", "Bolzano", "Novara", "Piacenza", "Ancona", "Udine", "Lecce", "Catanzaro", "Sassari", "L'Aquila", "Potenza", "Campobasso", "Aosta"];
const peso = (n: string) => { const i = GRANDI.indexOf(n); return i < 0 ? 999 : i; };
const piuNote = (ps: P[], q: number) => [...ps].sort((x, y) => peso(x.nome) - peso(y.nome)).slice(0, q).map((p) => p.nome);

const sole = (p: P) => p.cod === 0 || p.cod === 1, sparse = (p: P) => p.cod === 2, coperto = (p: P) => p.cod === 3, nebbia = (p: P) => p.cod === 45 || p.cod === 48;
const piove = (p: P) => (p.mm ?? 0) >= 1, nevica = (p: P) => (p.neve ?? 0) >= 0.5;
const quanti = (ps: P[], f: (p: P) => boolean) => ps.filter(f).length;
const quota = (ps: P[], f: (p: P) => boolean) => (ps.length ? quanti(ps, f) / ps.length : 0);

// Il cielo di un gruppo di citta', senza contare pioggia e neve. Il codice 2 sulla pagina e' «Nubi sparse», col sole
// dietro la nuvola (25/12/2026): dove quello prevale si dice «sole e nubi»; «nubi» se il cielo e' piu' spesso coperto.
function cielo(ps: P[]): "sole" | "cielo coperto" | "nubi" | "sole e nubi" {
  if (quota(ps, sole) >= 0.55) return "sole";
  if (quota(ps, coperto) >= 0.55) return "cielo coperto";
  return quota(ps, sole) <= 0.25 && quanti(ps, coperto) >= quanti(ps, sparse) ? "nubi" : "sole e nubi";
}
// La nebbia si dice per prima se c'e' in almeno un capoluogo su quattro e non prevale il sole.
const nebbiosa = (ps: P[]) => quota(ps, nebbia) >= 0.25 && quota(ps, sole) < 0.55;
const ALTROVE = { "sole": "prevale il sole", "cielo coperto": "cielo coperto", "nubi": "prevalgono le nubi", "sole e nubi": "sole e nubi" };
// Il tempo di una zona in una parola, per il titolo. L'ordine e' anche il peso: chi sta piu' in alto si dice per primo.
const TIPI = ["neve", "pioggia", "piogge sparse", "nebbia", "cielo coperto", "nubi", "sole e nubi", "sole"] as const;
type Tipo = typeof TIPI[number];
function tipo(ps: P[]): Tipo {
  if (quanti(ps, nevica) >= Math.max(2, ps.length * 0.1)) return "neve";
  const r = quota(ps, piove);
  return r >= 0.6 ? "pioggia" : r >= 0.2 ? "piogge sparse" : nebbiosa(ps) ? "nebbia" : cielo(ps);
}

function quandoPiove(ps: P[]): string {
  const somma = [0, 0, 0, 0];
  for (const p of ps) (p.ore ?? []).forEach((v, h) => { somma[Math.min(3, Math.floor(h / 6))] += v ?? 0; });
  const tot = somma.reduce((x, y) => x + y, 0), i = somma.indexOf(Math.max(...somma));
  return tot > 0 && somma[i] / tot >= 0.5 ? ", soprattutto " + ["di notte", "al mattino", "nel pomeriggio", "in serata"][i] : "";
}
// breve: la frase prima ha gia' detto «capoluoghi su N»
function frasePioggia(bagnate: P[], n: number, breve = false): string {
  const c = (p: P) => `${a(p.nome)} (${virg(p.mm)} mm)`;
  if (bagnate.length === 1) return `Pioggia solo ${c(bagnate[0])}.`;
  const quante = bagnate.length === n ? `tutti i ${n} capoluoghi` : breve ? `${bagnate.length}` : `${bagnate.length} capoluoghi su ${n}`;
  return `Piove in ${quante}${quandoPiove(bagnate)}: ${bagnate.length > 2 ? "di più " : ""}${c(bagnate[0])} e ${c(bagnate[1])}.`;
}

// Come cambia il cielo nella giornata: quota di citta' coperte (o con pioggia) al mattino, al pomeriggio e la sera.
function evoluzione(ps: P[]): string {
  const [m, p, s] = ["mattina", "pomeriggio", "sera"].map((f) => quota(ps, (x) => { const c = x.fasce?.find((y) => y.f === f)?.cod; return c != null && c >= 3; }));
  if (m >= 0.6 && p <= 0.35) return "Nubi al mattino, poi schiarite.";
  if (m <= 0.35 && p >= 0.6) return "Nubi in aumento dal pomeriggio.";
  if (m <= 0.35 && p <= 0.35 && s >= 0.6) return "Nubi in aumento in serata.";
  if (m >= 0.6 && p >= 0.6 && s <= 0.3) return "Schiarite in serata.";
  return "";
}
function fraseCielo(ps: P[]): string {
  const n = ps.length, s = quanti(ps, sole), c = quanti(ps, coperto);
  if (s === n) return "Sole in tutti i capoluoghi.";
  if (c === n) return "Cielo coperto in tutti i capoluoghi.";
  if (s / n >= 0.55) return `Prevale il sole: cielo sereno o poco nuvoloso in ${s} capoluoghi su ${n}.`;
  if (c / n >= 0.55) return `Prevale il cielo coperto, in ${c} capoluoghi su ${n}.`;
  const v = ([["con nubi sparse", quanti(ps, sparse)], ["coperto", c], ["sereno o poco nuvoloso", s]] as [string, number][]).filter((x) => x[1]).sort((x, y) => y[1] - x[1]);
  return `${cielo(ps) === "nubi" ? "Prevalgono le nubi" : "Tra sole e nubi"}: cielo ${v.map((x, i) => `${x[0]} in ${x[1]}${i ? "" : ` capoluoghi su ${n}`}`).join(", ")}.`;
}

// Nord, Centro, Sud e isole: due o tre frasi, solo con numeri che stanno nei dati della pagina.
export function testoZona(ps: P[]): string {
  const frasi: string[] = [], n = ps.length;
  if (!n) return "";
  const bagnate = ps.filter(piove).sort((x, y) => y.mm - x.mm), neb = ps.filter(nebbia);
  const molta = bagnate.length / n >= 0.2;
  if (molta) {
    frasi.push(frasePioggia(bagnate, n));
    const asciutte = ps.filter((p) => !piove(p));
    if (asciutte.length >= 4) frasi.push(`Altrove ${ALTROVE[cielo(asciutte)]}.`);
  } else {
    if (nebbiosa(ps)) frasi.push(`Nebbia in ${neb.length} capoluoghi su ${n}, tra cui ${elenco(piuNote(neb, 3))}${n - neb.length >= 4 ? `; altrove ${ALTROVE[cielo(ps.filter((p) => !nebbia(p)))]}` : ""}.`);
    else { frasi.push(fraseCielo(ps)); const e = evoluzione(ps); if (e) frasi.push(e); }
    if (bagnate.length) frasi.push(frasePioggia(bagnate, n, true));
  }
  if (neb.length && (molta || !nebbiosa(ps))) frasi.push(neb.length <= 3 ? `Nebbia ${elenco(piuNote(neb, 3).map(a))}.` : `Nebbia in ${neb.length} capoluoghi, tra cui ${elenco(piuNote(neb, 2))}.`);
  const neve = ps.filter(nevica).sort((x, y) => y.neve - x.neve);
  if (neve.length) frasi.push(`Neve ${elenco(neve.slice(0, 3).map((p) => `${a(p.nome)} (${virg(p.neve)} cm)`))}.`);
  const v = ps.reduce((x, y) => ((y.raff ?? 0) > (x.raff ?? 0) ? y : x), ps[0]);
  if ((v.raff ?? 0) >= 50) frasi.push(`Raffiche fino a ${v.raff} km/h ${a(v.nome)}.`);
  const gelo = ps.filter((p) => p.min != null && p.min < 0).sort((x, y) => x.min! - y.min!);
  if (gelo.length) frasi.push(gelo.length === 1 ? `Sotto zero ${a(gelo[0].nome)}, ${virg(gelo[0].min!)} °C.` : `Minime sotto zero in ${gelo.length} capoluoghi, fino a ${virg(gelo[0].min!)} °C ${a(gelo[0].nome)}.`);
  return frasi.join(" ");
}

const LIVELLI = ["rossa", "arancione", "gialla"];
// allerte: { regioni:[{regione, livello, rischi}] } se il bollettino c'e'; null se non si sa. In quel caso non se ne parla.
export function testiDelGiorno(citta: P[], allerte: { regioni: Regione[] } | null): { titolo: string; sottotitolo: string } {
  const n = citta.length, t = ["Nord", "Centro", "Sud e isole"].map((z) => tipo(citta.filter((p) => p.zona === z)));
  // titolo: le zone con lo stesso tempo si dicono insieme, la piu' importante per prima
  let base: string;
  if (t[0] === t[1] && t[1] === t[2]) base = `${t[0]} da Nord a Sud`;
  else {
    const g: [Tipo, string][] = t[1] === t[2] ? [[t[0], "al Nord"], [t[1], "al Centro-Sud"]] : t[0] === t[1] ? [[t[0], "al Centro-Nord"], [t[2], "al Sud"]]
      : t[0] === t[2] ? [[t[0], "al Nord e al Sud"], [t[1], "al Centro"]] : [[t[0], "al Nord"], [t[1], "al Centro"], [t[2], "al Sud"]];
    base = g.sort((x, y) => TIPI.indexOf(x[0]) - TIPI.indexOf(y[0])).map((x) => x.join(" ")).join(", ");
  }
  const reg = allerte?.regioni ?? [], di = (x: Regione) => x.livello ?? "gialla";
  const liv = LIVELLI.find((l) => reg.some((x) => di(x) === l)) ?? null;
  const prime = reg.filter((x) => di(x) === liv), altre = reg.length - prime.length;
  const v = citta.reduce((x, y) => ((y.raff ?? 0) > (x.raff ?? 0) ? y : x), citta[0]);
  let titolo = maiuscola(base);
  if (liv) titolo = `Allerta ${liv} ${prime.length === 1 ? inReg(prime[0].regione) : `in ${prime.length} regioni`}: ${minuscola(base)}`;
  else if ((v?.raff ?? 0) >= 70 && base.length <= 48) titolo += `, raffiche a ${v.raff} km/h ${a(v.nome)}`;

  const frasi: string[] = [];
  if (liv) {
    const coda = altre ? `, gialla${liv === "rossa" ? " o arancione" : ""} per ${altre === 1 ? "un'altra regione" : `altre ${altre} regioni`}` : "";
    if (prime.length === 1) { const ri = prime[0].rischi ?? []; frasi.push(`Allerta ${liv} ${inReg(prime[0].regione)}${ri.length ? ` per rischio ${elenco(ri)}` : ""}${coda}.`); }
    else if (prime.length <= 8) frasi.push(`Allerta ${liv} per ${elenco(prime.map((x) => x.regione))}${coda}.`);
    else if (coda) frasi.push(`Allerta ${liv} per ${prime.length} regioni${coda}.`);
  } else if (allerte) frasi.push("Nessuna regione in allerta.");
  const bagnate = citta.filter(piove).sort((x, y) => y.mm - x.mm);
  if (!bagnate.length) frasi.push(`Nessuna pioggia di rilievo nei ${n} capoluoghi.`);
  else if (bagnate.length === 1) frasi.push(frasePioggia(bagnate, n));
  else frasi.push(`Piove in ${bagnate.length} capoluoghi su ${n}, di più ${a(bagnate[0].nome)} (${virg(bagnate[0].mm)} mm).`);
  const conMax = citta.filter((p) => p.max != null).sort((x, y) => x.max! - y.max!);
  if (conMax.length) {
    const lo = conMax[0], hi = conMax[conMax.length - 1], fr = citta.filter((p) => p.min != null).sort((x, y) => x.min! - y.min!)[0];
    frasi.push(`Massime tra ${gradi(lo.max!)} (${lo.nome}) e ${gradi(hi.max!)} (${hi.nome})${fr && fr.min! < 0 ? `, minime fino a ${virg(fr.min!)} °C (${fr.nome})` : ""}.`);
  }
  return { titolo, sottotitolo: frasi.join(" ") };
}
