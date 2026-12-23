// La pagina /domenica.html: le 5 notizie della newsletter della domenica, da guardare e cambiare dal telefono (Nicola, 23/12/2026).
// I dati li dà la funzione Supabase «domenica»; qui non ci sono chiavi. L'accesso è lo stesso di redazione.html.
(function () {
  "use strict";
  var API = "https://wzkshpgakvasqwrrgkgd.supabase.co/functions/v1/domenica";
  var $ = function (id) { return document.getElementById(id); };
  var leggi = function (d, k) { try { return d.getItem(k) || ""; } catch (e) { return ""; } };
  var sessione = leggi(localStorage, "redazione-sessione"), chiave = leggi(sessionStorage, "domenica-chiave"), id = leggi(sessionStorage, "domenica-id");
  var d = null, articoli = [], visto = null, sporco = false, inCorso = null, timer = 0, posto = -1, scorri = 0;

  function posta(url, dati) {
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ sessione: sessione, chiave: chiave, id: id }, dati)) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (x) { if (r.ok) return x; var e = new Error(x.errore || "Qualcosa non ha funzionato, riprova."); e.stato = r.status; throw e; }); },
        function () { throw new Error("Non c'è collegamento: controlla internet e riprova."); });
  }
  var chiama = function (azione, dati) { return posta(API, Object.assign({ azione: azione }, dati || {})); };
  function el(tag, testo, classe) { var e = document.createElement(tag); if (testo) e.textContent = testo; if (classe) e.className = classe; return e; }
  function mostra(q) { ["porta", "lavoro", "scelta"].forEach(function (s) { $(s).hidden = s !== q; }); $("fondo").hidden = q !== "lavoro"; $("indietro").hidden = q !== "scelta"; }
  function porta(t, p, tasti) {
    $("porta-t").textContent = t; $("porta-p").textContent = p; var b = $("porta-b"); b.textContent = "";
    (tasti || []).forEach(function (x) { var y = el("button", x[0], "primo"); y.onclick = x[1]; b.appendChild(y); }); mostra("porta");
  }
  function dillo(t, e) {
    var g = $("chiedi"), b = g.querySelector("div"); g.querySelector("h2").textContent = t; g.querySelector("p").textContent = e.message || e; b.textContent = "";
    return new Promise(function (ok) { var x = el("button", "Ho capito", "primo"); x.onclick = function () { g.close(); }; b.appendChild(x); g.onclose = ok; if (!g.open) g.showModal(); });
  }
  function fuori() { porta("Entra", "Usa il link della mail del sabato, oppure entra dalla pagina degli articoli e poi torna qui.", [["Entra", function () { location.href = "/redazione.html"; }]]); }
  function alto(t) { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; }
  function campo(nome, valore, classe, scrivi, max) {
    var l = el("label", nome), t = el("textarea", "", classe); t.rows = 1; t.value = valore; t.maxLength = max; t.disabled = !!d.inviata_il; l.appendChild(t);
    t.oninput = function () { scrivi(t.value); alto(t); cambiato(); }; t.onkeydown = function (e) { if (e.key === "Enter") e.preventDefault(); };
    return l;
  }
  function disegna() {
    var c = $("notizie"); c.textContent = "";
    d.notizie.forEach(function (n, i) {
      var a = articoli.find(function (x) { return x.id === n.id; }) || {}, s = el("div", "", "scheda"), h = el("div", "", "testa");
      h.appendChild(el("b", (i + 1) + " · " + (a.categoria || "Notizia")));
      if (!d.inviata_il) {
        [["↑", -1, "Sposta su"], ["↓", 1, "Sposta giù"]].forEach(function (f) {
          var b = el("button", f[0]); b.setAttribute("aria-label", f[2]); b.disabled = !d.notizie[i + f[1]];
          b.onclick = function () { var x = d.notizie.splice(i, 1)[0]; d.notizie.splice(i + f[1], 0, x); disegna(); cambiato(); }; h.appendChild(b);
        });
      }
      s.appendChild(h);
      s.appendChild(campo("Titolo", n.titolo, "titolo", function (v) { n.titolo = v; }, 140));
      s.appendChild(campo("Testo", n.riga, "", function (v) { n.riga = v; }, 500));
      if (!d.inviata_il) { var k = el("button", "Metti un'altra notizia", "piatto"); k.onclick = function () { scegli(i); }; s.appendChild(k); }
      c.appendChild(s);
    });
    document.querySelectorAll("#lavoro textarea").forEach(alto);
  }
  function carica() {
    return chiama("leggi").then(function (r) {
      if (!r.domenica) return porta("Non è ancora pronta", "Le cinque notizie arrivano il sabato alle 18:30. Ricevi una mail quando ci sono.");
      d = r.domenica; articoli = r.articoli; visto = d.modificata_il; id = d.id; sporco = false;
      var g = new Date(d.settimana + "T12:00:00").toLocaleDateString("it-IT", { day: "numeric", month: "long" });
      $("quando").textContent = d.prova ? "Prova: non parte" : d.inviata_il ? "È già partita" : "Parte domenica " + g + " alle 8";
      $("sotto").textContent = d.prova ? "Serve a vedere come funziona. Le modifiche si salvano da sole." : d.inviata_il ? "Non si può più cambiare. La prossima arriva sabato." : "Se va bene così non devi fare niente. Le modifiche si salvano da sole.";
      var n = d.numero = d.numero || { cifra: "", testo: "", fonte: "" };
      [["cifra", "cifra"], ["n-testo", "testo"], ["n-fonte", "fonte"]].forEach(function (x) { var t = $(x[0]); t.value = n[x[1]] || ""; t.disabled = !!d.inviata_il; t.oninput = function () { n[x[1]] = t.value; alto(t); cambiato(); }; });
      mostra("lavoro"); disegna(); $("stato").textContent = "";
    }).catch(function (e) { if (e.stato === 401) return fuori(); porta("Non riesco a caricare", e.message, [["Riprova", carica]]); });
  }
  function cambiato() { sporco = true; $("stato").textContent = "Modifiche in corso…"; clearTimeout(timer); timer = setTimeout(function () { salva().catch(function () { /* già detto */ }); }, 1500); }
  function salva() {
    clearTimeout(timer);
    if (inCorso) return inCorso.then(salva);
    if (!d || !sporco || d.inviata_il) return Promise.resolve();
    sporco = false; $("stato").textContent = "Salvo…";
    inCorso = chiama("salva", { visto: visto, notizie: d.notizie, numero: d.numero }).then(function (r) { visto = r.modificata_il; inCorso = null; $("stato").textContent = sporco ? "Modifiche in corso…" : "Salvato"; }, function (e) {
      inCorso = null; sporco = true; $("stato").textContent = "Non salvato";
      dillo("Non l'ho salvata", e).then(function () { if (e.stato === 409) { sporco = false; carica(); } }); throw e;
    });
    return inCorso;
  }
  function scegli(i) {
    posto = i; scorri = window.scrollY; var v = $("voci"); v.textContent = "";
    articoli.filter(function (a) { return !d.notizie.some(function (n) { return n.id === a.id; }); }).forEach(function (a) {
      var b = el("button", "", "voce"), t = el("span");
      if (a.image) { var im = el("img"); im.src = a.image; im.alt = ""; im.loading = "lazy"; b.appendChild(im); }
      t.appendChild(el("b", a.titolo)); t.appendChild(el("small", a.categoria)); b.appendChild(t);
      b.onclick = function () {
        v.querySelectorAll("button").forEach(function (x) { x.disabled = true; }); $("stato").textContent = "Scrivo il testo…";
        chiama("scrivi", { articolo: a.id }).then(function (r) { d.notizie[posto] = r.notizia; torna(); cambiato(); }, function (e) { $("stato").textContent = ""; v.querySelectorAll("button").forEach(function (x) { x.disabled = false; }); dillo("Non l'ho messa", e); });
      };
      v.appendChild(b);
    });
    mostra("scelta"); window.scrollTo(0, 0);
  }
  function torna() { mostra("lavoro"); disegna(); window.scrollTo(0, scorri); }
  $("indietro").onclick = function () { $("stato").textContent = ""; torna(); };
  $("prova").onclick = function () {
    var b = $("prova"); b.disabled = true;
    salva().then(function () { $("stato").textContent = "Mando…"; return posta("/.netlify/functions/prova-mail", { cosa: "domenica" }).then(function () { $("stato").textContent = ""; return dillo("Prova mandata", "La trovi nella posta della redazione. Agli iscritti non è partito niente."); }, function (e) { $("stato").textContent = ""; return dillo("La prova non è partita", e); }); })
      .catch(function () { /* il salvataggio ha già detto cosa non va */ }).then(function () { b.disabled = false; });
  };
  window.addEventListener("beforeunload", function (e) { if (sporco || inCorso) { e.preventDefault(); e.returnValue = ""; } });
  document.addEventListener("visibilitychange", function () { if (document.hidden && sporco) salva().catch(function () { /* già detto */ }); });

  var h = new URLSearchParams(location.hash.slice(1));
  if (h.get("k")) { chiave = h.get("k"); id = h.get("d") || ""; try { sessionStorage.setItem("domenica-chiave", chiave); sessionStorage.setItem("domenica-id", id); } catch (e) { /* si va avanti senza */ } history.replaceState(null, "", location.pathname); }
  if (sessione || chiave) carica(); else fuori();
})();
