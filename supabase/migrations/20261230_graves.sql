-- Erreurs graves (26/12/2026) : argent, connexion, données. À passer APRÈS 20261228_causes_profondes.sql

-- 1. L'IA d'un client payant a un budget par mois : un abonnement à 5 € ne peut plus coûter des centaines d'euros
create or replace function public.ia_du_mois(p_user uuid) returns numeric language sql stable security definer set search_path to 'public' as $f$
  select coalesce(sum((u.entree * case when u.modele like '%haiku%' then 0.1 else 2 end + u.sortie * case when u.modele like '%haiku%' then 0.5 else 10 end) / 1e6), 0)
  from usage_ia u join projects p on p.id = u.project_id where p.owner = p_user and u.created_at > now() - interval '30 days'
$f$;
create or replace function public.ia_epuisee(p_user uuid, p_marge numeric default 0) returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
declare l jsonb; sites int;
begin
  if p_user is null or exists (select 1 from clients where user_id = p_user and admin) then return false; end if;
  select valeur into l from reglages where cle = 'limites'; select count(*) into sites from projects where owner = p_user and actif_jusqua > now();
  if sites > 0 then return ia_du_mois(p_user) >= sites * coalesce((l->>'ia_dollars_mois')::numeric, 5); end if;
  return cout_ia(p_user) >= coalesce((l->>'ia_dollars_essai')::numeric, 1.5) + p_marge;
end $f$;
do $do$
declare d text := pg_get_functiondef('public.autorise(uuid,text,uuid,text)'::regprocedure); a text; b text;
begin
  a := $x$      select count(*) into n from journal where user_id = p_user and action = p_action and created_at > now() - interval '1 day';
      if n >= (l->>(case p_action when 'modifier'$x$;
  b := $x$      if sites > 0 and ia_epuisee(p_user) then return jsonb_build_object('erreur', 'Vous avez beaucoup utilisé l''IA ces 30 derniers jours. Vos textes, vos prix et vos photos restent modifiables sans limite. Pour un gros changement, écrivez-nous dans « Aide ».'); end if;
$x$ || a;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception 'repère 1'; end if; d := replace(d, a, b);
  a := $x$        if n >= 40 then return jsonb_build_object('erreur', 'Limite du jour atteinte. Réessayez demain.'); end if;
      end if;
    elsif p_action in ('baguette'$x$;
  b := $x$        if n >= 40 or (select count(*) from journal where user_id = p_user and action = 'idee' and created_at > mois) >= 60 * sites then return jsonb_build_object('erreur', 'Limite atteinte pour les nouvelles propositions. Réessayez plus tard.'); end if;
      end if;
    elsif p_action in ('baguette'$x$;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception 'repère 2'; end if; d := replace(d, a, b);
  execute d;
end $do$;
update public.reglages set valeur = valeur || '{"ia_dollars_mois": 5, "codes_nouveaux_par_jour": 40, "codes_par_jour": 90}'::jsonb, maj = now() where cle = 'limites';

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
declare c text; x jsonb; n int := 0; k int;
begin
  if p_table not in ('clients','projects','versions_site','messages','echanges','creneaux','vie','employes','photos','dessins','domaines','visiteurs','elements','reactions','groupes','groupe_membres','adresses_anciennes','signalements','journal','usage_ia','consignes') then raise exception 'table refusée'; end if;
  select string_agg(quote_ident(column_name), ',') into c from information_schema.columns where table_schema = 'public' and table_name = p_table and is_generated = 'NEVER';
  for x in select * from jsonb_array_elements(p_lignes) loop
    begin
      execute format('insert into public.%I (%s) overriding system value select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing', p_table, c, c, p_table) using x;
      get diagnostics k = row_count; n := n + k;
    exception when foreign_key_violation or exclusion_violation then null; -- son projet ou son compte n'existe plus, ou l'heure a été reprise
    end;
  end loop;
  return n;
end $f$;

do $do$ declare f text; begin
  foreach f in array array['ia_du_mois(uuid)','ia_epuisee(uuid,numeric)','place_code(text,text)','renouvellements()','remettre_lignes(text,jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop; end $do$;

-- Dossier privé et tâche de nuit (seulement sur le vrai serveur : la base d'essai n'a ni l'un ni l'autre)
do $do$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  execute $x$insert into storage.buckets(id, name, public) values ('sauvegardes', 'sauvegardes', false) on conflict (id) do update set public = false$x$;
  execute $x$select cron.schedule('sauvegarde', '41 2 * * *', $c$select net.http_post(url:='https://ojvtvkfuhqxzgktinoli.supabase.co/functions/v1/sauvegarde', body:=jsonb_build_object('action','copier','jeton',(select valeur->>'jeton' from public.reglages where cle='essai_domaine')), timeout_milliseconds:=140000)$c$)$x$;
end $do$;
