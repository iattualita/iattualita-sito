// Testi delle pagine istituzionali, slugify e alias delle serie stanno in un
// file solo, condiviso con le edge function: prima erano duplicati qui e in
// prerender.js, e bastava aggiornarne uno per far vedere a Google una
// versione diversa da quella del lettore.
import { slugify, SERIE_ALIAS, seriePath, SOCIALS, STATIC_PAGES, RUBRICHE, isRubrica, PRODUZIONI, mailtoProduzioni, fmtMigliaia, AUTORI, autoreDaFirma, autorePath } from "./shared/site-pages.js";
import { paragrafiAnteprima } from "./shared/anteprima.js";
import { tuttiAperti } from "./shared/apertura.js";
import { MeteoPage, meteoRoute, useComuni, normC } from "./meteo.jsx";

const { useState, useEffect } = React;

const SUPABASE_URL = "https://wzkshpgakvasqwrrgkgd.supabase.co";
const SUPABASE_KEY = "sb_publishable_I3s4phA5Be9qnV4pLbWQMQ_8-IGUE-b";
const API = SUPABASE_URL + "/rest/v1";

const C = { cream:"#F4F2EC", card:"#FFFFFF", navy:"#16243F", navySoft:"#2A3A57", blue:"#1B9CD9", blueDeep:"#2C5AA0", amber:"#E8A33D", red:"#E2231A", line:"#E3DFD6", gray:"#7A8499", sport:"#D2691E" };
const CATEGORIES = ["Economia","Cronaca","Geopolitica","Attualità","Salute","Ambiente","Tecnologia","Sport"];
const catColor = (c)=>({Economia:C.blueDeep,Cronaca:C.red,Geopolitica:C.navy,Salute:"#159A8C",Ambiente:"#2E8B57",Tecnologia:C.blue,Sport:C.sport})[c]||C.amber;

// ====== SERIE: etichetta trasversale, NON una categoria ======
// La categoria resta tematica (Geopolitica, Economia, Cronaca...). La serie
// raccoglie gli articoli di un filone ricorrente: il podcast, un'inchiesta a
// puntate. Un articolo puo' avere entrambe le cose: quello sull'episodio di
// geopolitica compare sia in /argomento/Geopolitica sia in /podcast, e resta
// in homepage come qualsiasi altro articolo. Per aggiungere una serie basta
// scrivere il nome qui: rotta, pagina e sitemap seguono da sole.
const SERIES = ["TG","Meteo","Podcast","Ponte sullo Stretto","Licenze taxi e NCC"];
// TG e Meteo sono rubriche video (shared/site-pages.js, RUBRICHE): pagina
// dedicata con l'ultima edizione in alto e testo libero per tutti.
const RUBRICA_COL = { "TG":"#3C96B7", "Meteo":"#2C5AA0" };
const SERIE_META = {
  ...Object.fromEntries(Object.entries(RUBRICHE).map(([k,r])=>[k,{title:r.title,desc:r.desc,intro:r.intro}])),
  "Podcast":{
    title:"Podcast · Iattualità",
    desc:"Il podcast di Iattualità: ogni episodio raccontato per intero, con i dati verificati e le fonti in chiaro.",
    intro:"Ogni episodio del podcast di Iattualità, raccontato per intero: i fatti, i numeri verificati e le fonti in chiaro. Informazione indipendente, il giudizio a chi legge."
  },
  "Ponte sullo Stretto":{
    title:"Ponte sullo Stretto · Iattualità",
    desc:"Tutte le puntate dell'inchiesta di Iattualità sul Ponte sullo Stretto: costi, tempi, atti ufficiali.",
    intro:"L'inchiesta a puntate sul Ponte sullo Stretto: costi, tempi, pareri tecnici e atti ufficiali, aggiornati man mano che escono."
  },
  "Licenze taxi e NCC":{
    title:"Licenze taxi e NCC · Iattualità",
    desc:"L'inchiesta di Iattualità sulle licenze taxi e NCC in Italia: numeri, regole e nodi mai sciolti.",
    intro:"L'inchiesta sulle licenze taxi e NCC: quante sono, come vengono assegnate e perché il nodo non si scioglie da vent'anni."
  }
};

function hdr(token,json){ const h={apikey:SUPABASE_KEY}; if(token)h.Authorization="Bearer "+token; if(json)h["Content-Type"]="application/json"; return h; }

// --- Sessione redazione: rinnovo automatico del token --------------------
// I token Supabase scadono dopo un'ora. Prima il refresh_token veniva scartato
// al login: passati 60 minuti ogni salvataggio moriva con PGRST303 "JWT expired"
// e l'unico modo per rientrare era ricaricare la pagina, perdendo l'articolo.
//
// La sessione vive nella scheda (sessionStorage): prima stava solo in memoria,
// e bastava ricaricare o aprire un link diretto (/tg, un articolo) per
// ritrovarsi fuori dalla redazione, con i pulsanti di modifica spariti.
// Ora sopravvive a ricariche e cambi di pagina; chiudendo la scheda si esce
// comunque, come prima. "Esci" la cancella subito.
const SESSION_KEY="iatt_redazione_sessione";
function salvaSessione(){ try{ if(SESSION) sessionStorage.setItem(SESSION_KEY,JSON.stringify(SESSION)); else sessionStorage.removeItem(SESSION_KEY); }catch(e){} }
function sessioneSalvata(){ try{ const s=JSON.parse(sessionStorage.getItem(SESSION_KEY)||"null"); return s&&s.access_token&&s.refresh_token?s:null; }catch(e){ return null; } }
let SESSION=sessioneSalvata(); // {access_token, refresh_token, expires_at}
const SESSION_DEAD="Sessione scaduta. Rifai l'accesso qui sotto, poi premi Salva: il testo resta dov'e'.";
function setSession(d){
  if(!d||!d.access_token){ SESSION=null; salvaSessione(); return null; }
  SESSION={access_token:d.access_token,
           refresh_token:d.refresh_token||(SESSION&&SESSION.refresh_token)||null,
           expires_at:Date.now()+(Number(d.expires_in||3600)*1000)};
  salvaSessione();
  return SESSION.access_token;
}
function chiudiSessione(){ SESSION=null; salvaSessione(); }

// Il lucchetto della redazione compare solo se l'indirizzo contiene "admin".
// Prima valeva solo per quella pagina: su /tg o su un articolo il lucchetto
// non c'era e non si poteva entrare. Ora il dispositivo se lo ricorda.
const REDAZIONE_KEY="iatt_redazione";
// Il lucchetto della redazione compare SOLO con ?admin nell'indirizzo (Andre', 26/11/2026).
// Prima il browser se lo ricordava e lo mostrava su tutte le pagine: il segno vecchio si cancella.
// Chi ha gia' fatto l'accesso continua a vedere il pulsante per uscire (admin).
function dispositivoRedazione(){
  const inUrl=(window.location.search+window.location.hash).toLowerCase().includes("admin");
  try{ localStorage.removeItem(REDAZIONE_KEY); }catch(e){}
  return inUrl;
}
async function refreshSession(){
  if(!SESSION||!SESSION.refresh_token){ chiudiSessione(); throw new Error(SESSION_DEAD); }
  let d=null;
  try{
    const r=await fetch(SUPABASE_URL+"/auth/v1/token?grant_type=refresh_token",{method:"POST",headers:{apikey:SUPABASE_KEY,"Content-Type":"application/json"},body:JSON.stringify({refresh_token:SESSION.refresh_token})});
    d=await r.json();
    if(!r.ok) d=null;
  }catch(e){ d=null; }
  if(!d||!d.access_token){ chiudiSessione(); throw new Error(SESSION_DEAD); }
  return setSession(d);
}
// Rinnova un minuto prima della scadenza. Se il server rifiuta il token
// lo stesso, forza un refresh e ritenta una volta sola.
async function authed(token,run){
  let t=token;
  if(SESSION){ t=SESSION.access_token; if(Date.now()>SESSION.expires_at-60000) t=await refreshSession(); }
  let r=await run(t);
  if(r.status===401||r.status===403){
    let body=""; try{ body=await r.clone().text(); }catch(e){}
    if(/jwt|expired|PGRST303/i.test(body)){ t=await refreshSession(); r=await run(t); }
  }
  return r;
}
// Ruolo della redazione, letto dal token. Lo scrive solo chi ha la dashboard
// Supabase (app_metadata.ruolo, che l'utente non puo' modificare da se').
// "giornalista": scrive articoli nuovi, corregge solo i suoi, fa gli invii
// speciali. Niente cancellazioni, newsletter settimanale, logo, social e
// contatti. Qui serve solo a nascondere i pulsanti: il blocco vero sta nelle
// policy del database (004_ruolo_giornalista.sql) e in send-digest.
function tokenClaims(t){ try{ const b=t.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"); return JSON.parse(decodeURIComponent(escape(atob(b+"===".slice((b.length+3)%4))))); }catch(e){ return {}; } }
function tokenRuolo(t){ const c=t?tokenClaims(t):{}; return (c.app_metadata&&c.app_metadata.ruolo)||""; }
async function apiMyNewsIds(token,uid){ try{ const r=await authed(token,t=>fetch(API+"/news?select=id&created_by=eq."+encodeURIComponent(uid),{headers:hdr(t)})); return r.ok?(await r.json()).map(x=>x.id):[]; }catch(e){ return []; } }
// La lista NON scarica il testo degli articoli. Prima ogni visitatore si
// portava a casa summary, cioe' il testo integrale di TUTTO l'archivio senza
// formattazione. Ora il testo (body e summary) e' riservato ai lettori
// registrati e la chiave pubblica non lo legge piu' (migrazione 006): qui si
// chiede solo anteprima, l'inizio calcolato dal database (migrazione 005).
//
// Se una colonna chiesta qui non e' aperta al pubblico, Supabase risponde
// 401/400 e il sito resta vuoto: una colonna nuova di news va aperta con
// grant select (vedi 006_chiudi_testo_articoli.sql).
const PUB_COLS = "id,title,subtitle,anteprima,category,serie,date,created_at,updated_at,image,og_image,video,link,featured,author_name";
// Le stesse senza anteprima: servono solo nel passaggio fra la pubblicazione
// del sito e l'esecuzione della 005, quando la colonna non esiste ancora.
const PUB_COLS_PRIMA = PUB_COLS.replace(",anteprima","");
async function pubSelect(query){
  let r=await fetch(API+"/news?select="+PUB_COLS+query,{headers:hdr()});
  if(r.status===400) r=await fetch(API+"/news?select="+PUB_COLS_PRIMA+query,{headers:hdr()});
  return r.ok?await r.json():[];
}
async function apiGetNews(){ try{ return await pubSelect("&order=date.desc.nullslast,created_at.desc"); }catch(e){ return []; } }
async function apiGetArticle(id){ try{ const a=await pubSelect("&id=eq."+encodeURIComponent(id)+"&limit=1"); return a[0]||null; }catch(e){ return null; } }
// La redazione legge tutto, testo compreso, con il proprio accesso.
async function apiGetArticleRedazione(token,id){ try{ const r=await authed(token,t=>fetch(API+"/news?id=eq."+encodeURIComponent(id)+"&select=*&limit=1",{headers:hdr(t)})); const a=r.ok?await r.json():[]; return a[0]||null; }catch(e){ return null; } }
async function apiGetInfo(){ try{ const r=await fetch(API+"/site_info?id=eq.1&select=*",{headers:hdr()}); const a=r.ok?await r.json():[]; return a[0]||null; }catch(e){ return null; } }
// Campo trappola per i bot: sta nel DOM ma esce dallo schermo, non prende il
// focus col tab e gli screen reader lo ignorano. Volutamente NON display:none,
// perche' i bot piu' diffusi saltano i campi nascosti in quel modo mentre
// compilano tutto il resto.
const hpStyle={position:"absolute",left:"-9999px",width:1,height:1,opacity:0,pointerEvents:"none"};
const Honeypot=({value,onChange})=>(
  <input type="text" name="website" value={value} onChange={e=>onChange(e.target.value)}
         tabIndex={-1} autoComplete="off" aria-hidden="true" style={hpStyle}/>
);


// ====== ACCESSO DEI LETTORI ======
// Registrazione con email e codice a 6 cifre: chi entra legge gli
// articoli interi, chi no vede l'anteprima. I lettori NON sono utenti
// Supabase (quelli sono la redazione): la sessione e' un cookie firmato dalle
// funzioni Netlify (_lettori-lib.js), che il sito non puo' leggere.
//
// Il sito vede solo un secondo cookie senza segreti, iatt_lettore=1, che
// dice "questo browser ha fatto l'accesso". Serve a non chiamare il server a
// ogni pagina: chi non e' registrato non fa partire nessuna funzione.
function haSessione(){ try{ return /(?:^|;\s*)iatt_lettore=1(?:;|$)/.test(document.cookie||""); }catch(e){ return false; } }
async function postJson(url,obj){
  const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(obj||{})});
  let d={}; try{ d=await r.json(); }catch(e){}
  return {ok:r.ok,status:r.status,d};
}
// da dove arriva chi si iscrive: pagina del modulo ed etichetta utm del primo indirizzo aperto
const ARRIVO=(()=>{ try{ return new URLSearchParams(window.location.search).get("utm_source")||""; }catch(e){ return ""; } })();
// meteo facoltativo: { regione, slug }. Con il comune, la stessa conferma
// iscrive anche al meteo del mattino (accesso-codice.js lo prevede gia').
async function apiCodice(email,newsletter,trap,fonte,meteo){
  const {ok,d}=await postJson("/.netlify/functions/accesso-codice",{email,newsletter:!!newsletter,website:trap||"",fonte:fonte||"",...(meteo?{meteo}:{})});
  if(!ok) throw new Error((d&&d.message)||"Non siamo riusciti a mandarti il codice. Riprova tra poco.");
}
async function apiVerifica(email,codice){
  const {ok,d}=await postJson("/.netlify/functions/accesso-verifica",{email,codice});
  if(!ok){ const e=new Error((d&&d.message)||"Codice non valido."); e.scaduto=d&&d.error==="scaduto"; throw e; }
  return d;   // { ok, newsletter: null | "iscritto" | "gia_iscritto" | "errore" }
}
async function apiLettore(azione){ return postJson("/.netlify/functions/lettore",{azione}); }
// Testo integrale per chi ha fatto l'accesso. 401 = sessione non piu' valida.
async function apiCorpo(id){
  try{
    const r=await fetch("/.netlify/functions/articolo-completo?id="+encodeURIComponent(id),{credentials:"same-origin"});
    if(!r.ok) return {status:r.status};
    const d=await r.json(); return {status:200,body:d.body||""};
  }catch(e){ return {status:0}; }
}
// Il prerender consegna il testo integrale solo al crawler verificato di
// Google o Bing (shared/crawler.js), dentro .paywall[data-corpo-completo].
// Va raccolto PRIMA che React monti e sostituisca il contenuto di #root:
// Google esegue JavaScript, e senza questo nella pagina renderizzata
// vedrebbe il blocco invece del testo. Per un lettore qualunque l'elemento
// non esiste, quindi qui non c'e' niente da raccogliere.
// Nelle rubriche libere (TG, meteo) l'elemento c'e' per tutti, senza .paywall.
const CORPO_SSR=(()=>{ try{ const el=document.querySelector("#root [data-corpo-completo]"); return el?{id:el.getAttribute("data-articolo"),html:el.innerHTML}:null; }catch(e){ return null; } })();
function traccia(evento){ try{ if(window.umami&&window.umami.track) window.umami.track(evento); }catch(e){} }
// anteprima e' calcolata dal database (colonna generata, migrazione 005):
// mandarla in un salvataggio fa rispondere "can only be updated to DEFAULT".
// L'oggetto dell'editor la contiene perche' arriva dalla lettura dell'articolo.
const senzaCalcolate=(o)=>{ const {anteprima,completo,...resto}=o||{}; return resto; };
async function apiAddNews(token,o){ const r=await authed(token,t=>fetch(API+"/news",{method:"POST",headers:{...hdr(t,true),Prefer:"return=representation"},body:JSON.stringify(senzaCalcolate(o))})); if(!r.ok)throw new Error(await r.text()); return (await r.json())[0]; }
async function apiUpdNews(token,id,o){ const r=await authed(token,t=>fetch(API+"/news?id=eq."+id,{method:"PATCH",headers:{...hdr(t,true),Prefer:"return=representation"},body:JSON.stringify(senzaCalcolate(o))})); if(!r.ok)throw new Error(await r.text()); return (await r.json())[0]; }
async function apiDelNews(token,id){ const r=await authed(token,t=>fetch(API+"/news?id=eq."+id,{method:"DELETE",headers:hdr(t)})); if(!r.ok)throw new Error(await r.text()); }
async function apiUpdInfo(token,o){ const r=await authed(token,t=>fetch(API+"/site_info?id=eq.1",{method:"PATCH",headers:{...hdr(t,true),Prefer:"return=representation"},body:JSON.stringify(o)})); if(!r.ok)throw new Error(await r.text()); return (await r.json())[0]; }
async function apiLogin(email,password){ const r=await fetch(SUPABASE_URL+"/auth/v1/token?grant_type=password",{method:"POST",headers:{apikey:SUPABASE_KEY,"Content-Type":"application/json"},body:JSON.stringify({email,password})}); const d=await r.json(); if(!r.ok)throw new Error(d.error_description||d.msg||"Accesso non riuscito"); return d; }
// Ridimensiona e ricomprime la foto nel browser PRIMA di caricarla su Supabase.
// Le cover 1080x1920 q93 di reel_iattualita.py pesano 400-700 KB: qui scendono
// sotto i 150 KB, e ogni fetch di origine costa un quinto. 1600 px di lato lungo
// coprono la richiesta piu' grande del sito (imgCDN a 900).
// Il logo resta intatto: e' un PNG con trasparenza, il JPEG la annerirebbe.
// Se qualcosa va storto si carica il file originale: l'upload non si rompe mai.
async function shrinkImage(file,folder,maxSide,quality){
  maxSide=maxSide||1600; quality=quality||0.82;
  if(folder==="logo") return file;
  if(!file||!/^image\//.test(file.type||"")) return file;
  if(/gif|svg/.test(file.type||"")) return file;
  try{
    const bmp=await createImageBitmap(file);
    const scale=Math.min(1,maxSide/Math.max(bmp.width,bmp.height));
    const w=Math.round(bmp.width*scale), h=Math.round(bmp.height*scale);
    const cv=document.createElement("canvas"); cv.width=w; cv.height=h;
    const ctx=cv.getContext("2d");
    ctx.fillStyle="#ffffff"; ctx.fillRect(0,0,w,h);   // niente alone nero sui PNG
    ctx.drawImage(bmp,0,0,w,h);
    if(bmp.close) bmp.close();
    const blob=await new Promise(ok=>cv.toBlob(ok,"image/jpeg",quality));
    if(!blob||blob.size>=file.size) return file;      // gia' piu' leggero cosi': lascia stare
    return new File([blob],(file.name||"img").replace(/\.\w+$/,"")+".jpg",{type:"image/jpeg"});
  }catch(e){ return file; }
}
async function apiUpload(token,file,folder){ file=await shrinkImage(file,folder); const ext=(file.name.split(".").pop()||"bin"); const path=folder+"/"+(crypto.randomUUID?crypto.randomUUID():Date.now())+"."+ext; const r=await authed(token,t=>fetch(SUPABASE_URL+"/storage/v1/object/media/"+path,{method:"POST",headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+t,"x-upsert":"true","Content-Type":file.type||"application/octet-stream"},body:file})); if(!r.ok)throw new Error(await r.text()); return SUPABASE_URL+"/storage/v1/object/public/media/"+path; }

// ====== INVII SPECIALI: email solo per gli iscritti, fuori dal digest ======
// Il video non va nell'email (troppo pesante, i gestori di posta lo
// rifiutano): sta nel bucket privato "riservati" e si guarda dalla pagina
// riservata, che controlla l'iscrizione. Qui la redazione lo carica e il
// browser ne ricava la copertina: quella pulita fa da locandina al video,
// quella con il tasto play disegnato sopra va nell'email.
const VIDEO_MAX_MB=50;   // tetto per file del piano gratuito di Supabase
const SPECIAL_COLS="id,subject,intro,video_path,cover_url,email_image_url,article_title,article_body,status,sent_at,recipients,updated_at,created_at";
async function apiListSpecials(token){ const r=await authed(token,t=>fetch(API+"/newsletter_specials?select=id,subject,status,sent_at,recipients,updated_at&order=updated_at.desc&limit=15",{headers:hdr(t)})); if(!r.ok)throw new Error(await r.text()); return r.json(); }
async function apiGetSpecial(token,id){ const r=await authed(token,t=>fetch(API+"/newsletter_specials?id=eq."+id+"&select="+SPECIAL_COLS,{headers:hdr(t)})); if(!r.ok)throw new Error(await r.text()); return (await r.json())[0]||null; }
async function apiSaveSpecial(token,f){
  const row={subject:f.subject||"",intro:f.intro||"",video_path:f.video_path||null,cover_url:f.cover_url||null,email_image_url:f.email_image_url||null,article_title:f.article_title||null,article_body:f.article_body||null,updated_at:new Date().toISOString()};
  const r=await authed(token,t=> f.id
    ? fetch(API+"/newsletter_specials?id=eq."+f.id,{method:"PATCH",headers:{...hdr(t,true),Prefer:"return=representation"},body:JSON.stringify(row)})
    : fetch(API+"/newsletter_specials",{method:"POST",headers:{...hdr(t,true),Prefer:"return=representation"},body:JSON.stringify(row)}));
  if(!r.ok){ const m=await r.text(); if(/does not exist|not find|42P01|PGRST205|schema cache/i.test(m)) throw new Error("Supabase non vede ancora la tabella degli invii speciali. Se hai già eseguito 003_invii_speciali.sql, esegui anche: notify pgrst, 'reload schema';  — poi ricarica la pagina. Dettaglio: "+m.slice(0,200)); throw new Error(m); }
  return (await r.json())[0];
}
async function apiDeleteSpecial(token,id){ const r=await authed(token,t=>fetch(API+"/newsletter_specials?id=eq."+id,{method:"DELETE",headers:hdr(t)})); if(!r.ok)throw new Error(await r.text()); }
async function apiDeleteVideo(token,path){ if(!path)return; try{ await authed(token,t=>fetch(SUPABASE_URL+"/storage/v1/object/riservati/"+path,{method:"DELETE",headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+t}})); }catch(e){} }
async function callSpecial(token,id,mode){
  const r=await authed(token,t=>fetch("/.netlify/functions/send-special",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+t},body:JSON.stringify({id,mode})}));
  let d={}; try{ d=await r.json(); }catch(e){}
  if(!r.ok) throw new Error(d.message||("Errore "+r.status));
  return d;
}
// Caricamento con barra di avanzamento: fetch non la offre, XMLHttpRequest si'.
// Il token si rinnova prima di partire, perche' un video puo' metterci minuti.
async function freshToken(token){ if(SESSION){ if(Date.now()>SESSION.expires_at-5*60000) return await refreshSession(); return SESSION.access_token; } return token; }
async function apiUploadVideo(token,file,onProgress){
  const t=await freshToken(token);
  const ext=((file.name||"").split(".").pop()||"mp4").toLowerCase().replace(/[^a-z0-9]/g,"")||"mp4";
  const path="speciali/"+(crypto.randomUUID?crypto.randomUUID():Date.now())+"."+ext;
  await new Promise((ok,ko)=>{
    const x=new XMLHttpRequest();
    x.open("POST",SUPABASE_URL+"/storage/v1/object/riservati/"+path);
    x.setRequestHeader("apikey",SUPABASE_KEY);
    x.setRequestHeader("Authorization","Bearer "+t);
    x.setRequestHeader("Content-Type",file.type||"video/mp4");
    x.upload.onprogress=e=>{ if(e.lengthComputable&&onProgress) onProgress(Math.round(e.loaded/e.total*100)); };
    x.onload=()=>{ if(x.status>=200&&x.status<300) return ok();
      let m=x.responseText||("Errore "+x.status);
      if(/Bucket not found/i.test(m)) m="Manca lo spazio per i video: esegui supabase/migrations/003_invii_speciali.sql nel SQL Editor di Supabase.";
      else if(x.status===413||/maximum allowed size|too large|exceeded/i.test(m)) m="Il video supera il limite di "+VIDEO_MAX_MB+" MB. Esportalo da CapCut in 720p.";
      ko(new Error(m)); };
    x.onerror=()=>ko(new Error("Connessione interrotta durante il caricamento. Riprova."));
    x.send(file);
  });
  return path;
}
// Disegna il tasto play al centro: nell'email un'immagine statica e' l'unico
// modo affidabile di far capire che toccandola parte un video.
function drawPlay(ctx,w,h){
  const r=Math.round(Math.min(w,h)*0.12), cx=w/2, cy=h/2;
  ctx.save();
  ctx.shadowColor="rgba(0,0,0,.35)"; ctx.shadowBlur=r*0.35;
  ctx.fillStyle="rgba(22,36,63,.82)"; ctx.beginPath(); ctx.arc(cx,cy,r,0,Math.PI*2); ctx.fill();
  ctx.shadowBlur=0; ctx.lineWidth=Math.max(3,r*0.07); ctx.strokeStyle="#ffffff"; ctx.stroke();
  ctx.fillStyle="#ffffff"; ctx.beginPath();
  ctx.moveTo(cx-r*0.32,cy-r*0.45); ctx.lineTo(cx+r*0.5,cy); ctx.lineTo(cx-r*0.32,cy+r*0.45); ctx.closePath(); ctx.fill();
  ctx.restore();
}
const canvasToFile=(cv,name)=>new Promise((ok,ko)=>cv.toBlob(b=>b?ok(new File([b],name,{type:"image/jpeg"})):ko(new Error("immagine non generata")),"image/jpeg",0.86));
// Da una sorgente (fotogramma del video o immagine) ricava le due copertine.
// Nell'email un video verticale verrebbe lunghissimo: si taglia a 4:5.
async function coversFrom(src,sw,sh){
  const scale=Math.min(1,1280/Math.max(sw,sh));
  const c1=document.createElement("canvas"); c1.width=Math.round(sw*scale); c1.height=Math.round(sh*scale);
  c1.getContext("2d").drawImage(src,0,0,c1.width,c1.height);
  let cw=sw, ch=sh, cy=0;
  if(sw/sh<0.8){ ch=Math.round(sw/0.8); cy=Math.round((sh-ch)*0.4); }
  const s2=Math.min(1,1072/cw);
  const c2=document.createElement("canvas"); c2.width=Math.round(cw*s2); c2.height=Math.round(ch*s2);
  const x2=c2.getContext("2d"); x2.drawImage(src,0,cy,cw,ch,0,0,c2.width,c2.height); drawPlay(x2,c2.width,c2.height);
  return { clean: await canvasToFile(c1,"copertina.jpg"), play: await canvasToFile(c2,"email.jpg") };
}
function coversFromVideo(file){
  return new Promise((ok,ko)=>{
    const url=URL.createObjectURL(file); const v=document.createElement("video");
    let fatto=false; const fine=(err,val)=>{ if(fatto)return; fatto=true; clearTimeout(tm); URL.revokeObjectURL(url); err?ko(err):ok(val); };
    const tm=setTimeout(()=>fine(new Error("tempo scaduto")),20000);
    v.muted=true; v.playsInline=true; v.preload="auto";
    v.onerror=()=>fine(new Error("il browser non legge questo formato"));
    v.onloadedmetadata=()=>{ try{ v.currentTime=Math.min(1.5,(v.duration||3)/3); }catch(e){ fine(e); } };
    v.onseeked=()=>{ if(!v.videoWidth) return fine(new Error("video senza immagine")); coversFrom(v,v.videoWidth,v.videoHeight).then(r=>fine(null,r),fine); };
    v.src=url;
  });
}
async function coversFromImage(file){ const b=await createImageBitmap(file); try{ return await coversFrom(b,b.width,b.height); } finally { if(b.close) b.close(); } }

