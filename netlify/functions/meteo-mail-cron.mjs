// netlify/functions/meteo-mail-cron.mjs
// Il meteo del comune via mail: ogni mattina dalle 6:40, ora italiana, dopo l'aggiornamento delle previsioni delle 6:15.
// Passa ogni 10 minuti fino alle 9:30: chi non è stato servito (dato in ritardo, invio non riuscito) lo è al giro dopo.
// Gli orari di Netlify sono in UTC: fuori dalla finestra italiana giro() non fa niente.
import W from "./_meteo-mail-lib.js";

export default async () => {
  let out;
  try { out = await W.giro(new Date()); }
  catch (e) { out = { esito: "errore", motivo: String((e && e.message) || e) }; }
  console.log("meteo-mail-cron:", JSON.stringify(out));
  return new Response(JSON.stringify(out), { status: 200 });
};

export const config = { schedule: "*/10 4-8 * * *" };
