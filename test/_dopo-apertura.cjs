// I test dell'accesso descrivono il sito con il blocco acceso: qui l'orologio
// va a dopo la fine dell'apertura a tutti (shared/apertura.js). Con il periodo
// finito non fa niente.
const vero = Date.now, FINE = Date.parse("2027-02-01T00:00:00+01:00");
const salto = Math.max(0, FINE + 864e5 - vero());
Date.now = () => vero() + salto;