function Ic({n,s=18,c="currentColor",fill="none"}){
  const P={
    search:'<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    plus:'<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    x:'<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    menu:'<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    edit:'<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    trash:'<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    play:'<polygon points="6 3 20 12 6 21 6 3"/>',
    cal:'<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
    lock:'<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock:'<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    mail:'<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 5L2 7"/>',
    phone:'<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    ext:'<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    link:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    undo:'<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
    redo:'<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/>',
    alignLeft:'<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/>',
    alignCenter:'<line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/>',
    alignRight:'<line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/>',
    alignJustify:'<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
    set:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    ig:'<rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>',
    fb:'<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
    yt:'<path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/><polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"/>',
    tk:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    th:'<circle cx="12" cy="12" r="9.5"/><path d="M16.2 9.2c-.7-2-2.2-3.1-4.2-3.1-3.1 0-4.7 2.6-4.7 6.1s1.6 6 4.7 6c2.1 0 3.5-1.2 3.5-3.1 0-1.9-1.4-3.1-3.3-3.1-1.3 0-2.1.6-2.1 1.6s.8 1.5 1.8 1.5"/>'
  };
  // aria-hidden: l'icona e' decorativa, il nome del comando lo porta
  // l'aria-label del bottone che la contiene. Senza, lo screen reader
  // annuncia un elemento grafico senza nome in mezzo alla frase.
  return <svg width={s} height={s} viewBox="0 0 24 24" fill={fill} stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{__html:P[n]||""}} />;
}

function ytId(u){ if(!u)return null; const m=u.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/); return m?m[1]:null; }
function platform(u){ if(!u)return null; if(/tiktok\.com/.test(u))return"TikTok"; if(/instagram\.com/.test(u))return"Instagram"; if(/facebook\.com|fb\.watch/.test(u))return"Facebook"; if(/youtu/.test(u))return"YouTube"; if(/threads/.test(u))return"Threads"; return"Link"; }
function fmtDate(d){ if(!d)return""; try{return new Date(d).toLocaleDateString("it-IT",{day:"2-digit",month:"short",year:"numeric"});}catch(e){return d;} }
// Netlify Image CDN: ridimensiona e converte in WebP al volo. Richiede l'allowlist
// del dominio Supabase in netlify.toml (blocco [images]). In caso di errore, onImgErr
// riporta all'URL originale, cosi' il sito non si rompe mai.
function imgCDN(url,w){ if(!url||!/^https?:\/\//.test(url))return url||""; return "/.netlify/images?url="+encodeURIComponent(url)+"&w="+w+"&q=72&fm=webp"; }
function onImgErr(e,orig){ const t=e.target; if(t&&!t.dataset.fb){ t.dataset.fb="1"; t.src=orig; } }
const DEFAULT_INFO = { about:"",email:"",phone:"",tiktok:"",instagram:"",facebook:"",youtube:"",threads:"",logo_url:"",logo_cfg:{scale:1,x:50,y:50} };
const inStyle={width:"100%",boxSizing:"border-box",padding:"10px 12px",border:"1px solid "+C.line,borderRadius:10,fontSize:14.5,fontFamily:"Barlow",color:C.navy,outline:"none",background:C.cream};
const labStyle={fontSize:13,fontWeight:700,color:C.navy,marginBottom:5,display:"block"};

// ====== ROUTING: link diretto per articolo e per argomento ======
function articlePath(item){ return "/articolo/"+item.id+"/"+slugify(item.title); }
function articleFullUrl(item){ return window.location.origin+articlePath(item); }
function topicPath(cat){ return "/argomento/"+encodeURIComponent(cat); }
function topicFullUrl(cat){ return window.location.origin+topicPath(cat); }
function serieFullUrl(s){ return window.location.origin+seriePath(s); }
function serieFromSlug(slug){ return SERIES.find(s=>slugify(s)===slug)||null; }
function serieFromAlias(seg){ return Object.keys(SERIE_ALIAS).find(s=>SERIE_ALIAS[s]==="/"+seg)||null; }
function parsePath(){ const p=(window.location.pathname||"/"); if(/^\/serie\/meteo\/?$/i.test(p)){ try{ history.replaceState(null,"","/meteo"); }catch(e){} return {name:"meteo"}; } if(meteoRoute(p)) return {name:"meteo"}; if(p.indexOf("/articolo/")===0){ const id=decodeURIComponent(p.slice("/articolo/".length).split("/")[0]); return {name:"article",id:id}; } if(p.indexOf("/autore/")===0){ const k=decodeURIComponent(p.slice("/autore/".length).split("/")[0]).toLowerCase(); if(AUTORI[k]) return {name:"page",page:"autore/"+k}; } if(p.indexOf("/argomento/")===0){ const cat=decodeURIComponent(p.slice("/argomento/".length).split("/")[0]); return {name:"topic",cat:cat}; } if(p.indexOf("/serie/")===0){ const s=serieFromSlug(decodeURIComponent(p.slice("/serie/".length).split("/")[0])); if(s) return {name:"serie",serie:s}; } const seg=p.replace(/^\/+|\/+$/g,""); const alias=seg?serieFromAlias(seg):null; if(alias){ return {name:"serie",serie:alias}; } if(seg==="archivio"){ return {name:"archivio"}; } if(seg==="newsletter"||seg==="contatti"||seg==="social"||seg==="numeri"||seg==="produzioni"){ return {name:"page",page:seg}; } if(seg&&STATIC_PAGES[seg]){ return {name:"page",page:seg}; } return {name:"home"}; }
function copyToClipboard(url,onOk,onFail){ (navigator.clipboard?navigator.clipboard.writeText(url):Promise.reject()).then(onOk).catch(()=>{ try{ window.prompt("Copia il link:",url); }catch(e){} if(onFail)onFail(); }); }

// ====== TESTO FORMATTATO (rich text) ======
function escapeHtml(s){ return (s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function plainToHtml(s){ return escapeHtml(s).replace(/\n/g,"<br>"); }
function htmlToText(html){ try{ const d=document.createElement("div"); d.innerHTML=html||""; return (d.textContent||d.innerText||"").replace(/\s+\n/g,"\n").trim(); }catch(e){ return ""; } }
function sanitizeHtml(html){ try{ const d=document.createElement("div"); d.innerHTML=html||""; d.querySelectorAll("script,style,iframe,object,embed,link,meta").forEach(n=>n.remove()); d.querySelectorAll("*").forEach(el=>{ Array.prototype.slice.call(el.attributes).forEach(a=>{ const n=a.name.toLowerCase(); if(n.indexOf("on")===0||((n==="href"||n==="src")&&/^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name); }); }); return d.innerHTML; }catch(e){ return escapeHtml(htmlToText(html)); } }
function hasRich(html){ const t=htmlToText(html); return !!(html&&html.trim())&&(/[<]/.test(html)); }

function App(){
  const [news,setNews]=useState([]);
  const [info,setInfo]=useState(DEFAULT_INFO);
  const [loading,setLoading]=useState(true);
  const [query,setQuery]=useState("");
  const [activeCat,setActiveCat]=useState("Tutte");
  const [activeSerie,setActiveSerie]=useState(null);
  const HOME_VETRINA=9, LIST_STEP=12;
  const [shown,setShown]=useState(LIST_STEP);
  const [token,setToken]=useState(()=>SESSION?SESSION.access_token:null);
  // Sessione ritrovata dopo una ricarica ma gia' scaduta: si rinnova subito,
  // e se il rinnovo non va si esce invece di mostrare pulsanti che falliscono.
  useEffect(()=>{ if(SESSION&&Date.now()>SESSION.expires_at-60000){ refreshSession().then(t=>setToken(t)).catch(()=>setToken(null)); } },[]);
  const [showForm,setShowForm]=useState(false);
  const [editing,setEditing]=useState(null);
  const [video,setVideo]=useState(null);
  const [showLogin,setShowLogin]=useState(false);
  const [showInfo,setShowInfo]=useState(false);
  const [showSpecial,setShowSpecial]=useState(false);
  const [toast,setToast]=useState("");
  const [view,setView]=useState("home");
  const [meteoPath,setMeteoPath]=useState(()=>window.location.pathname);
  const [menuOpen,setMenuOpen]=useState(false);
  const [articleId,setArticleId]=useState(null);
  const [full,setFull]=useState(null);
  // Lettore registrato: true se questo browser ha fatto l'accesso. Si parte
  // dal cookie-segnale; se il server dice che la sessione non vale piu'
  // (account cancellato, cookie scaduto) torna false.
  const [lettore,setLettore]=useState(haSessione);
  // Finestra di accesso: null chiusa, "menu" aperta dal pulsante Accedi,
  // "popup" aperta da sola in home dopo qualche secondo.
  const [accesso,setAccesso]=useState(null);
  const [tentativo,setTentativo]=useState(0);   // "Riprova" sul testo che non e' arrivato
  useEffect(()=>{ setShown(LIST_STEP); },[activeCat,activeSerie,query,view]);

  const adminGate=dispositivoRedazione();
  const admin=!!token;
  const giornalista=admin&&tokenRuolo(token)==="giornalista";
  const pieno=admin&&!giornalista;   // tu e il socio: tutti i poteri
  const [mieIds,setMieIds]=useState([]);
  useEffect(()=>{ if(!giornalista){ setMieIds([]); return; } const uid=tokenClaims(token).sub; if(uid) apiMyNewsIds(token,uid).then(setMieIds); },[token,giornalista,news]);
  const puoModificare=(item)=>pieno||(giornalista&&mieIds.indexOf(item.id)>=0);
  const note=(m)=>{ setToast(m); setTimeout(()=>setToast(""),3000); };

  useEffect(()=>{ (async()=>{ const [n,i]=await Promise.all([apiGetNews(),apiGetInfo()]); setNews(n); if(i)setInfo({...DEFAULT_INFO,...i,logo_cfg:i.logo_cfg||DEFAULT_INFO.logo_cfg}); setLoading(false); })(); },[]);

  const reloadNews=async()=>setNews(await apiGetNews());
  // Il testo integrale arriva da tre strade diverse, secondo chi legge:
  //   redazione -> direttamente da Supabase con il proprio accesso
  //   crawler   -> gia' nella pagina (CORPO_SSR), consegnato dal prerender
  //   lettore   -> dalla funzione articolo-completo, che controlla il cookie
  // Tutti gli altri ricevono l'articolo senza testo: ArticlePage mostra
  // l'anteprima e il modulo di accesso. completo:true segna chi ha il testo.
  useEffect(()=>{ let alive=true; if(!articleId){ setFull(null); return; } (async()=>{
    let a=null;
    if(token){ a=await apiGetArticleRedazione(token,articleId); if(a)a={...a,completo:true}; }
    else {
      a=await apiGetArticle(articleId);
      if(a&&CORPO_SSR&&String(CORPO_SSR.id)===String(a.id)) a={...a,body:CORPO_SSR.html,completo:true};
      // Le rubriche libere (TG, meteo) la funzione le consegna anche senza accesso.
      // Fino alla data di shared/apertura.js le consegna tutte a tutti.
      else if(a&&(lettore||isRubrica(a.serie)||tuttiAperti())){
        const c=await apiCorpo(articleId);
        if(c.status===200) a={...a,body:c.body,completo:true};
        else if(c.status===401){ if(alive&&lettore)setLettore(false); }
        // 403: e' dentro ma non e' (piu') iscritto alla newsletter.
        else if(c.status===403) a={...a,serveNewsletter:true};
        else a={...a,erroreCorpo:true};
      }
    }
    if(alive)setFull(a);
  })(); return ()=>{ alive=false; }; },[articleId,token,lettore,tentativo]);
  // L'editor ha bisogno del testo completo, che nella lista non c'e' piu'.
  // Se il testo non arriva NON si apre l'editor con la scheda della lista:
  // la lista non ha body, e salvando si cancellerebbe l'articolo.
  const openEditor=async(i)=>{ const f=await apiGetArticleRedazione(token,i.id); if(!f||f.body===undefined){ alert("Non riesco a caricare il testo dell'articolo. Controlla la connessione o rifai l'accesso, poi riprova: l'editor non si apre per non salvare un articolo vuoto."); return; } setEditing(f); setShowForm(true); };
  const saveItem=async(item)=>{ try{ const {id,...rest}=item; if(id)await apiUpdNews(token,id,rest); else await apiAddNews(token,rest); await reloadNews(); setTentativo(t=>t+1); setShowForm(false); setEditing(null); note("Salvato."); }catch(e){ const m=String(e.message||e); if(m.indexOf("Sessione scaduta")===0) setShowLogin(true); alert("Errore nel salvataggio:\n\n"+m); } };
  const removeItem=async(id)=>{ try{ await apiDelNews(token,id); await reloadNews(); note("Eliminato."); }catch(e){ alert("Errore:\n\n"+(e.message||e)); } };
  const saveInfo=async(next)=>{ try{ const {id,...rest}=next; const r=await apiUpdInfo(token,rest); setInfo({...DEFAULT_INFO,...r}); setShowInfo(false); note("Aggiornato."); }catch(e){ const m=String(e.message||e); if(m.indexOf("Sessione scaduta")===0) setShowLogin(true); alert("Errore salvataggio:\n\n"+m); } };
  const saveLogo=async(url,cfg)=>{ try{ const r=await apiUpdInfo(token,{logo_url:url,logo_cfg:cfg}); setInfo(p=>({...p,logo_url:r.logo_url,logo_cfg:r.logo_cfg})); }catch(e){ alert("Errore logo:\n\n"+(e.message||e)); } };
  const sendNewsletter=async()=>{
    const call=(dry)=>authed(token,t=>fetch("/.netlify/functions/send-digest",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+t},body:JSON.stringify({dry})}));
    try{
      let r=await call(true); let d=await r.json();
      if(!r.ok) throw new Error(d.message||"Errore anteprima");
      if(d.articles===0){ alert("Nessun articolo nuovo dall'ultimo invio: la newsletter non partirebbe vuota."); return; }
      if(d.recipients===0){ alert("Nessun iscritto confermato al momento."); return; }
      const daFare=(d.remaining!=null)?d.remaining:d.recipients;
      if(daFare===0){ alert("Questa newsletter è già stata inviata a tutti gli iscritti."); return; }
      if(!window.confirm("Newsletter pronta:\n\n• "+d.articles+" articoli (dal "+new Date(d.since).toLocaleDateString("it-IT")+")\n• "+daFare+" iscritti da servire\n\nInviare adesso?")) return;
      // L'invio parte a blocchi: una funzione serverless ha pochi secondi, e
      // provare a servire tutta la lista in una volta la farebbe scadere a
      // meta' strada. Richiamiamo finche' non dice di aver finito; chi ha
      // gia' ricevuto viene saltato dal server, quindi nessuno riceve due
      // volte nemmeno se questo giro si interrompe.
      let inviate=0, fallite=0, giri=0;
      for(;;){
        r=await call(false); d=await r.json();
        if(!r.ok) throw new Error(d.message||"Errore invio");
        if(!d.sent){ alert("Invio non eseguito: "+(d.reason||"?")); return; }
        inviate+=d.delivered||0; fallite+=d.failed||0;
        if(d.done) break;
        // Nessun invio riuscito in tutto il blocco: e' un guasto (chiave
        // Brevo, quota, rete), non un rallentamento. Inutile insistere.
        if(!d.delivered) throw new Error("Nessun invio riuscito su "+d.failed+" tentativi: controlla la chiave Brevo e la quota. Gli iscritti già serviti non riceveranno doppioni.");
        if(++giri>200) throw new Error("Invio fermato per sicurezza dopo "+inviate+" iscritti. Ripremi il pulsante per completare: chi ha già ricevuto viene saltato.");
        note("Invio in corso… "+inviate+" serviti, "+d.remaining+" da fare.");
      }
      note("Newsletter inviata a "+inviate+" iscritti"+(fallite?" ("+fallite+" falliti)":"")+".");
    }catch(e){ const m=String(e.message||e); if(/JWT|Sessione scaduta/i.test(m)) setShowLogin(true); alert("Newsletter:\n\n"+m); }
  };
  // Accesso del lettore riuscito (da qualunque punto: articolo, popup, menu,
  // pagina newsletter). Cambiare "lettore" fa ripartire la lettura
  // dell'articolo aperto, che questa volta arriva intero.
  const entrato=(d)=>{
    setLettore(true); setAccesso(null);
    traccia("accesso_completato");
    const nl=d&&d.newsletter;
    note(nl==="iscritto"?"Fatto: sei dentro e sei iscritto alla newsletter.":nl==="gia_iscritto"?"Fatto: sei dentro. Eri già iscritto alla newsletter.":nl==="errore"?"Sei dentro. L'iscrizione alla newsletter non è riuscita: aprendo un articolo puoi completarla con un clic.":"Fatto: buona lettura.");
  };
  const esci=async()=>{ setMenuOpen(false); await apiLettore("esci"); setLettore(false); note("Sei uscito."); };
  const eliminaAccount=async()=>{
    setMenuOpen(false);
    if(!window.confirm("Vuoi cancellare il tuo account?\n\n"+(tuttiAperti()?"":"Per leggere di nuovo gli articoli interi dovrai registrarti un'altra volta. ")+"La newsletter, se la ricevi, resta attiva: per disiscriverti usa il link in fondo a ogni email.")) return;
    const r=await apiLettore("elimina");
    if(r.ok||r.status===401){ setLettore(false); note("Account cancellato."); }
    else alert("Non siamo riusciti a cancellare l'account. Riprova tra poco o scrivici a redazione@iattualita.it.");
  };

  // Popup in home: compare da solo dopo qualche secondo, una volta per
  // sessione, e non torna per una settimana se lo chiudi. Solo in home, mai
  // sugli articoli: li' il modulo sta gia' dove il testo si interrompe, e un
  // popup che copre la pagina appena arrivati da Google viene penalizzato
  // nei risultati da mobile.
  const POPUP_SECONDI=8, POPUP_PAUSA_GIORNI=7;
  useEffect(()=>{
    if(view!=="home"||lettore||admin||adminGate||accesso) return;
    let visto=false;
    try{ visto=sessionStorage.getItem("iatt_popup_visto")==="1"; }catch(e){}
    try{ const t=Number(localStorage.getItem("iatt_popup_chiuso")||0); if(t&&Date.now()-t<POPUP_PAUSA_GIORNI*864e5) visto=true; }catch(e){}
    if(visto) return;
    const timer=setTimeout(()=>{
      if(showForm||showLogin||showInfo||showSpecial||video) return;
      try{ sessionStorage.setItem("iatt_popup_visto","1"); }catch(e){}
      setAccesso("popup"); traccia("popup_mostrato");
    },POPUP_SECONDI*1000);
    return ()=>clearTimeout(timer);
  },[view,lettore,admin,adminGate,accesso,showForm,showLogin,showInfo,showSpecial,video]);
  const chiudiAccesso=()=>{ if(accesso==="popup"){ try{ localStorage.setItem("iatt_popup_chiuso",String(Date.now())); }catch(e){} traccia("popup_chiuso"); } setAccesso(null); };

  // Promemoria a chi si e' iscritto ma non ha confermato: una volta sola per
  // indirizzo (send-promemoria.js, migrazione 008). Stesso schema a blocchi
  // della newsletter: si richiama finche' non ha finito.
  const sendPromemoria=async()=>{
    const call=(dry)=>authed(token,t=>fetch("/.netlify/functions/send-promemoria",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+t},body:JSON.stringify({dry})}));
    try{
      let r=await call(true); let d=await r.json();
      if(!r.ok) throw new Error(d.message||"Errore");
      if(!d.daServire){ alert("Nessuno da avvisare: tutti gli iscritti in attesa hanno già ricevuto il promemoria, oppure non ce ne sono."); return; }
      if(!window.confirm("Promemoria di conferma:\n\n• "+d.daServire+" iscritti non hanno mai confermato e non hanno ancora ricevuto il promemoria\n• ricevono UNA email con il link per confermare, nessun contenuto della newsletter\n• non lo riceveranno mai una seconda volta\n\nInviare adesso?")) return;
      let inviate=0, fallite=0, giri=0;
      for(;;){
        r=await call(false); d=await r.json();
        if(!r.ok) throw new Error(d.message||"Errore invio");
        inviate+=d.delivered||0; fallite+=d.failed||0;
        if(d.done) break;
        if(!d.delivered&&!d.failed) break;
        if(++giri>200) throw new Error("Fermato per sicurezza dopo "+inviate+" promemoria. Ripremi il pulsante per completare.");
        note("Promemoria in corso… "+inviate+" inviati, "+d.remaining+" da fare.");
      }
      note("Promemoria inviato a "+inviate+" iscritti"+(fallite?" ("+fallite+" non riusciti)":"")+".");
    }catch(e){ const m=String(e.message||e); if(/JWT|Sessione scaduta/i.test(m)) setShowLogin(true); alert("Promemoria:\n\n"+m); }
  };
  const doLogin=async(email,password)=>{ const d=await apiLogin(email,password); setToken(setSession(d)); setShowLogin(false); note("Bentornato in redazione."); };
  const logout=()=>{ chiudiSessione(); setToken(null); note("Uscito dalla redazione."); };

  const go=(v,anchor)=>{ setMenuOpen(false); if(window.location.pathname!=="/"){ history.pushState(null,"","/"+(window.location.search||"")); } setArticleId(null); setActiveSerie(null); if(v==="home")setActiveCat("Tutte"); setView(v); if(v==="home"&&anchor){ setTimeout(()=>{const el=document.getElementById(anchor); if(el)el.scrollIntoView({behavior:"smooth"});},40);} else { window.scrollTo(0,0);} };
  const openArticle=(item)=>{ history.pushState(null,"",articlePath(item)); setArticleId(item.id); setView("article"); window.scrollTo(0,0); };
  const openPage=(slug)=>{ setMenuOpen(false); history.pushState(null,"","/"+slug); setArticleId(null); setActiveSerie(null); setView(slug); window.scrollTo(0,0); };
  const openTopic=(cat)=>{ setMenuOpen(false); if(cat==="Tutte"){ if(window.location.pathname!=="/"){ history.pushState(null,"","/"+(window.location.search||"")); } setActiveCat("Tutte"); } else { history.pushState(null,"",topicPath(cat)); setActiveCat(cat); } setArticleId(null); setActiveSerie(null); setView("home"); window.scrollTo(0,0); };
  const navMeteo=(href)=>{ setMenuOpen(false); if(window.location.pathname!==href) history.pushState(null,"",href); setArticleId(null); setActiveSerie(null); setMeteoPath(href); setView("meteo"); window.scrollTo(0,0); };
  const openSerie=(s)=>{ if(s==="Meteo") return navMeteo("/meteo"); setMenuOpen(false); history.pushState(null,"",seriePath(s)); setArticleId(null); setActiveCat("Tutte"); setQuery(""); setActiveSerie(s); setView("serie"); window.scrollTo(0,0); };
  const openArchive=()=>{ setMenuOpen(false); history.pushState(null,"","/archivio"); setArticleId(null); setActiveSerie(null); setActiveCat("Tutte"); setQuery(""); setView("archivio"); window.scrollTo(0,0); };
  const copyArticleLink=(item)=>copyToClipboard(articleFullUrl(item),()=>note("Link articolo copiato negli appunti."));
  const copyTopicLink=(cat)=>copyToClipboard(topicFullUrl(cat),()=>note("Link argomento copiato negli appunti."));
  const copySerieLink=(s)=>copyToClipboard(serieFullUrl(s),()=>note("Link serie copiato negli appunti."));
  useEffect(()=>{ if(window.location.hash && /^#\/(articolo|argomento|serie)\//.test(window.location.hash)){ try{ history.replaceState(null,"",window.location.hash.slice(1)); }catch(e){} } const apply=()=>{ const r=parsePath(); const back=(v)=>(v==="article"||v==="serie")?"home":v; if(r.name==="meteo"){ setArticleId(null); setActiveSerie(null); setMeteoPath(window.location.pathname); setView("meteo"); } else if(r.name==="article"){ setArticleId(r.id); setView("article"); } else if(r.name==="serie"){ const cp=seriePath(r.serie); if(window.location.pathname!==cp){ try{ history.replaceState(null,"",cp); }catch(e){} } setArticleId(null); setActiveCat("Tutte"); setActiveSerie(r.serie); setView("serie"); } else if(r.name==="topic"){ setArticleId(null); setActiveSerie(null); setActiveCat(r.cat); setView(back); } else if(r.name==="page"){ setArticleId(null); setActiveSerie(null); setView(r.page); } else if(r.name==="archivio"){ setArticleId(null); setActiveSerie(null); setActiveCat("Tutte"); setView("archivio"); } else { setArticleId(null); setActiveSerie(null); setActiveCat("Tutte"); setView(back); } }; apply(); window.addEventListener("popstate",apply); return ()=>window.removeEventListener("popstate",apply); },[]);

  // SEO delle pagine serie: titolo, description e canonical dedicati, come per
  // le pagine statiche. Senza questo /podcast erediterebbe i meta della home.
  useEffect(()=>{
    if(view!=="serie"||!activeSerie) return;
    const d=SERIE_META[activeSerie]||{};
    document.title=d.title||(activeSerie+" · Iattualità");
    let m=document.querySelector('meta[name="description"]');
    if(!m){ m=document.createElement("meta"); m.setAttribute("name","description"); document.head.appendChild(m); }
    m.setAttribute("content",d.desc||"");
    const c=document.querySelector('link[rel="canonical"]');
    if(c)c.setAttribute("href","https://iattualita.it"+seriePath(activeSerie));
    return ()=>{ document.title="Iattualità · Notizie verificate con i dati"; const cc=document.querySelector('link[rel="canonical"]'); if(cc)cc.setAttribute("href","https://iattualita.it/"); };
  },[view,activeSerie]);

  const filtered=news
    .filter(n=> view!=="serie" ? true : (n.serie===activeSerie))
    .filter(n=>activeCat==="Tutte"||n.category===activeCat)
    .filter(n=>{ if(!query.trim())return true; const q=query.toLowerCase(); return (n.title||"").toLowerCase().includes(q)||(n.subtitle||"").toLowerCase().includes(q)||(n.anteprima||"").toLowerCase().includes(q)||(n.category||"").toLowerCase().includes(q); });
  const featured=filtered.find(n=>n.featured)||filtered[0];
  const rest=filtered.filter(n=>featured&&n.id!==featured.id);
  // La card della lista basta per titolo, cover e sottotitolo: si mostra subito.
  // Il body arriva con una seconda richiesta e sostituisce l'oggetto parziale.
  const base=articleId?(news.find(n=>String(n.id)===String(articleId))||null):null;
  const article=articleId?((full&&String(full.id)===String(articleId))?{...base,...full}:base):null;

  const menuItem={textAlign:"left",background:"none",border:"none",color:C.navy,fontSize:16,fontWeight:600,fontFamily:"Barlow",padding:"13px 8px",borderRadius:8,cursor:"pointer"};

  return (
    <div style={{fontFamily:"Barlow, sans-serif",background:C.cream,minHeight:"100vh",color:C.navy}}>
      {/* Prima voce raggiunta col tab: permette di saltare intestazione e
          menu invece di attraversarli a ogni pagina. Invisibile col mouse,
          compare solo quando riceve il focus (stile in index.html). */}
      <a href="#contenuto" className="salta-al-contenuto">Salta al contenuto</a>
      <header style={{background:C.card,borderBottom:"1px solid "+C.line,position:"sticky",top:0,zIndex:20}}>
        <div style={{maxWidth:980,margin:"0 auto",padding:"12px 14px",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
          <Logo info={info} admin={pieno} token={token} onSaveLogo={saveLogo} onHome={()=>go("home","top")} />
          <div style={{flex:1}}/>
          {admin&&<button onClick={()=>{setEditing(null);setShowForm(true);}} style={{display:"flex",alignItems:"center",background:C.blue,color:"#fff",border:"none",borderRadius:10,padding:"9px 12px",fontWeight:700,fontSize:14,cursor:"pointer",flexShrink:0}}><Ic n="plus" s={17} c="#fff"/><span className="btn-label" style={{marginLeft:6}}>Aggiungi</span></button>}
          {!admin&&!lettore&&<button onClick={()=>{ setMenuOpen(false); setAccesso("menu"); traccia("accedi_cliccato"); }} style={{display:"flex",alignItems:"center",gap:6,background:C.navy,color:"#fff",border:"none",borderRadius:10,height:40,padding:"0 14px",fontWeight:700,fontSize:14,cursor:"pointer",flexShrink:0,fontFamily:"Barlow"}}><Ic n="lock" s={15} c="#fff"/>Accedi</button>}
          {(adminGate||admin)&&<button onClick={()=> admin? logout() : setShowLogin(true)} aria-label={admin?"Esci dalla redazione":"Accesso redazione"} title={admin?"Esci":"Accesso redazione"} style={{display:"flex",alignItems:"center",justifyContent:"center",background:admin?C.navy:C.cream,color:admin?"#fff":C.gray,border:"1px solid "+(admin?C.navy:C.line),borderRadius:10,width:40,height:40,cursor:"pointer",flexShrink:0}}><Ic n={admin?"unlock":"lock"} s={16} c={admin?"#fff":C.gray}/></button>}
          <button onClick={()=>setMenuOpen(o=>!o)} aria-label={menuOpen?"Chiudi il menu":"Apri il menu"} aria-expanded={menuOpen} title="Menu" style={{display:"flex",alignItems:"center",justifyContent:"center",background:C.cream,color:C.navy,border:"1px solid "+C.line,borderRadius:10,width:40,height:40,cursor:"pointer",flexShrink:0}}><Ic n={menuOpen?"x":"menu"} s={19} c={C.navy}/></button>
          {menuOpen&&<nav style={{flexBasis:"100%",display:"flex",flexDirection:"column",gap:2,paddingTop:6,marginTop:6,borderTop:"1px solid "+C.line}}>
            <button onClick={()=>go("home","top")} style={menuItem}>News</button>
            <button onClick={()=>openSerie("TG")} style={menuItem}>TG del venerdì</button>
            <button onClick={()=>navMeteo("/meteo")} style={menuItem}>Meteo</button>
            <button onClick={()=>openSerie("Podcast")} style={menuItem}>Podcast</button>
            <button onClick={openArchive} style={menuItem}>Archivio</button>
            <button onClick={()=>openPage("chi-siamo")} style={menuItem}>Chi siamo</button>
            {/* openPage e non go: go riporta l'URL a "/", e queste due pagine
                resterebbero senza indirizzo proprio — non linkabili, non
                condivisibili, invisibili a Google, e perse a ogni ricarica. */}
            <button onClick={()=>openPage("social")} style={menuItem}>Social</button>
            <button onClick={()=>openPage("numeri")} style={menuItem}>I nostri numeri</button>
            <button onClick={()=>openPage("produzioni")} style={menuItem}>Produzioni video</button>
            <button onClick={()=>openPage("contatti")} style={menuItem}>Contatti</button>
            <button onClick={()=>openPage("newsletter")} style={menuItem}>Newsletter</button>
            {!admin&&(lettore
              ? <React.Fragment>
                  <div style={{borderTop:"1px solid "+C.line,margin:"6px 0 2px"}}/>
                  <button onClick={esci} style={menuItem}>Esci</button>
                  <button onClick={eliminaAccount} style={{...menuItem,fontSize:14,color:C.gray}}>Cancella il mio account</button>
                </React.Fragment>
              : <button onClick={()=>{ setMenuOpen(false); setAccesso("menu"); }} style={menuItem}>Accedi o iscriviti</button>)}
          </nav>}
        </div>
      </header>

      {/* Bersaglio del collegamento "Salta al contenuto". tabIndex -1 lo rende
          raggiungibile dal focus via programma senza inserirlo nel giro del
          tab: chi salta qui riprende a tabulare dal contenuto, non da capo. */}
      <div id="contenuto" tabIndex={-1} style={{outline:"none"}}>
      {view==="article" ? <ArticlePage item={article} news={news} onOpen={openArticle} loading={loading} onBack={()=>go("home","top")} onCopy={copyArticleLink} note={note} onTopic={openTopic} lettore={lettore} onEntrato={entrato} onRiprova={()=>setTentativo(t=>t+1)} onPage={openPage} onSerie={openSerie} onEdit={article&&admin&&puoModificare(article)?()=>openEditor(article):null}/> : view==="meteo" ? <MeteoPage path={meteoPath} onNav={navMeteo}/>
 : view==="contatti" ? <ContactPage info={info}/> : view==="social" ? <SocialPage info={info}/> : view==="numeri" ? <NumeriPage info={info} pieno={pieno} token={token} note={note} onPage={openPage}/> : view==="produzioni" ? <ProduzioniPage news={news} onOpen={openArticle} onPage={openPage} onSerie={openSerie}/> : view==="newsletter" ? <NewsletterPage lettore={lettore} onEntrato={entrato} onSessioneScaduta={()=>setLettore(false)} onPage={openPage}/> : view.indexOf("autore/")===0 ? <AutorePage slug={view.slice(7)} news={news} loading={loading} onOpen={openArticle} onPage={openPage}/> : STATIC_PAGES[view] ? <StaticPage page={view} info={info} onPage={openPage}/> : (
      <main id="top" style={{maxWidth:980,margin:"0 auto",padding:"16px"}}>
        {view==="archivio"&&<div style={{marginBottom:14}}><div style={{fontFamily:"Anton",fontSize:26,color:C.navy}}>Archivio</div><div style={{fontSize:14,color:C.gray}}>Tutti gli articoli di Iattualità. Cerca o filtra per argomento.</div></div>}
        {view==="serie"&&activeSerie&&<div style={{marginBottom:16,background:C.card,border:"1px solid "+C.line,borderRadius:12,padding:"14px 16px"}}>
          <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
            <span style={{background:RUBRICA_COL[activeSerie]||C.navy,color:"#fff",fontSize:10.5,fontWeight:800,padding:"3px 9px",borderRadius:6,textTransform:"uppercase",letterSpacing:.5}}>{isRubrica(activeSerie)?RUBRICHE[activeSerie].giorno:"Serie"}</span>
            <h1 style={{fontFamily:"Anton",fontSize:26,color:C.navy,margin:0,fontWeight:400,letterSpacing:.3}}>{isRubrica(activeSerie)?<NomeRubrica serie={activeSerie}/>:activeSerie}</h1>
            <span style={{fontSize:13,color:C.gray}}>{filtered.length} {isRubrica(activeSerie)?(filtered.length===1?"edizione":"edizioni"):(filtered.length===1?"articolo":"articoli")}</span>
          </div>
          <p style={{fontSize:14.5,color:C.navySoft,lineHeight:1.55,margin:"8px 0 0",maxWidth:720}}>{(SERIE_META[activeSerie]||{}).intro||("Tutti gli articoli della serie "+activeSerie+".")}</p>
          <button onClick={()=>copySerieLink(activeSerie)} style={{display:"inline-flex",alignItems:"center",gap:6,marginTop:12,background:C.cream,color:C.navy,border:"1px solid "+C.line,borderRadius:10,padding:"8px 12px",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"Barlow"}}><Ic n="link" s={15} c={C.navy}/> Copia link serie</button>
        </div>}
        <div style={{display:"flex",alignItems:"center",gap:8,background:C.card,border:"1px solid "+C.line,borderRadius:12,padding:"10px 14px",marginBottom:14}}>
          <Ic n="search" s={18} c={C.gray}/>
          <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Cerca tra le news…" aria-label="Cerca tra le news" style={{border:"none",outline:"none",flex:1,fontSize:15,fontFamily:"Barlow",background:"transparent",color:C.navy,minWidth:0}}/>
          {query&&<span onClick={()=>setQuery("")} style={{cursor:"pointer",display:"flex"}}><Ic n="x" s={17} c={C.gray}/></span>}
        </div>
        {view!=="serie"&&<div style={{display:"flex",gap:8,overflowX:"auto",paddingBottom:6,marginBottom:16}}>
          {["Tutte","Meteo",...CATEGORIES].map(c=>{ const on=activeCat===c; const href=c==="Tutte"?"/":c==="Meteo"?"/meteo":topicPath(c); return <a key={c} href={href} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0) return; e.preventDefault(); if(c==="Meteo") navMeteo("/meteo"); else openTopic(c); }} style={{whiteSpace:"nowrap",border:"1px solid "+(on?C.navy:C.line),background:on?C.navy:C.card,color:on?"#fff":C.navySoft,borderRadius:999,padding:"7px 14px",fontSize:13,fontWeight:600,cursor:"pointer",textDecoration:"none",fontFamily:"Barlow"}}>{c}</a>; })}
        </div>}
        {activeCat!=="Tutte"&&!query&&<div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap",background:C.card,border:"1px solid "+C.line,borderRadius:12,padding:"10px 14px",marginBottom:16}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}><Pill c={activeCat}/><span style={{fontFamily:"Anton",fontSize:18,color:C.navy}}>{activeCat}</span><span style={{fontSize:13,color:C.gray}}>{filtered.length} {filtered.length===1?"articolo":"articoli"}</span></div>
          <button onClick={()=>copyTopicLink(activeCat)} style={{display:"inline-flex",alignItems:"center",gap:6,background:C.cream,color:C.navy,border:"1px solid "+C.line,borderRadius:10,padding:"8px 12px",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"Barlow"}}><Ic n="link" s={15} c={C.navy}/> Copia link argomento</button>
        </div>}
        {loading? <Scheletro n={HOME_VETRINA}/>
          : filtered.length===0&&view==="serie"&&isRubrica(activeSerie)&&!query? <div style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:"28px 20px",textAlign:"center"}}><div style={{fontFamily:"Anton",fontSize:22,color:C.navy,marginBottom:6}}>La prima edizione è in arrivo</div><p style={{color:C.navySoft,fontSize:15,margin:0}}>{RUBRICHE[activeSerie].giorno} un nuovo video su Iattualità. Torna a trovarci!</p></div>
          : filtered.length===0? <Empty admin={admin} gate={adminGate} hasNews={news.length>0} onAdd={()=>{setEditing(null);setShowForm(true);}} onLogin={()=>setShowLogin(true)}/>
          : (()=>{
              const isVetrina = view!=="archivio" && view!=="serie" && activeCat==="Tutte" && !query;
              if(isVetrina){
                const vetrina = rest.slice(0, HOME_VETRINA);
                return <React.Fragment>
                  {featured&&<Card item={featured} big admin={admin} canEdit={puoModificare} canDelete={pieno} onOpen={openArticle} onCopy={copyArticleLink} onPlay={setVideo} onEdit={openEditor} onDelete={removeItem}/>}
                  <div style={{display:"flex",flexWrap:"wrap",gap:14,marginTop:16}}>
                    {vetrina.map(n=><div key={n.id} style={{flex:"1 1 270px",minWidth:0,display:"flex",flexDirection:"column"}}><Card item={n} admin={admin} canEdit={puoModificare} canDelete={pieno} onOpen={openArticle} onCopy={copyArticleLink} onPlay={setVideo} onEdit={openEditor} onDelete={removeItem}/></div>)}
                  </div>
                  {/* Sotto le schede, non sopra: la home pre-renderizzata non ha
                      questa striscia, e inserita in alto farebbe saltare la pagina. */}
                  <RubricheStrip news={news} onSerie={openSerie}/>
                  {rest.length>HOME_VETRINA&&<a href="/archivio" onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0) return; e.preventDefault(); openArchive(); }} style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8,marginTop:22,background:C.navy,color:"#fff",borderRadius:12,padding:"14px 18px",fontSize:15,fontWeight:700,textDecoration:"none",fontFamily:"Barlow"}}>Vedi tutti gli articoli nell'archivio <Ic n="enter" s={16} c="#fff"/></a>}
                </React.Fragment>;
              }
              // Rubrica (TG, meteo) senza ricerca in corso: l'ultima edizione in
              // grande con il video, sotto l'archivio delle precedenti.
              const rubrica = view==="serie" && isRubrica(activeSerie) && !query;
              const base = rubrica ? filtered.slice(1) : filtered;
              const list = base.slice(0, shown);
              return <React.Fragment>
                {rubrica&&<RubricaHero item={filtered[0]} onOpen={openArticle}/>}
                {rubrica&&list.length>0&&<div style={{fontFamily:"Anton",fontSize:21,color:C.navy,margin:"26px 0 0",fontWeight:400,letterSpacing:.2}}>Edizioni precedenti</div>}
                <div style={{display:"flex",flexWrap:"wrap",gap:14,marginTop:16}}>
                  {list.map(n=><div key={n.id} style={{flex:"1 1 270px",minWidth:0,display:"flex",flexDirection:"column"}}><Card item={n} admin={admin} canEdit={puoModificare} canDelete={pieno} onOpen={openArticle} onCopy={copyArticleLink} onPlay={setVideo} onEdit={openEditor} onDelete={removeItem}/></div>)}
                </div>
                {base.length>shown&&<div style={{display:"flex",justifyContent:"center",marginTop:22}}><button onClick={()=>setShown(s=>s+LIST_STEP)} style={{background:C.card,color:C.navy,border:"1px solid "+C.line,borderRadius:12,padding:"12px 24px",fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"Barlow"}}>Mostra altri ({base.length-shown})</button></div>}
              </React.Fragment>;
            })()}
      </main>
      )}
      </div>

      <SiteFooter info={info} admin={admin} pieno={pieno} onEdit={()=>setShowInfo(true)} onPage={openPage} onSendNewsletter={sendNewsletter} onPromemoria={sendPromemoria} onSpecial={()=>setShowSpecial(true)}/>

      {showForm&&admin&&<NewsForm initial={editing} defaultSerie={!editing&&view==="serie"&&isRubrica(activeSerie)?activeSerie:""} token={token} onClose={()=>{setShowForm(false);setEditing(null);}} onSave={saveItem}/>}
      {showSpecial&&admin&&<SpecialForm token={token} note={note} onClose={()=>setShowSpecial(false)} onSessionDead={()=>setShowLogin(true)}/>}
      {showInfo&&pieno&&<InfoModal initial={info} onClose={()=>setShowInfo(false)} onSave={saveInfo}/>}
      {video&&<VideoModal item={video} onClose={()=>setVideo(null)}/>}
      {showLogin&&<LoginModal onClose={()=>setShowLogin(false)} onLogin={doLogin}/>}
      {accesso&&!lettore&&<AccessoModal variante={accesso} onClose={chiudiAccesso} onEntrato={entrato} onPage={(k)=>{ setAccesso(null); openPage(k); }}/>}

      {toast&&<div style={{position:"fixed",bottom:20,left:"50%",transform:"translateX(-50%)",background:C.navy,color:"#fff",padding:"11px 18px",borderRadius:10,fontSize:14,fontWeight:600,zIndex:80,maxWidth:"90vw",textAlign:"center"}}>{toast}</div>}
      <style>{`*{box-sizing:border-box}*::-webkit-scrollbar{height:6px;width:6px}*::-webkit-scrollbar-thumb{background:${C.line};border-radius:3px}html{scroll-behavior:smooth}html,body{margin:0;padding:0;width:100%;max-width:100%;overflow-x:hidden;overflow-x:clip}img,iframe,video{max-width:100%}@media(max-width:560px){.tagline{display:none}.btn-label{display:none}}.article-body h2{font-family:Anton;font-weight:400;font-size:24px;color:${C.navy};margin:22px 0 8px;line-height:1.15}.article-body h3{font-family:Anton;font-weight:400;font-size:19px;color:${C.navy};margin:18px 0 6px;line-height:1.2}.article-body p{margin:0 0 14px}.article-body ul,.article-body ol{margin:0 0 14px;padding-left:22px}.article-body li{margin:4px 0}.article-body a{color:${C.blueDeep};font-weight:600}.article-body blockquote{border-left:4px solid ${C.amber};margin:16px 0;padding:8px 16px;color:${C.navy};font-style:italic;background:${C.cream};border-radius:0 8px 8px 0}.article-body hr{border:none;border-top:1px solid ${C.line};margin:22px 0}.article-body img{border-radius:12px;margin:8px 0}.article-body b,.article-body strong{color:${C.navy}}.rich-input:empty:before{content:"Scrivi qui l'articolo…";color:${C.gray}}.rich-input p{margin:0 0 12px}.rich-input h2{font-family:Anton;font-weight:400;font-size:22px;color:${C.navy};margin:14px 0 6px}.rich-input h3{font-family:Anton;font-weight:400;font-size:18px;color:${C.navy};margin:12px 0 6px}.rich-input ul,.rich-input ol{padding-left:22px}.rich-input a{color:${C.blueDeep}}.rich-input blockquote{border-left:4px solid ${C.amber};margin:12px 0;padding:6px 14px;font-style:italic;background:#fff;border-radius:0 8px 8px 0}.rich-input hr{border:none;border-top:1px solid ${C.line};margin:16px 0}`}</style>
    </div>
  );
}

