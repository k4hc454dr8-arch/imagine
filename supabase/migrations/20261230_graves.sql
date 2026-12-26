-- Erreurs graves (26/12/2026) : argent, connexion, données. À passer APRÈS 20261228_causes_profondes.sql

-- 1. L'IA ne peut jamais coûter plus que ce que l'abonnement laisse (calcul du 26/12/2026 : 5 € laissent au pire 1,9 € hors taxes)
alter table public.usage_ia add column if not exists user_id uuid; -- pour ce qui n'a pas encore de projet : idées, photos
alter table public.projects add column if not exists paye_depuis timestamptz; -- premier paiement : 35 €, donc un premier mois plus large
update public.projects set paye_depuis = coalesce(publie_le, now()) where abonnement is not null and paye_depuis is null;
create or replace function public.prix_ia(p_modele text, p_entree integer, p_sortie integer) returns numeric language sql immutable set search_path to 'public' as $f$
  -- dollars, prix publics d'Anthropic : Haiku 0,10 / 0,50 (x5 au-delà de 100 000), Sonnet 2 / 10 par million
  select (coalesce(p_entree,0) * case when p_modele like '%haiku%' then case when p_entree > 100000 then 0.5 else 0.1 end else 2 end + coalesce(p_sortie,0) * case when p_modele like '%haiku%' then case when p_entree > 100000 then 2.5 else 0.5 end else 10 end) / 1e6
$f$;
create or replace function public.ia_epuisee(p_user uuid, p_marge numeric default 0) returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare l jsonb; sites int; budget numeric; depense numeric; mois numeric; premier numeric;
begin
  if p_user is null or exists (select 1 from clients where user_id = p_user and admin) then return false; end if;
  select valeur into l from reglages where cle = 'limites'; mois := coalesce((l->>'ia_dollars_mois')::numeric, 1.5); premier := coalesce((l->>'ia_dollars_premier_mois')::numeric, 5);
  select count(*), coalesce(sum(case when paye_depuis > now() - interval '30 days' then premier else mois end), 0) into sites, budget from projects where owner = p_user and actif_jusqua > now();
  if sites = 0 then return cout_ia(p_user) >= coalesce((l->>'ia_dollars_essai')::numeric, 1.5) + p_marge; end if;
  -- Un site payé compte depuis son paiement, puis sur 30 jours sans le premier mois ; le reste (nouveaux essais, idées) sur 30 jours
  select coalesce(sum(prix_ia(u.modele, u.entree, u.sortie)), 0) into depense from usage_ia u left join projects p on p.id = u.project_id
    where (p.owner = p_user or (u.project_id is null and u.user_id = p_user)) and u.created_at > greatest(now() - interval '30 days',
      case when p.actif_jusqua > now() and p.paye_depuis is not null then case when p.paye_depuis > now() - interval '30 days' then p.paye_depuis else p.paye_depuis + interval '30 days' end else '-infinity'::timestamptz end);
  return depense >= budget;
end $f$;
-- Tous les essais gratuits du jour ensemble : au-delà, ils reprennent le lendemain. Les clients qui paient ne sont pas concernés.
create or replace function public.essais_epuises() returns boolean language sql stable security definer set search_path to 'public' as $f$
  select coalesce(sum(prix_ia(u.modele, u.entree, u.sortie)), 0) >= (select coalesce((valeur->>'ia_dollars_essais_par_jour')::numeric, 1) from reglages where cle = 'limites')
  from usage_ia u left join projects p on p.id = u.project_id
  where u.created_at > now() - interval '1 day' and coalesce(p.owner, u.user_id) is not null
    and not exists (select 1 from clients c where c.user_id = coalesce(p.owner, u.user_id) and c.admin) and not exists (select 1 from projects q where q.owner = coalesce(p.owner, u.user_id) and q.actif_jusqua > now())
$f$;
do $do$
declare d text := pg_get_functiondef('public.autorise(uuid,text,uuid,text)'::regprocedure); a text; b text;
begin
  a := $x$    if sites = 0 then
      select count(*) into n from journal where action in ('creer','creer_rate')$x$;
  b := $x$    if sites = 0 and essais_epuises() and (p_action not in ('modifier','discuter') or cout_ia(p_user) < coalesce((l->>'ia_dollars_essai')::numeric, 1.5)) then return jsonb_build_object('erreur', 'Beaucoup de monde aujourd''hui : les essais gratuits reprennent demain.' || case when p_project is not null then ' Vos textes et vos prix restent modifiables, et un projet mis en ligne continue tout de suite.' else '' end, 'payer', p_project is not null); end if;
    if sites > 0 and ia_epuisee(p_user) then return jsonb_build_object('erreur', 'Vous avez utilisé tous vos changements par l''IA de ces 30 jours. Vos textes, vos prix et vos photos restent modifiables sans limite. Pour un gros changement, écrivez-nous dans « Aide ».'); end if;
$x$ || a;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception 'repère 1'; end if; d := replace(d, a, b);
  execute d;
end $do$;
update public.reglages set valeur = valeur || '{"ia_dollars_mois": 1.5, "ia_dollars_premier_mois": 5, "ia_dollars_essais_par_jour": 1, "codes_nouveaux_par_jour": 40, "codes_par_jour": 90}'::jsonb where cle = 'limites';

