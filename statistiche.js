// Tiene fuori dalle statistiche (Umami e Metricool) i dispositivi della
// redazione. Senza, le visite di Andre', di Nicola e i controlli fatti da
// Claude gonfiano i numeri: il 7/12/2026, su 825 visitatori contati in venti
// giorni, 98 erano da Napoli contro i 21 di Roma e i 18 di Milano.
//
//   iattualita.it/?nonContarmi  -> da questo browser le visite non si contano piu'
//   iattualita.it/?contami      -> si torna a contarle
//   chi apre la redazione (?admin) o ci e' gia' dentro viene escluso da solo
//
// L'interruttore e' quello previsto da Umami: la voce "umami.disabled" nella
// memoria del browser (umami.is/docs/exclude-my-own-visits). metricool.js
// legge la stessa voce. Vale per un browser alla volta: l'indirizzo va aperto
// una volta in ogni browser e dentro ogni app, perche' Instagram, Facebook e
// TikTok aprono i link in un loro browser interno, con una memoria a parte.
//
// In index.html questo file deve stare PRIMA dello script di Umami: gli
// script "defer" partono nell'ordine in cui sono scritti, e la voce deve
// esserci gia' quando Umami conta la prima pagina.
(function () {
  var CHIAVE = "umami.disabled";
  var q = (window.location.search + window.location.hash).toLowerCase();
  var spegni = /[?&#]noncontarmi(?![a-z0-9])/.test(q);
  var accendi = /[?&#]contami(?![a-z0-9])/.test(q);
  // Stesso controllo di app.jsx per il lucchetto della redazione.
  var redazione = q.indexOf("admin") >= 0;
  // Anche chi e' gia' dentro la redazione (sessione aperta in questa scheda,
  // SESSION_KEY di app.jsx) e gira per le pagine senza ?admin nell'indirizzo.
  try { if (window.sessionStorage.getItem("iatt_redazione_sessione")) redazione = true; } catch (e) {}
  try {
    if (accendi) window.localStorage.removeItem(CHIAVE);
    else if (spegni || redazione) window.localStorage.setItem(CHIAVE, "1");
  } catch (e) {
    return; // memoria del browser bloccata (navigazione privata): niente da fare
  }
  if (!spegni && !accendi) return;

  // Conferma a schermo, per vedere che ha funzionato: sul telefono non c'e'
  // altro modo di controllarlo.
  var avviso = function () {
    var d = document.createElement("div");
    d.setAttribute("role", "status");
    d.textContent = accendi
      ? "Da questo dispositivo le visite tornano a essere contate."
      : "Fatto: da questo dispositivo le visite non vengono più contate.";
    var s = d.style;
    s.position = "fixed"; s.left = "50%"; s.bottom = "24px"; s.transform = "translateX(-50%)";
    s.zIndex = "99999"; s.maxWidth = "86vw"; s.padding = "14px 18px"; s.borderRadius = "12px";
    s.background = "#16243F"; s.color = "#ffffff"; s.boxShadow = "0 8px 30px rgba(0,0,0,.35)";
    s.font = "600 16px/1.35 Barlow, Arial, sans-serif"; s.textAlign = "center";
    document.body.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 9000);
  };
  if (document.body) avviso();
  else document.addEventListener("DOMContentLoaded", avviso);
})();