function Logo({info,admin,token,onSaveLogo,onHome}){
  const [adjust,setAdjust]=useState(false);
  const [busy,setBusy]=useState(false);
  const cfg=info.logo_cfg||DEFAULT_INFO.logo_cfg;
  const upload=async(e)=>{ const f=e.target.files&&e.target.files[0]; if(!f)return; setBusy(true); try{ const url=await apiUpload(token,f,"logo"); await onSaveLogo(url,cfg); }catch(err){ alert("Errore caricamento logo:\n\n"+(err.message||err)); } setBusy(false); };
  const Word=()=>(<div onClick={onHome} style={{lineHeight:1.1,cursor:"pointer"}}><div style={{fontFamily:"Anton",fontSize:21,letterSpacing:.3}}><span style={{color:C.blue}}>IA</span><span style={{color:C.navy}}>ttualità</span></div><div className="tagline" style={{fontSize:9.5,color:C.gray,marginTop:3}}>Notizie verificate con i dati</div></div>);
  const Box=()=> info.logo_url? <div onClick={onHome} style={{width:44,height:44,borderRadius:10,background:"#fff",flexShrink:0,border:"1px solid "+C.line,overflow:"hidden",cursor:"pointer",backgroundImage:"url("+imgCDN(info.logo_url,400)+")",backgroundRepeat:"no-repeat",backgroundSize:(cfg.scale*100)+"%",backgroundPosition:cfg.x+"% "+cfg.y+"%"}}/> : null;

  if(!admin) return <div style={{display:"flex",alignItems:"center",gap:10}}><Box/><Word/></div>;
  return (
    <div style={{display:"flex",alignItems:"center",gap:10,position:"relative"}}>
      {info.logo_url? <Box/> : <label style={{width:44,height:44,borderRadius:10,background:"#fff",border:"2px dashed "+C.line,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,cursor:"pointer"}}><Ic n="plus" s={20} c={C.blue}/><input type="file" accept="image/*" onChange={upload} style={{display:"none"}}/></label>}
      <Word/>
      {info.logo_url&&<button onClick={()=>setAdjust(v=>!v)} style={{background:"none",border:"1px solid "+C.line,borderRadius:8,padding:5,cursor:"pointer",display:"flex"}}><Ic n="edit" s={13} c={C.gray}/></button>}
      {adjust&&info.logo_url&&(
        <div style={{position:"absolute",top:52,left:0,zIndex:30,background:"#fff",border:"1px solid "+C.line,borderRadius:12,padding:14,width:250,boxShadow:"0 8px 24px rgba(22,36,63,.15)"}}>
          <div style={{fontSize:13,fontWeight:700,color:C.navy,marginBottom:10}}>Centra l'icona</div>
          {["scale","x","y"].map(k=>{ const lab={scale:"Zoom",x:"Orizzontale",y:"Verticale"}[k]; const mn=k==="scale"?1:0,mx=k==="scale"?6:100,st=k==="scale"?0.05:1; return <div key={k} style={{marginBottom:9}}><div style={{fontSize:11.5,color:C.gray,marginBottom:3,fontWeight:600}}>{lab}</div><input type="range" min={mn} max={mx} step={st} value={cfg[k]} onChange={e=>onSaveLogo(info.logo_url,{...cfg,[k]:parseFloat(e.target.value)})} style={{width:"100%",accentColor:C.blue}}/></div>; })}
          <div style={{display:"flex",gap:8,marginTop:10}}>
            <label style={{flex:1,textAlign:"center",background:C.blue,color:"#fff",borderRadius:9,padding:8,fontSize:13,fontWeight:700,cursor:"pointer"}}>{busy?"…":"Cambia"}<input type="file" accept="image/*" onChange={upload} style={{display:"none"}}/></label>
            <button onClick={()=>setAdjust(false)} style={{flex:1,background:C.cream,color:C.navy,border:"1px solid "+C.line,borderRadius:9,padding:8,fontSize:13,fontWeight:700,cursor:"pointer"}}>Fatto</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Pill({c}){ return <span style={{background:catColor(c),color:"#fff",fontSize:11,fontWeight:700,padding:"3px 9px",borderRadius:6,textTransform:"uppercase",letterSpacing:.5}}>{c}</span>; }
function PillLink({c,onTopic}){ if(!c)return null; return <a href={topicPath(c)} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0) return; e.preventDefault(); onTopic&&onTopic(c); }} style={{textDecoration:"none",display:"inline-flex"}}><Pill c={c}/></a>; }

function Card({item,big,admin,canEdit,canDelete,onOpen,onPlay,onEdit,onDelete,onCopy}){
  const yt=ytId(item.video);
  // alt = titolo (ricerca immagini e accessibilita'); la card in evidenza carica
  // subito perche' e' l'LCP, le altre solo quando entrano nello schermo.
  const imgStyle={width:"100%",height:"100%",objectFit:"cover"};
  const cover=item.image? <img src={imgCDN(item.image,big?900:600)} onError={e=>onImgErr(e,item.image)} alt={item.title} loading={big?"eager":"lazy"} fetchpriority={big?"high":"auto"} decoding="async" style={imgStyle}/> : yt? <img src={"https://img.youtube.com/vi/"+yt+"/hqdefault.jpg"} alt={item.title} loading={big?"eager":"lazy"} decoding="async" style={imgStyle}/> : <div style={{width:"100%",height:"100%",background:"linear-gradient(135deg,"+C.navy+","+C.blueDeep+")"}}/>;
  const open=()=>onOpen&&onOpen(item);
  // Google segue solo <a href>. Il titolo diventa un link vero, ma il click
  // resta gestito dal router: preventDefault salvo cmd/ctrl/tasto centrale,
  // cosi' "apri in nuova scheda" continua a funzionare.
  const nav=(e)=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0) return; e.preventDefault(); e.stopPropagation(); open(); };
  const titleLink=(txt,style)=><a href={articlePath(item)} onClick={nav} style={{...style,textDecoration:"none"}}>{txt}</a>;
  const actions=admin&&(<div style={{display:"flex",gap:6}}>
    <button onClick={e=>{e.stopPropagation();onCopy&&onCopy(item);}} title="Copia link articolo" style={{background:"rgba(255,255,255,.92)",border:"1px solid "+C.line,borderRadius:8,padding:6,cursor:"pointer",display:"flex"}}><Ic n="link" s={14} c={C.navySoft}/></button>
    {(!canEdit||canEdit(item))&&<button onClick={e=>{e.stopPropagation();onEdit(item);}} style={{background:"rgba(255,255,255,.92)",border:"1px solid "+C.line,borderRadius:8,padding:6,cursor:"pointer",display:"flex"}}><Ic n="edit" s={14} c={C.navySoft}/></button>}
    {canDelete!==false&&<button onClick={e=>{e.stopPropagation(); if(confirm("Eliminare questa news?"))onDelete(item.id);}} style={{background:"rgba(255,255,255,.92)",border:"1px solid "+C.line,borderRadius:8,padding:6,cursor:"pointer",display:"flex"}}><Ic n="trash" s={14} c={C.red}/></button>}
  </div>);
  const playBtn=item.video&&<button onClick={e=>{e.stopPropagation();onPlay(item);}} style={{position:"absolute",left:"50%",top:"50%",transform:"translate(-50%,-50%)",background:"rgba(27,156,217,.95)",border:"none",borderRadius:"50%",width:big?56:44,height:big?56:44,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer"}}><Ic n="play" s={big?24:18} c="#fff" fill="#fff"/></button>;
  const clampStyle=(lines)=>({display:"-webkit-box",WebkitLineClamp:lines,WebkitBoxOrient:"vertical",overflow:"hidden"});
  const meta=(<div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",marginTop:big?0:"auto"}}>
    <span style={{display:"flex",alignItems:"center",gap:5,fontSize:big?12.5:11.5,color:C.gray}}><Ic n="cal" s={big?13:12} c={C.gray}/> {fmtDate(item.date)}</span>
    {item.serie&&<a href={seriePath(item.serie)} onClick={e=>e.stopPropagation()} title={"Vai alla serie "+item.serie} style={{background:C.navy,color:"#fff",fontSize:big?11:10.5,fontWeight:800,padding:"3px 9px",borderRadius:6,textTransform:"uppercase",letterSpacing:.5,textDecoration:"none"}}>{item.serie}</a>}
    {item.link&&<a href={item.link} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()} style={{display:"flex",alignItems:"center",gap:4,fontSize:big?12.5:11.5,color:C.blueDeep,textDecoration:"none",fontWeight:600}}>{platform(item.link)} <Ic n="ext" s={big?13:12} c={C.blueDeep}/></a>}
  </div>);

  if(big) return (
    <div onClick={open} style={{background:C.card,borderRadius:16,overflow:"hidden",border:"1px solid "+C.line,boxShadow:"0 4px 14px rgba(22,36,63,.06)",cursor:"pointer"}}>
      <div style={{position:"relative",aspectRatio:"16/9",background:C.navy}}>{cover}
        <div style={{position:"absolute",inset:0,background:"linear-gradient(to top, rgba(14,17,23,.85), transparent 60%)"}}/>
        <div style={{position:"absolute",top:12,left:12,display:"flex",gap:8,alignItems:"center"}}><Pill c={item.category}/><span style={{background:C.amber,color:C.navy,fontSize:10.5,fontWeight:800,padding:"3px 8px",borderRadius:6}}>IN EVIDENZA</span></div>
        {admin&&<div style={{position:"absolute",top:12,right:12}}>{actions}</div>}
        {playBtn}
        <div style={{position:"absolute",bottom:14,left:16,right:16}}><h2 style={{fontFamily:"Anton",fontSize:"clamp(20px,5vw,30px)",margin:0,lineHeight:1.05}}>{titleLink(item.title,{color:"#F5F5F5"})}</h2></div>
      </div>
      <div style={{padding:"14px 16px"}}>{item.subtitle? <p style={{margin:"0 0 10px",fontSize:15,color:C.navySoft,lineHeight:1.45,fontWeight:600}}>{item.subtitle}</p> : item.anteprima? <p style={{margin:"0 0 10px",fontSize:15,color:C.navySoft,lineHeight:1.45,...clampStyle(2)}}>{item.anteprima}</p> : null}{meta}</div>
    </div>
  );
  return (
    <div onClick={open} style={{background:C.card,borderRadius:14,overflow:"hidden",border:"1px solid "+C.line,display:"flex",flexDirection:"column",cursor:"pointer"}}>
      <div style={{position:"relative",aspectRatio:"16/10",background:C.navy}}>{cover}
        <div style={{position:"absolute",top:10,left:10}}><Pill c={item.category}/></div>
        {admin&&<div style={{position:"absolute",top:10,right:10}}>{actions}</div>}
        {playBtn}
      </div>
      <div style={{padding:"12px 14px",flex:1,display:"flex",flexDirection:"column"}}>
        <h3 style={{fontFamily:"Anton",fontSize:18,margin:"0 0 6px",lineHeight:1.1}}>{titleLink(item.title,{color:C.navy})}</h3>
        {item.subtitle? <p style={{margin:"0 0 10px",fontSize:13.5,color:C.navySoft,lineHeight:1.4,fontWeight:600}}>{item.subtitle}</p> : item.anteprima? <p style={{margin:"0 0 10px",fontSize:13.5,color:C.navySoft,lineHeight:1.4,...clampStyle(3)}}>{item.anteprima}</p> : null}
        {meta}
      </div>
    </div>
  );
}