-- 2. Codes de connexion : une seule connexion ne peut plus vider les e-mails du jour, ni bloquer le compte de quelqu'un
create or replace function public.place_code(p_email text, p_ip text) returns text language plpgsql security definer set search_path to 'public' as $f$
declare l jsonb; n int; h timestamptz := now() - interval '1 hour'; j timestamptz := now() - interval '1 day'; connu boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('codes', 0));
  if exists (select 1 from envois where cible = p_email and ip_hash = p_ip and created_at > now() - interval '45 seconds') then return 'attends'; end if;
  if (select count(*) from envois where cible = p_email and ip_hash = p_ip and created_at > h) >= 5 or (select count(*) from envois where cible = p_email and created_at > h) >= 15
    or (select count(*) from envois where ip_hash = p_ip and created_at > h) >= 15 or (select count(*) from envois where ip_hash = p_ip and cible like '%@%' and created_at > j) >= 25 then return 'trop'; end if;
  select valeur into l from reglages where cle = 'limites';
  connu := exists (select 1 from auth.users where lower(email) = p_email);
  -- Au-delà, on ne refuse personne : Supabase envoie lui-même le lien
  select count(*) into n from envois where cible = 'codes' and created_at > j; if n >= coalesce((l->>'codes_par_jour')::int, 90) then return 'repli'; end if;
  if not connu then select count(*) into n from envois where cible = 'codes_nouveaux' and created_at > j; if n >= coalesce((l->>'codes_nouveaux_par_jour')::int, 40) then return 'repli'; end if; end if;
  insert into envois(ip_hash, cible) values (p_ip, p_email), ('sonnette', 'codes'); if not connu then insert into envois(ip_hash, cible) values ('sonnette', 'codes_nouveaux'); end if;
  return 'ok';
end $f$;

-- 3. Nom en .fr : renouvelé tant que le client est abonné (conditions de vente, point 4), et plus après
alter table public.domaines add column if not exists renouvelle boolean;
create or replace function public.renouvellements() returns table(id uuid, voulu boolean) language sql stable security definer set search_path to 'public' as $f$
  select d.id, coalesce(p.actif_jusqua > now(), false) from domaines d join projects p on p.id = d.projet
  where d.etat = 'actif' and d.renouvelle is distinct from coalesce(p.actif_jusqua > now(), false) and (d.essais = 0 or d.maj < now() - interval '6 hours') limit 10
$f$;
do $do$
declare j record; c text;
begin
  select jobid, command into j from cron.job where jobname = 'domaines'; if not found then raise exception 'tâche domaines absente'; end if;
  c := rtrim(j.command, '; ') || ' or exists (select 1 from public.renouvellements())'; perform cron.alter_job(j.jobid, command := c);
end $do$;

-- 4. Copie de secours de chaque nuit, gardée 7 jours. Remettre n'ajoute que ce qui manque : jamais rien d'écrasé.
create or replace function public.remettre_lignes(p_table text, p_lignes jsonb) returns integer language plpgsql security definer set search_path to 'public' as $f$
declare c text; x jsonb; n int := 0; k int; s text := case when p_table like 'minimalin.%' then 'minimalin' else 'public' end; t text := replace(p_table, 'minimalin.', '');
begin
  if p_table not in ('clients','projects','versions_site','messages','echanges','creneaux','vie','employes','photos','dessins','domaines','visiteurs','elements','reactions','groupes','groupe_membres','adresses_anciennes','signalements','journal','usage_ia','consignes','melodie_comptes','melodie_mouvements','melodie_commandes','melodie_taches','melodie_essais','minimalin.familles') then raise exception 'table refusée'; end if;
  select string_agg(quote_ident(column_name), ',') into c from information_schema.columns where table_schema = s and table_name = t and is_generated = 'NEVER';
  for x in select * from jsonb_array_elements(p_lignes) loop
    begin
      execute format('insert into %I.%I (%s) overriding system value select %s from jsonb_populate_record(null::%I.%I, $1) on conflict do nothing', s, t, c, c, s, t) using x;
      get diagnostics k = row_count; n := n + k;
    exception when foreign_key_violation or exclusion_violation then null; -- son projet ou son compte n'existe plus, ou l'heure a été reprise
    end;
  end loop;
  return n;
end $f$;

-- Mini Malin range ses familles à part : lues ici, par paquets, pour la copie de nuit seulement
create or replace function public.familles_a_copier(p_apres uuid, p_nombre integer) returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
declare r jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into r from (select * from minimalin.familles where p_apres is null or id > p_apres order by id limit p_nombre) x; return r;
end $f$;

do $do$ declare f text; begin
  foreach f in array array['familles_a_copier(uuid,integer)','prix_ia(text,integer,integer)','ia_epuisee(uuid,numeric)','essais_epuises()','place_code(text,text)','renouvellements()','remettre_lignes(text,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop; end $do$;

-- Dossier privé et tâche de nuit (seulement sur le vrai serveur : la base d'essai n'a ni l'un ni l'autre)
do $do$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  execute $x$insert into storage.buckets(id, name, public) values ('sauvegardes', 'sauvegardes', false) on conflict (id) do update set public = false$x$;
  execute $x$select cron.schedule('sauvegarde', '41 2 * * *', $c$select net.http_post(url:='https://ojvtvkfuhqxzgktinoli.supabase.co/functions/v1/sauvegarde', body:=jsonb_build_object('action','copier','jeton',(select valeur->>'jeton' from public.reglages where cle='essai_domaine')), timeout_milliseconds:=140000)$c$)$x$;
end $do$;
