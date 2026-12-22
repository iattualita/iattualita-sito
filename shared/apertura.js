// shared/apertura.js
//
// Articoli aperti a tutti, senza registrazione, fino a questa data (Nicola,
// 22/12/2026: prova fino al 31 gennaio 2027 compreso). Alla scadenza il blocco
// torna da solo, senza ripubblicare il sito. Per chiudere prima, o per
// prolungare, basta cambiare la data QUI e in netlify/functions/_lettori-lib.js
// (CommonJS, non puo' importare questo file): test/apertura.test.mjs controlla
// che coincidano.
export const APERTO_FINO = "2027-02-01T00:00:00+01:00";

export function tuttiAperti(adesso = Date.now()) {
  return adesso < Date.parse(APERTO_FINO);
}
