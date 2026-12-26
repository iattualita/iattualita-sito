// shared/site-pages.js
//
// L'unica copia dei dati che servono sia al sito che ai crawler.
//
// Prima questi testi esistevano due volte, in app.jsx e in prerender.js, e i
// commenti di entrambi i file avvisavano di ricordarsi di aggiornare l'altro.
// Bastava dimenticarsene una volta perche' il lettore vedesse la versione
// nuova e Google quella vecchia. Anche slugify() girava in quattro copie: se
// una sola fosse cambiata, sitemap e link agli articoli avrebbero smesso di
// combaciare e Google avrebbe trovato URL che non esistono.
//
// Chi importa questo file:
//   app.jsx                              (il sito che vede il lettore)
//   netlify/edge-functions/prerender.js  (l'HTML che vede il crawler)
//   netlify/edge-functions/sitemap.js
//   netlify/edge-functions/news-sitemap.js
//   netlify/edge-functions/rss.js

// Trasforma un titolo nella parte leggibile dell'indirizzo. Deve restare
// stabile nel tempo: cambiarla significa cambiare l'URL di ogni articolo
// gia' pubblicato, e quindi perdere il posizionamento acquisito.
export function slugify(s) {
  return (
    (s || "")
      .toString()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "articolo"
  );
}