function ArticlePage({item,news,onOpen,loading,onBack,onCopy,note,onTopic,lettore,onEntrato,onRiprova,onPage,onSerie,onEdit}){
  useEffect(()=>{ if(item){
    document.title=item.title+" · Iattualità";
    const setP=(p,v)=>{ let m=document.querySelector('meta[property="'+p+'"]'); if(!m){ m=document.createElement("meta"); m.setAttribute("property",p); document.head.appendChild(m);} m.setAttribute("content",v||""); };
    const setN=(n,v)=>{ let m=document.querySelector('meta[name="'+n+'"]'); if(!m){ m=document.createElement("meta"); m.setAttribute("name",n); document.head.appendChild(m);} m.setAttribute("content",v||""); };
    const desc=(item.subtitle||item.anteprima||"").toString().slice(0,300);
    setP("og:title",item.title); setP("og:description",desc); setP("og:type","article"); setP("og:url",articleFullUrl(item)); if(item.image)setP("og:image",item.image);
    setN("description",desc);
    const iso=(d)=>{ try{ return d?new Date(d).toISOString():undefined; }catch(e){ return undefined; } };
    const ld={ "@context":"https://schema.org","@type":"NewsArticle","headline":(item.title||"").slice(0,110),"description":desc,"datePublished":iso(item.date||item.created_at),"dateModified":iso(item.updated_at||item.date||item.created_at),"author":autoreLd(item.author_name),"publisher":{"@type":"Organization","name":"Iattualità","logo":{"@type":"ImageObject","url":"https://iattualita.it/favicon-192.png"}},"mainEntityOfPage":{"@type":"WebPage","@id":articleFullUrl(item)},"articleSection":item.category,
      // Testo riservato ai lettori registrati: stessa dichiarazione del prerender.
      // Le rubriche (TG, meteo) sono libere.
      ...(isRubrica(item.serie)||tuttiAperti()?{"isAccessibleForFree":true}:{"isAccessibleForFree":false,"hasPart":{"@type":"WebPageElement","isAccessibleForFree":false,"cssSelector":".paywall"}}) };
    if(item.image)ld.image=[item.image];
    let s=document.getElementById("ld-article"); if(!s){ s=document.createElement("script"); s.type="application/ld+json"; s.id="ld-article"; document.head.appendChild(s); } s.textContent=JSON.stringify(ld);
  } return ()=>{ document.title="Iattualità · Notizie verificate con i dati"; const s=document.getElementById("ld-article"); if(s)s.remove(); }; },[item]);
  const backBtn=(<button onClick={onBack} style={{display:"inline-flex",alignItems:"center",gap:6,background:"none",border:"none",color:C.blueDeep,fontSize:14,fontWeight:700,cursor:"pointer",padding:"4px 0",marginBottom:12}}>‹ Torna alle news</button>);
  if(!item) return (<main style={{maxWidth:760,margin:"0 auto",padding:"40px 16px",textAlign:"center"}}>{loading? <ScheletroArticolo/> : <React.Fragment><div style={{fontFamily:"Anton",fontSize:22,color:C.navy,marginBottom:8}}>Articolo non trovato</div><p style={{color:C.gray,marginBottom:16,fontSize:14.5}}>Il link potrebbe non essere più valido.</p>{backBtn}</React.Fragment>}</main>);
  const yt=ytId(item.video);
  const libera=isRubrica(item.serie);        // impaginazione da rubrica
  const testoLibero=libera||tuttiAperti();   // si legge senza registrazione (shared/apertura.js)
  // Invito alla newsletter a meta' articolo, per chi legge senza essere
  // registrato: gli stessi casi in cui compare quello in fondo. Negli
  // articoli corti resta solo quello in fondo (spezzaCorpo torna null).
  const corpoHtml=item.completo&&item.body&&item.body.trim()?sanitizeHtml(item.body):"";
  const pezzi=corpoHtml&&!libera&&testoLibero&&!lettore&&!onEdit?spezzaCorpo(corpoHtml):null;
  const share=()=>{ const url=articleFullUrl(item); if(navigator.share){ navigator.share({title:item.title,text:item.subtitle||"",url}).catch(()=>{}); } else { onCopy&&onCopy(item); } };
  return (
    <main style={{maxWidth:760,margin:"0 auto",padding:"18px 16px 8px"}}>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}>
        {backBtn}
        {onEdit&&<button onClick={onEdit} style={{display:"inline-flex",alignItems:"center",gap:6,background:C.blue,color:"#fff",border:"none",borderRadius:10,padding:"8px 14px",fontWeight:700,fontSize:13.5,cursor:"pointer",marginBottom:12,fontFamily:"Barlow"}}><Ic n="edit" s={15} c="#fff"/> Modifica</button>}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:10,flexWrap:"wrap"}}>
        <PillLink c={item.category} onTopic={onTopic}/>
        {item.author_name&&<span style={{fontSize:12.5,color:C.navySoft,fontWeight:600}}>di <Firma firma={item.author_name} onPage={onPage}/></span>}
        <span style={{display:"flex",alignItems:"center",gap:5,fontSize:12.5,color:C.gray}}><Ic n="cal" s={13} c={C.gray}/> {fmtDate(item.date)}</span>
        {item.updated_at&&fmtDate(item.updated_at)!==fmtDate(item.date)&&<span style={{fontSize:12,color:C.gray}}>· aggiornato il {fmtDate(item.updated_at)}</span>}
      </div>
      <h1 style={{fontFamily:"Anton",fontSize:"clamp(26px,6vw,40px)",color:C.navy,margin:"0 0 12px",fontWeight:400,lineHeight:1.08,letterSpacing:.2}}>{item.title}</h1>
      {item.subtitle&&<p style={{fontSize:19,color:C.navy,lineHeight:1.4,margin:"0 0 16px",fontWeight:700}}>{item.subtitle}</p>}
      {/* Nelle rubriche il video e' il contenuto principale: prende il posto
          della copertina, con le stesse misure dell'anteprima del prerender. */}
      {libera&&yt? <PlayerVerticale yt={yt} title={item.title} style={{marginBottom:18}}/>
        : (item.image||yt)&&<div style={{borderRadius:16,overflow:"hidden",marginBottom:18,background:C.navy}}>{item.image? <img src={imgCDN(item.image,900)} onError={e=>onImgErr(e,item.image)} alt={item.title} fetchpriority="high" decoding="async" style={{width:"100%",display:"block"}}/> : <img src={"https://img.youtube.com/vi/"+yt+"/hqdefault.jpg"} alt={item.title} decoding="async" style={{width:"100%",display:"block"}}/>}</div>}
      {item.completo
        ? ((item.body&&item.body.trim())? (pezzi
            ? <React.Fragment>
                <div className="article-body" style={{fontSize:17,color:C.navySoft,lineHeight:1.7}} dangerouslySetInnerHTML={{__html:pezzi[0]}}/>
                <div style={{margin:"22px 0"}}><AccessoBox variante="meta" onEntrato={onEntrato} onPage={onPage}/></div>
                <div className="article-body" style={{fontSize:17,color:C.navySoft,lineHeight:1.7}} dangerouslySetInnerHTML={{__html:pezzi[1]}}/>
              </React.Fragment>
            : <div className={testoLibero?"article-body":"article-body paywall"} style={{fontSize:17,color:C.navySoft,lineHeight:1.7}} dangerouslySetInnerHTML={{__html:corpoHtml}}/>) : item.summary? <div className={testoLibero?undefined:"paywall"} style={{fontSize:17,color:C.navySoft,lineHeight:1.7,whiteSpace:"pre-line"}}>{item.summary}</div> : null)
        : testoLibero ? <TestoInArrivo item={item} onRiprova={onRiprova}/>
        : <AnteprimaBloccata item={item} lettore={lettore} onEntrato={onEntrato} onRiprova={onRiprova} onPage={onPage}/>}
      {/* Articoli aperti a tutti: l'invito alla newsletter sta in fondo, dopo la lettura. */}
      {item.completo&&!libera&&testoLibero&&!lettore&&!onEdit&&<div style={{marginTop:26}}><AccessoBox variante="fine" onEntrato={onEntrato} onPage={onPage}/></div>}
      {libera&&<a href={seriePath(item.serie)} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0) return; e.preventDefault(); onSerie&&onSerie(item.serie); }} style={{display:"inline-flex",alignItems:"center",gap:8,marginTop:20,background:RUBRICA_COL[item.serie]||C.navy,color:"#fff",padding:"11px 18px",borderRadius:10,textDecoration:"none",fontWeight:700,fontSize:14.5}}>{RUBRICHE[item.serie].nome}: tutte le edizioni <Ic n="enter" s={15} c="#fff"/></a>}
      {item.video&&yt&&!libera&&(isShortUrl(item.video)
        ? <PlayerVerticale yt={yt} title={item.title} style={{marginTop:20}}/>
        : <div style={{marginTop:20,aspectRatio:"16/9",background:"#000",borderRadius:14,overflow:"hidden"}}><iframe src={"https://www.youtube.com/embed/"+yt} title={item.title} style={{width:"100%",height:"100%",border:"none"}} allowFullScreen/></div>)}
      {item.video&&!yt&&<div style={{marginTop:20}}><a href={item.video} target="_blank" rel="noreferrer" style={{display:"inline-flex",alignItems:"center",gap:8,background:C.blue,color:"#fff",padding:"11px 20px",borderRadius:10,textDecoration:"none",fontWeight:700}}>Guarda il video su {platform(item.video)} <Ic n="ext" s={16} c="#fff"/></a></div>}
      {item.link&&<div style={{marginTop:20,paddingTop:16,borderTop:"1px solid "+C.line}}><a href={item.link} target="_blank" rel="noreferrer" style={{display:"inline-flex",alignItems:"center",gap:6,color:C.blueDeep,textDecoration:"none",fontWeight:700,fontSize:14.5}}>Vedi il post originale su {platform(item.link)} <Ic n="ext" s={14} c={C.blueDeep}/></a></div>}
      <div style={{marginTop:22,paddingTop:16,borderTop:"1px solid "+C.line}}>
        <div style={{fontSize:12.5,color:C.gray,marginBottom:6,fontWeight:700,letterSpacing:.3}}>LINK DIRETTO A QUESTO ARTICOLO</div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <input readOnly value={articleFullUrl(item)} onClick={e=>e.target.select()} style={{...inStyle,flex:"1 1 220px",fontSize:13}}/>
          <button onClick={()=>onCopy&&onCopy(item)} style={{background:C.blue,color:"#fff",border:"none",borderRadius:10,padding:"0 16px",fontWeight:700,fontSize:13.5,cursor:"pointer",whiteSpace:"nowrap"}}>Copia</button>
          <button onClick={share} style={{background:C.card,color:C.navy,border:"1px solid "+C.line,borderRadius:10,padding:"10px 14px",fontWeight:700,fontSize:13.5,cursor:"pointer",display:"inline-flex",alignItems:"center",gap:6,fontFamily:"Barlow"}}><Ic n="link" s={15} c={C.navy}/> Condividi</button>
        </div>
      </div>
      {Array.isArray(news)&&(()=>{ const rel=news.filter(n=>n.category===item.category&&String(n.id)!==String(item.id)).slice(0,4); if(!rel.length)return null; return (
        <div style={{marginTop:30,paddingTop:20,borderTop:"1px solid "+C.line}}>
          <div style={{fontFamily:"Anton",fontSize:21,color:C.navy,marginBottom:14,fontWeight:400,letterSpacing:.2}}>Continua a leggere</div>
          <div style={{display:"grid",gap:12}}>
            {rel.map(n=>(
              <a key={n.id} href={articlePath(n)} onClick={e=>{e.preventDefault(); onOpen&&onOpen(n);}} style={{display:"flex",gap:12,textDecoration:"none",alignItems:"center"}}>
                {n.image&&<img src={imgCDN(n.image,200)} onError={e=>onImgErr(e,n.image)} alt={n.title} loading="lazy" decoding="async" style={{width:92,height:69,objectFit:"cover",borderRadius:10,flexShrink:0,background:C.line}}/>}
                <div>
                  <div style={{fontSize:11.5,fontWeight:700,color:catColor(n.category),marginBottom:3,letterSpacing:.3}}>{(n.category||"").toUpperCase()}</div>
                  <div style={{fontSize:15.5,fontWeight:700,color:C.navy,lineHeight:1.25}}>{n.title}</div>
                </div>
              </a>
            ))}
          </div>
        </div>
      );})()}
      <div style={{marginTop:24}}><button onClick={onBack} style={{display:"inline-flex",alignItems:"center",gap:6,background:C.cream,border:"1px solid "+C.line,color:C.navy,fontSize:14,fontWeight:700,cursor:"pointer",padding:"10px 16px",borderRadius:10}}>‹ Torna alle news</button></div>
    </main>
  );
}

// ====== RUBRICHE VIDEO (TG, meteo) ======
const isShortUrl=(u)=>/youtube\.com\/shorts\//.test(u||"");

// "TGIAttualità" con "IA" in azzurro, come nello stemma e nei banner del TG.
function NomeRubrica({serie}){
  const n=(RUBRICHE[serie]||{}).nome||serie;
  if(serie!=="TG") return n;
  return <React.Fragment>TG<span style={{color:RUBRICA_COL.TG}}>IA</span>TTUALITÀ</React.Fragment>;
}

// Player per gli Shorts: 9:16, largo al massimo 340px, centrato. Le misure
// devono restare uguali a quelle dell'anteprima in prerender.js (articleHtml),
// altrimenti al montaggio di React la pagina salta.
function PlayerVerticale({yt,title,style}){
  return (<div style={{width:"100%",maxWidth:340,aspectRatio:"9/16",margin:"0 auto",borderRadius:16,overflow:"hidden",background:"#000",...(style||{})}}>
    <iframe src={"https://www.youtube.com/embed/"+yt} title={title||"Video"} loading="lazy" style={{width:"100%",height:"100%",border:"none",display:"block"}} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen/>
  </div>);
}

// Testo di una rubrica in arrivo: e' libero, quindi niente modulo di accesso.
function TestoInArrivo({item,onRiprova}){
  const par=paragrafiAnteprima(item.anteprima);
  return (<div>
    {par.length>0&&<div style={{fontSize:17,color:C.navySoft,lineHeight:1.7}}>{par.map((p,i)=><p key={i} style={{margin:"0 0 14px"}}>{p}</p>)}</div>}
    {item.erroreCorpo
      ? <button onClick={onRiprova} style={{background:C.card,color:C.navy,border:"1px solid "+C.line,borderRadius:10,padding:"10px 16px",fontWeight:700,cursor:"pointer",fontFamily:"Barlow"}}>Il testo non si è caricato. Riprova</button>
      : <div aria-busy="true" aria-label="Caricamento del testo" style={{display:"grid",gap:10,marginTop:6}}>{[96,100,92,98,70].map((w,i)=><div key={i} style={{height:14,width:w+"%",background:C.line,borderRadius:7}}/>)}</div>}
  </div>);
}

// In cima a /tg e /meteo: l'ultima edizione, con il video e il link al testo.
function RubricaHero({item,onOpen}){
  if(!item) return null;
  const yt=ytId(item.video);
  const open=(e)=>{ if(e&&(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)) return; if(e)e.preventDefault(); onOpen&&onOpen(item); };
  return (<section style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:16,display:"flex",flexWrap:"wrap",gap:20,alignItems:"center"}}>
    <div style={{flex:"1 1 260px",maxWidth:340,margin:"0 auto"}}>
      {yt? <PlayerVerticale yt={yt} title={item.title}/>
        : item.image? <img src={imgCDN(item.image,600)} onError={e=>onImgErr(e,item.image)} alt={item.title} style={{width:"100%",borderRadius:16,display:"block"}}/> : null}
    </div>
    <div style={{flex:"1 1 280px",minWidth:0}}>
      <div style={{fontSize:12,fontWeight:800,color:RUBRICA_COL[item.serie]||C.blueDeep,letterSpacing:.5,textTransform:"uppercase",marginBottom:6}}>Ultima edizione · {fmtDate(item.date)}</div>
      <h2 style={{fontFamily:"Anton",fontSize:"clamp(22px,5vw,32px)",color:C.navy,margin:"0 0 10px",fontWeight:400,lineHeight:1.08}}><a href={articlePath(item)} onClick={open} style={{color:C.navy,textDecoration:"none"}}>{item.title}</a></h2>
      {item.subtitle&&<p style={{fontSize:16,color:C.navySoft,lineHeight:1.45,margin:"0 0 14px",fontWeight:600}}>{item.subtitle}</p>}
      <a href={articlePath(item)} onClick={open} style={{display:"inline-flex",alignItems:"center",gap:8,background:C.navy,color:"#fff",padding:"11px 18px",borderRadius:10,textDecoration:"none",fontWeight:700,fontSize:14.5}}>Leggi il testo dell'edizione <Ic n="enter" s={15} c="#fff"/></a>
    </div>
  </section>);
}

// In home, sotto le schede: l'ultimo TG e l'ultimo meteo, se esistono.
function RubricheStrip({news,onSerie}){
  // Il meteo non sta qui dal 27/11/2026: /meteo e' l'hub giornaliero, non piu' l'ultima edizione settimanale.
  const ultime=Object.keys(RUBRICHE).filter(k=>k!=="Meteo").map(k=>({k,item:(news||[]).find(n=>n.serie===k)})).filter(x=>x.item);
  if(!ultime.length) return null;
  return (<div style={{display:"flex",flexWrap:"wrap",gap:12,marginTop:22}}>
    {ultime.map(({k,item})=>{ const yt=ytId(item.video); const img=item.image?imgCDN(item.image,200):(yt?"https://img.youtube.com/vi/"+yt+"/hqdefault.jpg":null); return (
      <a key={k} href={seriePath(k)} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0) return; e.preventDefault(); onSerie(k); }} style={{flex:"1 1 280px",display:"flex",gap:12,alignItems:"center",background:C.card,border:"1px solid "+C.line,borderLeft:"5px solid "+(RUBRICA_COL[k]||C.navy),borderRadius:12,padding:10,textDecoration:"none"}}>
        {img&&<img src={img} alt="" loading="lazy" decoding="async" style={{width:54,height:96,objectFit:"cover",borderRadius:8,flexShrink:0,background:C.navy}}/>}
        <div style={{minWidth:0}}>
          <div style={{fontFamily:"Anton",fontSize:18,color:C.navy,lineHeight:1.1}}><NomeRubrica serie={k}/></div>
          <div style={{fontSize:12,color:C.gray,margin:"2px 0 4px"}}>{RUBRICHE[k].giorno} · ultima edizione {fmtDate(item.date)}</div>
          <div style={{fontSize:14,fontWeight:700,color:C.navySoft,lineHeight:1.3,display:"-webkit-box",WebkitLineClamp:2,WebkitBoxOrient:"vertical",overflow:"hidden"}}>{item.title}</div>
        </div>
      </a>); })}
  </div>);
}

function VideoModal({item,onClose}){
  const yt=ytId(item.video);
  return (<div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(14,17,23,.8)",zIndex:50,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{width:"100%",maxWidth:yt&&isShortUrl(item.video)?380:760,background:C.card,borderRadius:16,overflow:"hidden"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 16px",borderBottom:"1px solid "+C.line}}><strong style={{fontFamily:"Anton",color:C.navy,fontSize:18,fontWeight:400}}>{item.title}</strong><button onClick={onClose} aria-label="Chiudi" style={{background:"none",border:"none",cursor:"pointer"}}><Ic n="x" s={22} c={C.navy}/></button></div>
      {yt? <div style={{aspectRatio:isShortUrl(item.video)?"9/16":"16/9",maxHeight:"80vh",margin:"0 auto",background:"#000"}}><iframe src={"https://www.youtube.com/embed/"+yt} title={item.title} style={{width:"100%",height:"100%",border:"none"}} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen/></div>
        : <div style={{padding:32,textAlign:"center"}}><p style={{color:C.navySoft,marginBottom:16}}>I video di {platform(item.video)} si aprono nell'app originale.</p><a href={item.video} target="_blank" rel="noreferrer" style={{display:"inline-flex",alignItems:"center",gap:8,background:C.blue,color:"#fff",padding:"11px 20px",borderRadius:10,textDecoration:"none",fontWeight:700}}>Guarda su {platform(item.video)} <Ic n="ext" s={16} c="#fff"/></a></div>}
    </div>
  </div>);
}

function TbBtn({onClick,title,children,wide}){ return <button type="button" onMouseDown={e=>e.preventDefault()} onClick={onClick} title={title} style={{minWidth:wide?"auto":32,height:32,padding:wide?"0 10px":0,display:"inline-flex",alignItems:"center",justifyContent:"center",background:C.card,border:"1px solid "+C.line,borderRadius:8,cursor:"pointer",fontSize:14,fontWeight:700,color:C.navy,fontFamily:"Barlow"}}>{children}</button>; }

