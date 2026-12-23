// netlify/functions/meteo-mail.js
// I due link in fondo al meteo del mattino. Il token è personale e sta solo nella mail.
//   GET  ?t=…            «Non mandarmi più il meteo»: chiede conferma con un pulsante (gli antivirus aprono i link da soli)
//   POST ?t=…            ferma il meteo. È anche l'«Annulla iscrizione» di Gmail (List-Unsubscribe-Post)
//   GET  ?t=…&a=cambia   scegli un altro comune: si scrive il nome, si tocca quello giusto. Senza JavaScript.
//   POST ?t=…&a=cambia   salva il comune scelto (campo c = regione/comune)
//   GET  ?t=…&a=domenica «Vuoi anche le 5 notizie?»: un pulsante. POST: iscrive alla domenica. L'indirizzo è già
//        verificato (codice di 6 cifre), e il sì lo dà il clic. Dal sito la POST arriva dal riquadro del meteo.
// Fermare il meteo non ferma la domenica in 5 notizie: è un'altra lista.
const L = require("./_newsletter-lib");
const W = require("./_meteo-mail-lib");
const A = require("./_lettori-lib");

const esc = (t) => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const BOTTONE = "display:block;width:100%;box-sizing:border-box;margin:0 0 10px;padding:14px 16px;border:1px solid #D5D0C4;border-radius:11px;background:#fff;color:#16243F;font-family:inherit;font-size:17px;font-weight:700;text-align:left;cursor:pointer";

exports.handler = async (event) => {
  const q = event.queryStringParameters || {}, post = event.httpMethod === "POST";
  const pagina = (n, t, b, a) => { const r = L.html(n, L.page(t, b, a)); r.headers["Cache-Control"] = "private, no-store"; r.headers["Referrer-Policy"] = "no-referrer"; return r; };
  try {
    const s = await W.perToken(q.t);
    if (!s) return pagina(404, "Link non valido", "Apri il link direttamente dall'ultima mail del meteo che hai ricevuto.");
    const io = L.FN + "/meteo-mail?t=" + s.token;

    if (q.a === "cambia") {
      if (post) {
        const corpo = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
        const [regione, slug] = String(new URLSearchParams(corpo).get("c") || "").split("/");
        const c = await W.cambia(s.id, { regione, slug });
        if (!c) return pagina(400, "Comune non trovato", "Torna indietro e scegline uno dall'elenco.");
        return pagina(200, "Fatto", "Da domani mattina ricevi il meteo di <b>" + esc(c.nome) + "</b> (" + esc(c.prov) + ").");
      }
      const cerca = String(q.q || "").slice(0, 60), trovati = cerca ? await W.cercaComuni(cerca) : [];
      const modulo = '<form method="get" action="' + L.FN + '/meteo-mail" style="margin:18px 0"><input type="hidden" name="t" value="' + esc(s.token) + '"><input type="hidden" name="a" value="cambia">'
        + '<input name="q" value="' + esc(cerca) + '" aria-label="Il tuo comune" placeholder="Scrivi il tuo comune" autocomplete="off" required minlength="2" style="width:100%;box-sizing:border-box;padding:14px 16px;border:2px solid #16243F;border-radius:11px;font-family:inherit;font-size:17px;margin:0 0 10px">'
        + '<button type="submit" style="width:100%;padding:14px;border:0;border-radius:11px;background:#16243F;color:#fff;font-family:inherit;font-size:16px;font-weight:700;cursor:pointer">Cerca</button></form>';
      const lista = trovati.length ? '<form method="post" action="' + io + '&amp;a=cambia">' + trovati.map((c) => '<button name="c" value="' + esc(c.regione + "/" + c.slug) + '" style="' + BOTTONE + '">' + esc(c.nome) + ' <span style="font-weight:400;color:#5B6880">(' + esc(c.prov) + ")</span></button>").join("") + "</form>"
        : cerca ? "<p>Nessun comune con questo nome. Prova con le prime lettere.</p>" : "";
      return pagina(200, "Cambia comune", "Adesso ricevi il meteo di <b>" + esc(s.nome) + "</b>." + modulo + lista);
    }

    if (q.a === "domenica") {
      if (!post) return pagina(200, "Le 5 notizie della settimana", "Ogni domenica mattina nella tua posta, verificate con i dati. Ti disiscrivi quando vuoi.", { url: io + "&amp;a=domenica", label: "Sì, mandamele" });
      const e = await A.newsletterIscrivi(s.email, "meteo");
      return pagina(200, e === "gia_iscritto" ? "La ricevi già" : "Fatto", "La settimana in 5 notizie arriva ogni domenica mattina.");
    }

    if (s.stato === "fermo") return pagina(200, "Meteo già fermato", "Non ti mandiamo più il meteo. Puoi riattivarlo quando vuoi da iattualita.it/meteo.");
    if (!post) return pagina(200, "Fermiamo il meteo?", "Non riceverai più il meteo di <b>" + esc(s.nome) + "</b> ogni mattina. Se ricevi anche la domenica in 5 notizie, quella continua.", { url: io, label: "Sì, non mandarmi più il meteo" });
    await W.ferma(s.id);
    return pagina(200, "Fatto", "Non ti mandiamo più il meteo del mattino. Puoi riattivarlo quando vuoi da iattualita.it/meteo.");
  } catch (e) {
    console.error("meteo-mail:", e && e.message);
    return pagina(500, "Qualcosa è andato storto", "Riprova tra poco.");
  }
};
