-- 019 (23/12/2026, Nicola): il meteo del comune via mail ogni mattina e la domenica in 5 notizie.
-- Due liste separate: chi vuole solo il meteo non riceve la domenica, e viceversa.
create table if not exists public.meteo_mail (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  token uuid not null unique default gen_random_uuid(),
  regione text not null,
  slug text not null,
  nome text not null,
  stato text not null default 'attivo' check (stato in ('attivo','fermo')),
  fonte text,
  creato_il timestamptz not null default now(),
  fermato_il timestamptz,
  ultimo_invio date,
  foreign key (regione, slug) references public.meteo_comuni (regione, slug)
);
create index if not exists meteo_mail_da_mandare on public.meteo_mail (creato_il) where stato = 'attivo';
create index if not exists meteo_mail_comune on public.meteo_mail (regione, slug);
alter table public.meteo_mail enable row level security;
revoke all on public.meteo_mail from anon, authenticated;

create table if not exists public.domenica (
  id uuid primary key default gen_random_uuid(),
  settimana date not null,
  prova boolean not null default false,
  notizie jsonb not null,          -- [{id, titolo, riga}] in ordine
  numero jsonb,                    -- {cifra, testo, fonte, id}
  chiave_hash text,                -- link della mail del sabato
  creata_il timestamptz not null default now(),
  modificata_il timestamptz,
  modificata_da text,
  inviata_il timestamptz,
  unique (settimana, prova)
);
alter table public.domenica enable row level security;
revoke all on public.domenica from anon, authenticated;

-- da dove arriva chi si iscrive (pagina e etichetta utm_source), e cosa ha chiesto insieme al codice
alter table public.subscribers add column if not exists fonte text;
alter table public.codici_accesso add column if not exists meteo jsonb, add column if not exists fonte text;
grant select, insert, update, delete on public.meteo_mail, public.domenica to service_role;