function RichEditor({value,onChange}){
  const ref=React.useRef(null);
  const saved=React.useRef(null);
  const SIZE_PX={"1":"13px","2":"15px","3":"17px","4":"20px","5":"25px","6":"31px","7":"40px"};

  // Font mostrato nella tendina. Prima veniva resettato con selectedIndex=0 subito
  // dopo l'applicazione: il carattere cambiava davvero, ma la tendina tornava sempre
  // sull'etichetta "Carattere". Ora e' uno stato controllato, risincronizzato con la
  // posizione del cursore cosi' riflette il font del punto in cui stai scrivendo.
  const FONTS=["Barlow","Georgia, serif","Times New Roman, serif","Arial, sans-serif","Courier New, monospace"];
  const [fontSel,setFontSel]=useState("");
  const syncFont=()=>{
    let v=""; try{ v=document.queryCommandValue("fontName")||""; }catch(e){}
    v=v.replace(/["']/g,"").split(",")[0].trim().toLowerCase();
    setFontSel(FONTS.find(x=>x.split(",")[0].trim().toLowerCase()===v)||"");
  };

  const inEd=(n)=>{ const el=ref.current; return !!(el&&n&&(el===n||el.contains(n))); };

  // Assicura che il contenuto stia dentro un blocco: senza questo formatBlock (Titolo) non funziona.
  const ensureBlock=()=>{ const el=ref.current; if(!el) return; const t=el.innerHTML.replace(/<br\s*\/?>/gi,"").replace(/&nbsp;/gi,"").trim(); if(!t) el.innerHTML="<p><br></p>"; };

  useEffect(()=>{ if(ref.current) ref.current.innerHTML=value||""; try{ document.execCommand("defaultParagraphSeparator",false,"p"); }catch(e){} },[]);

  const emit=()=>{ if(!ref.current) return; let h=ref.current.innerHTML; if(!h.replace(/<\/?p>|<br\s*\/?>|&nbsp;|\s/gi,"")) h=""; onChange(h); };

  // Memorizza la selezione: serve perche' i menu a tendina e i selettori colore rubano il fuoco.
  const saveSel=()=>{ const s=window.getSelection(); if(s&&s.rangeCount>0&&inEd(s.getRangeAt(0).commonAncestorContainer)) saved.current=s.getRangeAt(0).cloneRange(); };

  const focusEd=()=>{
    const el=ref.current; if(!el) return null;
    el.focus();
    const s=window.getSelection(); if(!s) return null;
    const r=saved.current;
    if(r&&inEd(r.commonAncestorContainer)){ s.removeAllRanges(); s.addRange(r); }
    else if(!s.rangeCount||!inEd(s.anchorNode)){ const nr=document.createRange(); nr.selectNodeContents(el); nr.collapse(false); s.removeAllRanges(); s.addRange(nr); }
    return s;
  };

  const exec=(cmd,val,css)=>{ ensureBlock(); focusEd(); try{ document.execCommand("styleWithCSS",false,!!css); }catch(e){} try{ document.execCommand(cmd,false,val); }catch(e){} saveSel(); emit(); };
  const run=(c,v)=>exec(c,v,true);    // inline: grassetto, colori, carattere
  const runB=(c,v)=>exec(c,v,false);  // blocchi: elenchi, allineamento, rientri

  const block=(tag)=>{ ensureBlock(); focusEd(); try{ document.execCommand("styleWithCSS",false,false); }catch(e){} try{ document.execCommand("formatBlock",false,"<"+tag+">"); }catch(e){} saveSel(); emit(); };

  // Dimensione reale in px: execCommand usa taglie 1-7, le convertiamo in <span style="font-size:…">
  const size=(key)=>{
    if(!key||!ref.current) return;
    ensureBlock();
    const s=focusEd(); if(!s||s.isCollapsed) return;
    try{ document.execCommand("styleWithCSS",false,false); }catch(e){}
    try{ document.execCommand("fontSize",false,"7"); }catch(e){}
    const marks=Array.prototype.slice.call(ref.current.querySelectorAll('font[size="7"]'));
    const spans=[];
    marks.forEach(f=>{ const sp=document.createElement("span"); sp.style.fontSize=SIZE_PX[key]||"17px"; while(f.firstChild) sp.appendChild(f.firstChild); f.parentNode.replaceChild(sp,f); spans.push(sp); });
    if(spans.length){ try{ const r=document.createRange(); r.setStartBefore(spans[0]); r.setEndAfter(spans[spans.length-1]); const sel=window.getSelection(); sel.removeAllRanges(); sel.addRange(r); }catch(e){} }
    saveSel(); emit();
  };

  const font=(fam)=>{ if(fam) run("fontName",fam); };
  const link=()=>{ saveSel(); const u=window.prompt("Indirizzo del link (https://…)"); if(u) run("createLink",u); };
  const image=()=>{ saveSel(); const u=window.prompt("Indirizzo dell'immagine (https://…)"); if(u) run("insertImage",u); };

  const selStyle={height:32,border:"1px solid "+C.line,borderRadius:8,background:C.card,color:C.navy,fontFamily:"Barlow",fontSize:13,fontWeight:600,padding:"0 6px",cursor:"pointer"};
  const swatch={width:32,height:32,border:"1px solid "+C.line,borderRadius:8,background:C.card,cursor:"pointer",display:"inline-flex",alignItems:"center",justifyContent:"center",position:"relative"};
  const Sep=()=> <span style={{width:1,height:24,background:C.line,margin:"0 3px",alignSelf:"center"}}/>;
  return (
    <div style={{border:"1px solid "+C.line,borderRadius:10,overflow:"hidden",background:C.cream}}>
      <div style={{display:"flex",flexWrap:"wrap",gap:4,alignItems:"center",padding:8,borderBottom:"1px solid "+C.line,background:"#F7F5EF"}}>
        <TbBtn onClick={()=>run("undo")} title="Annulla"><Ic n="undo" s={16} c={C.navy}/></TbBtn>
        <TbBtn onClick={()=>run("redo")} title="Ripeti"><Ic n="redo" s={16} c={C.navy}/></TbBtn>
        <Sep/>
        <TbBtn onClick={()=>run("bold")} title="Grassetto"><b>B</b></TbBtn>
        <TbBtn onClick={()=>run("italic")} title="Corsivo"><i>I</i></TbBtn>
        <TbBtn onClick={()=>run("underline")} title="Sottolineato"><span style={{textDecoration:"underline"}}>U</span></TbBtn>
        <TbBtn onClick={()=>run("strikeThrough")} title="Barrato"><s>S</s></TbBtn>
        <label title="Colore testo" style={swatch} onMouseDown={saveSel}><span style={{fontWeight:800,fontSize:13,color:C.red}}>A</span><input type="color" defaultValue="#E2231A" onChange={e=>run("foreColor",e.target.value)} style={{position:"absolute",inset:0,opacity:0,cursor:"pointer"}}/></label>
        <label title="Evidenziatore" style={{...swatch,background:"#FFF3B0"}} onMouseDown={saveSel}><span style={{fontWeight:800,fontSize:13,color:C.navy}}>A</span><input type="color" defaultValue="#FFE55C" onChange={e=>run("hiliteColor",e.target.value)} style={{position:"absolute",inset:0,opacity:0,cursor:"pointer"}}/></label>
        <Sep/>
        <select onMouseDown={saveSel} onChange={e=>{size(e.target.value); e.target.selectedIndex=0;}} title="Dimensione testo (seleziona prima il testo)" style={selStyle}><option value="">Dimensione</option><option value="1">Molto piccolo</option><option value="2">Piccolo</option><option value="3">Normale</option><option value="4">Medio</option><option value="5">Grande</option><option value="6">Molto grande</option><option value="7">Enorme</option></select>
        <select value={fontSel} onMouseDown={saveSel} onChange={e=>{setFontSel(e.target.value); font(e.target.value);}} title="Carattere (seleziona prima il testo)" style={selStyle}><option value="">Carattere</option><option value="Barlow">Barlow</option><option value="Georgia, serif">Georgia</option><option value="Times New Roman, serif">Times</option><option value="Arial, sans-serif">Arial</option><option value="Courier New, monospace">Monospazio</option></select>
        <Sep/>
        <TbBtn onClick={()=>block("h2")} title="Titolo di sezione" wide>Titolo</TbBtn>
        <TbBtn onClick={()=>block("h3")} title="Sottotitolo di sezione" wide>Sottot.</TbBtn>
        <TbBtn onClick={()=>block("p")} title="Testo normale" wide>Normale</TbBtn>
        <TbBtn onClick={()=>block("blockquote")} title="Citazione" wide>Citazione</TbBtn>
        <Sep/>
        <TbBtn onClick={()=>runB("insertUnorderedList")} title="Elenco puntato">•</TbBtn>
        <TbBtn onClick={()=>runB("insertOrderedList")} title="Elenco numerato">1.</TbBtn>
        <TbBtn onClick={()=>runB("outdent")} title="Riduci rientro">⇤</TbBtn>
        <TbBtn onClick={()=>runB("indent")} title="Aumenta rientro">⇥</TbBtn>
        <Sep/>
        <TbBtn onClick={()=>runB("justifyLeft")} title="Allinea a sinistra"><Ic n="alignLeft" s={16} c={C.navy}/></TbBtn>
        <TbBtn onClick={()=>runB("justifyCenter")} title="Centra"><Ic n="alignCenter" s={16} c={C.navy}/></TbBtn>
        <TbBtn onClick={()=>runB("justifyRight")} title="Allinea a destra"><Ic n="alignRight" s={16} c={C.navy}/></TbBtn>
        <TbBtn onClick={()=>runB("justifyFull")} title="Giustifica"><Ic n="alignJustify" s={16} c={C.navy}/></TbBtn>
        <Sep/>
        <TbBtn onClick={link} title="Inserisci link"><Ic n="link" s={15} c={C.navy}/></TbBtn>
        <TbBtn onClick={()=>run("unlink")} title="Rimuovi link" wide>Togli link</TbBtn>
        <TbBtn onClick={image} title="Inserisci immagine (URL)"><Ic n="image" s={15} c={C.navy}/></TbBtn>
        <TbBtn onClick={()=>runB("insertHorizontalRule")} title="Linea divisoria">―</TbBtn>
        <Sep/>
        <TbBtn onClick={()=>run("removeFormat")} title="Rimuovi formattazione">⌫</TbBtn>
      </div>
      <div ref={ref} contentEditable suppressContentEditableWarning
        onInput={()=>{saveSel();emit();}}
        onKeyUp={()=>{saveSel();syncFont();}} onMouseUp={()=>{saveSel();syncFont();}}
        onFocus={()=>{ensureBlock();saveSel();syncFont();}}
        onBlur={()=>{saveSel();emit();}}
        className="rich-input" style={{minHeight:220,maxHeight:420,overflowY:"auto",padding:"12px 14px",fontSize:15,lineHeight:1.6,color:C.navy,outline:"none",fontFamily:"Barlow",background:C.cream}}/>
    </div>
  );
}

function NewsForm({initial,defaultSerie,token,onClose,onSave}){
  // "Aggiungi" premuto da /tg o /meteo: l'edizione nasce gia' nella rubrica.
  const [f,setF]=useState(()=> initial ? {...initial, body: initial.body || plainToHtml(initial.summary||"")} : {title:"",subtitle:"",category:defaultSerie==="Meteo"?"Ambiente":"Attualità",serie:defaultSerie||"",author_name:(defaultSerie==="Meteo"||defaultSerie==="TG")?"Redazione IAttualità":"Andrè Renzuto Iodice",summary:"",body:"",date:new Date().toISOString().slice(0,10),link:"",video:"",image:"",og_image:"",featured:false});
  const [busy,setBusy]=useState(false);
  const [busyOg,setBusyOg]=useState(false);
  const [dirty,setDirty]=useState(false);
  const set=(k,v)=>{ setDirty(true); setF(s=>({...s,[k]:v})); };
  const valid=(f.title||"").trim().length>0;
  // Uscita protetta. Prima lo sfondo del modale aveva onClick={onClose}: bastava
  // un click fuori dal riquadro (o rilasciare li' il mouse dopo aver selezionato
  // del testo) per chiudere tutto e perdere l'articolo senza un avviso.
  const tryClose=()=>{ if(dirty && !window.confirm("Hai modifiche non salvate.\n\nVuoi chiudere e perderle?")) return; onClose(); };
  useEffect(()=>{ const h=(e)=>{ if(e.key==="Escape"){ e.preventDefault(); tryClose(); } };
    window.addEventListener("keydown",h); return ()=>window.removeEventListener("keydown",h); });
  useEffect(()=>{ const h=(e)=>{ if(dirty){ e.preventDefault(); e.returnValue=""; } };
    window.addEventListener("beforeunload",h); return ()=>window.removeEventListener("beforeunload",h); },[dirty]);
  const upImg=async(e)=>{ const file=e.target.files&&e.target.files[0]; if(!file)return; if(!checkImg(file))return; setBusy(true); try{ const url=await apiUpload(token,file,"covers"); set("image",url); }catch(err){ alert("Upload non riuscito:\n\n"+(err.message||err)); } setBusy(false); };
  const upOg=async(e)=>{ const file=e.target.files&&e.target.files[0]; if(!file)return; if(!checkImg(file))return; setBusyOg(true); try{ const url=await apiUpload(token,file,"covers"); set("og_image",url); }catch(err){ alert("Upload non riuscito:\n\n"+(err.message||err)); } setBusyOg(false); };
  // Facebook rifiuta og:image sopra gli 8 MB, e una cover pesante affossa
  // anche il caricamento della home. Meglio fermarsi qui che scoprirlo dopo.
  const checkImg=(file)=>{
    const mb=file.size/1048576;
    if(mb>7){ alert("Immagine troppo pesante: "+mb.toFixed(1)+" MB.\n\nFacebook rifiuta le anteprime sopra gli 8 MB e la home diventa lentissima.\nEsportala in JPEG (non PNG): dovrebbe scendere sotto 1 MB."); return false; }
    if(mb>2 && !confirm("L'immagine pesa "+mb.toFixed(1)+" MB. Caricarla comunque?\n\nSotto 1 MB il sito va molto piu' veloce.")) return false;
    return true;
  };
  return (<div style={{position:"fixed",inset:0,background:"rgba(14,17,23,.55)",zIndex:50,display:"flex",alignItems:"flex-end",justifyContent:"center"}}>
    <div style={{width:"100%",maxWidth:560,background:C.card,borderRadius:"18px 18px 0 0",maxHeight:"92vh",overflowY:"auto"}}>
      <div style={{position:"sticky",top:0,background:C.card,padding:"16px 18px",borderBottom:"1px solid "+C.line,display:"flex",justifyContent:"space-between",alignItems:"center",zIndex:2}}><strong style={{fontFamily:"Anton",color:C.navy,fontSize:20,fontWeight:400}}>{initial?"Modifica news":"Nuova news"}</strong><button onClick={tryClose} aria-label="Chiudi" style={{background:"none",border:"none",cursor:"pointer"}}><Ic n="x" s={22} c={C.navy}/></button></div>
      <div style={{padding:18,display:"flex",flexDirection:"column",gap:14}}>
        <div><label style={labStyle}>Titolo *</label><input style={inStyle} value={f.title} onChange={e=>set("title",e.target.value)} placeholder="Es. Caro auto, l'Italia in cima alle classifiche"/></div>
        <div><label style={labStyle}>Sottotitolo</label><input style={inStyle} value={f.subtitle||""} onChange={e=>set("subtitle",e.target.value)} placeholder="Una riga che appare sotto il titolo in home"/></div>
        <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
          <div style={{flex:"1 1 140px"}}><label style={labStyle}>Categoria</label><select style={inStyle} value={f.category} onChange={e=>set("category",e.target.value)}>{CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></div>
          <div style={{flex:"1 1 140px"}}><label style={labStyle}>Data</label><input type="date" style={inStyle} value={f.date||""} onChange={e=>set("date",e.target.value)}/></div>
        </div>
        <div><label style={labStyle}>Serie</label>
          <select style={inStyle} value={f.serie||""} onChange={e=>set("serie",e.target.value||null)}>
            <option value="">— nessuna —</option>
            {SERIES.map(s=><option key={s} value={s}>{s}</option>)}
          </select>
          <div style={{fontSize:12,color:C.gray,marginTop:5}}>Per gli articoli del podcast scegli "Podcast": l'articolo compare in <b>/podcast</b> e resta comunque in home e nella sua categoria tematica. La categoria non va mai usata per il formato.</div>
          {isRubrica(f.serie)&&<div style={{fontSize:12.5,color:C.navy,marginTop:6,background:C.cream,border:"1px solid "+C.line,borderRadius:8,padding:"8px 10px"}}><b>{RUBRICHE[f.serie].nome}</b>: incolla qui sotto il link dello Short di YouTube e nel testo il copione dell'edizione. L'edizione compare in cima a <b>{seriePath(f.serie)}</b> ed è leggibile da tutti, senza registrazione.</div>}
        </div>
        <div><label style={labStyle}>Firma</label><input style={inStyle} list="firme-autori" value={f.author_name||""} onChange={e=>set("author_name",e.target.value)} placeholder="Nome e cognome"/><datalist id="firme-autori">{Object.keys(AUTORI).map(k=><option key={k} value={AUTORI[k].nome}/>)}</datalist>
          <div style={{fontSize:12,color:C.gray,marginTop:5}}>Compare sotto il titolo e nei dati strutturati. Una firma visibile è uno dei segnali di affidabilità più forti per Google.</div>
        </div>
        <div><label style={labStyle}>Testo dell'articolo</label>
          <RichEditor value={f.body||""} onChange={html=>{ set("body",html); set("summary",htmlToText(html)); }}/>
          <div style={{fontSize:12,color:C.gray,marginTop:6}}>Usa la barra per grassetto, corsivo, dimensioni, titoli, elenchi e link. Nelle anteprime compare solo titolo e sottotitolo; qui si legge tutto l'articolo formattato.</div>
        </div>
        <div><label style={labStyle}>Link al post social</label><input style={inStyle} value={f.link||""} onChange={e=>set("link",e.target.value)} placeholder="https://tiktok.com/… o Instagram, Facebook…"/></div>
        <div><label style={labStyle}>Link video (YouTube e Shorts si incorporano)</label><input style={inStyle} value={f.video||""} onChange={e=>set("video",e.target.value)} placeholder="https://youtube.com/shorts/…"/></div>
        <div><label style={labStyle}>Copertina</label>
          <div style={{display:"flex",gap:8}}>
            <input style={{...inStyle,flex:1}} value={f.image||""} onChange={e=>set("image",e.target.value)} placeholder="URL immagine, oppure carica →"/>
            <label style={{display:"flex",alignItems:"center",gap:6,background:C.navy,color:"#fff",borderRadius:10,padding:"0 14px",fontSize:13,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>{busy?"…":"Carica"}<input type="file" accept="image/*" onChange={upImg} style={{display:"none"}}/></label>
          </div>
          {f.image&&<img src={f.image} alt="Anteprima della copertina" style={{marginTop:8,width:"100%",maxHeight:150,objectFit:"cover",borderRadius:10}}/>}
          <div style={{fontSize:12,color:C.gray,marginTop:5}}>JPEG orizzontale, sotto 1 MB. I PNG di CapCut pesano troppo: convertili prima.</div>
        </div>
        <div><label style={labStyle}>Copertina social (opzionale)</label>
          <div style={{display:"flex",gap:8}}>
            <input style={{...inStyle,flex:1}} value={f.og_image||""} onChange={e=>set("og_image",e.target.value)} placeholder="Lascia vuoto per usare la copertina qui sopra"/>
            <label style={{display:"flex",alignItems:"center",gap:6,background:C.navySoft,color:"#fff",borderRadius:10,padding:"0 14px",fontSize:13,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>{busyOg?"…":"Carica"}<input type="file" accept="image/*" onChange={upOg} style={{display:"none"}}/></label>
          </div>
          {f.og_image&&<img src={f.og_image} alt="Anteprima della copertina social" style={{marginTop:8,width:"100%",maxHeight:150,objectFit:"cover",borderRadius:10}}/>}
          <div style={{fontSize:12,color:C.gray,marginTop:5}}>Solo se vuoi un'immagine diversa per WhatsApp, Facebook e X. Formato 1200×630.</div>
        </div>
        <label style={{display:"flex",alignItems:"center",gap:9,cursor:"pointer",padding:"4px 0"}}><input type="checkbox" checked={!!f.featured} onChange={e=>set("featured",e.target.checked)} style={{width:18,height:18,accentColor:C.blue}}/><span style={{fontSize:14,color:C.navy,fontWeight:600}}>Metti in evidenza in home</span></label>
        <button disabled={!valid} onClick={()=>onSave(f)} style={{background:valid?C.blue:C.line,color:"#fff",border:"none",borderRadius:12,padding:13,fontWeight:700,fontSize:16,cursor:valid?"pointer":"not-allowed",marginTop:4}}>{initial?"Salva modifiche":"Pubblica"}</button>
      </div>
    </div>
  </div>);
}

// Segnaposto mostrati mentre gli articoli arrivano dal database.
//
// Prima al loro posto c'era la scritta "Caricamento…" dentro un riquadro
// alto un centinaio di pixel. Quando i dati arrivavano, la pagina passava
// di colpo a migliaia di pixel e tutto cio' che stava sotto veniva
// scaraventato via: era la causa del Cumulative Layout Shift di 0,939,
// nove volte oltre la soglia di 0,1.
//
// Questi segnaposto hanno la stessa forma delle schede vere — stesse
// proporzioni dell'immagine, stessi margini, stesso numero — quindi quando
// il contenuto arriva prende esattamente il posto gia' occupato e non si
// muove niente. Le misure devono restare allineate a Card: se cambi il
// taglio delle immagini li', cambialo anche qui.
function Scheletro({n}){
  const box={background:C.card,border:"1px solid "+C.line,borderRadius:14,overflow:"hidden",display:"flex",flexDirection:"column"};
  const grigio="#E9E6DF";
  const riga=(larghezza,altezza,sotto)=>({background:grigio,width:larghezza,height:altezza,borderRadius:4,marginBottom:sotto});
  return (
    // minHeight garantisce che il footer resti sotto il bordo dello schermo
    // durante il caricamento su qualunque altezza di schermo: e' cio' che
    // impedisce il salto, perche' il browser conta solo cio' che si vede.
    <div role="status" aria-live="polite" aria-busy="true" style={{minHeight:"115vh"}}>
      {/* Solo per chi usa uno screen reader: i segnaposto sono muti. */}
      <span style={{position:"absolute",left:-9999,width:1,height:1,overflow:"hidden"}}>Caricamento degli articoli in corso…</span>
      <div style={{...box,borderRadius:16}} aria-hidden="true">
        <div style={{background:grigio,aspectRatio:"16/9"}}/>
      </div>
      <div style={{display:"flex",flexWrap:"wrap",gap:14,marginTop:16}} aria-hidden="true">
        {Array.from({length:n},(_,i)=>(
          <div key={i} style={{...box,flex:"1 1 260px",minWidth:0}}>
            <div style={{background:grigio,aspectRatio:"16/10"}}/>
            <div style={{padding:"12px 14px"}}>
              <div style={riga("92%",18,6)}/>
              <div style={riga("64%",18,10)}/>
              <div style={riga("100%",13,6)}/>
              <div style={riga("48%",11,0)}/>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Stessa logica di Scheletro, per la pagina di un singolo articolo.
//
// Conta almeno quanto la home: chi arriva da Google atterra quasi sempre su
// un articolo. Prima qui compariva "Caricamento…" su una pagina alta un
// centinaio di pixel, poi l'articolo intero: il footer partiva dentro lo
// schermo e veniva spinto fuori, che e' esattamente cio' che fa salire il
// Cumulative Layout Shift.
function ScheletroArticolo(){
  const grigio="#E9E6DF";
  const riga=(larghezza,altezza,sotto)=>({background:grigio,width:larghezza,height:altezza,borderRadius:4,marginBottom:sotto});
  return (
    // minHeight in vh e non un numero di righe: quel che conta e' che il
    // footer resti sotto il bordo dello schermo mentre si carica, e questo
    // deve valere su qualunque altezza di schermo, non solo su quella su
    // cui e' stato provato. Contando le righe il margine era di 59 pixel.
    <div role="status" aria-live="polite" aria-busy="true" style={{textAlign:"left",minHeight:"115vh"}}>
      <span style={{position:"absolute",left:-9999,width:1,height:1,overflow:"hidden"}}>Caricamento dell'articolo in corso…</span>
      <div aria-hidden="true">
        <div style={riga("40%",13,18)}/>
        <div style={riga("100%",30,10)}/>
        <div style={riga("80%",30,18)}/>
        <div style={{background:grigio,aspectRatio:"16/9",borderRadius:16,marginBottom:22}}/>
        {Array.from({length:14},(_,i)=>(
          <div key={i} style={riga(i%4===3?"62%":"100%",14,12)}/>
        ))}
      </div>
    </div>
  );
}

function SocialPage({info}){
  const active=SOCIALS.filter(s=>info[s.k]);
  return (
    <main style={{maxWidth:760,margin:"0 auto",padding:"24px 16px 8px"}}>
      <h1 style={{fontFamily:"Anton",fontSize:"clamp(26px,6vw,38px)",color:C.navy,margin:"0 0 8px",fontWeight:400,letterSpacing:.3}}>Seguici</h1>
      <p style={{color:C.navySoft,fontSize:15.5,lineHeight:1.5,marginTop:0}}>Tutti i nostri canali in un posto solo. Resta aggiornato dove preferisci.</p>
      {active.length? (
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(210px, 1fr))",gap:12,marginTop:18}}>
          {active.map(s=>(
            <a key={s.k} href={info[s.k]} target="_blank" rel="noreferrer" style={{display:"flex",alignItems:"center",gap:14,background:C.card,border:"1px solid "+C.line,borderRadius:14,padding:"16px 18px",textDecoration:"none",color:C.navy}}>
              <span style={{display:"flex",width:46,height:46,borderRadius:12,background:s.col,alignItems:"center",justifyContent:"center",flexShrink:0}}><Ic n={s.ic} s={24} c="#fff"/></span>
              <span style={{display:"flex",flexDirection:"column"}}><span style={{fontFamily:"Anton",fontSize:18,fontWeight:400,letterSpacing:.2}}>{s.n}</span><span style={{fontSize:12.5,color:C.blueDeep,fontWeight:600,display:"flex",alignItems:"center",gap:4}}>Apri <Ic n="ext" s={12} c={C.blueDeep}/></span></span>
            </a>
          ))}
        </div>
      ) : <div style={{textAlign:"center",padding:"40px 20px",background:C.card,borderRadius:16,border:"1px dashed "+C.line,marginTop:18}}><p style={{color:C.gray,margin:0,fontSize:14.5}}>I canali social saranno presto online.</p></div>}
    </main>
  );
}

// ====== I NOSTRI NUMERI ======
// Follower e visualizzazioni dei canali, dalla tabella numeri_social
// (migrazione 007). YouTube, Instagram e Facebook li aggiorna ogni notte
// numeri-cron.mjs dalle API ufficiali; TikTok lo scrivono i soci da qui.
// Serve a sponsor, uffici stampa e ospiti: per questo ogni numero ha la sua
// data e il link al profilo, cosi' chiunque puo' verificarlo.
const NUMERI_COLS="piattaforma,follower,visualizzazioni,periodo,fonte,aggiornato_at";
async function apiGetNumeri(token){
  try{
    const r=token
      ? await authed(token,t=>fetch(API+"/numeri_social?select="+NUMERI_COLS+",errore",{headers:hdr(t)}))
      : await fetch(API+"/numeri_social?select="+NUMERI_COLS,{headers:hdr()});
    return r.ok?await r.json():[];
  }catch(e){ return []; }
}
async function apiSalvaNumero(token,piattaforma,campi){
  const r=await authed(token,t=>fetch(API+"/numeri_social?piattaforma=eq."+piattaforma,{method:"PATCH",headers:{...hdr(t,true),Prefer:"return=representation"},body:JSON.stringify(campi)}));
  if(!r.ok) throw new Error(await r.text());
  const a=await r.json(); if(!a.length) throw new Error("Salvataggio non consentito.");
  return a[0];
}
const NUMERI_ETICHETTA={youtube:"iscritti",instagram:"follower",facebook:"follower",tiktok:"follower"};
const fmtNum=fmtMigliaia;
const fmtGrande=(n)=>{ n=Number(n); if(n>=1e6) return (n/1e6).toLocaleString("it-IT",{maximumFractionDigits:1})+" mln"; if(n>=1e4) return fmtNum(Math.round(n/1e3))+"K"; return fmtNum(n); };

function NumeriPage({info,pieno,token,note,onPage}){
  const [righe,setRighe]=useState(null);
  const [busy,setBusy]=useState(false);
  const [bozza,setBozza]=useState({});
  const carica=async()=>setRighe(await apiGetNumeri(pieno?token:null));
  useEffect(()=>{ carica(); },[pieno]);
  useEffect(()=>{
    document.title="I nostri numeri · Iattualità";
    const c=document.querySelector('link[rel="canonical"]'); if(c)c.setAttribute("href","https://iattualita.it/numeri");
    return ()=>{ document.title="Iattualità · Notizie verificate con i dati"; const cc=document.querySelector('link[rel="canonical"]'); if(cc)cc.setAttribute("href","https://iattualita.it/"); };
  },[]);
  const lista=(righe||[]).filter(r=>r.follower!=null||pieno).sort((a,b)=>(b.follower||0)-(a.follower||0));
  const totale=lista.reduce((s,r)=>s+(Number(r.follower)||0),0);
  const ultimo=lista.map(r=>r.aggiornato_at).filter(Boolean).sort().pop();
  const aggiornaOra=async()=>{
    setBusy(true);
    try{
      const r=await authed(token,t=>fetch("/.netlify/functions/numeri-aggiorna",{method:"POST",headers:{Authorization:"Bearer "+t}}));
      const d=await r.json(); if(!r.ok) throw new Error(d.message||"Errore");
      await carica();
      alert("Aggiornamento fatto:\n\n"+Object.entries(d.esito||{}).map(([k,v])=>k+": "+v).join("\n"));
    }catch(e){ alert("Aggiornamento non riuscito:\n\n"+(e.message||e)); }
    setBusy(false);
  };
  const salvaManuale=async(p)=>{
    const b=bozza[p]||{}; const num=(x)=>{ const v=String(x==null?"":x).replace(/[^\d]/g,""); return v===""?null:Number(v); };
    try{
      await apiSalvaNumero(token,p,{follower:num(b.follower),visualizzazioni:num(b.visualizzazioni),periodo:(b.periodo||"").trim()||null,aggiornato_at:new Date().toISOString()});
      setBozza(x=>({...x,[p]:undefined})); await carica(); note&&note("Numeri salvati.");
    }catch(e){ alert("Salvataggio non riuscito:\n\n"+(e.message||e)); }
  };
  return (
    <main style={{maxWidth:820,margin:"0 auto",padding:"24px 16px 8px"}}>
      <h1 style={{fontFamily:"Anton",fontSize:"clamp(26px,6vw,38px)",color:C.navy,margin:"0 0 8px",fontWeight:400,letterSpacing:.3}}>I nostri numeri</h1>
      <p style={{color:C.navySoft,fontSize:15.5,lineHeight:1.55,marginTop:0,maxWidth:680}}>Iattualità è informazione indipendente, verificata con i dati. Questi sono i numeri dei nostri canali: ogni dato porta la data dell'ultimo aggiornamento e il link al profilo, per verificarlo.</p>
      {righe===null
        ? <div style={{height:180,background:C.line,borderRadius:16,marginTop:18,opacity:.5}}/>
        : <React.Fragment>
            {totale>0&&<div style={{background:C.navy,color:"#fff",borderRadius:18,padding:"22px 22px 20px",marginTop:18}}>
              <div style={{fontFamily:"Anton",fontSize:"clamp(40px,10vw,64px)",lineHeight:1,letterSpacing:.5}}>{fmtNum(totale)}</div>
              <div style={{fontSize:15.5,fontWeight:600,marginTop:8,color:"rgba(255,255,255,.85)"}}>persone ci seguono sui social</div>
              {ultimo&&<div style={{fontSize:12.5,marginTop:10,color:"rgba(255,255,255,.6)"}}>Dati aggiornati al {fmtDate(ultimo)}</div>}
            </div>}
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(230px, 1fr))",gap:12,marginTop:14}}>
              {lista.map(r=>{ const s=SOCIALS.find(x=>x.k===r.piattaforma)||{n:r.piattaforma,col:C.navy,ic:"link"}; const url=info&&info[r.piattaforma]; const b=bozza[r.piattaforma]; return (
                <div key={r.piattaforma} style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:"16px 18px",display:"flex",flexDirection:"column",gap:8}}>
                  <div style={{display:"flex",alignItems:"center",gap:10}}>
                    <span style={{display:"flex",width:36,height:36,borderRadius:10,background:s.col,alignItems:"center",justifyContent:"center",flexShrink:0}}><Ic n={s.ic} s={19} c="#fff"/></span>
                    <span style={{fontFamily:"Anton",fontSize:19,color:C.navy,letterSpacing:.2}}>{s.n}</span>
                  </div>
                  <div><span style={{fontFamily:"Anton",fontSize:34,color:C.navy,lineHeight:1}}>{r.follower!=null?fmtNum(r.follower):"—"}</span> <span style={{fontSize:14,color:C.navySoft,fontWeight:600}}>{NUMERI_ETICHETTA[r.piattaforma]||"follower"}</span></div>
                  {r.visualizzazioni!=null&&<div style={{fontSize:14,color:C.navySoft}}><b style={{color:C.navy}}>{fmtGrande(r.visualizzazioni)}</b> visualizzazioni{r.periodo?" · "+r.periodo:""}</div>}
                  <div style={{fontSize:12,color:C.gray,marginTop:"auto"}}>{r.aggiornato_at?("Aggiornato il "+fmtDate(r.aggiornato_at)+" · "+(r.fonte==="automatico"?"dato ufficiale della piattaforma":"inserito dalla redazione")):"In attesa del primo aggiornamento"}</div>
                  {url&&<a href={url} target="_blank" rel="noreferrer" style={{fontSize:13,color:C.blueDeep,fontWeight:700,textDecoration:"none",display:"inline-flex",alignItems:"center",gap:4}}>Vedi il profilo <Ic n="ext" s={12} c={C.blueDeep}/></a>}
                  {pieno&&r.errore&&<div style={{fontSize:12,color:"#B3261E",background:"#FDECEA",borderRadius:8,padding:"6px 8px"}}>Ultimo errore: {r.errore}</div>}
                  {pieno&&r.fonte==="manuale"&&(b
                    ? <div style={{display:"grid",gap:6,marginTop:4}}>
                        <input value={b.follower??""} onChange={e=>setBozza(x=>({...x,[r.piattaforma]:{...b,follower:e.target.value}}))} placeholder="Follower" inputMode="numeric" style={inStyle}/>
                        <input value={b.visualizzazioni??""} onChange={e=>setBozza(x=>({...x,[r.piattaforma]:{...b,visualizzazioni:e.target.value}}))} placeholder="Visualizzazioni (facoltativo)" inputMode="numeric" style={inStyle}/>
                        <input value={b.periodo??""} onChange={e=>setBozza(x=>({...x,[r.piattaforma]:{...b,periodo:e.target.value}}))} placeholder="Periodo, es. ultimi 30 giorni" style={inStyle}/>
                        <div style={{display:"flex",gap:6}}><button onClick={()=>salvaManuale(r.piattaforma)} style={{flex:1,background:C.navy,color:"#fff",border:"none",borderRadius:9,padding:"9px",fontWeight:700,cursor:"pointer"}}>Salva</button><button onClick={()=>setBozza(x=>({...x,[r.piattaforma]:undefined}))} style={{background:C.cream,border:"1px solid "+C.line,borderRadius:9,padding:"9px 12px",cursor:"pointer"}}>Annulla</button></div>
                      </div>
                    : <button onClick={()=>setBozza(x=>({...x,[r.piattaforma]:{follower:r.follower??"",visualizzazioni:r.visualizzazioni??"",periodo:r.periodo||""}}))} style={{marginTop:4,background:C.amber,color:C.navy,border:"none",borderRadius:9,padding:"8px 12px",fontWeight:700,fontSize:13,cursor:"pointer"}}>Aggiorna a mano</button>)}
                </div>
              ); })}
            </div>
            {pieno&&<button onClick={aggiornaOra} disabled={busy} style={{marginTop:14,background:C.card,border:"1px solid "+C.line,color:C.navy,borderRadius:11,padding:"11px 16px",fontWeight:700,cursor:busy?"default":"pointer",fontFamily:"Barlow"}}>{busy?"Aggiornamento…":"Aggiorna adesso YouTube, Instagram e Facebook"}</button>}
            {lista.length===0&&!pieno&&<div style={{textAlign:"center",padding:"40px 20px",background:C.card,borderRadius:16,border:"1px dashed "+C.line,marginTop:18}}><p style={{color:C.gray,margin:0,fontSize:14.5}}>I numeri saranno presto online.</p></div>}
          </React.Fragment>}
      <div style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:"18px 20px",marginTop:22}}>
        <div style={{fontFamily:"Anton",fontSize:21,color:C.navy,marginBottom:6}}>Collabora con Iattualità</div>
        <p style={{margin:0,color:C.navySoft,fontSize:15,lineHeight:1.55}}>Sponsorizzazioni, partnership, interviste e richieste stampa: {info&&info.email? <a href={"mailto:"+info.email} style={{color:C.blueDeep,fontWeight:700}}>{info.email}</a> : <a href="/contatti" onClick={e=>{e.preventDefault(); onPage&&onPage("contatti");}} style={{color:C.blueDeep,fontWeight:700}}>scrivici</a>}.</p>
      </div>
    </main>
  );
}

function ContactPage({info}){
  const [f,setF]=useState({nome:"",email:"",oggetto:"",messaggio:""});
  const [sent,setSent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState("");
  const set=(k,v)=>setF(s=>({...s,[k]:v}));
  const valid=f.nome.trim()&&f.email.trim()&&f.messaggio.trim();
  const encode=(d)=>Object.keys(d).map(k=>encodeURIComponent(k)+"="+encodeURIComponent(d[k])).join("&");
  const submit=async()=>{ setErr(""); setBusy(true); try{ await fetch("/",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:encode({"form-name":"contatti",...f})}); setSent(true); }catch(e){ setErr("Invio non riuscito. Puoi scriverci all'email qui sotto."); } setBusy(false); };
  return (
    <main style={{maxWidth:760,margin:"0 auto",padding:"24px 16px 8px"}}>
      <h1 style={{fontFamily:"Anton",fontSize:"clamp(26px,6vw,38px)",color:C.navy,margin:"0 0 8px",fontWeight:400,letterSpacing:.3}}>Contatti</h1>
      <p style={{color:C.navySoft,fontSize:15.5,lineHeight:1.5,marginTop:0}}>Segnalazioni, collaborazioni o richieste: scrivici. Leggiamo tutto.</p>
      <div style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:18,marginTop:18}}>
        {sent? <div style={{textAlign:"center",padding:"24px 8px"}}><div style={{fontFamily:"Anton",fontSize:22,color:C.navy,marginBottom:8}}>Messaggio inviato</div><p style={{color:C.navySoft,margin:0}}>Grazie, ti risponderemo appena possibile.</p></div>
        : <div style={{display:"flex",flexDirection:"column",gap:14}}>
            <div style={{display:"flex",gap:12,flexWrap:"wrap"}}>
              <div style={{flex:"1 1 200px"}}><label style={labStyle}>Nome *</label><input style={inStyle} value={f.nome} onChange={e=>set("nome",e.target.value)} placeholder="Come ti chiami" aria-label="Nome (obbligatorio)" autoComplete="name" required/></div>
              <div style={{flex:"1 1 200px"}}><label style={labStyle}>Email *</label><input type="email" style={inStyle} value={f.email} onChange={e=>set("email",e.target.value)} placeholder="La tua email" aria-label="Email (obbligatoria)" autoComplete="email" required/></div>
            </div>
            <div><label style={labStyle}>Oggetto</label><input style={inStyle} value={f.oggetto} onChange={e=>set("oggetto",e.target.value)} placeholder="Di cosa si tratta" aria-label="Oggetto"/></div>
            <div><label style={labStyle}>Messaggio *</label><textarea style={{...inStyle,minHeight:120,resize:"vertical"}} value={f.messaggio} onChange={e=>set("messaggio",e.target.value)} placeholder="Scrivi qui…" aria-label="Messaggio (obbligatorio)" required/></div>
            {err&&<div style={{color:C.red,fontSize:13.5}}>{err}</div>}
            <button disabled={!valid||busy} onClick={submit} style={{background:valid&&!busy?C.blue:C.line,color:"#fff",border:"none",borderRadius:12,padding:13,fontWeight:700,fontSize:16,cursor:valid&&!busy?"pointer":"not-allowed"}}>{busy?"Invio…":"Invia messaggio"}</button>
          </div>}
      </div>
      {(info.email||info.phone||SOCIALS.some(s=>info[s.k]))&&(
        <div style={{marginTop:22,display:"flex",flexDirection:"column",gap:12}}>
          {info.email&&<a href={"mailto:"+info.email} style={{display:"flex",alignItems:"center",gap:10,color:C.navy,textDecoration:"none",fontSize:15,fontWeight:600}}><span style={{display:"flex",width:34,height:34,borderRadius:8,background:C.blue,alignItems:"center",justifyContent:"center"}}><Ic n="mail" s={17} c="#fff"/></span>{info.email}</a>}
          {info.phone&&<a href={"tel:"+info.phone.replace(/\s/g,"")} style={{display:"flex",alignItems:"center",gap:10,color:C.navy,textDecoration:"none",fontSize:15,fontWeight:600}}><span style={{display:"flex",width:34,height:34,borderRadius:8,background:C.amber,alignItems:"center",justifyContent:"center"}}><Ic n="phone" s={17} c={C.navy}/></span>{info.phone}</a>}
          {SOCIALS.some(s=>info[s.k])&&<div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:4}}>{SOCIALS.filter(s=>info[s.k]).map(s=><a key={s.k} href={info[s.k]} target="_blank" rel="noreferrer" style={{display:"flex",alignItems:"center",gap:8,background:C.card,border:"1px solid "+C.line,borderRadius:10,padding:"8px 12px",textDecoration:"none",color:C.navy,fontSize:14,fontWeight:600}}><span style={{display:"flex",width:24,height:24,borderRadius:6,background:s.col,alignItems:"center",justifyContent:"center"}}><Ic n={s.ic} s={14} c="#fff"/></span>{s.n}</a>)}</div>}
        </div>
      )}
    </main>
  );
}

function NewsletterPage({lettore,onEntrato,onSessioneScaduta,onPage}){
  const [stato,setStato]=useState("idle"); // idle | busy | iscritto | gia_iscritto | errore
  useEffect(()=>{
    document.title="Newsletter · Iattualità";
    const c=document.querySelector('link[rel="canonical"]'); if(c)c.setAttribute("href","https://iattualita.it/newsletter");
    const dm=document.querySelector('meta[name="description"]'); const prev=dm?dm.getAttribute("content"):null;
    if(dm)dm.setAttribute("content","La settimana in 5 notizie, verificate con i dati: ogni domenica mattina nella tua email. Informazione indipendente, niente spam.");
    return ()=>{ document.title="Iattualità · Notizie verificate con i dati"; const cc=document.querySelector('link[rel="canonical"]'); if(cc)cc.setAttribute("href","https://iattualita.it/"); if(dm&&prev!=null)dm.setAttribute("content",prev); };
  },[]);
  // Chi e' gia' dentro: si chiede al server se e' anche iscritto, per non
  // proporre "Iscrivimi" a chi la newsletter la riceve gia'.
  useEffect(()=>{ if(!lettore)return; let vivo=true; (async()=>{ try{
    const r=await fetch("/.netlify/functions/lettore",{credentials:"same-origin"});
    if(!vivo)return;
    if(r.status===401){ onSessioneScaduta&&onSessioneScaduta(); return; }
    const d=await r.json(); if(d&&d.newsletter==="iscritto") setStato(s=>s==="idle"?"gia_iscritto":s);
  }catch(e){} })(); return ()=>{ vivo=false; }; },[lettore]);
  // Chi si registra da questa pagina con la casella spuntata e' gia' iscritto:
  // lo si mostra subito invece di riproporgli il pulsante.
  const appenaEntrato=(d)=>{ const nl=d&&d.newsletter; if(nl==="iscritto"||nl==="gia_iscritto") setStato(nl); onEntrato&&onEntrato(d); };
  // Chi ha gia' fatto l'accesso ha un indirizzo gia' verificato: basta un clic.
  const iscrivimi=async()=>{
    setStato("busy");
    const r=await apiLettore("newsletter");
    if(r.status===401){ onSessioneScaduta&&onSessioneScaduta(); setStato("idle"); return; }
    if(!r.ok){ setStato("errore"); return; }
    setStato(r.d.newsletter==="gia_iscritto"?"gia_iscritto":"iscritto");
    traccia("newsletter_iscrizione");
  };
  return (
    <main id="top" style={{maxWidth:760,margin:"0 auto",padding:"24px 16px 8px"}}>
      <h1 style={{fontFamily:"Anton",fontSize:"clamp(26px,6vw,38px)",color:C.navy,margin:"0 0 8px",fontWeight:400,letterSpacing:.3}}>La settimana in 5 notizie</h1>
      <p style={{color:C.navySoft,fontSize:16.5,lineHeight:1.5,marginTop:0}}>Ogni domenica mattina nella tua email, verificate con i dati: cinque notizie, il numero della settimana, tre minuti di lettura. Puoi disiscriverti quando vuoi.</p>
      <div style={{marginTop:18}}>
        {lettore
          ? <div style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:18}}>
              {stato==="iscritto"||stato==="gia_iscritto"
                ? <div style={{textAlign:"center",padding:"10px 6px"}}>
                    <div style={{fontFamily:"Anton",fontSize:22,color:C.navy,marginBottom:8}}>{stato==="iscritto"?"Iscrizione fatta":"Sei già iscritto"}</div>
                    <p style={{color:C.navySoft,fontSize:14.5,margin:0,lineHeight:1.55}}>Ti arriverà ogni settimana all'indirizzo con cui hai fatto l'accesso. Se non la trovi, controlla Promozioni e Spam.</p>
                  </div>
                : <div style={{display:"flex",flexDirection:"column",gap:12}}>
                    <p style={{margin:0,color:C.navySoft,fontSize:15,lineHeight:1.5}}>Hai già fatto l'accesso: la newsletter arriva allo stesso indirizzo, senza bisogno di confermarlo di nuovo.</p>
                    {stato==="errore"&&<div style={erroreStyle}>Non è riuscito. Riprova tra poco.</div>}
                    <button onClick={iscrivimi} disabled={stato==="busy"} style={{...bottoneStyle(true),opacity:stato==="busy"?.6:1}}>{stato==="busy"?"Iscrizione…":"Iscrivimi alla newsletter"}</button>
                  </div>}
            </div>
          : <AccessoBox variante="newsletter" onEntrato={appenaEntrato} onPage={onPage}/>}
      </div>
    </main>
  );
}


