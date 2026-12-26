-- Mélodie et Mini Malin partagent la vraie base. On les imite ici, juste assez pour les tests des copies de secours.
create schema minimalin;
create table minimalin.familles(id uuid primary key default gen_random_uuid(), code_hash text not null unique, data jsonb not null, rev bigint not null default 1, maj timestamptz not null default now(), octets int not null default 0);
create function public.minimalin_supprimer(p_code text) returns jsonb language plpgsql security definer set search_path to '' as $f$ begin delete from minimalin.familles where code_hash = p_code; return jsonb_build_object('ok', found); end $f$;
create function minimalin.menage() returns void language sql security definer set search_path to '' as $f$ delete from minimalin.familles where maj < now() - interval '1 year' $f$;
create table public.melodie_comptes(user_id uuid primary key references auth.users(id) on delete cascade, credits int default 0, stripe_attente text[] default '{}');
create table public.melodie_mouvements(id bigint generated always as identity primary key, user_id uuid not null references auth.users(id) on delete cascade, delta int);
create table public.melodie_commandes(id uuid primary key default gen_random_uuid(), recette jsonb);
create table public.melodie_taches(id text primary key, type text);
create table public.melodie_essais(cle text primary key);
grant all on all tables in schema public to service_role;
