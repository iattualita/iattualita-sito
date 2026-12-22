-- 23/12/2026 (Nicola). GIA' ESEGUITA. Il voto mensile del meteo in fondo a /meteo: previsione del giorno prima contro misure.
-- security definer: meteo_verifica resta chiusa alla chiave pubblica, escono solo i totali.
-- Solo mesi finiti con almeno 20 giorni di dati. «adesso» serve per le prove: select * from meteo_voto('2027-01-01 08:00+01').
create or replace function public.meteo_voto(adesso timestamptz default now())
returns table (mese date, giorni bigint, citta bigint, previsioni bigint, giuste bigint, bagnate bigint, bagnate_prese bigint, false_piogge bigint, errore_massima numeric)
language sql stable security definer set search_path = '' as $$
  with v as (
    select giorno, v.citta, date_trunc('month', giorno)::date mese, err_max,
           (pioggia_ok + pioggia_mancata) > 0 vera, (pioggia_ok + pioggia_falsa) > 0 prevista
    from public.meteo_verifica v
    where anticipo = 1 and giorno < date_trunc('month', adesso at time zone 'Europe/Rome')::date
  )
  select mese, count(distinct giorno), count(distinct citta), count(*), count(*) filter (where vera = prevista),
         count(*) filter (where vera), count(*) filter (where vera and prevista), count(*) filter (where prevista and not vera),
         round(avg(abs(err_max))::numeric, 1)
  from v group by mese having count(distinct giorno) >= 20 order by mese desc limit 12
$$;
grant execute on function public.meteo_voto(timestamptz) to anon, authenticated, service_role;
