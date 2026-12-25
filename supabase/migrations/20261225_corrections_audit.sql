-- Corrections du 25/12/2026 : versions gardées, corbeille des rendez-vous, limites de l'IA
alter table public.usage_ia add column if not exists pour text;

create table if not exists public.versions_site (
  id bigint generated always as identity primary key,
  projet uuid not null references public.projects(id) on delete cascade,
  html text not null,
  created_at timestamptz not null default now()
);
create index if not exists versions_site_projet on public.versions_site(projet, id desc);
alter table public.versions_site enable row level security;
revoke all on public.versions_site from anon, authenticated;

create or replace function public.garde_version() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare r record;
begin
  -- photo://12.jpg écrit par l'IA devient l'adresse réelle de la photo du propriétaire
  if new.html like '%photo://%' and new.owner is not null then
    for r in select id, chemin from photos where user_id = new.owner loop
      new.html := replace(new.html, 'photo://' || r.id || '.jpg', 'https://ojvtvkfuhqxzgktinoli.supabase.co/storage/v1/object/public/photos/' || r.chemin);
    end loop;
  end if;
  -- La pose automatique des images ne compte pas comme un changement
  if new.html is distinct from old.html and old.html is not null and not (regexp_count(old.html, '(banque|creation)://') > regexp_count(coalesce(new.html,''), '(banque|creation)://')) then
    if new.html_avant is not distinct from old.html_avant then new.html_avant := old.html; end if;
    insert into versions_site(projet, html) values (old.id, old.html);
    delete from versions_site where projet = old.id and id not in (select id from versions_site where projet = old.id order by id desc limit 15);
  end if;
  return new;
end $f$;

-- Corbeille : l'heure se libère. Elle n'est reprise que si le commerçant le demande (reprendre_creneau).
create or replace function public.creneau_corbeille() returns trigger language plpgsql security definer set search_path to 'public','extensions' as $f$
begin
  if new.supprime_le is not null and old.supprime_le is null then update creneaux set libre = true where message_id = new.id; end if;
  return new;
end $f$;
create or replace function public.reprendre_creneau(p_message bigint) returns boolean language plpgsql security definer set search_path to 'public','extensions' as $f$
begin
  update creneaux set libre = false where message_id = p_message and libre;
  return true;
exception when exclusion_violation then return false;
end $f$;
revoke all on function public.reprendre_creneau(bigint) from public, anon, authenticated;
grant execute on function public.reprendre_creneau(bigint) to service_role;

-- Ce que l'IA a coûté (en dollars) pour les projets d'une personne, sans compter l'employé
create or replace function public.cout_ia(p_user uuid) returns numeric language sql stable security definer set search_path to 'public' as $f$
  select coalesce(sum((u.entree * case when u.modele like '%haiku%' then 0.1 else 2 end + u.sortie * case when u.modele like '%haiku%' then 0.5 else 10 end) / 1e6), 0)
  from usage_ia u join projects p on p.id = u.project_id where p.owner = p_user and coalesce(u.pour, '') not like 'employe%'
$f$;
revoke all on function public.cout_ia(uuid) from public, anon, authenticated;
grant execute on function public.cout_ia(uuid) to service_role;

do $do$
declare d text := pg_get_functiondef('public.autorise(uuid,text,uuid,text)'::regprocedure); a text; b text;
begin
  -- 1. une création ratée ou refusée ne coûte rien à la personne, mais on ne peut pas recommencer sans fin
  a := $x$  if not est_admin then
    select count(*) into sites$x$;
  b := $x$  if not est_admin then
    select count(*) into n from journal where user_id = p_user and action = p_action || '_rate' and created_at > now() - interval '1 day';
    if n >= (case when p_action = 'creer' then 3 else 10 end) then return jsonb_build_object('erreur', 'Plusieurs essais n''ont pas abouti aujourd''hui. Réessayez demain, avec une demande plus simple.'); end if;
    select count(*) into sites$x$;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception 'repère 1'; end if; d := replace(d, a, b);
  a := $x$where action = 'creer' and created_at > now() - interval '1 day'$x$; b := $x$where action in ('creer','creer_rate') and created_at > now() - interval '1 day'$x$;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception 'repère 2'; end if; d := replace(d, a, b);
  -- 2. l'essai gratuit a un budget d'IA
  a := $x$return jsonb_build_object('erreur', 'Projet introuvable.'); end if;$x$;
  b := a || $x$
      if sites = 0 and cout_ia(p_user) >= coalesce((l->>'ia_dollars_essai')::numeric, 1.5) then return jsonb_build_object('erreur', 'Les changements offerts de l''essai sont terminés. Mettez votre projet en ligne pour continuer à le modifier avec l''IA. Vos textes et vos prix restent modifiables gratuitement.', 'payer', true); end if;$x$;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception 'repère 3'; end if; d := replace(d, a, b);
  execute d;
end $do$;
update public.reglages set valeur = valeur || '{"ia_dollars_essai": 1.5, "comptes_par_ip": 10, "notifs_par_jour": 70}'::jsonb, maj = now() where cle = 'limites';
