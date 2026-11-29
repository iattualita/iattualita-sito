-- MeteoIAttualità — verifica quotidiana delle previsioni (dal 29/11/2026).
-- 1) meteo_osservazioni: archivio dei bollettini METAR (solo aeroporti veri, niente stime),
--    riempito da un trigger su meteo_ora (aggiornata a :27 e :57).
-- 2) meteo_prev_arch: le previsioni come sono state emesse (ogni aggiornamento di meteo_giorni),
--    solo per le citta' con un aeroporto; si tengono 15 giorni.
-- 3) meteo_verifica: ogni notte, per il giorno prima, previsto contro osservato per citta' e anticipo
--    (0 = previsione del mattino stesso, 1 = del giorno prima, 2 = di due giorni prima).

create table if not exists public.meteo_osservazioni (
  icao text not null,
  citta text not null,
  regione text,
  quando timestamptz not null,
  t real,
  cod int,
  vento int,
  raffica int,
  primary key (icao, quando)
);
create index if not exists meteo_oss_citta_quando on public.meteo_osservazioni (citta, quando);

create table if not exists public.meteo_prev_arch (
  id bigserial primary key,
  emessa timestamptz not null default now(),
  giorno date not null,
  citta text not null,
  regione text,
  dati jsonb not null
);
create index if not exists meteo_prev_arch_citta_giorno on public.meteo_prev_arch (citta, giorno, emessa);

create table if not exists public.meteo_verifica (
  giorno date not null,
  citta text not null,
  anticipo int not null,
  ore int not null,             -- ore con previsione e osservazione
  mae_t real,                   -- errore medio assoluto della temperatura, °C
  err_max real,                 -- massima prevista - osservata, °C
  err_min real,                 -- minima prevista - osservata, °C
  cielo_ok real,                -- % di ore con il cielo nella stessa classe (sereno/poco, nuvoloso/coperto, precipitazioni)
  pioggia_ok int,               -- ore di pioggia previste e avvenute
  pioggia_mancata int,          -- ore di pioggia avvenute ma non previste
  pioggia_falsa int,            -- ore di pioggia previste ma non avvenute
  calcolata_il timestamptz not null default now(),
  primary key (giorno, citta, anticipo)
);

alter table public.meteo_osservazioni enable row level security;
alter table public.meteo_prev_arch enable row level security;
alter table public.meteo_verifica enable row level security;
create policy "verifica pubblica" on public.meteo_verifica for select using (true);

-- archivio dei METAR a ogni aggiornamento di meteo_ora
create or replace function public.meteo_archivia_osservazioni() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into meteo_osservazioni (icao, citta, regione, quando, t, cod, vento, raffica)
  select s->>'icao', s->>'citta', s->>'regione', (s->>'quando')::timestamptz,
         nullif(s->>'t','')::real, nullif(s->>'cod','')::int, nullif(s->>'vento','')::int, nullif(s->>'raffica','')::int
  from jsonb_array_elements(coalesce(new.stazioni, '[]'::jsonb)) s
  where coalesce((s->>'stima')::boolean, false) = false and s->>'quando' is not null and s->>'citta' is not null
  on conflict do nothing;
  return new;
end $$;
create trigger meteo_ora_archivio after insert or update on public.meteo_ora
  for each row execute function public.meteo_archivia_osservazioni();

