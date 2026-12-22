// La pagina /redazione.html: gli articoli dell'agente in attesa, da leggere, correggere e pubblicare dal telefono
// (Nicola, 22/12/2026). I dati li dà la funzione Supabase articoli-redazione; qui non ci sono chiavi.
(function () {
  "use strict";
  var API = "https://wzkshpgakvasqwrrgkgd.supabase.co/functions/v1/articoli-redazione";
  var CATEGORIE = ["Attualità", "Cronaca", "Geopolitica", "Economia", "Salute", "Ambiente", "Sport", "Tecnologia"];
  var $ = function (id) { return document.getElementById(id); };
  var leggi = function (d, k) { try { return d.getItem(k) || ""; } catch (e) { return ""; } };
  var scrivi = function (d, k, v) { try { v ? d.setItem(k, v) : d.removeItem(k); } catch (e) { /* si va avanti senza */ } };
  var sessione = leggi(localStorage, "redazione-sessione"), chiave = leggi(sessionStorage, "redazione-chiave");
  var ora = null, visto = null, sporco = false, inCorso = null, timer = 0;

  function chiama(azione, dati) {
    return fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ azione: azione, sessione: sessione, chiave: chiave }, dati || {})) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok) return d;
        var e = new Error(d.errore || "Qualcosa non ha funzionato, riprova."); e.stato = r.status; throw e;
      }); }, function () { throw new Error("Non c'è collegamento: controlla internet e riprova."); });
  }
  function mostra(quale) {
    ["porta", "elenco", "articolo"].forEach(function (s) { $(s).hidden = s !== quale; });
    $("fondo").hidden = quale !== "articolo";
    $("indietro").hidden = quale !== "articolo" || !sessione;
    $("stato").textContent = "";
    window.scrollTo(0, 0);
  }
  function el(tag, testo, classe) { var e = document.createElement(tag); if (testo) e.textContent = testo; if (classe) e.className = classe; return e; }
  function chiedi(titolo, testo, tasti) {
    var d = $("chiedi"), b = d.querySelector("div");
    d.querySelector("h2").textContent = titolo; d.querySelector("p").textContent = testo; b.textContent = "";
    return new Promise(function (fatto) {
      var scelta = null;
      tasti.forEach(function (t) { var x = el("button", t[0], t[2]); x.onclick = function () { scelta = t[1]; d.close(); }; b.appendChild(x); });
      d.onclose = function () { fatto(scelta); };
      d.showModal();
    });
  }
  var dillo = function (titolo, e) { return chiedi(titolo, e.message || e, [["Ho capito", true, "primo"]]); };
  var giorni = function (t) { return Math.floor((Date.now() - Date.parse(t)) / 86400000); };
  var quando = function (t) { return new Date(t).toLocaleString("it-IT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }); };

  // ---------- entrare ----------
  function porta(titolo, testo, tasti) {
    $("nome").textContent = "Articoli da leggere"; $("porta-t").textContent = titolo; $("porta-p").textContent = testo;
    var b = $("porta-b"); b.textContent = "";
    tasti.forEach(function (t) { var x = el("button", t[0], t[2] || "primo"); x.onclick = function () { t[1](x); }; b.appendChild(x); });
    mostra("porta");
  }
  function fuori() {
    sessione = ""; chiave = ""; scrivi(localStorage, "redazione-sessione", ""); scrivi(sessionStorage, "redazione-chiave", "");
    porta("Entra", "Ti mando un link nella posta della redazione. Lo apri da questo telefono e resti dentro per tre mesi.", [["Mandami il link", function (x) {
      x.disabled = true;
      chiama("invito").then(function () { porta("Guarda la posta", "Il link è partito verso la casella della redazione. Vale 30 minuti.", []); }, function (e) { x.disabled = false; dillo("Il link non è partito", e); });
    }]]);
  }
  function entra(invito) {
    var con = function (nome) { return function (x) {
      x.disabled = true;
      chiama("entra", { invito: invito, nome: nome }).then(function (d) { sessione = d.sessione; scrivi(localStorage, "redazione-sessione", sessione); elenco(); }, function (e) { dillo("Non sei entrato", e).then(fuori); });
    }; };
    porta("Chi sei?", "Serve a sapere chi ha corretto o pubblicato un articolo.", [["Nicola", con("Nicola")], ["Andrè", con("Andrè")]]);
  }

  // ---------- elenco ----------
  function elenco() {
    ora = null; $("nome").textContent = "Articoli da leggere"; $("stato").textContent = "Carico…";
    return chiama("lista").then(function (d) {
      if (d.solo) return apri(d.solo);
      var v = $("voci"); v.textContent = "";
      $("quanti").textContent = d.articoli.length ? (d.articoli.length === 1 ? "Un articolo aspetta il tuo sì." : d.articoli.length + " articoli aspettano il tuo sì.") : "Non c'è niente da leggere. Quando l'agente scrive un articolo, lo trovi qui.";
      d.articoli.forEach(function (a) {
        var b = el("button", "", "voce"), t = el("span");
        if (a.cover_url) { var i = el("img"); i.src = a.cover_url; i.alt = ""; i.loading = "lazy"; b.appendChild(i); }
        t.appendChild(el("b", a.titolo || "Senza titolo"));
        var g = giorni(a.creato_il);
        t.appendChild(el("small", a.categoria + " · " + (g > 1 ? "" : quando(a.creato_il)) + (g > 1 ? g + " giorni fa" : ""), g > 1 ? "vecchio" : ""));
        if (a.stato === "fermo" || a.delicato || a.modificato_da) { t.appendChild(el("br")); t.appendChild(el("small", [a.stato === "fermo" ? "Fermato dal fact-check" : "", a.delicato ? "Tema delicato" : "", a.modificato_da ? "Corretto da: " + a.modificato_da : ""].filter(Boolean).join(" · "))); }
        b.appendChild(t); b.onclick = function () { apri(a.id); }; v.appendChild(b);
      });
      mostra("elenco");
    }).catch(function (e) { if (e.stato === 401) return fuori(); porta("Non riesco a caricare", e.message, [["Riprova", elenco]]); });
  }

  // ---------- un articolo ----------
  function alto(t) { t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; }
  function apri(id) {
    $("stato").textContent = "Apro…";
    return chiama("leggi", { id: id }).then(function (d) {
      var a = d.articolo;
      if (a.link) return porta("È già online", a.titolo, [["Apri sul sito", function () { location.href = a.link; }]].concat(sessione ? [["Torna all'elenco", elenco, " "]] : []));
      if (a.stato !== "da_guardare" && a.stato !== "fermo") return porta("Qui non c'è più niente da decidere", "Questo articolo è stato scartato o tolto.", sessione ? [["Torna all'elenco", elenco]] : []);
      ora = a; visto = a.modificato_il; sporco = false;
      $("nome").textContent = a.stato === "fermo" ? "Fermato dal fact-check" : a.delicato ? "Tema delicato" : "Da leggere";
      $("titolo").value = a.titolo || ""; $("sommario").value = a.sommario || ""; $("categoria").value = a.categoria;
      $("testo").innerHTML = pulisci(a.corpo_html || "");
      $("cover").hidden = !a.cover_url; if (a.cover_url) $("cover").src = a.cover_url;
      var g = giorni(a.creato_il); $("eta").hidden = g < 2;
      $("eta").textContent = "Scritto " + g + " giorni fa: i fatti possono essere cambiati. Ricontrollali prima di pubblicarlo.";
      var c = $("controllo-t"); c.textContent = "";
      [["", a.verifica], ["Correzioni già fatte: ", a.correzioni], ["Dubbi di chi ha scritto: ", a.note]].forEach(function (x) { if (x[1]) c.appendChild(el("p", x[0] + x[1])); });
      $("controllo").hidden = !c.childNodes.length; $("controllo").open = a.stato === "fermo";
      mostra("articolo"); alto($("titolo")); alto($("sommario"));
      if (location.hash !== "#a=" + id) history.pushState({ a: id }, "", "#a=" + id);
    }).catch(function (e) { if (e.stato === 401) return fuori(); return dillo("Non riesco ad aprirlo", e).then(function () { if (sessione) elenco(); }); });
  }
  // il testo viene dal nostro database, ma si guarda lo stesso solo ciò che serve a un articolo
  function pulisci(html) {
    var doc = new DOMParser().parseFromString(html, "text/html"), si = "P BR H2 H3 H4 UL OL LI STRONG B EM I U A BLOCKQUOTE HR TABLE THEAD TBODY TR TH TD SUB SUP".split(" ");
    doc.querySelectorAll("script,style,iframe,object,embed,svg,math,form,template").forEach(function (n) { n.remove(); });
    Array.from(doc.body.querySelectorAll("*")).forEach(function (n) {
      if (n.tagName === "DIV") { var p = doc.createElement("p"); if (!n.querySelector("p,ul,ol,h2,h3,h4,blockquote,table,div")) { while (n.firstChild) p.appendChild(n.firstChild); n.replaceWith(p); return; } }
      if (si.indexOf(n.tagName) < 0) { n.replaceWith.apply(n, Array.from(n.childNodes)); return; }
      Array.from(n.attributes).forEach(function (t) { if (!(n.tagName === "A" && (t.name === "target" || t.name === "rel" || (t.name === "href" && /^(https?:|mailto:|\/|#)/i.test(t.value.trim()))))) n.removeAttribute(t.name); });
    });
    return doc.body.innerHTML;
  }
  function cambiato() { if (!ora) return; sporco = true; $("stato").textContent = "Modifiche in corso…"; clearTimeout(timer); timer = setTimeout(function () { salva().catch(function () { /* già detto */ }); }, 1500); }
  function salva() {
    clearTimeout(timer);
    if (inCorso) return inCorso.then(salva);
    if (!ora || !sporco) return Promise.resolve();
    sporco = false; $("stato").textContent = "Salvo…";
    inCorso = chiama("salva", { id: ora.id, visto: visto, titolo: $("titolo").value, sommario: $("sommario").value, categoria: $("categoria").value, corpo_html: pulisci($("testo").innerHTML) })
      .then(function (d) { visto = d.modificato_il; inCorso = null; $("stato").textContent = sporco ? "Modifiche in corso…" : "Salvato"; }, function (e) {
        inCorso = null; sporco = true; $("stato").textContent = "Non salvato";
        if (e.stato === 401) { dillo("Devi entrare di nuovo", "L'ultima modifica non è stata salvata.").then(fuori); throw e; }
        if (e.stato === 409) { sporco = false; dillo("C'è una versione più nuova", e).then(function () { return apri(ora.id); }); throw e; }
        dillo("Non l'ho salvato", e); throw e;
      });
    return inCorso;
  }
  function via() { return salva().then(function () { history.replaceState(null, "", location.pathname); return elenco(); }, function () { /* resta qui: la modifica non è salva */ }); }

  $("indietro").onclick = via;
  window.addEventListener("popstate", function () {
    var m = location.hash.match(/^#a=([0-9a-f-]{36})$/);
    if (m && (!ora || ora.id !== m[1])) apri(m[1]); else if (!m && ora && sessione) via();
  });
  window.addEventListener("beforeunload", function (e) { if (sporco || inCorso) { e.preventDefault(); e.returnValue = ""; } });
  document.addEventListener("visibilitychange", function () { if (document.hidden && sporco) salva().catch(function () { /* già detto */ }); });
  $("esci").onclick = function () { chiama("esci").catch(function () { /* si esce comunque da qui */ }).then(fuori); };

  CATEGORIE.forEach(function (c) { var o = el("option", c); o.value = c; $("categoria").appendChild(o); });
  $("categoria").onchange = cambiato;
  [$("titolo"), $("sommario")].forEach(function (t) {
    t.addEventListener("input", function () { alto(t); cambiato(); });
    t.addEventListener("keydown", function (e) { if (e.key === "Enter") e.preventDefault(); });
  });
  var T = $("testo");
  T.addEventListener("focus", function () { try { document.execCommand("defaultParagraphSeparator", false, "p"); document.execCommand("styleWithCSS", false, false); } catch (e) { /* browser senza */ } });
  T.addEventListener("input", cambiato);
  T.addEventListener("click", function (e) { if (e.target.closest("a")) e.preventDefault(); });
  T.addEventListener("paste", function (e) { e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData || window.clipboardData).getData("text/plain")); });
  document.querySelectorAll("#barra button").forEach(function (b) {
    b.addEventListener("pointerdown", function (e) { e.preventDefault(); });   // non perdere la selezione
    b.addEventListener("click", function () {
      var c = b.dataset.c;
      if (c === "titoletto") { var n = document.queryCommandValue("formatBlock").toLowerCase(); document.execCommand("formatBlock", false, n === "h3" ? "<p>" : "<h3>"); }
      else if (c === "link") {
        var s = getSelection(); if (!s.rangeCount || s.isCollapsed || !T.contains(s.anchorNode)) return dillo("Prima scegli le parole", "Seleziona le parole da trasformare in link, poi tocca di nuovo «Link».");
        var u = prompt("Indirizzo del link (vuoto per toglierlo)", "https://"); if (u === null) return;
        if (/^https?:\/\/\S+\.\S+/.test(u.trim())) document.execCommand("createLink", false, u.trim()); else if (!u.trim()) document.execCommand("unlink"); else return dillo("Link non valido", "Deve cominciare con https://");
      } else document.execCommand(c);
      cambiato();
    });
  });

  function blocca(si) { $("pubblica").disabled = $("scarta").disabled = si; }
  $("pubblica").onclick = function () {
    blocca(true);
    salva().then(function () { return chiedi("Pubblico questo articolo?", "«" + $("titolo").value + "» esce subito sul sito, in evidenza.", [["Non ancora", false], ["Pubblica", true, "verde"]]); })
      .then(function (si) {
        if (!si) return;
        $("stato").textContent = "Pubblico…";
        return chiama("pubblica", { id: ora.id, visto: visto }).then(function (d) {
          ora = null; history.replaceState(null, "", location.pathname);
          porta("È online", "Nella posta trovi anche il tasto per toglierlo, se cambi idea.", [["Apri sul sito", function () { location.href = d.link; }]].concat(sessione ? [["Torna all'elenco", elenco, " "]] : []));
        }, function (e) { $("stato").textContent = ""; return dillo("Non è uscito", e); });
      }).catch(function () { /* il salvataggio ha già detto cosa non va */ }).then(function () { blocca(false); });
  };
  $("scarta").onclick = function () {
    blocca(true);
    salva().then(function () { return chiedi("Lo scarto?", "«" + $("titolo").value + "» non uscirà sul sito.", [["Tienilo", false], ["Scarta", true, "rosso"]]); })
      .then(function (si) {
        if (!si) return;
        var id = ora.id;
        return chiama("scarta", { id: id, visto: visto }).then(function () {
          ora = null; history.replaceState(null, "", location.pathname);
          porta("Scartato", "L'articolo non uscirà.", (sessione ? [["Torna all'elenco", elenco]] : []).concat([["Ho sbagliato, rimettilo", function (x) { x.disabled = true; chiama("ripristina", { id: id }).then(function () { apri(id); }, function (e) { dillo("Non si può", e); }); }, " "]]));
        }, function (e) { return dillo("Non l'ho scartato", e); });
      }).catch(function () { /* già detto */ }).then(function () { blocca(false); });
  };

  // ---------- partenza ----------
  var h = new URLSearchParams(location.hash.slice(1)), invito = h.get("e"), art = h.get("a"), k = h.get("k");
  if (k) { chiave = k; scrivi(sessionStorage, "redazione-chiave", k); }
  if (invito || k) history.replaceState(null, "", location.pathname + (art ? "#a=" + art : ""));   // le chiavi non restano nell'indirizzo
  if (invito) entra(invito); else if (art && (sessione || chiave)) apri(art); else if (sessione || chiave) elenco(); else fuori();
})();