// URL breve per le serie che meritano un indirizzo proprio; le altre vivono
// su /serie/<slug>. Una serie ha sempre un solo URL: niente doppioni.
// Numeri interi con il punto delle migliaia: 3780 -> "3.780".
// Non si usa toLocaleString("it-IT"): per l'italiano i browser mettono il
// punto solo da cinque cifre in su, quindi sulla pagina dei numeri usciva
// "3780" accanto a "45.102". Qui il punto c'e' sempre, uguale su browser,
// Node e edge function.
export function fmtMigliaia(n) {
  const v = Math.round(Number(n));
  if (n == null || n === "" || !Number.isFinite(v)) return String(n);
  return (v < 0 ? "-" : "") + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export const SERIE_ALIAS = { "Podcast": "/podcast", "TG": "/tg", "Meteo": "/meteo" };

export function seriePath(s) {
  return SERIE_ALIAS[s] || "/serie/" + slugify(s);
}

// ====== RUBRICHE VIDEO SETTIMANALI ======
// Il TG del venerdi' e il meteo del lunedi': ogni edizione e' un articolo
// della serie omonima, con il link allo Short di YouTube e il testo del
// copione. Rispetto alle altre serie hanno due cose in piu':
//   1. una pagina dedicata (/tg, /meteo) con l'ultima edizione in alto e il
//      video verticale, poi l'archivio delle edizioni precedenti;
//   2. sono LIBERE: il testo si legge senza registrazione. Sono la vetrina
//      che fa tornare le persone ogni settimana, e sono contenuto originale
//      (video + copione) che nessun'altra testata ha.
//
// La stessa lista sta in netlify/functions/_lettori-lib.js (RUBRICHE_LIBERE),
// che e' CommonJS e non puo' importare questo file. test/rubriche.test.mjs
// controlla che le due liste coincidano.
export const RUBRICHE = {
  "TG": {
    nome: "TGIAttualità",
    giorno: "Il telegiornale",
    title: "TG Iattualità · Il telegiornale del venerdì",
    desc: "Il telegiornale settimanale di Iattualità: le cinque notizie della settimana in due minuti, con Lorenzo. Verificato con i dati.",
    intro: "Le cinque notizie che contano della settimana, raccontate in due minuti da Lorenzo. Ogni edizione ha il video e il testo completo, con le fonti."
  },
  "Meteo": {
    // Dal 27/11/2026 /meteo e' l'hub del meteo giornaliero (meteo.jsx), non piu'
    // la pagina dei reel settimanali; /serie/meteo rimanda li'. Questa voce resta
    // perche' le vecchie edizioni della serie restano libere, e il link in fondo
    // a ciascuna porta all'hub.
    nome: "Il meteo di IAttualità",
    giorno: "Ogni giorno",
    title: "Meteo di oggi in Italia · Iattualità",
    desc: "Il meteo di oggi in Italia regione per regione: mappa, 110 capoluoghi, allerte della Protezione Civile e tendenza dei prossimi giorni. Aggiornato ogni mattina.",
    intro: "Il meteo di oggi in Italia regione per regione, aggiornato ogni mattina."
  }
};

export function isRubrica(s) {
  return !!s && Object.prototype.hasOwnProperty.call(RUBRICHE, s);
}

// Id del video YouTube (anche Shorts e youtu.be), oppure null.
export function youtubeId(u) {
  const m = String(u || "").match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

// Le colonne di site_info che contengono l'indirizzo di un canale social.
export const SOCIALS = [
  { k: "tiktok", n: "TikTok", col: "#000000", ic: "tk" },
  { k: "instagram", n: "Instagram", col: "#C13584", ic: "ig" },
  { k: "facebook", n: "Facebook", col: "#1877F2", ic: "fb" },
  { k: "youtube", n: "YouTube", col: "#FF0000", ic: "yt" },
  { k: "threads", n: "Threads", col: "#000000", ic: "th" }
];

// ====== AUTORI ======
// Chi firma gli articoli. Google News chiede firme chiare che portino a una
// pagina con le informazioni su chi scrive: ogni firma riconosciuta diventa un
// link a /autore/<slug>, con la scheda qui sotto e l'elenco dei suoi articoli.
// La scheda e' la stessa per il lettore (app.jsx) e per il crawler
// (prerender.js); la sitemap elenca le pagine degli autori che hanno articoli.
//
// tipo: "Person" per le persone, "Organization" per la redazione (gli articoli
// scritti con l'IA). Lorenzo e' il presentatore virtuale dei video, non un
// autore: le vecchie firme "Lorenzo" portano alla Redazione.
export const AUTORI = {
  "andre-renzuto-iodice": {
    nome: "Andrè Renzuto Iodice",
    ruolo: "Co-fondatore ed editore",
    tipo: "Person",
    bio: [
      "Andrè Renzuto Iodice è co-fondatore ed editore di Iattualità. Sceglie le notizie, rivede i testi prima che escano e ha la responsabilità editoriale di ciò che pubblichiamo.",
      "Ha una laurea magistrale in Economia e circa dieci anni di esperienza come imprenditore. Su Iattualità firma come redattore."
    ]
  },
  "nicola-ferrone": {
    nome: "Nicola Ferrone",
    ruolo: "Co-fondatore",
    tipo: "Person",
    bio: ["Nicola Ferrone è co-fondatore di Iattualità e ha seguito il progetto fin dal primo giorno. Ha una laurea magistrale in Computer Science."]
  },
  "francesco-fravolini": {
    nome: "Francesco Fravolini",
    ruolo: "Giornalista",
    tipo: "Person",
    bio: ["Francesco Fravolini è un giornalista iscritto all'Ordine. Collabora con Iattualità dall'ottobre 2026."]
  },
  "redazione": {
    nome: "Redazione IAttualità",
    ruolo: "Articoli scritti con l'intelligenza artificiale",
    tipo: "Organization",
    bio: [
      "Gli articoli firmati Redazione IAttualità sono scritti con l'intelligenza artificiale su temi scelti dalla redazione e passano da un controllo delle fonti prima di uscire. Tra questi ci sono i testi completi del TG e del meteo.",
      "La responsabilità editoriale resta di Andrè Renzuto Iodice, editore di Iattualità. Come usiamo l'IA lo spieghiamo nella pagina Trasparenza sull'IA."
    ]
  }
};

export function autorePath(slug) {
  return "/autore/" + slug;
}

// Dalla firma scritta nell'articolo allo slug dell'autore, oppure null.
// Riconosce le varianti nate scrivendo la firma a mano: maiuscole, accento o
// apostrofo («Andre'»), spazi in piu', un «Di» davanti, una lettera mancante.
export function autoreDaFirma(firma) {
  let s = slugify(firma || "");
  if (!firma || s === "articolo") return null;
  s = s.replace(/^di-/, "");
  if (AUTORI[s]) return s;
  if (s.indexOf("andre-renzuto") === 0) return "andre-renzuto-iodice";
  if (s === "lorenzo" || s.indexOf("redazione") === 0) return "redazione";
  return null;
}

// Le pagine istituzionali. Sono quelle da cui Google News valuta la testata:
// chi firma, con quali regole, come si correggono gli errori, come si usa
// l'IA. Modificarle qui le aggiorna ovunque.
export const STATIC_PAGES = {
  "chi-siamo":{ title:"Chi siamo · Iattualità", desc:"Iattualità è un progetto di informazione indipendente: attualità, geopolitica, inchieste ed economia verificate con i dati.", h1:"Chi siamo",
    intro:"Iattualità è un progetto di informazione indipendente. Raccontiamo attualità, geopolitica, inchieste ed economia con un metodo semplice: verificare con i dati e lasciare il giudizio a chi legge.",
    blocks:[
      {h:"La nostra missione",p:["Viviamo in un'epoca di informazione veloce e spesso urlata. Noi proviamo a fare il contrario: controllare prima di pubblicare, distinguere i fatti dalle opinioni e restare fuori dagli schieramenti. Mostriamo ciò che è documentato; le conclusioni le trai tu."]},
      {h:"Chi c'è dietro",p:["Iattualità è stata fondata da Andrè Renzuto Iodice e Nicola Ferrone. Andrè Renzuto Iodice è l'editore: sceglie le notizie, rivede i testi e ha la responsabilità editoriale di ciò che pubblichiamo. Nicola Ferrone è co-fondatore."],
        links:[{href:"/autore/andre-renzuto-iodice",label:"Andrè Renzuto Iodice"},{href:"/autore/nicola-ferrone",label:"Nicola Ferrone"}]},
      {h:"Chi firma gli articoli",p:["Ogni articolo porta la firma di chi l'ha scritto, con la sua pagina e l'elenco dei suoi pezzi. Gli articoli firmati «Redazione IAttualità» sono scritti con l'intelligenza artificiale su temi scelti da noi e passano da un controllo delle fonti prima di uscire."],
        links:[{href:"/autore/redazione",label:"Redazione IAttualità"}]},
      {h:"Come lavoriamo",p:["Seguiamo regole precise su verifica, imparzialità e rispetto delle persone: le trovi nella pagina Standard editoriali. Quando commettiamo un errore lo correggiamo in modo trasparente, come spiegato nella pagina Rettifiche."]},
      {h:"Lorenzo, il presentatore in IA",p:["Lorenzo, il volto e la voce dei nostri video, è un presentatore virtuale creato con strumenti di intelligenza artificiale: non è una persona e non dirige Iattualità. Le decisioni editoriali restano umane. Lo raccontiamo per intero nella pagina Trasparenza sull'IA: l'IA è il volto, non il cervello."]}
    ]
  },
  "standard-editoriali":{ title:"Standard editoriali · Iattualità", desc:"Le regole che Iattualità segue prima di pubblicare: verifica con i dati, separazione tra fatti e opinioni, presunzione di innocenza, imparzialità.", h1:"Standard editoriali",
    intro:"Le regole che seguiamo prima di pubblicare qualsiasi cosa. Sono ciò che rende l'informazione di Iattualità verificata e indipendente.",
    blocks:[
      {h:"Verifica con i dati",p:["Nessun contenuto esce senza un controllo delle fonti. Diamo la precedenza a fonti primarie e ufficiali e, quando possibile, incrociamo più fonti indipendenti."]},
      {h:"Fatti e opinioni separati",p:["Distinguiamo ciò che è documentato da ciò che è interpretazione. Sulle notizie non ancora confermate usiamo il condizionale — secondo, avrebbe, si ipotizza — e lo segnaliamo chiaramente."]},
      {h:"Presunzione di innocenza",p:["Sulle vicende giudiziarie vale la presunzione di innocenza: indagato non significa colpevole. Non presentiamo come responsabili persone che sono soltanto indagate o imputate, e non le indichiamo come colpevoli nelle immagini di copertina."]},
      {h:"Indipendenza e imparzialità",p:["Siamo indipendenti: non siamo legati a partiti né a schieramenti. Sui temi divisivi presentiamo le posizioni in campo senza sposarne nessuna: il nostro compito è dare gli elementi, non dire da che parte stare."]},
      {h:"Rispetto delle persone",p:["Massima cautela quando ci sono vittime, minori o situazioni personali delicate. In questi casi rinunciamo a toni sensazionalistici e a qualsiasi dettaglio non necessario."]},
      {h:"Fonti e citazioni",p:["Attribuiamo le informazioni alle loro fonti e riportiamo solo dichiarazioni verificate quando citiamo persone pubbliche."]}
    ]
  },
  "rettifiche":{ title:"Rettifiche e correzioni · Iattualità", desc:"Come Iattualità corregge gli errori in modo trasparente e come segnalarne uno.", h1:"Rettifiche e correzioni",
    intro:"Sbagliare è possibile; lasciare un errore online, no. Quando un contenuto contiene un'imprecisione, la correggiamo in modo trasparente.",
    blocks:[
      {h:"Come segnalare un errore",p:["Se noti un dato sbagliato o impreciso, scrivici indicando il contenuto e, se possibile, la fonte corretta. Valutiamo ogni segnalazione con attenzione."]},
      {h:"Come correggiamo",p:["Se la segnalazione è fondata aggiorniamo il contenuto e, quando l'errore è sostanziale, lo indichiamo apertamente invece di modificare in silenzio. Se un video già pubblicato contiene un'imprecisione, aggiungiamo una nota di rettifica nei commenti o nella descrizione."]},
      {h:"Tempi",p:["Interveniamo il prima possibile dopo aver verificato la segnalazione."]}
    ]
  },
  "trasparenza-ia":{ title:"Trasparenza sull'IA · Iattualità", desc:"Iattualità usa un avatar e una voce generati con l'intelligenza artificiale, ma le decisioni editoriali restano umane. L'IA è il volto, non il cervello.", h1:"Trasparenza sull'intelligenza artificiale",
    intro:"Usiamo l'intelligenza artificiale come strumento di produzione. Le decisioni, però, restano umane. Come diciamo noi: l'IA è il volto, non il cervello.",
    blocks:[
      {h:"Cosa fa l'IA",p:["Il presentatore che vedi nei nostri video, Lorenzo, è un avatar generato con strumenti di IA, con voce sintetizzata. È un personaggio virtuale, non una persona, e non è il direttore della testata: serve a dare un volto e una voce riconoscibili ai contenuti."]},
      {h:"Cosa resta umano",p:["La scelta delle notizie e la responsabilità editoriale sono dei co-fondatori di Iattualità: nessun tema viene trattato se non l'ha scelto la redazione."]},
      {h:"Gli articoli e le risposte scritti con l'IA",p:["Alcuni articoli del sito, firmati «Redazione IAttualità», sono scritti con l'intelligenza artificiale su temi scelti dalla redazione e passano da un controllo delle fonti prima di uscire: lo indichiamo in fondo a ogni articolo. Anche le risposte ai commenti sui nostri social sono scritte da agenti di intelligenza artificiale, con le stesse regole di verifica e imparzialità. Se troviamo un errore, o ce lo segnalate, lo correggiamo come spiegato nella pagina Rettifiche."]},
      {h:"Perché lo diciamo",p:["Crediamo che chi ci segue abbia diritto di sapere come è fatto ciò che guarda. La tecnologia cambia la forma, non il patto con il pubblico: informazione verificata con i dati e indipendente."]}
    ]
  },
  "privacy":{ title:"Privacy policy · Iattualità", desc:"Come Iattualità tratta i dati personali di chi si registra per leggere gli articoli, si iscrive alla newsletter, scrive dai contatti o naviga il sito. Informativa ai sensi del GDPR.", h1:"Privacy policy",
    intro:"Questa pagina spiega quali dati personali raccogliamo, perché, per quanto tempo li conserviamo e quali diritti hai. La aggiorniamo quando cambiano gli strumenti che usiamo.",
    blocks:[
      {h:"Contitolari del trattamento",p:["Iattualità è gestita da Andrè Renzuto Iodice e Nicola Ferrone, che determinano insieme finalità e modalità del trattamento e ne sono pertanto contitolari ai sensi dell'art. 26 del Regolamento (UE) 2016/679. Puoi rivolgere a entrambi qualsiasi richiesta relativa ai tuoi dati scrivendo a redazione@iattualita.it, punto di contatto unico per gli interessati.","Recapito di riferimento: redazione@iattualita.it."]},
      {h:"Quali dati raccogliamo",p:["Account di lettura: per leggere gli articoli interi ti registri con il tuo indirizzo email. Raccogliamo l'indirizzo, la data di registrazione e quella dell'ultimo accesso. Non usiamo password: a ogni accesso ti mandiamo un codice di 6 cifre, che conserviamo solo in forma cifrata e per 30 minuti al massimo.","Newsletter: quando ti iscrivi raccogliamo il tuo indirizzo email e la data di iscrizione e di conferma. Non chiediamo altri dati.","Guide gratuite: per scaricarne una ti chiediamo l'indirizzo email e l'iscrizione alla newsletter, come è scritto nel modulo prima dell'invio. Con quell'iscrizione ricevi la newsletter e le guide successive.","Meteo del tuo comune: se chiedi di riceverlo ogni mattina raccogliamo il tuo indirizzo email e il comune che scegli. È un'iscrizione separata dalla newsletter della domenica: ricevi solo quello che hai chiesto.","Per entrambe le iscrizioni segniamo da quale pagina o canale è arrivata (per esempio Instagram), per capire cosa funziona.","Contatti: se ci scrivi tramite il modulo di contatto, raccogliamo i dati che inserisci (nome, email, oggetto, messaggio) per poterti rispondere.","Navigazione: raccogliamo statistiche di visita in forma aggregata e anonima, senza cookie e senza identificarti."]},
      {h:"Perché li usiamo e con quale base giuridica",p:["Fino al 31 gennaio 2027 gli articoli interi sono aperti a tutti e per leggerli non serve registrarsi: quello che segue sulla lettura riservata vale dopo quella data.","Account di lettura: per farti accedere agli articoli. La lettura degli articoli interi è riservata agli iscritti alla newsletter settimanale, ed è indicato chiaramente nel modulo prima che tu invii la tua email: chiedendo il codice di accesso ti iscrivi alla newsletter. La base giuridica è il tuo consenso, che confermi inserendo il codice ricevuto all'indirizzo indicato e che puoi revocare in ogni momento con il link di disiscrizione presente in ogni email. Se ti disiscrivi gli articoli tornano visibili in anteprima, e puoi iscriverti di nuovo quando vuoi. Senza iscrizione restano comunque liberi le anteprime di tutti gli articoli e le rubriche come il TG e il meteo.","Newsletter: per inviarti i nostri aggiornamenti. La base giuridica è il tuo consenso, che presti confermando l'iscrizione con il doppio opt-in e che puoi revocare in ogni momento.","Meteo del tuo comune: per mandarti ogni mattina le previsioni. La base giuridica è il tuo consenso, che presti inserendo il codice ricevuto via email e che puoi revocare in ogni momento con il link in fondo a ogni mail.","Contatti: per rispondere alla tua richiesta. La base giuridica è il riscontro alla tua richiesta e il nostro legittimo interesse a gestire le comunicazioni.","Statistiche: per capire quali contenuti funzionano, in forma anonima. La base giuridica è il legittimo interesse a migliorare il sito, senza profilazione."]},
      {h:"Newsletter e doppio consenso",p:["Usiamo il doppio opt-in: dopo l'iscrizione ti inviamo un'email, e sei iscritto solo se clicchi il link di conferma o inserisci sul sito il codice che contiene. In entrambi i casi dimostri che l'indirizzo è tuo. Ogni email contiene un link di disiscrizione immediato. I link agli articoli dentro la newsletter sono personali: ti fanno entrare sul sito senza codice, valgono 60 giorni e smettono di funzionare se ti disiscrivi. Per l'invio ci appoggiamo a Brevo (Sendinblue), che tratta il tuo indirizzo come responsabile per nostro conto."]},
      {h:"Statistiche senza cookie",p:["Per le statistiche di visita usiamo Umami e Metricool. Nessuno dei due installa cookie: Umami non raccoglie dati che permettano di identificarti, Metricool conta le visite e dall'indirizzo IP ricava solo il paese di provenienza. Usiamo questi dati in forma aggregata, per capire quali contenuti vengono letti e da quali canali arrivano i lettori. Per questo il sito non mostra un banner cookie di profilazione: non ne usiamo."]},
      {h:"Cookie tecnici dell'accesso",p:["Quando entri con il tuo account il sito imposta due cookie tecnici: iatt_sessione, che ricorda che hai fatto l'accesso ed è firmato perché nessuno possa falsificarlo, e iatt_lettore, che dice al sito di mostrarti gli articoli interi. Durano 180 giorni, si rinnovano quando torni a leggere e spariscono quando esci. Non servono a tracciarti né a fini pubblicitari e non vengono letti da terzi: sono strettamente necessari al servizio che hai chiesto, e per questo non richiedono consenso. Il sito ricorda inoltre nel tuo browser, senza inviarlo a noi, se hai chiuso la finestra di invito alla registrazione, per non riproportela di continuo."]},
      {h:"Con chi condividiamo i dati",p:["Non vendiamo e non cediamo i tuoi dati a terzi per finalità commerciali. Ci avvaliamo di alcuni fornitori che trattano i dati per nostro conto, come responsabili: Brevo per l'invio della newsletter, del meteo e dei codici di accesso, Netlify per l'hosting del sito, Supabase per l'archiviazione di iscritti e account di lettura, Metricool per le statistiche di visita. Alcuni di questi fornitori possono trattare i dati anche fuori dall'Unione Europea; in tal caso il trasferimento avviene con le garanzie previste dalla normativa (ad esempio le clausole contrattuali standard)."]},
      {h:"Per quanto tempo li conserviamo",p:["Account di lettura: lo conserviamo finché non lo cancelli. Puoi farlo da solo in qualsiasi momento dal menu del sito (\"Cancella il mio account\") oppure scrivendoci. I codici di accesso si cancellano appena usati, e comunque entro un giorno dalla scadenza.","Newsletter: conserviamo il tuo indirizzo email finché resti iscritto. Se ti disiscrivi, l'indirizzo viene marcato come disiscritto e non riceverai più comunicazioni. Lo stesso vale per il meteo del tuo comune: quando lo fermi non ti scriviamo più. I messaggi inviati dai contatti sono conservati per il tempo necessario a gestire la richiesta."]},
      {h:"I tuoi diritti",p:["Puoi chiedere in ogni momento di accedere ai tuoi dati, correggerli, cancellarli, limitarne il trattamento o opporti, oltre a revocare il consenso alla newsletter. Per esercitare questi diritti scrivi a redazione@iattualita.it: la disiscrizione è comunque possibile con un clic dal link presente in ogni email.","Se ritieni che il trattamento violi la normativa, hai diritto di presentare reclamo all'autorità di controllo competente (in Italia, il Garante per la protezione dei dati personali)."]},
      {h:"Modifiche a questa informativa",p:["Possiamo aggiornare questa pagina se cambiano gli strumenti o le finalità del trattamento. La versione pubblicata su questa pagina è sempre quella in vigore."]}
    ]
  }
};

// ====== PRODUZIONI VIDEO (ProduzionIAttualità) ======
// La pagina dei servizi per altre testate: reel sulle singole notizie e TG
// con il conduttore, i colori e le grafiche del cliente. I testi stanno qui
// perche' li usano sia app.jsx (il lettore) sia prerender.js (il crawler e
// l'anteprima dei link condivisi). Niente durate e niente prezzi: si
// concordano nel preventivo. La pagina e' libera, senza registrazione: la
// guarda un editore che deve decidere, non un lettore.
export const PRODUZIONI = {
  title: "Produzioni video per testate e brand · ProduzionIAttualità",
  desc: "Reel sulle singole notizie e TG su misura per testate, TV locali e brand: il vostro conduttore, i vostri colori, la produzione di Iattualità. Preventivo su richiesta.",
  h1: "Le notizie della tua testata, in video. Ogni giorno.",
  intro: "Reel sulla singola notizia e TG completi, su misura per testate, TV locali e brand. Il vostro conduttore, i vostri colori, la nostra produzione.",
  email: "produzioni@iattualita.it",
  oggetto: "Richiesta preventivo produzioni video",
  corpo: "Testata:\nCosa vi serve (reel, TG, meteo, interviste):\nQuanti video a settimana:\n",
  instagram: "https://www.instagram.com/produzioniattualita/",
  servizi: [
    { h: "Reel di notizia", p: "Un video per ogni articolo, pronto per Instagram, TikTok, Facebook e YouTube Shorts." },
    { h: "Montaggio video", p: "Ci mandate i vostri filmati, li trasformiamo in video notizie pronte da pubblicare, con titoli, grafiche e sottotitoli." },
    { h: "TG", p: "Le notizie del giorno raccolte in un'unica edizione, con la sigla e i banner della vostra testata." },
    { h: "Rubrica meteo", p: "Le previsioni della settimana in un appuntamento fisso, con il vostro conduttore." },
    { h: "Interviste e approfondimenti", p: "Un ospite, un tema, le domande giuste: montati e pronti da pubblicare." }
  ],
  passi: [
    { h: "Ci mandate la notizia", p: "L'articolo, oppure più articoli per il TG." },
    { h: "La trasformiamo in video", p: "Scriviamo il testo, verifichiamo i dati e realizziamo voce, video e grafiche." },
    { h: "La pubblicate", p: "Ricevete il video pronto, nei formati giusti per ogni social." }
  ],
  suMisura: {
    h: "Il vostro marchio in primo piano",
    p: "Un conduttore virtuale dedicato, con le grafiche, la sigla e i colori della vostra testata. Il vostro marchio resta in primo piano, noi lavoriamo dietro le quinte.",
    punti: ["Conduttore virtuale dedicato", "Grafiche e colori della testata", "Sigla e banner su misura", "Formati per ogni social"]
  },
  perche: {
    h: "Perché noi",
    p: "Produciamo ogni giorno i video di Iattualità, testata indipendente verificata con i dati. Lo stesso metodo lo mettiamo al servizio della vostra redazione."
  },
  prezzi: {
    h: "Quanto costa",
    p: "Ogni testata ha esigenze diverse: prepariamo un preventivo su misura in base a quanti video vi servono e a quali formati.",
    prova: {
      h: "Prova di 15 giorni",
      p: "Per 15 giorni ricevete i video come se foste già clienti e li pubblicate sui vostri canali. Poi decidete se continuare."
    }
  },
  faq: [
    { q: "Quanto durano i video?", a: "Decidete voi: adattiamo durata e ritmo alla vostra testata e ai social dove pubblicate." },
    { q: "In quanto tempo arriva un video?", a: "Lo concordiamo con voi, in base a quanti video vi servono e a quando volete pubblicarli." },
    { q: "Possiamo mandarvi i nostri filmati?", a: "Sì: se avete immagini e video vostri li montiamo nel servizio, altrimenti alle immagini pensiamo noi." },
    { q: "Lavorate anche su notizie locali?", a: "Sì: partiamo dagli articoli che ci mandate, qualunque sia il territorio che raccontate." },
    { q: "Il conduttore è una persona reale?", a: "È un conduttore virtuale, realizzato con l'intelligenza artificiale e personalizzato per voi. Testi, verifica dei dati e scelte editoriali restano umani." },
    { q: "Di chi sono i video?", a: "Sono realizzati per la vostra testata e pubblicati sui vostri canali. Le condizioni d'uso le mettiamo nero su bianco nel preventivo." }
  ]
};

// Link "scrivici" della pagina produzioni, con oggetto e traccia gia' pronti.
export function mailtoProduzioni() {
  return "mailto:" + PRODUZIONI.email + "?subject=" + encodeURIComponent(PRODUZIONI.oggetto) + "&body=" + encodeURIComponent(PRODUZIONI.corpo);
}