// ====== PRODUZIONI VIDEO (ProduzionIAttualità) ======
// La vetrina dei servizi per altre testate: reel sulle singole notizie e TG
// con il conduttore e i colori del cliente. I testi stanno in
// shared/site-pages.js (PRODUZIONI), gli stessi che vede il crawler. Gli
// esempi non sono scritti a mano: sono l'ultimo TG e l'ultimo meteo gia'
// pubblicati, cosi' la pagina resta aggiornata da sola.
const PROD_ACCENTI=["#1B9CD9","#1B7A3D","#3C96B7","#2C5AA0","#E8A33D"];

function MarchioProduzioni({col}){
  return <React.Fragment>PRODUZION<span style={{color:"#3C96B7"}}>IA</span><span style={{color:col}}>TTUALITÀ</span></React.Fragment>;
}

function ProduzioniPage({news,onOpen,onPage,onSerie}){
  const d=PRODUZIONI;
  useEffect(()=>{
    document.title=d.title;
    const setN=(n,v)=>{ let m=document.querySelector('meta[name="'+n+'"]'); if(!m){ m=document.createElement("meta"); m.setAttribute("name",n); document.head.appendChild(m);} m.setAttribute("content",v||""); };
    setN("description",d.desc);
    const c=document.querySelector('link[rel="canonical"]'); if(c)c.setAttribute("href","https://iattualita.it/produzioni");
    return ()=>{ document.title="Iattualità · Notizie verificate con i dati"; const cc=document.querySelector('link[rel="canonical"]'); if(cc)cc.setAttribute("href","https://iattualita.it/"); };
  },[]);

  // Esempi: l'ultimo TG e l'ultimo meteo. Se uno manca, l'altro resta.
  const lista=news||[];
  const tg=lista.find(n=>n.serie==="TG"&&ytId(n.video));
  const meteo=lista.find(n=>n.serie==="Meteo"&&ytId(n.video));
  const esempi=[tg&&{tipo:"TG",col:RUBRICA_COL.TG,item:tg},meteo&&{tipo:"Meteo",col:RUBRICA_COL.Meteo,item:meteo}].filter(Boolean);

  const mailto=mailtoProduzioni();
  const vai=(slug)=>(e)=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage(slug); };
  const vaiSerie=(k)=>(e)=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onSerie&&onSerie(k); };
  const apri=(item)=>(e)=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onOpen&&onOpen(item); };
  const h2={fontFamily:"Anton",fontSize:"clamp(22px,5vw,28px)",color:C.navy,fontWeight:400,letterSpacing:.2,margin:"0 0 12px",lineHeight:1.1};
  const testo={color:C.navySoft,fontSize:16,lineHeight:1.6,margin:"0 0 12px"};
  const sezione={marginTop:40};
  const chip={fontSize:14,fontWeight:700,color:C.navy,textDecoration:"none",background:C.card,border:"1px solid "+C.line,borderRadius:999,padding:"8px 15px",display:"inline-flex",alignItems:"center",gap:6};
  const ctaPrimaria={display:"inline-flex",alignItems:"center",gap:8,background:C.amber,color:C.navy,borderRadius:11,padding:"13px 22px",fontWeight:800,fontSize:15.5,textDecoration:"none"};

  return (
    <main style={{maxWidth:960,margin:"0 auto",padding:"20px 16px 8px",fontFamily:"Barlow,system-ui,sans-serif"}}>
      <section style={{background:C.navy,borderRadius:20,padding:"clamp(24px,6vw,48px)",color:"#fff"}}>
        <div style={{fontSize:13,fontWeight:800,letterSpacing:1.6,color:"rgba(255,255,255,.75)",marginBottom:14}}><MarchioProduzioni col="rgba(255,255,255,.75)"/></div>
        <h1 style={{fontFamily:"Anton",fontSize:"clamp(32px,8vw,56px)",fontWeight:400,lineHeight:1.02,margin:"0 0 16px",letterSpacing:.3,maxWidth:720}}>{d.h1}</h1>
        <p style={{fontSize:"clamp(16px,3.6vw,19px)",lineHeight:1.5,color:"rgba(255,255,255,.85)",margin:"0 0 24px",maxWidth:640}}>{d.intro}</p>
        <div style={{display:"flex",flexWrap:"wrap",gap:12}}>
          <a href={mailto} style={ctaPrimaria}><Ic n="mail" s={18} c={C.navy}/> Richiedi un preventivo</a>
          <a href="#esempi" style={{display:"inline-flex",alignItems:"center",gap:8,color:"#fff",border:"1px solid rgba(255,255,255,.4)",borderRadius:11,padding:"12px 20px",fontWeight:700,fontSize:15.5,textDecoration:"none"}}><Ic n="play" s={16} c="#fff"/> Guarda gli esempi</a>
        </div>
        {d.prezzi.prova&&<p style={{margin:"16px 0 0",fontSize:14.5,fontWeight:700,color:C.amber}}>{d.prezzi.prova.h} prima di decidere</p>}
      </section>

      <section style={sezione}>
        <h2 style={h2}>Cosa facciamo</h2>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(175px,1fr))",gap:12}}>
          {d.servizi.map((s,i)=>(
            <div key={i} style={{background:C.card,border:"1px solid "+C.line,borderTop:"4px solid "+PROD_ACCENTI[i%PROD_ACCENTI.length],borderRadius:14,padding:"16px 16px 14px"}}>
              <h3 style={{fontFamily:"Anton",fontSize:20,color:C.navy,fontWeight:400,margin:"0 0 6px",letterSpacing:.2}}>{s.h}</h3>
              <p style={{...testo,fontSize:15,margin:0}}>{s.p}</p>
            </div>
          ))}
        </div>
      </section>

      <section style={sezione}>
        <h2 style={h2}>Come funziona</h2>
        <ol style={{listStyle:"none",padding:0,margin:0,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(240px,1fr))",gap:12}}>
          {d.passi.map((p,i)=>(
            <li key={i} style={{display:"flex",gap:14,alignItems:"flex-start",background:C.card,border:"1px solid "+C.line,borderRadius:14,padding:16}}>
              <span aria-hidden="true" style={{flexShrink:0,width:36,height:36,borderRadius:"50%",background:C.amber,color:C.navy,display:"inline-flex",alignItems:"center",justifyContent:"center",fontFamily:"Anton",fontSize:19}}>{i+1}</span>
              <div><h3 style={{fontFamily:"Anton",fontSize:19,color:C.navy,fontWeight:400,margin:"4px 0 4px"}}>{p.h}</h3><p style={{...testo,fontSize:15,margin:0}}>{p.p}</p></div>
            </li>
          ))}
        </ol>
      </section>

      <section style={{...sezione,background:C.card,border:"1px solid "+C.line,borderRadius:18,padding:"clamp(18px,4vw,28px)"}}>
        <h2 style={h2}>{d.suMisura.h}</h2>
        <p style={testo}>{d.suMisura.p}</p>
        <ul style={{listStyle:"none",padding:0,margin:"6px 0 0",display:"flex",flexWrap:"wrap",gap:8}}>
          {d.suMisura.punti.map((t,i)=><li key={i} style={{fontSize:14,fontWeight:700,color:C.navy,background:C.cream,borderRadius:999,padding:"8px 14px"}}>{t}</li>)}
        </ul>
      </section>

      <section id="esempi" style={{...sezione,scrollMarginTop:20}}>
        <h2 style={h2}>Esempi</h2>
        {esempi.length>0
          ? <div style={{display:"flex",flexWrap:"wrap",gap:18,justifyContent:"center"}}>
              {esempi.map(({tipo,col,item},i)=>(
                <div key={i} style={{flex:"1 1 220px",maxWidth:280}}>
                  <PlayerVerticale yt={ytId(item.video)} title={item.title}/>
                  <div style={{fontSize:12,fontWeight:800,color:col,letterSpacing:.5,textTransform:"uppercase",margin:"10px 0 4px"}}>{tipo}</div>
                  <a href={articlePath(item)} onClick={apri(item)} style={{fontSize:15,fontWeight:700,color:C.navy,textDecoration:"none",lineHeight:1.3}}>{item.title}</a>
                </div>
              ))}
            </div>
          : <p style={testo}>Trovi i nostri video nelle pagine del TG e del meteo.</p>}
        <div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:18,justifyContent:"center"}}>
          <a href={seriePath("TG")} onClick={vaiSerie("TG")} style={chip}>Tutti i TG</a>
          <a href={seriePath("Meteo")} onClick={vaiSerie("Meteo")} style={chip}>Tutti i meteo</a>
        </div>
      </section>

      <section style={sezione}>
        <h2 style={h2}>{d.perche.h}</h2>
        <p style={testo}>{d.perche.p}</p>
        <div style={{display:"flex",flexWrap:"wrap",gap:10}}>
          <a href="/numeri" onClick={vai("numeri")} style={chip}>I nostri numeri</a>
          <a href="/standard-editoriali" onClick={vai("standard-editoriali")} style={chip}>Come verifichiamo</a>
          <a href="/trasparenza-ia" onClick={vai("trasparenza-ia")} style={chip}>Come usiamo l'IA</a>
        </div>
      </section>

      <section style={sezione}>
        <h2 style={h2}>{d.prezzi.h}</h2>
        <p style={testo}>{d.prezzi.p}</p>
        {d.prezzi.prova&&<div style={{background:C.card,border:"1px solid "+C.line,borderLeft:"5px solid "+C.amber,borderRadius:12,padding:"14px 16px",margin:"4px 0 16px"}}>
          <h3 style={{fontFamily:"Anton",fontSize:20,color:C.navy,fontWeight:400,margin:"0 0 4px",letterSpacing:.2}}>{d.prezzi.prova.h}</h3>
          <p style={{...testo,fontSize:15.5,margin:0}}>{d.prezzi.prova.p}</p>
        </div>}
        <a href={mailto} style={{...ctaPrimaria,background:C.navy,color:"#fff"}}><Ic n="mail" s={18} c="#fff"/> Chiedi il preventivo</a>
      </section>

      <section style={sezione}>
        <h2 style={h2}>Domande frequenti</h2>
        <div style={{display:"grid",gap:10}}>
          {d.faq.map((f,i)=>(
            <details key={i} style={{background:C.card,border:"1px solid "+C.line,borderRadius:12,padding:"14px 16px"}}>
              <summary style={{cursor:"pointer",fontWeight:700,fontSize:16,color:C.navy}}>{f.q}</summary>
              <p style={{...testo,fontSize:15.5,margin:"10px 0 0"}}>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section style={{...sezione,background:C.navy,borderRadius:20,padding:"clamp(22px,5vw,36px)",color:"#fff",textAlign:"center"}}>
        <h2 style={{...h2,color:"#fff"}}>Raccontateci cosa vi serve</h2>
        <p style={{fontSize:16,lineHeight:1.55,color:"rgba(255,255,255,.85)",margin:"0 auto 20px",maxWidth:560}}>Scriveteci la testata, i formati e quanti video vi servono: vi rispondiamo con una proposta su misura.</p>
        <div style={{display:"flex",flexWrap:"wrap",gap:12,justifyContent:"center"}}>
          <a href={mailto} style={ctaPrimaria}><Ic n="mail" s={18} c={C.navy}/> {d.email}</a>
          <a href={d.instagram} target="_blank" rel="noopener noreferrer" style={{display:"inline-flex",alignItems:"center",gap:8,color:"#fff",border:"1px solid rgba(255,255,255,.4)",borderRadius:11,padding:"12px 20px",fontWeight:700,fontSize:15.5,textDecoration:"none"}}><Ic n="ig" s={17} c="#fff"/> Instagram</a>
        </div>
      </section>
    </main>
  );
}

// ====== FIRME E PAGINE AUTORE ======
// La firma porta alla pagina dell'autore (shared/site-pages.js, AUTORI). Le
// varianti scritte a mano si mostrano con il nome giusto; una firma che non e'
// tra gli autori resta testo semplice.
function autoreLd(firma){
  const k=autoreDaFirma(firma);
  if(k) return {"@type":AUTORI[k].tipo,"name":AUTORI[k].nome,"url":"https://iattualita.it"+autorePath(k)};
  if(firma&&String(firma).trim()) return {"@type":"Person","name":String(firma).trim()};
  return {"@type":"Organization","name":"Iattualità"};
}

function Firma({firma,onPage}){
  const k=autoreDaFirma(firma);
  if(!k) return <span rel="author">{String(firma||"").trim()}</span>;
  return <a href={autorePath(k)} rel="author" onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage("autore/"+k); }} style={{color:C.blueDeep,textDecoration:"none"}}>{AUTORI[k].nome}</a>;
}

function AutorePage({slug,news,loading,onOpen,onPage}){
  const au=AUTORI[slug];
  const [quanti,setQuanti]=useState(20);
  useEffect(()=>{ setQuanti(20); },[slug]);
  useEffect(()=>{ if(!au)return;
    document.title=au.nome+" · "+au.ruolo+" · Iattualità";
    let m=document.querySelector('meta[name="description"]'); if(!m){ m=document.createElement("meta"); m.setAttribute("name","description"); document.head.appendChild(m);} m.setAttribute("content",au.bio[0]);
    const c=document.querySelector('link[rel="canonical"]'); if(c)c.setAttribute("href","https://iattualita.it"+autorePath(slug));
    return ()=>{ document.title="Iattualità · Notizie verificate con i dati"; const cc=document.querySelector('link[rel="canonical"]'); if(cc)cc.setAttribute("href","https://iattualita.it/"); };
  },[slug]);
  if(!au) return null;
  const suoi=(news||[]).filter(n=>autoreDaFirma(n.author_name)===slug);
  const link=(k,label)=><a key={k} href={"/"+k} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage(k); }} style={{fontSize:13.5,fontWeight:600,color:C.navy,textDecoration:"none",background:C.card,border:"1px solid "+C.line,borderRadius:999,padding:"7px 14px"}}>{label}</a>;
  return (
    <main style={{maxWidth:760,margin:"0 auto",padding:"24px 16px 8px"}}>
      <p style={{fontSize:12.5,color:C.gray,margin:"0 0 8px"}}><a href="/chi-siamo" onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage("chi-siamo"); }} style={{color:C.blueDeep,textDecoration:"none",fontWeight:600}}>Chi siamo</a></p>
      <h1 style={{fontFamily:"Anton",fontSize:"clamp(26px,6vw,38px)",color:C.navy,margin:"0 0 4px",fontWeight:400,letterSpacing:.3}}>{au.nome}</h1>
      <p style={{color:C.navy,fontSize:16,fontWeight:700,margin:"0 0 14px"}}>{au.ruolo}</p>
      {au.bio.map((t,i)=><p key={i} style={{color:C.navySoft,fontSize:15.5,lineHeight:1.65,margin:"0 0 10px"}}>{t}</p>)}
      {(suoi.length>0||loading)&&<section style={{marginTop:26}}>
        <h2 style={{fontFamily:"Anton",fontSize:22,color:C.navy,fontWeight:400,letterSpacing:.2,margin:"0 0 10px"}}>Gli articoli{suoi.length?" ("+suoi.length+")":""}</h2>
        {loading&&!suoi.length?<p style={{color:C.gray,fontSize:14.5}}>Caricamento…</p>:
        <ul style={{listStyle:"none",padding:0,margin:0}}>
          {suoi.slice(0,quanti).map(n=>(
            <li key={n.id} style={{padding:"12px 0",borderBottom:"1px solid "+C.line}}>
              <a href={articlePath(n)} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onOpen(n); }} style={{color:C.navy,fontWeight:700,fontSize:16,textDecoration:"none",lineHeight:1.3}}>{n.title}</a>
              {n.subtitle&&<div style={{color:C.navySoft,fontSize:14,lineHeight:1.45,marginTop:3}}>{n.subtitle}</div>}
            </li>
          ))}
        </ul>}
        {suoi.length>quanti&&<button onClick={()=>setQuanti(q=>q+20)} style={{marginTop:14,background:C.card,border:"1px solid "+C.line,borderRadius:10,padding:"10px 16px",fontWeight:700,color:C.navy,cursor:"pointer"}}>Mostra altri</button>}
      </section>}
      <div style={{marginTop:26,paddingTop:18,borderTop:"1px solid "+C.line,display:"flex",flexWrap:"wrap",gap:10}}>
        {link("chi-siamo","Chi siamo")}{link("standard-editoriali","Standard editoriali")}{link("trasparenza-ia","Trasparenza sull'IA")}
      </div>
    </main>
  );
}

function StaticPage({page,info,onPage}){
  const d=STATIC_PAGES[page];
  useEffect(()=>{ if(!d)return;
    document.title=d.title;
    const setN=(n,v)=>{ let m=document.querySelector('meta[name="'+n+'"]'); if(!m){ m=document.createElement("meta"); m.setAttribute("name",n); document.head.appendChild(m);} m.setAttribute("content",v||""); };
    setN("description",d.desc);
    const c=document.querySelector('link[rel="canonical"]'); if(c)c.setAttribute("href","https://iattualita.it/"+page);
    return ()=>{ document.title="Iattualità · Notizie verificate con i dati"; const cc=document.querySelector('link[rel="canonical"]'); if(cc)cc.setAttribute("href","https://iattualita.it/"); };
  },[page]);
  if(!d)return null;
  return (
    <main style={{maxWidth:760,margin:"0 auto",padding:"24px 16px 8px"}}>
      <h1 style={{fontFamily:"Anton",fontSize:"clamp(26px,6vw,38px)",color:C.navy,margin:"0 0 8px",fontWeight:400,letterSpacing:.3}}>{d.h1}</h1>
      <p style={{color:C.navySoft,fontSize:15.5,lineHeight:1.55,marginTop:0}}>{d.intro}</p>
      {d.blocks.map((b,i)=>(
        <section key={i} style={{marginTop:22}}>
          {b.h&&<h2 style={{fontFamily:"Anton",fontSize:20,color:C.navy,fontWeight:400,letterSpacing:.2,margin:"0 0 8px"}}>{b.h}</h2>}
          {b.p.map((t,j)=><p key={j} style={{color:C.navySoft,fontSize:15.5,lineHeight:1.65,margin:"0 0 10px"}}>{t}</p>)}
          {b.links&&b.links.length>0&&<p style={{margin:"0 0 10px",display:"flex",flexWrap:"wrap",gap:"6px 14px"}}>{b.links.map(l=><a key={l.href} href={l.href} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage(l.href.replace(/^\//,"")); }} style={{color:C.blueDeep,fontWeight:700,fontSize:15,textDecoration:"none"}}>{l.label} →</a>)}</p>}
        </section>
      ))}
      {info&&info.email&&<p style={{marginTop:24,fontSize:15,color:C.navy}}>Contattaci: <a href={"mailto:"+info.email} style={{color:C.blueDeep,fontWeight:600,textDecoration:"none"}}>{info.email}</a></p>}
      <div style={{marginTop:26,paddingTop:18,borderTop:"1px solid "+C.line,display:"flex",flexWrap:"wrap",gap:10}}>
        {Object.keys(STATIC_PAGES).filter(k=>k!==page).map(k=>(
          <a key={k} href={"/"+k} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage(k); }} style={{fontSize:13.5,fontWeight:600,color:C.navy,textDecoration:"none",background:C.card,border:"1px solid "+C.line,borderRadius:999,padding:"7px 14px"}}>{STATIC_PAGES[k].h1}</a>
        ))}
      </div>
    </main>
  );
}

// Nel piede basta un invito: il modulo vero sta nella pagina Newsletter, con
// il codice di verifica che fa anche entrare nel sito.
function Newsletter({onPage}){
  return (<div style={{marginBottom:28,paddingBottom:26,borderBottom:"1px solid rgba(255,255,255,.12)"}}>
    <h3 style={{fontFamily:"Anton",fontSize:22,margin:"0 0 6px",color:"#fff",fontWeight:400}}>La settimana in 5 notizie</h3>
    <p style={{color:"rgba(255,255,255,.8)",fontSize:14.5,lineHeight:1.5,margin:"0 0 14px",maxWidth:560}}>Ogni domenica mattina nella tua email, verificate con i dati. Niente spam, ti disiscrivi quando vuoi.</p>
    <a href="/newsletter" onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage("newsletter"); }} style={{display:"inline-flex",alignItems:"center",gap:8,background:C.amber,color:C.navy,borderRadius:11,padding:"12px 20px",fontWeight:800,fontSize:15,textDecoration:"none"}}><Ic n="mail" s={17} c={C.navy}/> Iscriviti alla newsletter</a>
  </div>);
}

// ====== ACCESSO DEI LETTORI: componenti ======
const erroreStyle={background:"#FDECEA",border:"1px solid #F5C6C0",color:"#B3261E",borderRadius:10,padding:"10px 12px",fontSize:14,lineHeight:1.45};
const bottoneStyle=(attivo)=>({width:"100%",background:attivo?C.navy:C.line,color:"#fff",border:"none",borderRadius:12,padding:"14px 16px",fontWeight:700,fontSize:16,cursor:attivo?"pointer":"not-allowed",fontFamily:"Barlow"});
const linkPrivacy=(onPage,colore)=>(<a href="/privacy" onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage("privacy"); }} style={{color:colore||C.blueDeep,fontWeight:600,textDecoration:"underline"}}>Privacy policy</a>);

