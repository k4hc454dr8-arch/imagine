-- Limites comptées une par une : des demandes envoyées au même instant ne passent plus ensemble sous la limite.
-- À appliquer AVANT les programmes du serveur : les anciens programmes marchent toujours avec.

-- Prend une place dans le journal si toutes les règles le permettent. Rend le numéro de la ligne, ou rien si c'est plein.
-- p_regles : [{"par":"ip"|"ip_seule"|"ip_projet"|"projet"|"user","max":10,"secondes":900}] ; secondes absent = depuis toujours
create or replace function public.place_journal(p_ip text, p_action text, p_regles jsonb, p_user uuid default null, p_projet uuid default null) returns bigint language plpgsql security definer set search_path to 'public' as $f$
declare r jsonb; c text; n int; j bigint; depuis timestamptz;
begin
  -- Toujours dans le même ordre : deux demandes ne s'attendent jamais l'une l'autre
  for c in select distinct p_action || ':' || (x->>'par') || ':' || (case x->>'par' when 'user' then p_user::text when 'projet' then p_projet::text when 'ip_projet' then p_ip || p_projet::text else p_ip end) k from jsonb_array_elements(p_regles) x order by k loop
    perform pg_advisory_xact_lock(hashtextextended(c, 1)); end loop;
  for r in select * from jsonb_array_elements(p_regles) loop
    depuis := case when r ? 'secondes' then now() - make_interval(secs => (r->>'secondes')::int) else '-infinity' end;
    case r->>'par'
      when 'ip' then select count(*) into n from journal where ip_hash = p_ip and action = p_action and created_at > depuis;
      when 'ip_seule' then select count(*) into n from journal where ip_hash = p_ip and action = p_action and user_id is null and created_at > depuis;
      when 'ip_projet' then select count(*) into n from journal where ip_hash = p_ip and project_id = p_projet and action = p_action and created_at > depuis;
      when 'projet' then select count(*) into n from journal where project_id = p_projet and action = p_action and created_at > depuis;
      when 'user' then select count(*) into n from journal where user_id = p_user and action = p_action and created_at > depuis;
    end case;
    if n >= (r->>'max')::int then return null; end if;
  end loop;
  insert into journal(ip_hash, action, user_id, project_id) values (p_ip, p_action, p_user, p_projet) returning id into j;
  return j;
end $f$;

-- Pareil pour les compteurs d'envois. p_cibles : [{"cible":"dessins","max":110}], par jour sauf si "secondes" est donné.
-- p_par_ip : nombre d'envois permis à cette connexion, toutes cibles confondues, dans l'heure. Rend les numéros, ou rien si c'est plein.
create or replace function public.place_envois(p_ip text, p_cibles jsonb, p_nombre int default 1, p_par_ip int default null) returns bigint[] language plpgsql security definer set search_path to 'public' as $f$
declare r jsonb; c text; n int; ids bigint[];
begin
  for c in select distinct x->>'cible' k from jsonb_array_elements(p_cibles) x order by k loop perform pg_advisory_xact_lock(hashtextextended(c, 2)); end loop;
  if p_par_ip is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_ip, 3));
    select count(*) into n from envois where ip_hash = p_ip and created_at > now() - interval '1 hour'; if n >= p_par_ip then return null; end if; end if;
  for r in select * from jsonb_array_elements(p_cibles) loop
    select count(*) into n from envois where cible = r->>'cible' and created_at > now() - make_interval(secs => coalesce((r->>'secondes')::int, 86400));
    if n + p_nombre > (r->>'max')::int then return null; end if;
  end loop;
  with x as (insert into envois(ip_hash, cible) select p_ip, y->>'cible' from generate_series(1, p_nombre), jsonb_array_elements(p_cibles) y returning id) select array_agg(id) into ids from x;
  return ids;
end $f$;

