-- Mélodie et Mini Malin partagent la vraie base. On les imite ici, juste assez pour les tests des copies de secours.
create schema minimalin;
create table minimalin.familles(id uuid primary key default gen_random_uuid(), code_hash text not null unique, data jsonb not null, rev bigint not null default 1, maj timestamptz not null default now(), octets int not null default 0);
create function public.minimalin_supprimer(p_code text) returns jsonb language plpgsql security definer set search_path to '' as $f$ begin delete from minimalin.familles where code_hash = p_code; return jsonb_build_object('ok', found); end $f$;
create function minimalin.menage() returns void language sql security definer set search_path to '' as $f$ delete from minimalin.familles where maj < now() - interval '1 year' $f$;
create table public.melodie_comptes(user_id uuid primary key references auth.users(id) on delete cascade, credits int default 0, stripe_attente text[] default '{}');
create table public.melodie_mouvements(id bigint generated always as identity primary key, user_id uuid not null references auth.users(id) on delete cascade, delta int);
create table public.melodie_commandes(id uuid primary key default gen_random_uuid(), recette jsonb, demandeur uuid);
create table public.melodie_taches(id text primary key, type text, user_id uuid);
create table public.clips(id uuid primary key default gen_random_uuid(), owner uuid references auth.users(id) on delete cascade);
create table public.melodie_essais(cle text primary key);
grant all on all tables in schema public to service_role;
-- Les comptes comme chez Supabase, avec les colonnes secrètes que les copies ne doivent jamais contenir, et les deux portes par où passent les applis
alter table auth.users add aud text default 'authenticated', add role text default 'authenticated', add encrypted_password text default 'MOTDEPASSE-SECRET', add confirmation_token text default 'JETON-SECRET', add recovery_token text default 'JETON-SECRET', add email_change text default '', add raw_app_meta_data jsonb default '{"provider":"email"}', add created_at timestamptz default now(), add phone text, add confirmed_at timestamptz generated always as (created_at) stored;
create unique index users_email on auth.users(email);
create table auth.identities(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, provider text not null default 'email', provider_id text not null, identity_data jsonb not null default '{}', email text generated always as (lower(identity_data->>'email')) stored);
create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator; create role supabase_auth_admin login; grant usage on schema auth to supabase_auth_admin; grant all on all tables in schema auth to supabase_auth_admin;
create schema storage; create table storage.objects(bucket_id text, name text);