const TESTI_ACCESSO={
  articolo:{titolo:"Continua a leggere",testo:"Iscriviti alla newsletter di Iattualità e leggi tutti gli articoli interi. Ti mandiamo un codice di 6 cifre per confermare l'email. Se sei già iscritto, usa la stessa email."},
  popup:{titolo:"Leggi Iattualità per intero",testo:"Iscriviti alla newsletter: ogni settimana le notizie verificate con i dati e, da subito, tutti gli articoli interi sul sito."},
  menu:{titolo:"Accedi o iscriviti",testo:"Scrivi la tua email: ti mandiamo un codice di 6 cifre. Vale sia per iscriverti la prima volta sia per rientrare."},
  newsletter:{titolo:null,testo:null},
  // A meta' articolo: titolo ed elenco stanno nella fascia blu del riquadro (OFFERTA).
  meta:{titolo:null,testo:null},
  fine:{titolo:"La settimana in 5 notizie",testo:"Ogni domenica mattina, verificate con i dati: tre minuti e sai cosa è successo. Ti mandiamo un codice di 6 cifre per confermare l'indirizzo."}
};
// Nel periodo in cui gli articoli sono aperti a tutti non si puo' promettere
// "gli articoli interi" in cambio dell'iscrizione: si leggono gia'.
// Dal 28/12/2026 il popup mostra tutto quello che si riceve, non solo la domenica.
const POPUP_APERTO={titolo:null,testo:null};

// Cosa riceve chi si iscrive: l'elenco del riquadro a meta' articolo (Andre',
// 25/12/2026: "non l'elenco delle notizie, ma l'elenco di cosa offriamo").
// Ogni voce deve essere vera: se una cosa non la mandiamo piu', si toglie da qui.
const OFFERTA=[
  "La settimana in 5 notizie, la domenica alle 8",
  "Il meteo della settimana in anteprima, la domenica sera",
  "Il meteo e le allerte del tuo comune, se lo indichi qui sotto",
  "«Verificalo per me»: rispondi alle nostre mail con una notizia, la controlliamo noi"
];

// Nel popup e nella pagina Newsletter (31/12/2026: le storie promettono anche le
// guide) l'elenco completo, piu' corto: sul telefono deve stare in una schermata.
const OFFERTA_POPUP=[
  "Le 5 notizie della settimana, la domenica alle 8",
  "Il meteo della settimana in anteprima, la domenica sera",
  "Il meteo e le allerte del tuo comune, ogni mattina",
  "«Verificalo per me»: ci mandi una notizia, la controlliamo noi",
  "Le nostre guide pratiche in PDF, appena escono"
];

// Il modulo in due passi: email, poi codice. Lo stesso ovunque (fine
// articolo, popup, menu, pagina Newsletter); cambiano solo i testi.
//
// Leggere gli articoli interi richiede l'iscrizione alla newsletter (scelta
// della redazione, 3 nov 2026). Non c'e' casella da spuntare: il modulo dice
// in chiaro, prima dell'invio, che chiedere il codice vuol dire iscriversi.
function AccessoBox({variante,onEntrato,onPage,compatto}){
  const aperto=tuttiAperti();
  const t=(aperto&&variante==="popup")?POPUP_APERTO:(TESTI_ACCESSO[variante]||TESTI_ACCESSO.articolo);
  const [passo,setPasso]=useState("email");   // email | codice
  const [email,setEmail]=useState("");
  const [trap,setTrap]=useState("");
  const [codice,setCodice]=useState("");
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState("");
  const [puoRimandare,setPuoRimandare]=useState(false);
  const emailOk=/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const pronto=emailOk;
  // Solo a meta' articolo: chi spunta il meteo sceglie anche il comune. La
  // spunta parte vuota: il meteo del mattino e' un consenso a parte.
  // Anche nella pagina Newsletter (26/12/2026, Nicola): post e storie promettono
  // le stesse cose, e chi arriva da li' deve ritrovarle e poter scegliere il comune.
  const popup=aperto&&variante==="popup";
  const conGuide=popup||variante==="newsletter";
  const meta=variante==="meta"||variante==="newsletter"||popup;
  const [vuoiMeteo,setVuoiMeteo]=useState(false);
  const [com,setCom]=useState(null);
  const [q,setQ]=useState("");
  const comuni=useComuni(meta&&vuoiMeteo), nq=normC(q);
  const trovati=!comuni||nq.length<2?[]:[...comuni.filter(x=>normC(x.nome)===nq),...comuni.filter(x=>normC(x.nome)!==nq&&normC(x.nome).startsWith(nq)).sort((a,b)=>b.cap-a.cap||a.nome.length-b.nome.length)].slice(0,6);
  const idBase=React.useRef("acc-"+Math.random().toString(36).slice(2,8)).current;
  const codiceRef=React.useRef(null);

  // "Rimanda il codice" compare dopo 30 secondi: prima, la mail e' quasi
  // sempre in arrivo, e un secondo invio fa solo confusione su quale usare.
  useEffect(()=>{ if(passo!=="codice")return; setPuoRimandare(false); const k=setTimeout(()=>setPuoRimandare(true),30000); return ()=>clearTimeout(k); },[passo]);
  useEffect(()=>{ if(passo==="codice"&&codiceRef.current){ try{ codiceRef.current.focus(); }catch(e){} } },[passo]);

  const chiediCodice=async()=>{
    if(!emailOk){ setErr("Controlla l'indirizzo email."); return; }
    if(meta&&vuoiMeteo&&!com){ setErr("Scegli il tuo comune dall'elenco, oppure togli la spunta del meteo."); return; }
    setBusy(true); setErr("");
    try{ await apiCodice(email.trim().toLowerCase(),true,trap,variante+(ARRIVO?":"+ARRIVO:""),meta&&vuoiMeteo&&com?{regione:com.reg,slug:com.slug}:null); setCodice(""); setPasso("codice"); traccia("accesso_codice_richiesto"); }
    catch(e){ setErr(e.message); }
    setBusy(false);
  };
  const verifica=async(c)=>{
    const val=(c!=null?c:codice).replace(/\D/g,"");
    if(val.length!==6){ setErr("Il codice è di 6 cifre."); return; }
    setBusy(true); setErr("");
    try{ const d=await apiVerifica(email.trim().toLowerCase(),val); setBusy(false); onEntrato&&onEntrato(d); return; }
    catch(e){ setErr(e.message); if(e.scaduto) setPuoRimandare(true); setCodice(""); }
    setBusy(false);
  };

  return (
    <div style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:popup&&passo!=="email"?"4px 34px 0 0":compatto?"4px 0 0":"20px 18px 22px",...(compatto?{border:"none",background:"transparent"}:{}),...(meta&&!popup?{overflow:"hidden"}:{})}}>
      {meta&&passo==="email"&&<div style={{background:C.navy,color:"#fff",margin:popup?"-22px -20px 16px":"-20px -18px 16px",padding:popup?"20px 48px 18px 20px":"18px 18px 16px",borderRadius:popup?"18px 18px 0 0":0}}>
        <div style={{fontSize:12,fontWeight:700,letterSpacing:2,color:C.amber,marginBottom:6}}>{popup?"UNA SOLA ISCRIZIONE":"GRATIS · UNA SOLA ISCRIZIONE"}</div>
        <div style={{fontFamily:"Anton",fontSize:24,lineHeight:1.1,marginBottom:12}}>Cosa ricevi da IAttualità</div>
        <ul style={{listStyle:"none",margin:0,padding:0,display:"flex",flexDirection:"column",gap:9}}>
          {(conGuide?OFFERTA_POPUP:OFFERTA).map((v,i)=><li key={i} style={{display:"flex",gap:10,alignItems:"flex-start",fontSize:15,fontWeight:600,lineHeight:1.3}}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={C.amber} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{flex:"none",marginTop:2}}><path d="M4 12.5l5 5L20 6.5"/></svg>
            <span>{v}</span>
          </li>)}
        </ul>
      </div>}
      {t.titolo&&<div style={{fontFamily:"Anton",fontSize:24,lineHeight:1.1,color:C.navy,margin:"0 0 8px"}}>{t.titolo}</div>}
      {passo==="email"
        ? <React.Fragment>
            {t.testo&&<p style={{fontSize:15,lineHeight:1.5,color:C.navySoft,margin:"0 0 14px"}}>{t.testo}</p>}
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              <div>
                <label htmlFor={idBase+"-email"} style={labStyle}>La tua email</label>
                <input id={idBase+"-email"} type="email" inputMode="email" value={email} onChange={e=>{setEmail(e.target.value); setErr("");}} onKeyDown={e=>e.key==="Enter"&&pronto&&chiediCodice()} style={{...inStyle,fontSize:16,padding:"12px 14px"}} placeholder="nome@esempio.it" autoComplete="email"/>
                <Honeypot value={trap} onChange={setTrap}/>
              </div>
              {meta&&<div style={{display:"flex",flexDirection:"column",gap:10}}>
                <label htmlFor={idBase+"-meteo"} style={{display:"flex",gap:10,alignItems:"flex-start",minHeight:44,fontSize:15,fontWeight:600,lineHeight:1.35,color:C.navy,cursor:"pointer"}}>
                  <input id={idBase+"-meteo"} type="checkbox" checked={vuoiMeteo} onChange={e=>{ setVuoiMeteo(e.target.checked); setErr(""); }} style={{width:22,height:22,flex:"none",margin:"1px 0 0",accentColor:C.navy}}/>
                  <span>Voglio anche il meteo del mio comune ogni mattina</span>
                </label>
                {vuoiMeteo&&(com
                  ? <div style={{...inStyle,fontSize:16,padding:"12px 14px",display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                      <b style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{com.nome}</b>
                      <button type="button" onClick={()=>{ setCom(null); setQ(""); setErr(""); }} style={{background:"none",border:"none",padding:"4px 0",color:C.blueDeep,fontWeight:600,cursor:"pointer",fontFamily:"Barlow",fontSize:14,textDecoration:"underline",whiteSpace:"nowrap"}}>Cambia</button>
                    </div>
                  : <div style={{position:"relative"}}>
                      <label htmlFor={idBase+"-comune"} style={labStyle}>Il tuo comune</label>
                      <input id={idBase+"-comune"} value={q} onChange={e=>{ setQ(e.target.value); setErr(""); }} onKeyDown={e=>{ if(e.key==="Enter"&&trovati[0]){ e.preventDefault(); setCom(trovati[0]); } }} placeholder="Scrivi le prime lettere" autoComplete="off" style={{...inStyle,fontSize:16,padding:"12px 14px"}}/>
                      {nq.length>=2&&comuni&&<div style={{position:"absolute",left:0,right:0,top:"100%",zIndex:14,marginTop:6,background:"#fff",border:"1px solid "+C.line,borderRadius:10,overflow:"hidden",boxShadow:"0 8px 28px rgba(15,26,46,.18)"}}>
                        {trovati.map(x=><button type="button" key={x.reg+x.slug} onClick={()=>{ setCom(x); setErr(""); }} style={{display:"block",width:"100%",textAlign:"left",border:"none",borderBottom:"1px solid "+C.line,background:"#fff",padding:"12px 14px",fontFamily:"Barlow",fontWeight:600,fontSize:15.5,color:C.navy,cursor:"pointer"}}>{x.nome} <span style={{color:C.gray,fontWeight:500}}>({x.prov})</span></button>)}
                        {!trovati.length&&<div style={{padding:"12px 14px",color:C.navySoft,fontSize:15}}>Nessun comune con questo nome.</div>}
                      </div>}
                    </div>)}
              </div>}
              {err&&<div role="alert" style={erroreStyle}>{err}</div>}
              <button onClick={chiediCodice} disabled={!pronto||busy} style={{...bottoneStyle(pronto&&!busy)}}>{busy?"Invio del codice…":popup?"Iscriviti":meta?"Iscriviti gratis":"Iscriviti e ricevi il codice"}</button>
              <p style={{fontSize:12.5,color:C.gray,margin:0,lineHeight:1.5}}>{conGuide?"Continuando ti iscrivi alla newsletter di Iattualità: le mail della domenica e le guide, quando escono. Puoi disiscriverti quando vuoi dal link in ogni email.":aperto?"Continuando ti iscrivi alla newsletter settimanale di Iattualità. Puoi disiscriverti quando vuoi dal link in ogni email.":"Continuando ti iscrivi alla newsletter settimanale di Iattualità, che serve per leggere gli articoli interi. Puoi disiscriverti quando vuoi dal link in ogni email: gli articoli torneranno visibili in anteprima."}{meta&&vuoiMeteo?" Con la spunta ricevi anche il meteo del tuo comune ogni mattina: lo fermi dal link in fondo a quelle email.":""} Niente password, niente cessione a terzi. Dettagli nella {linkPrivacy(onPage)}.</p>
            </div>
          </React.Fragment>
        : <div style={{display:"flex",flexDirection:"column",gap:12}}>
            <p style={{fontSize:15,lineHeight:1.5,color:C.navySoft,margin:0}}>Ti abbiamo scritto a <b style={{color:C.navy,wordBreak:"break-all"}}>{email.trim().toLowerCase()}</b>. Inserisci qui il codice di 6 cifre: vale 30 minuti.</p>
            <p style={{fontSize:14.5,lineHeight:1.5,color:C.navy,margin:0,background:C.cream,border:"1px solid "+C.line,borderRadius:8,padding:"10px 12px"}}><b>Non vedi la mail?</b> Su Gmail apri la scheda <b>Aggiornamenti</b>: arriva quasi sempre lì, senza notifica. Altrimenti guarda in Promozioni o Spam. Il mittente è <b>Redazione Iattualità</b>.</p>
            <div>
              <label htmlFor={idBase+"-codice"} style={labStyle}>Codice</label>
              <input id={idBase+"-codice"} ref={codiceRef} value={codice} onChange={e=>{ const v=e.target.value.replace(/\D/g,"").slice(0,6); setCodice(v); setErr(""); if(v.length===6&&!busy) verifica(v); }} onKeyDown={e=>e.key==="Enter"&&verifica()} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} placeholder="000000" style={{...inStyle,fontSize:26,letterSpacing:8,textAlign:"center",fontWeight:700,padding:"12px 14px"}}/>
            </div>
            {err&&<div role="alert" style={erroreStyle}>{err}</div>}
            <button onClick={()=>verifica()} disabled={codice.length!==6||busy} style={bottoneStyle(codice.length===6&&!busy)}>{busy?"Controllo…":"Entra"}</button>
            <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",fontSize:13.5}}>
              <button onClick={()=>{ setPasso("email"); setErr(""); }} style={{background:"none",border:"none",padding:0,color:C.blueDeep,fontWeight:600,cursor:"pointer",fontFamily:"Barlow",fontSize:13.5}}>‹ Cambia email</button>
              {puoRimandare
                ? <button onClick={chiediCodice} disabled={busy} style={{background:"none",border:"none",padding:0,color:C.blueDeep,fontWeight:600,cursor:"pointer",fontFamily:"Barlow",fontSize:13.5}}>Rimanda il codice</button>
                : <span style={{color:C.gray}}>Non è arrivato? Tra poco potrai rimandarlo.</span>}
            </div>
          </div>}
    </div>
  );
}

// Divide il testo (gia' ripulito) dopo il terzo paragrafo, per metterci in
// mezzo l'invito alla newsletter. Taglia solo tra elementi di primo livello,
// cosi' non spezza citazioni, elenchi o tabelle, e solo se dopo restano
// almeno due paragrafi. Se qualcosa non torna restituisce null e l'articolo
// si vede intero, come prima.
function spezzaCorpo(html){
  try{
    const d=document.createElement("div"); d.innerHTML=html;
    const nodi=Array.from(d.childNodes);
    const eP=(n)=>n.nodeType===1&&n.tagName==="P"&&n.textContent.trim().length>0;
    let visti=0, taglio=-1;
    for(let i=0;i<nodi.length;i++){ if(eP(nodi[i])&&++visti===3){ taglio=i+1; break; } }
    if(taglio<0||nodi.slice(taglio).filter(eP).length<2) return null;
    const scrivi=(l)=>l.map(n=>n.nodeType===1?n.outerHTML:n.nodeType===3?n.textContent.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"):"").join("");
    return [scrivi(nodi.slice(0,taglio)),scrivi(nodi.slice(taglio))];
  }catch(e){ return null; }
}

// Fine dell'articolo per chi non ha il testo: l'inizio, che sfuma, e sotto il
// modulo di accesso. Il testo dell'anteprima e il suo taglio sono gli stessi
// del prerender (shared/anteprima.js), cosi' la pagina non salta quando
// React prende il posto dell'HTML del server.
function AnteprimaBloccata({item,lettore,onEntrato,onRiprova,onPage}){
  const par=paragrafiAnteprima(item.anteprima);
  // Chi ha gia' fatto l'accesso vede il testo arrivare, non il modulo.
  const inArrivo=lettore&&!item.erroreCorpo&&!item.serveNewsletter;
  return (
    <div>
      {par.length>0&&<div style={{position:"relative",fontSize:17,color:C.navySoft,lineHeight:1.7}}>
        {par.map((p,i)=><p key={i} style={{margin:"0 0 14px"}}>{p}</p>)}
        {!inArrivo&&<div aria-hidden="true" style={{position:"absolute",left:0,right:0,bottom:0,height:72,background:"linear-gradient(to bottom, rgba(244,242,236,0), "+C.cream+")",pointerEvents:"none"}}/>}
      </div>}
      {inArrivo
        ? <div aria-busy="true" aria-label="Caricamento dell'articolo" style={{display:"grid",gap:10,marginTop:6}}>{[96,100,92,98,70].map((w,i)=><div key={i} style={{height:14,width:w+"%",background:C.line,borderRadius:7}}/>)}</div>
        : lettore&&item.serveNewsletter
          ? <div className="paywall"><IscrizioneUnClic onFatto={onRiprova}/></div>
        : lettore
          ? <div style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:"18px 18px 20px"}}>
              <p style={{margin:"0 0 12px",color:C.navySoft,fontSize:15,lineHeight:1.5}}>Non siamo riusciti a caricare il resto dell'articolo.</p>
              <button onClick={onRiprova} style={{...bottoneStyle(true),width:"auto",padding:"11px 18px",fontSize:15}}>Riprova</button>
            </div>
          : <div className="paywall"><AccessoBox variante="articolo" onEntrato={onEntrato} onPage={onPage}/></div>}
    </div>
  );
}

// Per chi ha gia' fatto l'accesso ma non e' iscritto alla newsletter (si e'
// disiscritto, o si era registrato prima che diventasse obbligatoria): il suo
// indirizzo e' gia' verificato, quindi basta un clic.
function IscrizioneUnClic({onFatto}){
  const [stato,setStato]=useState("idle"); // idle | busy | errore
  const iscrivi=async()=>{
    setStato("busy");
    const r=await apiLettore("newsletter");
    if(r.ok){ traccia("newsletter_iscrizione"); onFatto&&onFatto(); return; }
    setStato("errore");
  };
  return (<div style={{background:C.card,border:"1px solid "+C.line,borderRadius:16,padding:"20px 18px 22px"}}>
    <div style={{fontFamily:"Anton",fontSize:24,lineHeight:1.1,color:C.navy,margin:"0 0 8px"}}>Continua a leggere</div>
    <p style={{fontSize:15,lineHeight:1.5,color:C.navySoft,margin:"0 0 14px"}}>Gli articoli interi sono per gli iscritti alla newsletter settimanale. Il tuo indirizzo è già confermato: ti basta un clic.</p>
    {stato==="errore"&&<div role="alert" style={{...erroreStyle,marginBottom:12}}>Non è riuscito. Riprova tra poco.</div>}
    <button onClick={iscrivi} disabled={stato==="busy"} style={{...bottoneStyle(stato!=="busy")}}>{stato==="busy"?"Iscrizione…":"Iscrivimi e continua a leggere"}</button>
    <p style={{fontSize:12.5,color:C.gray,margin:"10px 0 0",lineHeight:1.5}}>Puoi disiscriverti quando vuoi dal link in ogni email.</p>
  </div>);
}

// Finestra di accesso: dal pulsante Accedi o, da sola, in home (popup).
function AccessoModal({variante,onClose,onEntrato,onPage}){
  useEffect(()=>{ const k=(e)=>{ if(e.key==="Escape") onClose(); }; window.addEventListener("keydown",k); return ()=>window.removeEventListener("keydown",k); },[onClose]);
  return (<div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(14,17,23,.55)",zIndex:60,display:"flex",alignItems:"center",justifyContent:"center",padding:16,overflowY:"auto"}}>
    <div role="dialog" aria-modal="true" aria-label={variante==="popup"?(tuttiAperti()?"Cosa ricevi da IAttualità":"Leggi Iattualità per intero"):"Accedi o iscriviti"} onClick={e=>e.stopPropagation()} style={{width:"100%",maxWidth:420,background:C.card,borderRadius:18,padding:"18px 20px 20px",position:"relative",margin:"auto"}}>
      <button onClick={onClose} aria-label="Chiudi" style={{position:"absolute",top:10,right:10,zIndex:2,background:C.card,borderRadius:99,border:"none",cursor:"pointer",padding:6,display:"flex"}}><Ic n="x" s={22} c={C.navy}/></button>
      <div style={{paddingRight:variante==="popup"&&tuttiAperti()?0:26}}><AccessoBox variante={variante} onEntrato={onEntrato} onPage={onPage} compatto/></div>
      {variante==="popup"&&<button onClick={onClose} style={{display:"block",margin:"14px auto 0",background:"none",border:"none",color:C.gray,fontSize:13.5,fontWeight:600,cursor:"pointer",fontFamily:"Barlow"}}>Non ora, continuo a guardare</button>}
    </div>
  </div>);
}

