// guida-monossido.js — la pagina /guida-monossido: la guida gratuita si scarica lasciando
// la mail, e con la stessa accettazione ci si iscrive alla newsletter
// (come /guida-botti, 30/12/2026). E' il link del messaggio privato che riceve chi
// commenta GUIDA sotto il reel.
//
// Usa le funzioni che ci sono gia': accesso-codice manda il codice a 6 cifre,
// accesso-verifica lo controlla e iscrive l'indirizzo come confermato. Il
// codice si scrive qui, senza uscire dal browser interno di Instagram.
//
// Se la mail non parte per un guasto o per il tetto giornaliero di Brevo, la
// guida si apre lo stesso, senza iscrizione: parla di sicurezza, e chi l'ha
// chiesta non deve restare senza.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var CHIAVE = "iatt_guida_monossido";
  var email = "", fonte = "guida-monossido";
  try {
    var u = new URLSearchParams(location.search).get("utm_source");
    if (u) fonte += ":" + u.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 30);
  } catch (e) {}
  var traccia = function (n) { try { window.umami && window.umami.track && window.umami.track(n); } catch (e) {} };
  var errore = function (id, t) { var p = $(id); p.textContent = t || ""; p.hidden = !t; };
  var occupato = function (b, si, t) { b.disabled = si; if (si) { b.dataset.t = b.textContent; b.textContent = t; } else if (b.dataset.t) b.textContent = b.dataset.t; };
  var posta = function (nome, dati) {
    return fetch("/.netlify/functions/" + nome, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(dati)
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, stato: r.status, d: d || {} }; }); });
  };

  function apri(come) {
    $("passo1").hidden = $("passo2").hidden = $("dentro").hidden = true;
    if (come === "guasto") {
      $("titolo3").textContent = "La guida è qui";
      $("testo3").textContent = "In questo momento non riusciamo a mandarti la mail, ma la guida te la diamo lo stesso. Per iscriverti alla newsletter riprova più tardi.";
    } else if (come === "torna") {
      $("testo3").textContent = "Puoi scaricare il PDF o leggere la guida qui sotto.";
    } else if (come === "gia_iscritto") {
      $("testo3").textContent = "Eri già iscritto alla newsletter. Puoi scaricare il PDF o leggere la guida qui sotto.";
    }
    $("pronta").hidden = false; $("pagine").hidden = false;
    document.querySelectorAll("#pagine img").forEach(function (i) { i.src = i.getAttribute("data-src"); });
    if (come !== "torna") $("pronta").focus({ preventScroll: false });
    if (come !== "guasto") { try { localStorage.setItem(CHIAVE, "1"); } catch (e) {} }
  }

  function chiedi(bottone, idErr) {
    occupato(bottone, true, "Un attimo…"); errore(idErr, "");
    return posta("accesso-codice", { email: email, newsletter: true, website: $("sito").value, fonte: fonte }).then(function (r) {
      occupato(bottone, false);
      if (r.ok) return true;
      if (r.stato >= 500) { traccia("guida-monossido-mail-non-partita"); apri("guasto"); return false; }
      errore(idErr, r.d.message || "Qualcosa non va. Riprova tra poco."); return false;
    }, function () {
      occupato(bottone, false); errore(idErr, "Connessione assente. Riprova."); return false;
    });
  }

  $("passo1").addEventListener("submit", function (e) {
    e.preventDefault();
    email = $("mail").value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { errore("err1", "Controlla l’indirizzo email."); $("mail").focus(); return; }
    if (!$("accetto").checked) { errore("err1", "Per scaricare la guida serve la spunta sull’iscrizione."); $("accetto").focus(); return; }
    chiedi($("invia"), "err1").then(function (ok) {
      if (!ok) return;
      traccia("guida-monossido-mail");
      $("dove").textContent = email; $("passo1").hidden = true; $("passo2").hidden = false; $("codice").focus();
    });
  });

  $("passo2").addEventListener("submit", function (e) {
    e.preventDefault();
    var c = $("codice").value.replace(/\D/g, "");
    if (c.length !== 6) { errore("err2", "Il codice è di 6 cifre."); $("codice").focus(); return; }
    var b = $("verifica"); occupato(b, true, "Un attimo…"); errore("err2", "");
    posta("accesso-verifica", { email: email, codice: c }).then(function (r) {
      occupato(b, false);
      if (r.ok) { traccia("guida-monossido-iscritto"); apri(r.d.newsletter); return; }
      errore("err2", r.d.message || "Codice non valido."); $("codice").value = ""; $("codice").focus();
    }, function () { occupato(b, false); errore("err2", "Connessione assente. Riprova."); });
  });
  $("codice").addEventListener("input", function () {
    if (this.value.replace(/\D/g, "").length === 6 && !$("verifica").disabled) $("passo2").requestSubmit ? $("passo2").requestSubmit() : $("verifica").click();
  });
  $("ancora").addEventListener("click", function () {
    var b = this; chiedi(b, "err2").then(function (ok) { if (ok) { b.textContent = "Mandato"; setTimeout(function () { b.textContent = "Manda un altro codice"; }, 4000); $("codice").value = ""; $("codice").focus(); } });
  });
  $("cambia").addEventListener("click", function () { $("passo2").hidden = true; $("passo1").hidden = false; errore("err2", ""); $("codice").value = ""; $("mail").focus(); });
  $("pdf").addEventListener("click", function () { traccia("guida-monossido-pdf"); });

  // Chi l'ha gia' presa da questo browser, e chi e' gia' lettore registrato
  // (quindi gia' iscritto), la trova aperta.
  var gia = false;
  try { gia = localStorage.getItem(CHIAVE) === "1"; } catch (e) {}
  if (gia || /(?:^|; )iatt_lettore=1/.test(document.cookie)) apri("torna");
})();