-- Une publication dans une appli : 20 par minute et 300 par jour par personne, 10 000 en tout. Rend son numéro, -1 (trop vite) ou -2 (appli pleine).
create or replace function public.place_element(p_projet uuid, p_auteur uuid, p_collection text, p_contenu json, p_prive boolean) returns bigint language plpgsql security definer set search_path to 'public' as $f$
declare e bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('elements' || p_projet::text, 0));
  if (select count(*) from elements where auteur = p_auteur and created_at > now() - interval '1 day') >= 300 or (select count(*) from elements where auteur = p_auteur and created_at > now() - interval '1 minute') >= 20 then return -1; end if;
  if (select count(*) from elements where project_id = p_projet) >= 10000 then return -2; end if;
  insert into elements(project_id, collection, auteur, contenu, prive) values (p_projet, p_collection, p_auteur, p_contenu, p_prive) returning id into e;
  return e;
end $f$;

-- Un message dans une discussion, dans la limite du jour. Rend son numéro, ou rien.
create or replace function public.place_echange(p_message bigint, p_de text, p_texte text, p_max int) returns bigint language plpgsql security definer set search_path to 'public' as $f$
declare e bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('echanges' || p_message, 0));
  if (select count(*) from echanges where message_id = p_message and de = p_de and created_at > now() - interval '1 day') >= p_max then return null; end if;
  insert into echanges(message_id, de, texte) values (p_message, p_de, p_texte) returning id into e;
  return e;
end $f$;

-- Un téléphone de plus dans un partage, jamais au-delà du maximum.
create or replace function public.place_membre(p_groupe uuid, p_jeton text, p_max int) returns boolean language plpgsql security definer set search_path to 'public' as $f$
begin
  perform pg_advisory_xact_lock(hashtextextended('groupe' || p_groupe::text, 0));
  if (select count(*) from groupe_membres where groupe_id = p_groupe) >= p_max then return false; end if;
  insert into groupe_membres(jeton_hash, groupe_id, createur) values (p_jeton, p_groupe, false);
  return true;
end $f$;

-- Une même connexion ne remplit pas l'agenda en envoyant tout au même instant : 6 rendez-vous par jour au plus, comptés sous le même verrou.
do $$ declare d text := pg_get_functiondef('public.reserver(uuid,text,jsonb,text,jsonb,text,timestamp without time zone,integer)'::regprocedure); n text;
begin
  if d like '%IM002%' then return; end if;
  n := replace(d, 'if croise(', $x$if p_ip is not null and (select count(*) from messages x join creneaux y on y.message_id = x.id where x.project_id = p_projet and x.ip_hash = p_ip and x.annule_le is null and x.created_at > now() - interval '1 day') >= 6 then raise exception 'trop de rendez-vous' using errcode = 'IM002'; end if;
  if croise($x$);
  if n = d then raise exception 'reserver : passage introuvable'; end if; execute n;
end $$;

-- Créations offertes : le total du jour et le nombre de comptes par connexion se comptent aussi entre personnes différentes.
do $$ declare d text := pg_get_functiondef('public.autorise(uuid,text,uuid,text)'::regprocedure); n text;
begin
  if d like '%''creations''%' then return; end if;
  n := replace(d, $x$  insert into clients(user_id) values (p_user) on conflict do nothing;$x$, $x$  if p_action in ('creer','idee') then perform pg_advisory_xact_lock(hashtextextended('creations', 0)); end if;
  insert into clients(user_id) values (p_user) on conflict do nothing;$x$);
  if n = d then raise exception 'autorise : passage introuvable'; end if; execute n;
end $$;

-- Seul le serveur appelle ces fonctions, jamais un téléphone
revoke all on function public.place_journal(text,text,jsonb,uuid,uuid), public.place_envois(text,jsonb,int,int), public.place_element(uuid,uuid,text,json,boolean), public.place_echange(bigint,text,text,int), public.place_membre(uuid,text,int) from public, anon, authenticated;
grant execute on function public.place_journal(text,text,jsonb,uuid,uuid), public.place_envois(text,jsonb,int,int), public.place_element(uuid,uuid,text,json,boolean), public.place_echange(bigint,text,text,int), public.place_membre(uuid,text,int) to service_role;

-- L'ancien code famille de Mini's Malins : le jeu passe par Cloudflare depuis longtemps. La porte est fermée, rien n'est effacé.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('minimalin_creer','minimalin_ecrire','minimalin_lire','minimalin_supprimer') loop execute format('revoke all on function %s from public, anon, authenticated', f); end loop; end $$;

