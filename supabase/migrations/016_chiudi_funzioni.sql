-- 22/12/2026 (Nicola). GIA' ESEGUITA. Chiude le funzioni SECURITY DEFINER del meteo, chiamabili con la chiave pubblica,
-- e fissa il search_path delle sette funzioni segnalate da Supabase. Trigger e pg_cron girano come postgres: non cambia nulla.
revoke execute on function public.meteo_verifica_giorno(date) from public, anon, authenticated;
revoke execute on function public.meteo_archivia_osservazioni() from public, anon, authenticated;
revoke execute on function public.meteo_archivia_previsioni() from public, anon, authenticated;
grant execute on function public.meteo_verifica_giorno(date) to service_role;
alter function public.is_giornalista() set search_path = '';
alter function public.codice_tentativo(text) set search_path = '';
alter function public.anteprima_testo(text, text) set search_path = '';
alter function public.news_touch_updated_at() set search_path = '';
alter function public.sito_mail_scelta_al_primo_clic() set search_path = '';
alter function public.meteo_classe(integer) set search_path = '';
alter function public.rate_hit(text, integer, integer) set search_path = '';