-- archivio delle previsioni emesse (solo se i punti cambiano, e solo citta' con aeroporto)
create or replace function public.meteo_archivia_previsioni() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.punti is not distinct from old.punti then return new; end if;
  insert into meteo_prev_arch (giorno, citta, regione, dati)
  select new.giorno, p->>'nome', p->>'regione',
         jsonb_build_object('cod', p->'cod', 'min', p->'min', 'max', p->'max', 'mm', p->'mm',
                            'orario', p->'orario', 'orari', p->'orari', 'ecm', p->'ecm')
  from jsonb_array_elements(coalesce(new.punti, '[]'::jsonb)) p
  where coalesce((p->>'mont')::boolean, false) = false
    and p ? 'orario'
    and p->>'nome' in (select distinct citta from meteo_osservazioni);
  delete from meteo_prev_arch where emessa < now() - interval '15 days';
  return new;
end $$;
create trigger meteo_giorni_archivio after insert or update on public.meteo_giorni
  for each row execute function public.meteo_archivia_previsioni();

-- classe del cielo: 0 sereno/poco nuvoloso, 1 nuvoloso/coperto/nebbia, 2 precipitazioni
create or replace function public.meteo_classe(cod int) returns int language sql immutable as $$
  select case when cod is null then null when cod >= 51 then 2 when cod <= 1 then 0 else 1 end
$$;

-- verifica di un giorno (ora di Roma)
create or replace function public.meteo_verifica_giorno(g date) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  delete from meteo_verifica where giorno = g;
  with oss as (   -- un'osservazione per ora (l'ultima dell'ora), per citta'
    select distinct on (citta, h) citta, h, t, cod
    from (select citta, t, cod, quando, extract(hour from quando at time zone 'Europe/Rome')::int h
          from meteo_osservazioni where (quando at time zone 'Europe/Rome')::date = g) x
    order by citta, h, quando desc
  ),
  run as (        -- la previsione da verificare per ogni anticipo
    select distinct on (citta, anticipo) citta, anticipo, orario from (
      select citta, 0 anticipo, emessa, dati->'orario' orario from meteo_prev_arch
        where giorno = g and extract(hour from emessa at time zone 'Europe/Rome') between 4 and 10
      union all
      select a.citta, 1, a.emessa, o->'orario' from meteo_prev_arch a, jsonb_array_elements(a.dati->'orari') o
        where a.giorno = g - 1 and o->>'d' = g::text
      union all
      select a.citta, 2, a.emessa, o->'orario' from meteo_prev_arch a, jsonb_array_elements(a.dati->'orari') o
        where a.giorno = g - 2 and o->>'d' = g::text
    ) r where jsonb_typeof(orario) = 'array'
    order by citta, anticipo, emessa desc
  ),
  prev as (
    select r.citta, r.anticipo, (e->>'h')::int h, nullif(e->>'t','')::real t, nullif(e->>'cod','')::int cod, coalesce(nullif(e->>'mm','')::real, 0) mm
    from run r, jsonb_array_elements(r.orario) e
  ),
  coppie as (
    select p.citta, p.anticipo, p.h, p.t pt, o.t ot, p.cod pc, o.cod oc, p.mm
    from prev p join oss o on o.citta = p.citta and o.h = p.h
  ),
  agg as (
    select citta, anticipo, count(*) ore,
      avg(abs(pt - ot)) filter (where pt is not null and ot is not null) mae_t,
      max(pt) - max(ot) err_max, min(pt) - min(ot) err_min,
      100.0 * avg(case when meteo_classe(pc) = meteo_classe(oc) then 1 else 0 end) filter (where pc is not null and oc is not null) cielo_ok,
      count(*) filter (where mm >= 0.2 and oc >= 51) p_ok,
      count(*) filter (where mm < 0.2 and oc >= 51) p_manc,
      count(*) filter (where mm >= 0.2 and coalesce(oc, 0) < 51) p_falsa
    from coppie group by citta, anticipo
  )
  insert into meteo_verifica (giorno, citta, anticipo, ore, mae_t, err_max, err_min, cielo_ok, pioggia_ok, pioggia_mancata, pioggia_falsa)
  select g, citta, anticipo, ore, round(mae_t::numeric, 2), round(err_max::numeric, 1), round(err_min::numeric, 1), round(cielo_ok::numeric, 1), p_ok, p_manc, p_falsa
  from agg where ore >= 12;
  get diagnostics n = row_count;
  delete from meteo_osservazioni where quando < now() - interval '400 days';
  return n;
end $$;

-- ogni notte, per il giorno prima (23:40 UTC = 00:40 in inverno, 01:40 in estate a Roma)
select cron.schedule('meteo-verifica', '40 23 * * *', $$select public.meteo_verifica_giorno(((now() at time zone 'Europe/Rome')::date) - 1)$$);

-- riepilogo degli ultimi 30 giorni, per citta' e anticipo
create or replace view public.meteo_affidabilita with (security_invoker = true) as
select citta, anticipo, count(*) giorni, round(avg(mae_t)::numeric, 1) errore_temp,
       round(avg(abs(err_max))::numeric, 1) errore_massima, round(avg(cielo_ok)::numeric, 0) cielo_ok,
       sum(pioggia_ok) pioggia_ok, sum(pioggia_mancata) pioggia_mancata, sum(pioggia_falsa) pioggia_falsa
from public.meteo_verifica where giorno >= current_date - 30
group by citta, anticipo;