// ====== INVIO SPECIALE (redazione) ======
const VUOTO_SPECIALE={id:null,subject:"",intro:"",video_path:null,cover_url:null,email_image_url:null,article_title:"",article_body:"",status:"draft"};
const STATO_SPECIALE={draft:["Bozza",C.gray],sending:["Invio a metà",C.amber],sent:["Inviato",C.blueDeep]};
function SpecialForm({token,onClose,note,onSessionDead}){
  const [f,setF]=useState(VUOTO_SPECIALE);
  const [list,setList]=useState(null);
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState("");          // azione in corso: "" | save | test | send | video | cover
  const [prog,setProg]=useState(0);
  const [msg,setMsg]=useState(null);           // {t:testo, ok:bool}
  const [coverErr,setCoverErr]=useState("");
  const set=(k,v)=>{ setDirty(true); setF(s=>({...s,[k]:v})); };
  const inviato=f.status==="sent";
  const fail=(e)=>{ const m=String((e&&e.message)||e); if(/JWT|Sessione scaduta/i.test(m)&&onSessionDead) onSessionDead(); setMsg({t:m,ok:false}); };

  // Il messaggio "manca la tabella" solo quando e' davvero quello il problema;
  // per tutto il resto (permessi, sessione, rete) si mostra l'errore vero.
  const loadList=async()=>{ try{ setList(await apiListSpecials(token)); }catch(e){ setList([]); const m=String(e.message||e); if(/PGRST205|42P01|does not exist|schema cache/i.test(m)) setMsg({t:"Supabase non vede ancora la tabella degli invii speciali. Se hai già eseguito 003_invii_speciali.sql, esegui anche: notify pgrst, 'reload schema';  — poi ricarica la pagina. Dettaglio: "+m.slice(0,200),ok:false}); else fail(e); } };
  useEffect(()=>{ loadList(); },[]);

  const tryClose=()=>{ if(busy==="video"||busy==="send"){ alert("Aspetta che finisca: "+(busy==="video"?"il video si sta caricando.":"l'invio è in corso.")); return; } if(dirty && !window.confirm("Hai modifiche non salvate.\n\nVuoi chiudere e perderle?")) return; onClose(); };
  useEffect(()=>{ const h=(e)=>{ if(e.key==="Escape"){ e.preventDefault(); tryClose(); } }; window.addEventListener("keydown",h); return ()=>window.removeEventListener("keydown",h); });
  useEffect(()=>{ const h=(e)=>{ if(dirty||busy){ e.preventDefault(); e.returnValue=""; } }; window.addEventListener("beforeunload",h); return ()=>window.removeEventListener("beforeunload",h); },[dirty,busy]);

  const apri=async(id)=>{ if(dirty && !window.confirm("Hai modifiche non salvate. Aprire un altro invio e perderle?")) return; setMsg(null); try{ const sp=await apiGetSpecial(token,id); if(sp){ setF({...VUOTO_SPECIALE,...sp,article_title:sp.article_title||"",article_body:sp.article_body||""}); setDirty(false); setCoverErr(""); } }catch(e){ fail(e); } };
  const nuovo=()=>{ if(dirty && !window.confirm("Hai modifiche non salvate. Iniziare un nuovo invio e perderle?")) return; setF(VUOTO_SPECIALE); setDirty(false); setMsg(null); setCoverErr(""); };

  const salva=async()=>{ const row=await apiSaveSpecial(token,f); setF(s=>({...s,...row,article_title:row.article_title||"",article_body:row.article_body||""})); setDirty(false); loadList(); return row; };
  const doSave=async()=>{ setBusy("save"); setMsg(null); try{ await salva(); setMsg({t:"Bozza salvata.",ok:true}); }catch(e){ fail(e); } setBusy(""); };

  const upVideo=async(e)=>{
    const file=e.target.files&&e.target.files[0]; e.target.value=""; if(!file) return;
    const mb=file.size/1048576;
    if(mb>VIDEO_MAX_MB){ alert("Il video pesa "+mb.toFixed(0)+" MB: il limite è "+VIDEO_MAX_MB+" MB.\n\nEsportalo da CapCut in 720p (o abbassa la qualità): un minuto in 720p sta intorno ai 15-25 MB."); return; }
    setBusy("video"); setProg(0); setMsg(null); setCoverErr("");
    const vecchio=f.video_path;
    try{
      const path=await apiUploadVideo(token,file,setProg);
      set("video_path",path);
      if(vecchio && vecchio!==path && !inviato) apiDeleteVideo(token,vecchio);
      try{
        const cv=await coversFromVideo(file);
        const [clean,play]=await Promise.all([apiUpload(token,cv.clean,"speciali"),apiUpload(token,cv.play,"speciali")]);
        set("cover_url",clean); set("email_image_url",play);
      }catch(err){ set("cover_url",null); set("email_image_url",null); setCoverErr("Il video è caricato, ma non sono riuscito a ricavarne la copertina ("+(err.message||err)+"). Caricane una qui sotto: senza, nell'email resta solo il pulsante."); }
      setMsg({t:"Video caricato. Ricordati di salvare.",ok:true});
    }catch(err){ fail(err); }
    setBusy(""); setProg(0);
  };
  const upCover=async(e)=>{
    const file=e.target.files&&e.target.files[0]; e.target.value=""; if(!file) return;
    setBusy("cover"); setMsg(null);
    try{ const cv=await coversFromImage(file); const [clean,play]=await Promise.all([apiUpload(token,cv.clean,"speciali"),apiUpload(token,cv.play,"speciali")]); set("cover_url",clean); set("email_image_url",play); setCoverErr(""); }
    catch(err){ fail(err); }
    setBusy("");
  };
  const togliVideo=()=>{ if(!window.confirm("Togliere il video da questo invio?")) return; if(!inviato) apiDeleteVideo(token,f.video_path); set("video_path",null); set("cover_url",null); set("email_image_url",null); setCoverErr(""); };

  const prova=async()=>{ setBusy("test"); setMsg(null); try{ const row=await salva(); const d=await callSpecial(token,row.id,"test"); setMsg({t:"Prova inviata a "+d.to+". Controlla la posta (anche Promozioni).",ok:true}); }catch(e){ fail(e); } setBusy(""); };

  const invia=async()=>{
    setBusy("send"); setMsg(null);
    try{
      const row=await salva();
      let d=await callSpecial(token,row.id,"dry");
      if(d.problems&&d.problems.length){ setMsg({t:d.problems.join(" "),ok:false}); setBusy(""); return; }
      if(d.status==="sent"){ setMsg({t:"Questo invio è già stato spedito.",ok:false}); setBusy(""); return; }
      if(d.recipients===0){ setMsg({t:"Nessun iscritto confermato al momento.",ok:false}); setBusy(""); return; }
      const cosa=[row.intro&&row.intro.trim()?"messaggio":null,row.video_path?"video":null,(row.article_title||"").trim()?"articolo riservato":null].filter(Boolean).join(", ");
      const domanda=d.already
        ? "L'invio si era fermato a metà.\n\nRiprendere e mandarlo ai "+d.remaining+" iscritti che mancano? Chi l'ha già ricevuto viene saltato."
        : "Oggetto: "+row.subject+"\nContenuto: "+cosa+"\n\nInviare adesso a "+d.remaining+" iscritti?\n\nDopo l'invio non si può più modificare.";
      if(!window.confirm(domanda)){ setBusy(""); return; }
      let inviate=0, fallite=0, giri=0;
      for(;;){
        d=await callSpecial(token,row.id,"send");
        if(!d.sent){ if(d.done&&d.reason) setMsg({t:d.reason,ok:false}); else setMsg({t:"Invio non eseguito: "+(d.reason||"?"),ok:false}); break; }
        inviate+=d.delivered||0; fallite+=d.failed||0;
        if(d.done){ setMsg({t:"Inviato a "+inviate+" iscritti"+(fallite?" ("+fallite+" non riusciti al primo tentativo)":"")+".",ok:true}); note&&note("Invio speciale spedito."); break; }
        // Nessun invio riuscito in tutto il blocco: e' un guasto (chiave
        // Brevo, quota), non lentezza. Chi ha gia' ricevuto resta registrato.
        if(!d.delivered) throw new Error("Nessun invio riuscito su "+d.failed+" tentativi: controlla la chiave e la quota di Brevo. Chi ha già ricevuto non riceverà doppioni quando riprovi.");
        if(++giri>400) throw new Error("Invio fermato per sicurezza dopo "+inviate+" iscritti. Ripremi il pulsante per completare: chi ha già ricevuto viene saltato.");
        setMsg({t:"Invio in corso… "+inviate+" serviti, "+d.remaining+" da fare. Non chiudere la pagina.",ok:true});
      }
      const agg=await apiGetSpecial(token,row.id); if(agg) setF(s=>({...s,...agg,article_title:agg.article_title||"",article_body:agg.article_body||""}));
      loadList();
    }catch(e){ fail(e); }
    setBusy("");
  };

  const elimina=async()=>{ if(!f.id||inviato) return; if(!window.confirm("Eliminare questa bozza?"+(f.video_path?" Anche il video caricato verrà cancellato.":""))) return; try{ await apiDeleteSpecial(token,f.id); apiDeleteVideo(token,f.video_path); setF(VUOTO_SPECIALE); setDirty(false); setMsg({t:"Bozza eliminata.",ok:true}); loadList(); }catch(e){ fail(e); } };

  const occupato=!!busy;
  const btn=(bg,fg)=>({background:bg,color:fg,border:"none",borderRadius:11,padding:"12px 14px",fontWeight:700,fontSize:15,cursor:occupato?"default":"pointer",opacity:occupato?.6:1,flex:"1 1 150px"});
  const help={fontSize:12,color:C.gray,marginTop:5,lineHeight:1.45};
  return (<div style={{position:"fixed",inset:0,background:"rgba(14,17,23,.55)",zIndex:50,display:"flex",alignItems:"flex-end",justifyContent:"center"}}>
    <div role="dialog" aria-label="Invio speciale agli iscritti" style={{width:"100%",maxWidth:600,background:C.card,borderRadius:"18px 18px 0 0",maxHeight:"94vh",overflowY:"auto"}}>
      <div style={{position:"sticky",top:0,background:C.card,padding:"16px 18px",borderBottom:"1px solid "+C.line,display:"flex",justifyContent:"space-between",alignItems:"center",zIndex:2}}>
        <div><strong style={{fontFamily:"Anton",color:C.navy,fontSize:20,fontWeight:400}}>Invio speciale</strong><div style={{fontSize:12.5,color:C.gray}}>Solo per gli iscritti alla newsletter · non compare sul sito</div></div>
        <button onClick={tryClose} aria-label="Chiudi" style={{background:"none",border:"none",cursor:"pointer"}}><Ic n="x" s={22} c={C.navy}/></button>
      </div>
      <div style={{padding:18,display:"flex",flexDirection:"column",gap:16}}>

        <div style={{background:C.cream,border:"1px solid "+C.line,borderRadius:12,padding:"10px 12px"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
            <span style={{fontSize:13,fontWeight:700,color:C.navy}}>Bozze e invii</span>
            <button onClick={nuovo} disabled={occupato} style={{display:"flex",alignItems:"center",gap:4,background:"none",border:"1px solid "+C.line,borderRadius:8,padding:"4px 9px",fontSize:12.5,fontWeight:700,color:C.navy,cursor:"pointer"}}><Ic n="plus" s={13} c={C.navy}/> Nuovo</button>
          </div>
          {list===null? <div style={{fontSize:13,color:C.gray}}>Caricamento…</div>
            : list.length===0? <div style={{fontSize:13,color:C.gray}}>Ancora nessuno. Quello che scrivi qui sotto diventa il primo.</div>
            : <div style={{display:"flex",flexDirection:"column",gap:2,maxHeight:150,overflowY:"auto"}}>{list.map(x=>{ const st=STATO_SPECIALE[x.status]||STATO_SPECIALE.draft; return (
                <button key={x.id} onClick={()=>apri(x.id)} disabled={occupato} style={{display:"flex",alignItems:"center",gap:8,textAlign:"left",background:x.id===f.id?"#fff":"none",border:"none",borderRadius:8,padding:"6px 6px",cursor:"pointer",fontFamily:"Barlow"}}>
                  <span style={{fontSize:10.5,fontWeight:700,color:"#fff",background:st[1],borderRadius:5,padding:"2px 6px",whiteSpace:"nowrap"}}>{st[0]}</span>
                  <span style={{flex:1,fontSize:13.5,color:C.navy,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{x.subject||"(senza oggetto)"}</span>
                  <span style={{fontSize:11.5,color:C.gray,whiteSpace:"nowrap"}}>{x.status==="sent"?(fmtDate(x.sent_at)+" · "+(x.recipients||0)):fmtDate(x.updated_at)}</span>
                </button>); })}</div>}
        </div>

        {inviato&&<div style={{background:"#EAF1FB",border:"1px solid #C9DAF2",borderRadius:12,padding:"10px 12px",fontSize:13.5,color:C.navy}}>Inviato il <b>{fmtDate(f.sent_at)}</b> a <b>{f.recipients||0}</b> iscritti. Un invio spedito non si modifica: per mandare altro premi <b>Nuovo</b>.</div>}

        <div><label style={labStyle} htmlFor="sp-ogg">Oggetto dell'email *</label>
          <input id="sp-ogg" style={inStyle} value={f.subject} disabled={inviato} onChange={e=>set("subject",e.target.value)} placeholder="Es. Il video che non trovate sui social"/>
          <div style={help}>È la riga che l'iscritto vede nella casella di posta. Corta e concreta.</div>
        </div>

        <div><label style={labStyle} htmlFor="sp-msg">Messaggio agli iscritti</label>
          <textarea id="sp-msg" rows={6} style={{...inStyle,resize:"vertical",lineHeight:1.5}} value={f.intro} disabled={inviato} onChange={e=>set("intro",e.target.value)} placeholder={"Ciao,\n\nquesta settimana vi mandiamo…"}/>
          <div style={help}>Testo semplice: una riga vuota separa i paragrafi, gli indirizzi web diventano link da soli.</div>
        </div>

        <div><label style={labStyle}>Video (opzionale)</label>
          {busy==="video"? <div>
              <div style={{height:10,background:C.line,borderRadius:6,overflow:"hidden"}}><div style={{width:prog+"%",height:"100%",background:C.blue,transition:"width .2s"}}/></div>
              <div style={{...help,color:C.navy}}>Caricamento {prog}%… non chiudere la pagina.</div>
            </div>
          : f.video_path? <div>
              {f.email_image_url? <img src={f.email_image_url} alt="Copertina del video come appare nell'email" style={{width:"100%",maxHeight:340,objectFit:"contain",background:C.navy,borderRadius:12,display:"block"}}/>
                : <div style={{background:C.navy,color:"#fff",borderRadius:12,padding:"28px 14px",textAlign:"center",fontSize:14}}>▶ Video caricato, senza copertina</div>}
              {coverErr&&<div style={{...help,color:C.red}}>{coverErr}</div>}
              {!inviato&&<div style={{display:"flex",gap:8,marginTop:8,flexWrap:"wrap"}}>
                <label style={{display:"flex",alignItems:"center",gap:6,background:C.navySoft,color:"#fff",borderRadius:10,padding:"8px 12px",fontSize:13,fontWeight:700,cursor:"pointer"}}><Ic n="image" s={14} c="#fff"/>{busy==="cover"?"…":"Cambia copertina"}<input type="file" accept="image/*" onChange={upCover} style={{display:"none"}} disabled={occupato}/></label>
                <label style={{display:"flex",alignItems:"center",gap:6,background:C.cream,color:C.navy,border:"1px solid "+C.line,borderRadius:10,padding:"8px 12px",fontSize:13,fontWeight:700,cursor:"pointer"}}><Ic n="play" s={13} c={C.navy}/>Sostituisci video<input type="file" accept="video/mp4,video/quicktime,video/webm" onChange={upVideo} style={{display:"none"}} disabled={occupato}/></label>
                <button onClick={togliVideo} disabled={occupato} style={{display:"flex",alignItems:"center",gap:6,background:"none",color:C.red,border:"1px solid "+C.line,borderRadius:10,padding:"8px 12px",fontSize:13,fontWeight:700,cursor:"pointer"}}><Ic n="trash" s={14} c={C.red}/>Togli</button>
              </div>}
            </div>
          : <div>
              <label style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8,background:inviato?C.line:C.navy,color:"#fff",borderRadius:12,padding:"14px",fontSize:14.5,fontWeight:700,cursor:inviato?"default":"pointer"}}><Ic n="play" s={16} c="#fff"/> Carica un video dal computer<input type="file" accept="video/mp4,video/quicktime,video/webm" onChange={upVideo} style={{display:"none"}} disabled={occupato||inviato}/></label>
              <div style={help}>MP4 fino a {VIDEO_MAX_MB} MB (l'export di CapCut va bene). Il video non è pubblico: lo vede solo chi apre il link dall'email ed è iscritto. La copertina si ricava da sola.</div>
            </div>}
        </div>

        <div><label style={labStyle} htmlFor="sp-art">Articolo riservato (opzionale)</label>
          <input id="sp-art" style={inStyle} value={f.article_title} disabled={inviato} onChange={e=>set("article_title",e.target.value)} placeholder="Titolo dell'articolo"/>
          {(f.article_title||"").trim()||f.article_body? (inviato
              ? <div style={{marginTop:8,border:"1px solid "+C.line,borderRadius:10,padding:"10px 12px",fontSize:15,lineHeight:1.6,maxHeight:260,overflowY:"auto"}} dangerouslySetInnerHTML={{__html:sanitizeHtml(f.article_body||"")}}/>
              : <div style={{marginTop:8}}><RichEditor key={f.id||"nuovo"} value={f.article_body||""} onChange={html=>set("article_body",html)}/></div>)
            : null}
          <div style={help}>Non viene pubblicato sul sito: nell'email compare titolo e inizio, il resto si legge dalla pagina riservata.</div>
        </div>

        {msg&&<div role="status" style={{background:msg.ok?"#EAF6EE":"#FDECEA",border:"1px solid "+(msg.ok?"#BFE3CB":"#F5C2BD"),color:msg.ok?"#1B5E37":"#8A1C14",borderRadius:10,padding:"10px 12px",fontSize:13.5,lineHeight:1.45}}>{msg.t}</div>}

        {!inviato? <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            <button onClick={doSave} disabled={occupato} style={btn(C.cream,C.navy)}>{busy==="save"?"Salvo…":"Salva bozza"}</button>
            <button onClick={prova} disabled={occupato} style={btn(C.navySoft,"#fff")}>{busy==="test"?"Invio prova…":"Mandami una prova"}</button>
            <button onClick={invia} disabled={occupato} style={{...btn(C.amber,C.navy),flexBasis:"100%"}}><span style={{display:"inline-flex",alignItems:"center",gap:7}}><Ic n="mail" s={16} c={C.navy}/>{busy==="send"?"Invio in corso…":(f.status==="sending"?"Riprendi l'invio":"Invia agli iscritti")}</span></button>
            {f.id&&f.status==="draft"&&<button onClick={elimina} disabled={occupato} style={{background:"none",border:"none",color:C.red,fontSize:13,fontWeight:600,cursor:"pointer",marginLeft:"auto"}}>Elimina bozza</button>}
          </div>
        : <button onClick={nuovo} style={{...btn(C.navy,"#fff"),flex:"none"}}>Nuovo invio speciale</button>}
        {!inviato&&<div style={{...help,marginTop:-6}}>La prova arriva al tuo indirizzo di redazione con il link di anteprima. Agli iscritti arriva un link personale: chi si disiscrive perde l'accesso.</div>}
      </div>
    </div>
  </div>);
}

function SiteFooter({info,admin,pieno,onEdit,onPage,onSendNewsletter,onPromemoria,onSpecial}){
  const hasSocial=SOCIALS.some(s=>info[s.k]);
  const hasContact=info.email||info.phone;
  return (<footer style={{background:C.navy,color:"#fff",marginTop:28}}>
    <div style={{maxWidth:980,margin:"0 auto",padding:"32px 16px 24px"}}>
      {admin&&<div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap",marginBottom:8}}>
        {pieno&&<button onClick={onSendNewsletter} style={{display:"flex",alignItems:"center",gap:6,background:C.amber,color:C.navy,border:"none",borderRadius:9,padding:"7px 12px",fontSize:13,fontWeight:700,cursor:"pointer"}}><Ic n="mail" s={14} c={C.navy}/> Invia newsletter</button>}
        {pieno&&<button onClick={onPromemoria} title="Un solo promemoria a chi si è iscritto ma non ha mai confermato" style={{display:"flex",alignItems:"center",gap:6,background:"rgba(255,255,255,.12)",color:"#fff",border:"1px solid rgba(255,255,255,.25)",borderRadius:9,padding:"7px 12px",fontSize:13,fontWeight:600,cursor:"pointer"}}><Ic n="mail" s={14} c="#fff"/> Promemoria conferma</button>}
        <button onClick={onSpecial} style={{display:"flex",alignItems:"center",gap:6,background:"#fff",color:C.navy,border:"none",borderRadius:9,padding:"7px 12px",fontSize:13,fontWeight:700,cursor:"pointer"}}><Ic n="play" s={13} c={C.navy}/> Invio speciale</button>
        {pieno&&<button onClick={onEdit} style={{display:"flex",alignItems:"center",gap:6,background:"rgba(255,255,255,.12)",color:"#fff",border:"1px solid rgba(255,255,255,.25)",borderRadius:9,padding:"7px 12px",fontSize:13,fontWeight:600,cursor:"pointer"}}><Ic n="set" s={14} c="#fff"/> Modifica social e contatti</button>}
      </div>}
      {(info.about||admin)&&<div id="chisiamo" style={{marginBottom:28,paddingBottom:24,borderBottom:"1px solid rgba(255,255,255,.12)"}}>
        <h3 style={{fontFamily:"Anton",fontSize:20,margin:"0 0 12px",color:"#fff",fontWeight:400}}>Chi siamo</h3>
        {info.about? <p style={{color:"rgba(255,255,255,.85)",fontSize:15,lineHeight:1.6,margin:0,maxWidth:720,whiteSpace:"pre-line"}}>{info.about}</p> : <p style={{color:"rgba(255,255,255,.6)",fontSize:14,margin:0}}>Aggiungi una breve descrizione dal pulsante qui sopra.</p>}
      </div>}
      <Newsletter onPage={onPage}/>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(220px, 1fr))",gap:28}}>
        <div>
          <h3 style={{fontFamily:"Anton",fontSize:20,margin:"0 0 14px",color:"#fff",fontWeight:400}}>Seguici</h3>
          {hasSocial? <div style={{display:"flex",flexWrap:"wrap",gap:10}}>{SOCIALS.filter(s=>info[s.k]).map(s=><a key={s.k} href={info[s.k]} target="_blank" rel="noreferrer" style={{display:"flex",alignItems:"center",gap:8,background:"rgba(255,255,255,.08)",border:"1px solid rgba(255,255,255,.18)",borderRadius:10,padding:"9px 13px",textDecoration:"none",color:"#fff",fontSize:14,fontWeight:600}}><span style={{display:"flex",width:26,height:26,borderRadius:7,background:s.col,alignItems:"center",justifyContent:"center"}}><Ic n={s.ic} s={15} c="#fff"/></span>{s.n}</a>)}</div>
            : <p style={{color:"rgba(255,255,255,.6)",fontSize:14,margin:0}}>{admin?"Aggiungi i link ai profili dal pulsante qui sopra.":"Presto online sui nostri canali."}</p>}
        </div>
        <div>
          <h3 style={{fontFamily:"Anton",fontSize:20,margin:"0 0 14px",color:"#fff",fontWeight:400}}>Contatti</h3>
          {hasContact? <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {info.email&&<a href={"mailto:"+info.email} style={{display:"flex",alignItems:"center",gap:10,color:"#fff",textDecoration:"none",fontSize:14.5}}><span style={{display:"flex",width:32,height:32,borderRadius:8,background:C.blue,alignItems:"center",justifyContent:"center"}}><Ic n="mail" s={16} c="#fff"/></span>{info.email}</a>}
            {info.phone&&<a href={"tel:"+info.phone.replace(/\s/g,"")} style={{display:"flex",alignItems:"center",gap:10,color:"#fff",textDecoration:"none",fontSize:14.5}}><span style={{display:"flex",width:32,height:32,borderRadius:8,background:C.amber,alignItems:"center",justifyContent:"center"}}><Ic n="phone" s={16} c={C.navy}/></span>{info.phone}</a>}
          </div> : <p style={{color:"rgba(255,255,255,.6)",fontSize:14,margin:0}}>{admin?"Aggiungi email e telefono dal pulsante qui sopra.":"Scrivici per segnalazioni e collaborazioni."}</p>}
        </div>
      </div>
      <div style={{borderTop:"1px solid rgba(255,255,255,.12)",marginTop:26,paddingTop:18,display:"flex",flexWrap:"wrap",gap:"6px 18px",justifyContent:"center"}}>
        <a href={seriePath("TG")} style={{color:"rgba(255,255,255,.8)",textDecoration:"none",fontSize:13,fontWeight:600}}>TG</a>
        <a href={seriePath("Meteo")} style={{color:"rgba(255,255,255,.8)",textDecoration:"none",fontSize:13,fontWeight:600}}>Meteo</a>
        <a href={seriePath("Podcast")} style={{color:"rgba(255,255,255,.8)",textDecoration:"none",fontSize:13,fontWeight:600}}>Podcast</a>
        <a href="/newsletter" onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage("newsletter"); }} style={{color:"rgba(255,255,255,.8)",textDecoration:"none",fontSize:13,fontWeight:600}}>Newsletter</a>
        {/* Contatti e Social in fondo alla lista: sono veri <a href>, quindi
            danno al crawler un collegamento da seguire verso due pagine che
            altrimenti si raggiungono solo dal menu. */}
        {[...Object.keys(STATIC_PAGES).map(k=>[k,STATIC_PAGES[k].h1]),["contatti","Contatti"],["social","Seguici"],["numeri","I nostri numeri"],["produzioni","Produzioni video"]].map(([k,label])=>(
          <a key={k} href={"/"+k} onClick={e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return; e.preventDefault(); onPage&&onPage(k); }} style={{color:"rgba(255,255,255,.8)",textDecoration:"none",fontSize:13,fontWeight:600}}>{label}</a>
        ))}
      </div>
      <div style={{marginTop:14,textAlign:"center",color:"rgba(255,255,255,.55)",fontSize:12.5}}>Iattualità · Notizie verificate con i dati · versione 9</div>
    </div>
  </footer>);
}

function InfoModal({initial,onClose,onSave}){
  const [f,setF]=useState(initial);
  const [dirty,setDirty]=useState(false);
  const set=(k,v)=>{ setDirty(true); setF(s=>({...s,[k]:v})); };
  const tryClose=()=>{ if(dirty && !window.confirm("Hai modifiche non salvate.\n\nVuoi chiudere e perderle?")) return; onClose(); };
  useEffect(()=>{ const h=(e)=>{ if(e.key==="Escape"){ e.preventDefault(); tryClose(); } };
    window.addEventListener("keydown",h); return ()=>window.removeEventListener("keydown",h); });
  return (<div style={{position:"fixed",inset:0,background:"rgba(14,17,23,.55)",zIndex:50,display:"flex",alignItems:"flex-end",justifyContent:"center"}}>
    <div style={{width:"100%",maxWidth:560,background:C.card,borderRadius:"18px 18px 0 0",maxHeight:"92vh",overflowY:"auto"}}>
      <div style={{position:"sticky",top:0,background:C.card,padding:"16px 18px",borderBottom:"1px solid "+C.line,display:"flex",justifyContent:"space-between",alignItems:"center",zIndex:2}}><strong style={{fontFamily:"Anton",color:C.navy,fontSize:20,fontWeight:400}}>Social e contatti</strong><button onClick={tryClose} aria-label="Chiudi" style={{background:"none",border:"none",cursor:"pointer"}}><Ic n="x" s={22} c={C.navy}/></button></div>
      <div style={{padding:18,display:"flex",flexDirection:"column",gap:14}}>
        <div style={{fontSize:12.5,fontWeight:800,color:C.gray,letterSpacing:.5,textTransform:"uppercase"}}>Chi siamo</div>
        <textarea style={{...inStyle,minHeight:90,resize:"vertical"}} value={f.about||""} onChange={e=>set("about",e.target.value)} placeholder="Iattualità è una testata digitale indipendente…"/>
        <div style={{fontSize:12.5,fontWeight:800,color:C.gray,letterSpacing:.5,textTransform:"uppercase"}}>Social</div>
        <div><label style={labStyle}>TikTok</label><input style={inStyle} value={f.tiktok||""} onChange={e=>set("tiktok",e.target.value)} placeholder="https://tiktok.com/@iattualita"/></div>
        <div><label style={labStyle}>Instagram</label><input style={inStyle} value={f.instagram||""} onChange={e=>set("instagram",e.target.value)} placeholder="https://www.instagram.com/ia.ttualita/"/></div>
        <div><label style={labStyle}>Facebook</label><input style={inStyle} value={f.facebook||""} onChange={e=>set("facebook",e.target.value)} placeholder="https://facebook.com/iattualita"/></div>
        <div><label style={labStyle}>YouTube</label><input style={inStyle} value={f.youtube||""} onChange={e=>set("youtube",e.target.value)} placeholder="https://youtube.com/@iattualita"/></div>
        <div><label style={labStyle}>Threads</label><input style={inStyle} value={f.threads||""} onChange={e=>set("threads",e.target.value)} placeholder="https://threads.net/@iattualita"/></div>
        <div style={{fontSize:12.5,fontWeight:800,color:C.gray,letterSpacing:.5,textTransform:"uppercase"}}>Contatti</div>
        <div><label style={labStyle}>Email</label><input style={inStyle} value={f.email||""} onChange={e=>set("email",e.target.value)} placeholder="info@iattualita.it"/></div>
        <div><label style={labStyle}>Telefono (opzionale)</label><input style={inStyle} value={f.phone||""} onChange={e=>set("phone",e.target.value)} placeholder="+39 …"/></div>
        <button onClick={()=>onSave(f)} style={{background:C.blue,color:"#fff",border:"none",borderRadius:12,padding:13,fontWeight:700,fontSize:16,cursor:"pointer",marginTop:4}}>Salva</button>
      </div>
    </div>
  </div>);
}

function LoginModal({onClose,onLogin}){
  const [email,setEmail]=useState("");
  const [pw,setPw]=useState("");
  const [err,setErr]=useState("");
  const [busy,setBusy]=useState(false);
  const submit=async()=>{ setErr(""); setBusy(true); try{ await onLogin(email.trim(),pw); }catch(e){ setErr(e.message||"Accesso non riuscito."); } setBusy(false); };
  return (<div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(14,17,23,.55)",zIndex:60,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{width:"100%",maxWidth:380,background:C.card,borderRadius:16,padding:20}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}><strong style={{fontFamily:"Anton",color:C.navy,fontSize:20,fontWeight:400}}>Accesso redazione</strong><button onClick={onClose} aria-label="Chiudi" style={{background:"none",border:"none",cursor:"pointer"}}><Ic n="x" s={22} c={C.navy}/></button></div>
      <p style={{color:C.navySoft,fontSize:14,marginTop:0}}>Entra con l'email e la password della redazione.</p>
      <input value={email} onChange={e=>{setEmail(e.target.value);setErr("");}} placeholder="Email" style={{...inStyle,marginBottom:10}}/>
      <input type="password" value={pw} onChange={e=>{setPw(e.target.value);setErr("");}} onKeyDown={e=>e.key==="Enter"&&submit()} placeholder="Password" style={{...inStyle,marginBottom:10}}/>
      {err&&<div style={{color:C.red,fontSize:13,marginBottom:10}}>{err}</div>}
      <button onClick={submit} disabled={busy} style={{width:"100%",background:C.blue,color:"#fff",border:"none",borderRadius:11,padding:12,fontWeight:700,fontSize:15,cursor:"pointer"}}>{busy?"Accesso…":"Accedi"}</button>
    </div>
  </div>);
}

function Empty({admin,gate,hasNews,onAdd,onLogin}){
  return (<div style={{textAlign:"center",padding:"50px 20px",background:C.card,borderRadius:16,border:"1px dashed "+C.line}}>
    <div style={{fontFamily:"Anton",fontSize:22,color:C.navy,marginBottom:8}}>{hasNews?"Nessun risultato":"L'hub è ancora vuoto"}</div>
    <p style={{color:C.gray,marginBottom:18,fontSize:14.5}}>{hasNews?"Prova a cambiare filtro o ricerca.":admin?"Aggiungi la prima news.":"Le news appariranno qui appena la redazione le pubblica."}</p>
    {!hasNews&&(admin? <button onClick={onAdd} style={{display:"inline-flex",alignItems:"center",gap:7,background:C.blue,color:"#fff",border:"none",borderRadius:11,padding:"11px 18px",fontWeight:700,fontSize:15,cursor:"pointer"}}><Ic n="plus" s={18} c="#fff"/> Aggiungi news</button>
      : gate? <button onClick={onLogin} style={{display:"inline-flex",alignItems:"center",gap:7,background:C.navy,color:"#fff",border:"none",borderRadius:11,padding:"11px 18px",fontWeight:700,fontSize:15,cursor:"pointer"}}><Ic n="lock" s={16} c="#fff"/> Accesso redazione</button>
      : null)}
  </div>);
}

ReactDOM.createRoot(document.getElementById("root")).render(<App/>);
