// netlify/functions/_mail-meteo-lib.js
// Il corpo di due mail (solo disegno, nessun invio e nessun segreto):
//   meteoMail()    il meteo del comune scelto dal lettore, ogni mattina
//   domenicaMail() la newsletter della domenica: 5 notizie e il numero della settimana
// Icone in emoji: Gmail non mostra gli SVG.
const BLU = "#16243F", GRIGIO = "#5B6880", LINEA = "#E3DFD6", ORO = "#B8862F", PIOGGIA = "#2F6FD0";
const GIORNI = ["domenica","lunedì","martedì","mercoledì","giovedì","venerdì","sabato"];
const MESI = ["gennaio","febbraio","marzo","aprile","maggio","giugno","luglio","agosto","settembre","ottobre","novembre","dicembre"];
const DESC = {0:"Sereno",1:"Poco nuvoloso",2:"Nubi sparse",3:"Coperto",45:"Nebbia",48:"Nebbia gelata",51:"Pioviggine",53:"Pioviggine",55:"Pioviggine",56:"Pioviggine gelata",57:"Pioviggine gelata",61:"Pioggia debole",63:"Pioggia",65:"Pioggia forte",66:"Pioggia gelata",67:"Pioggia gelata",71:"Neve debole",73:"Neve",75:"Neve forte",77:"Neve",80:"Rovesci deboli",81:"Rovesci",82:"Rovesci forti",85:"Rovesci di neve",86:"Rovesci di neve",95:"Temporale",96:"Temporale con grandine",99:"Temporale con grandine"};
const BUSSOLA = ["Nord","Nord-Est","Est","Sud-Est","Sud","Sud-Ovest","Ovest","Nord-Ovest"];
const esc = (t) => String(t == null ? "" : t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const cap = (t) => t ? t[0].toUpperCase() + t.slice(1) : t;
const data = (g) => new Date(g + "T12:00:00Z");
const giorno = (g) => cap(GIORNI[data(g).getUTCDay()]);
const dataLunga = (g) => giorno(g) + " " + data(g).getUTCDate() + " " + MESI[data(g).getUTCMonth()];
const int = (x) => x == null ? "–" : String(Math.round(x)).replace("-", "−");
const mm = (x) => (Math.round(x * 10) / 10).toString().replace(".", ",") + " mm";
function icona(c, notte){
  if(c == null) return "·";
  if(notte && c <= 1) return "🌙";
  if(c === 0) return "☀️"; if(c === 1) return "🌤️"; if(c === 2 && !notte) return "⛅"; if(c <= 3) return "☁️"; if(c === 45 || c === 48) return "🌫️";
  if((c >= 71 && c <= 77) || c === 85 || c === 86) return "🌨️"; if(c >= 95) return "⛈️"; return "🌧️";
}
// Una frase sola, quella che uno cerca aprendo la mail: serve l'ombrello?
function frase(d){
  const piove = (d.fasce || []).filter(f => f.mm >= 0.5);
  let a;
  const nome = { mattina:"al mattino", pomeriggio:"nel pomeriggio", sera:"in serata" };
  if(d.neve >= 0.5) a = "Attesa neve";
  else if(piove.length === 3) a = "Piove per gran parte della giornata: ombrello con sé";
  else if(piove.length) a = "Ombrello: pioggia " + piove.map(f => nome[f.f]).join(" e ");
  else if(d.mm >= 0.5) a = "Pioggia solo di notte, poi niente ombrello";
  else a = "Niente pioggia prevista";
  const b = d.raff >= 50 ? ", con raffiche di vento forti" : "";
  return a + b + ".";
}
const oggetto = (nome, d) => icona(d.cod) + " " + nome + ", oggi " + int(d.min) + "°/" + int(d.max) + "°: " + frase(d).replace(/\.$/, "").replace(/^./, c => c.toLowerCase());
const F = "font-family:Arial,Helvetica,sans-serif;";

function guscio(o){
  return '<!doctype html><html lang="it">' + o.head + '<body style="margin:0;background:#F4F2EC">'
    + '<div style="display:none;max-height:0;overflow:hidden">' + esc(o.anteprima) + '</div>'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F2EC"><tr><td align="center" style="padding:22px 12px">'
    + '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%">' + o.righe
    + '</table></td></tr></table></body></html>';
}
const scheda = (x, extra) => '<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px;' + (extra || "") + '"><tr><td style="padding:18px 18px;' + F + 'color:' + BLU + '">' + x + '</td></tr></table></td></tr>';

function meteoMail(o){
  const d = o.dati, NF = { mattina:"Mattina", pomeriggio:"Pomeriggio", sera:"Sera" };
  const fasce = (d.fasce || []).map(f => '<td width="33%" align="center" style="padding:12px 4px;background:#F4F6FA;border-radius:10px;' + F + 'color:' + BLU + '">'
    + '<div style="font-size:12px;color:' + GRIGIO + ';font-weight:bold">' + NF[f.f] + '</div><div style="font-size:26px;line-height:36px">' + icona(f.cod, f.f === "sera") + '</div>'
    + '<div style="font-size:19px;font-weight:bold">' + int(f.t) + '°</div><div style="font-size:12px;color:' + (f.mm >= 0.5 ? PIOGGIA : GRIGIO) + '">' + (f.mm >= 0.5 ? mm(f.mm) : (DESC[f.cod] || "")) + '</div></td>').join('<td width="6" style="font-size:0">&nbsp;</td>');
  const all = o.allerta ? scheda('<div style="font-size:15px;font-weight:bold;color:#6B4E00">⚠️ Oggi allerta ' + esc(o.allerta.livello) + ' in ' + esc(o.allerta.regione) + '</div>'
    + '<div style="font-size:14px;line-height:1.5;color:#3D2E00;padding-top:4px">' + esc(String(o.allerta.testo || "").replace(/^Allerta \w+ /, "").replace(/^./, c => c.toUpperCase())) + '</div>'
    + '<div style="font-size:12px;color:#6B4E00;padding-top:6px">Protezione Civile, valida per oggi ' + dataLunga(d.giorno).toLowerCase() + '. Riguarda alcune zone della regione, non per forza il tuo comune.</div>', "background:#FFF4CC")
    : o.allerteIgnote ? scheda('<div style="font-size:14px;line-height:1.5;color:#2A3A57">Stamattina non abbiamo ancora il bollettino delle allerte. <a href="https://mappe.protezionecivile.gov.it/it/mappe-rischi/bollettino-di-criticita" style="color:#2C5AA0;font-weight:bold">Guardalo sul sito della Protezione Civile</a>.</div>') : "";
  const tend = (d.tend || []).slice(0, 5).map((t, i) => '<tr><td style="padding:9px 0;' + (i ? "border-top:1px solid #EEF1F6;" : "") + F + 'font-size:15px;color:' + BLU + ';font-weight:bold">' + (i === 0 ? "Domani" : giorno(t.d)) + '</td>'
    + '<td align="center" style="' + (i ? "border-top:1px solid #EEF1F6;" : "") + 'font-size:20px">' + icona(t.cod) + '</td>'
    + '<td align="right" style="' + (i ? "border-top:1px solid #EEF1F6;" : "") + F + 'font-size:13px;color:' + (t.mm >= 0.5 ? PIOGGIA : GRIGIO) + '">' + (t.mm >= 0.5 ? mm(t.mm) : "asciutto") + '</td>'
    + '<td align="right" style="' + (i ? "border-top:1px solid #EEF1F6;" : "") + F + 'font-size:15px;color:' + BLU + ';white-space:nowrap"><span style="color:' + GRIGIO + '">' + int(t.min) + '°</span> <b>' + int(t.max) + '°</b></td></tr>').join("");
  const righe = o.testata
    + scheda('<div style="font-size:13px;color:' + GRIGIO + ';font-weight:bold">' + dataLunga(d.giorno) + '</div>'
      + '<div style="font-size:26px;line-height:1.2;font-weight:bold;padding-top:2px">' + esc(o.nome) + '</div>'
      + '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 6px"><tr><td style="font-size:46px;line-height:54px;padding-right:12px">' + icona(d.cod) + '</td><td style="' + F + 'color:' + BLU + '"><div style="font-size:32px;font-weight:bold;line-height:36px"><span style="color:' + GRIGIO + '">' + int(d.min) + '°</span> ' + int(d.max) + '°</div><div style="font-size:14px">' + (DESC[d.cod] || "") + (d.raff != null ? " · vento fino a " + int(d.raff) + " km/h" + (d.dir != null ? " da " + BUSSOLA[Math.round(d.dir / 45) % 8] : "") : "") + '</div></td></tr></table>'
      + '<div style="font-size:18px;line-height:1.4;font-weight:bold;padding:4px 0 14px">' + esc(frase(d)) + '</div>'
      + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' + fasce + '</tr></table>')
    + all
    + scheda('<div style="font-size:16px;font-weight:bold;padding-bottom:4px">I prossimi giorni</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + tend + '</table><div style="font-size:12px;color:' + GRIGIO + ';padding-top:8px">Più il giorno è lontano, più la previsione può cambiare.</div>')
    + (o.linkDomenica ? scheda('<div style="font-size:16px;font-weight:bold">Vuoi anche le 5 notizie della settimana, la domenica?</div><div style="font-size:14px;line-height:1.5;padding:4px 0 12px">Verificate con i dati, tre minuti di lettura.</div><a href="' + esc(o.linkDomenica) + '" style="display:inline-block;background:#fff;border:2px solid ' + BLU + ';color:' + BLU + ';text-decoration:none;font-weight:bold;font-size:15px;padding:10px 18px;border-radius:10px">Sì, mandamele</a>', "background:#E4EEF9") : "")
    + '<tr><td align="center" style="padding:4px 0 20px"><a href="' + esc(o.linkComune) + '" style="display:block;background:' + BLU + ';color:#fff;text-decoration:none;font-weight:bold;font-size:16px;padding:15px 18px;border-radius:12px;' + F + '">Vedi ora per ora</a></td></tr>'
    + '<tr><td style="padding:12px 4px;border-top:1px solid ' + LINEA + ';' + F + 'font-size:12px;line-height:1.6;color:#7A8499">Ricevi questa mail ogni mattina perché l\'hai chiesta su iattualita.it.<br><a href="' + esc(o.linkCambia) + '" style="color:#7A8499">Cambia comune</a> &middot; <a href="' + esc(o.linkStop) + '" style="color:#7A8499">Non mandarmi più il meteo</a><br>Dati: ItaliaMeteo-ARPAE ICON-2I ed ECMWF (CC BY 4.0) via Open-Meteo.</td></tr>';
  return guscio({ head: o.head, anteprima: frase(d) + " Domani " + int((d.tend || [{}])[0].min) + "°/" + int((d.tend || [{}])[0].max) + "°.", righe });
}

// notizie: [{titolo, riga, categoria, image, url}] · numero: {cifra, testo, fonte, url}
function domenicaMail(o){
  const n = o.notizie, prima = n[0];
  const testa = '<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px">' + (prima.image ? '<tr><td style="padding:0"><a href="' + esc(prima.url) + '"><img src="' + esc(prima.image) + '" alt="" width="560" style="display:block;width:100%;border:0;border-radius:14px 14px 0 0"></a></td></tr>' : '') + '<tr><td style="padding:16px 18px 18px;' + F + 'color:' + BLU + '">' + voce(prima, 1, 21) + '</td></tr></table></td></tr>';
  function voce(a, i, px){
    return '<div style="font-size:12px;font-weight:bold;letter-spacing:.5px;color:' + ORO + '">' + i + ' &middot; ' + esc(a.categoria).toUpperCase() + '</div><a href="' + esc(a.url) + '" style="display:block;padding-top:4px;font-size:' + px + 'px;line-height:1.25;font-weight:bold;color:' + BLU + ';text-decoration:none">' + esc(a.titolo) + '</a><div style="font-size:15px;line-height:1.5;color:#2A3A57;padding-top:6px">' + esc(a.riga) + ' <a href="' + esc(a.url) + '" style="color:#2C5AA0;font-weight:bold;text-decoration:none;white-space:nowrap">Leggi &rarr;</a></div>';
  }
  const righe = o.testata
    + '<tr><td style="padding:0 4px 16px;' + F + 'color:' + BLU + '"><div style="font-size:24px;line-height:1.2;font-weight:bold">La settimana in ' + n.length + ' notizie</div><div style="font-size:14px;color:' + GRIGIO + ';padding-top:4px">' + esc(o.periodo) + ' &middot; 3 minuti di lettura</div></td></tr>'
    + testa
    + scheda(n.slice(1).map((a, k) => '<div style="' + (k ? "border-top:1px solid #EEF1F6;padding-top:16px;margin-top:16px" : "") + '">' + voce(a, k + 2, 18) + '</div>').join(""))
    + (!o.numero ? "" : scheda('<div style="font-size:12px;font-weight:bold;letter-spacing:.5px;color:#E8C98A">IL NUMERO DELLA SETTIMANA</div><div style="font-size:46px;line-height:54px;font-weight:bold;color:#fff;padding-top:4px">' + esc(o.numero.cifra) + '</div><div style="font-size:15px;line-height:1.5;color:#fff">' + esc(o.numero.testo) + '</div><div style="font-size:12px;color:#B9C4D8;padding-top:8px">Fonte: ' + esc(o.numero.fonte) + '</div>', "background:" + BLU))
    + (o.meteo ? scheda('<div style="font-size:16px;font-weight:bold;padding-bottom:8px">Il tuo meteo: ' + esc(o.meteo.nome) + '</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' + o.meteo.tend.slice(0, 5).map(t => '<td width="20%" align="center" style="' + F + 'font-size:12px;color:' + GRIGIO + '">' + giorno(t.d).slice(0, 3) + '<div style="font-size:24px;line-height:34px">' + icona(t.cod) + '</div><div style="font-size:14px;color:' + BLU + '">' + int(t.min) + '° <b>' + int(t.max) + '°</b></div></td>').join("") + '</tr></table>')
      : scheda('<div style="font-size:17px;font-weight:bold">Ricevi il meteo del tuo comune</div><div style="font-size:14px;line-height:1.5;padding:4px 0 12px">Ogni mattina nella tua posta, prima di uscire. Gratis.</div><a href="' + esc(o.linkMeteo) + '" style="display:inline-block;background:' + BLU + ';color:#fff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 18px;border-radius:10px">Scegli il comune</a>', "background:#E4EEF9"))
    + scheda('<div style="font-size:17px;font-weight:bold">Verificalo per me</div><div style="font-size:14px;line-height:1.5;padding-top:4px">Hai visto una notizia che non ti convince? Rispondi a questa mail: ogni settimana ne verifichiamo una e la pubblichiamo qui.</div>')
    + '<tr><td align="center" style="padding:2px 0 18px;' + F + 'font-size:14px"><a href="' + esc(o.linkTutti) + '" style="color:#2C5AA0;font-weight:bold">Tutti gli articoli della settimana sul sito</a></td></tr>'
    + '<tr><td style="padding:12px 4px;border-top:1px solid ' + LINEA + ';' + F + 'font-size:12px;line-height:1.6;color:#7A8499">Ricevi questa mail perché ti sei iscritto su iattualita.it. I link ti fanno entrare sul sito senza codice: meglio non inoltrarla.<br><a href="' + esc(o.linkStop) + '" style="color:#7A8499">Disiscriviti</a> quando vuoi &middot; IAttualità &middot; verificato con i dati</td></tr>';
  return guscio({ head: o.head, anteprima: n.slice(1, 4).map(a => a.titolo).join(" · "), righe });
}
module.exports = { meteoMail, domenicaMail, frase, oggetto, icona, dataLunga };
