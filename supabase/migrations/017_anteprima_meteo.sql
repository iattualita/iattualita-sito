-- 22/12/2026 (Nicola): anteprima del meteo agli iscritti, la domenica alle 21:30, senza premere il pulsante.
-- Un invio speciale con programmato_il parte da solo (netlify/functions/anteprima-meteo-cron.mjs). Senza, resta manuale come prima.
alter table public.newsletter_specials add column if not exists programmato_il timestamptz;
notify pgrst, 'reload schema';
