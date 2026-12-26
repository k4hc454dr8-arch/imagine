-- Copies de secours (26/12/2026) : comptes de connexion compris, ménage selon la date, et ce qui a été effacé exprès ne revient jamais

-- 1. Une trace de chaque effacement : un numéro et une date, rien d'autre. Gardée 90 jours, bien plus que les copies.
--    voulu_le : par la personne, une appli ou le ménage. autre_le : à la main dans la base, donc peut-être par accident.
create table public.effaces (quoi text not null check (quoi in ('famille','compte','imagine','melodie','projet')), id uuid not null, voulu_le timestamptz, autre_le timestamptz, primary key (quoi, id));
alter table public.effaces enable row level security; revoke all on public.effaces from public, anon, authenticated, service_role;
create function public.note_efface() returns trigger language plpgsql security definer set search_path to '' as $f$
declare c text; v boolean; k uuid;
begin
  get diagnostics c = pg_context;
  -- Les applis passent par « authenticator », les effacements de compte par « supabase_auth_admin ». Le reste vient de quelqu'un dans la base.
  v := session_user in ('authenticator', 'supabase_auth_admin') or c ~ 'minimalin_supprimer|minimalin_creer|menage';
  if tg_op = 'TRUNCATE' then insert into public.effaces(quoi, id, autre_le) select tg_argv[0], f.id, now() from minimalin.familles f on conflict (quoi, id) do update set autre_le = excluded.autre_le; return null; end if;
  k := coalesce(to_jsonb(old)->>'user_id', to_jsonb(old)->>'id')::uuid;
  -- Parti avec le compte entier : la trace du compte suffit
  if tg_argv[0] in ('imagine', 'melodie') and not exists (select 1 from auth.users u where u.id = k) then return null; end if;
  if tg_argv[0] = 'projet' and not v then return null; end if;
  insert into public.effaces(quoi, id, voulu_le, autre_le) values (tg_argv[0], k, case when v then now() end, case when not v then now() end)
    on conflict (quoi, id) do update set voulu_le = coalesce(excluded.voulu_le, public.effaces.voulu_le), autre_le = coalesce(excluded.autre_le, public.effaces.autre_le);
  delete from public.effaces where greatest(voulu_le, autre_le) < now() - interval '90 days';
  return null;
end $f$;
revoke all on function public.note_efface() from public, anon, authenticated, service_role;
create trigger note_efface after delete on auth.users for each row execute function public.note_efface('compte');
create trigger note_efface after delete on public.clients for each row execute function public.note_efface('imagine');
create trigger note_efface after delete on public.projects for each row execute function public.note_efface('projet');
create trigger note_efface after delete on public.melodie_comptes for each row execute function public.note_efface('melodie');
create trigger note_efface after delete on minimalin.familles for each row execute function public.note_efface('famille');
create trigger note_vidage before truncate on minimalin.familles for each statement execute function public.note_efface('famille');

-- Cette liste est aussi gardée avec les copies, au cas où la base serait perdue : on réunit les deux
create function public.effaces_connus(p_connus jsonb default '[]') returns jsonb language plpgsql security definer set search_path to '' as $f$
begin
  insert into public.effaces(quoi, id, voulu_le, autre_le) select x->>'quoi', (x->>'id')::uuid, (x->>'voulu_le')::timestamptz, (x->>'autre_le')::timestamptz from jsonb_array_elements(p_connus) x where greatest((x->>'voulu_le')::timestamptz, (x->>'autre_le')::timestamptz) > now() - interval '90 days'
    on conflict (quoi, id) do update set voulu_le = greatest(public.effaces.voulu_le, excluded.voulu_le), autre_le = greatest(public.effaces.autre_le, excluded.autre_le);
  return (select coalesce(jsonb_agg(to_jsonb(e) order by e.quoi, e.id), '[]') from public.effaces e);
end $f$;

-- 2. Les comptes de connexion, sans mot de passe ni jeton (même principe que copie_comptes de Confia)
create function public.comptes_a_copier(p_table text, p_apres uuid, p_nombre integer) returns jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
  if p_table = 'auth.users' then
    return (select coalesce(jsonb_agg(l order by l->>'id'), '[]') from (select to_jsonb(u) || (select coalesce(jsonb_object_agg(k, ''), '{}') from jsonb_object_keys(to_jsonb(u)) k where k like '%token%' or k in ('encrypted_password', 'email_change', 'phone_change')) l from auth.users u where p_apres is null or u.id > p_apres order by u.id limit p_nombre) z);
  elsif p_table = 'auth.identities' then
    return (select coalesce(jsonb_agg(l order by l->>'id'), '[]') from (select to_jsonb(i) l from auth.identities i where p_apres is null or i.id > p_apres order by i.id limit p_nombre) z);
  end if;
  raise exception 'table refusée';
end $f$;

-- 3. Remettre : dit ligne par ligne ce qui est revenu, ce qui était là, ce qui a été effacé exprès et ce qui manque
drop function public.remettre_lignes(text, jsonb);
create function public.remettre_lignes(p_table text, p_lignes jsonb, p_le timestamptz, p_accident boolean default false) returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $f$
declare s text := case when p_table like '%.%' then split_part(p_table, '.', 1) else 'public' end; t text := split_part(p_table, '.', case when p_table like '%.%' then 2 else 1 end); app text := case when p_table like 'melodie%' then 'melodie' when p_table not like '%.%' then 'imagine' end;
  x jsonb; c text; pk text; meme text; k int; la boolean; v boolean; a boolean; uid uuid; pid uuid; fid uuid; cle text; lim timestamptz := p_le - interval '1 minute';
  remis int := 0; deja int := 0; raccordes int := 0; partis jsonb := '[]'; manque jsonb := '[]'; raison text;
begin
  if p_table not in ('auth.users','auth.identities','clients','projects','versions_site','messages','echanges','creneaux','vie','employes','photos','dessins','domaines','visiteurs','elements','reactions','groupes','groupe_membres','adresses_anciennes','signalements','journal','usage_ia','consignes','melodie_comptes','melodie_mouvements','melodie_commandes','melodie_taches','melodie_essais','minimalin.familles') then raise exception 'table refusée'; end if;
  select string_agg(format('y.%1$I = r.%1$I', g.attname), ' and '), string_agg(format('$1->>%L', g.attname), '||'' ''||') into meme, pk from pg_index i join pg_attribute g on g.attrelid = i.indrelid and g.attnum = any(i.indkey) where i.indrelid = format('%I.%I', s, t)::regclass and i.indisprimary;
  for x in select * from jsonb_array_elements(p_lignes) loop
    execute format('select %s, exists (select 1 from %I.%I y, jsonb_populate_record(null::%I.%I, $1) r where %s)', pk, s, t, s, t, meme) into cle, la using x;
    uid := case p_table when 'auth.users' then x->>'id' when 'minimalin.familles' then null else coalesce(x->>'owner', x->>'user_id', x->>'demandeur') end; pid := case when p_table = 'projects' then x->>'id' else coalesce(x->>'project_id', x->>'projet') end;
    if la then
      deja := deja + 1;
      -- Le projet est resté mais son propriétaire était parti : on les rattache. Pareil pour une photo et son projet.
      if p_table = 'projects' and uid is not null then update projects p set owner = uid where p.id = pid and p.owner is null and exists (select 1 from auth.users u where u.id = uid); get diagnostics k = row_count; raccordes := raccordes + k; if exists (select 1 from projects p where p.id = pid and p.owner is null) and not exists (select 1 from effaces e where e.quoi in ('compte', 'imagine') and e.id = uid and e.voulu_le >= lim) then manque := manque || jsonb_build_object('id', cle, 'raison', 'le projet est là, mais son propriétaire manque'); end if; end if;
      if p_table = 'photos' and pid is not null then update photos p set project_id = pid where p.id = (x->>'id')::bigint and p.project_id is null and exists (select 1 from projects q where q.id = pid); get diagnostics k = row_count; raccordes := raccordes + k; end if;
      continue;
    end if;
    fid := null; if p_table = 'minimalin.familles' then fid := (x->>'id')::uuid; end if; -- à part : ailleurs, « id » peut être un simple nombre
    select coalesce(bool_or(e.voulu_le >= lim), false), coalesce(bool_or(e.autre_le >= lim), false) into v, a from effaces e
      where e.quoi = 'famille' and e.id = fid or e.quoi in ('compte', app) and e.id = uid or e.quoi = 'projet' and e.id = pid;
    if v then partis := partis || to_jsonb(cle); continue; end if;
    if a and not p_accident then manque := manque || jsonb_build_object('id', cle, 'raison', 'effacé à la main dans la base : à remettre en déclarant un accident'); continue; end if;
    select string_agg(quote_ident(column_name), ',') into c from information_schema.columns where table_schema = s and table_name = t and is_generated = 'NEVER' and x ? column_name; -- une copie d'avant l'ajout d'une colonne se remet quand même
    raison := null;
    begin
      execute format('insert into %I.%I (%s) overriding system value select %s from jsonb_populate_record(null::%I.%I, $1) on conflict do nothing', s, t, c, c, s, t) using x;
      get diagnostics k = row_count; if k = 0 then raison := 'une autre ligne a déjà pris sa place (même adresse, même nom ou même heure)'; end if;
    exception when foreign_key_violation then raison := case when uid is not null and not exists (select 1 from auth.users u where u.id = uid) then 'son compte manque' when pid is not null and not exists (select 1 from projects p where p.id = pid) then 'son projet manque' else 'ce dont elle dépend manque' end;
      when others then raison := 'refusée par la base (' || sqlstate || ')';
    end;
    if raison is null then remis := remis + 1; else manque := manque || jsonb_build_object('id', cle, 'raison', raison); end if;
  end loop;
  return jsonb_build_object('remis', remis, 'deja', deja, 'raccordes', raccordes, 'partis', partis, 'manque', manque);
end $f$;
-- Une photo est revenue dans la base, mais son fichier est-il encore là ?
create function public.fichiers_absents(p_chemins text[]) returns text[] language plpgsql stable security definer set search_path to '' as $f$
begin
  if to_regclass('storage.objects') is null then return '{}'; end if;
  return (select coalesce(array_agg(c), '{}') from unnest(p_chemins) c where not exists (select 1 from storage.objects o where o.bucket_id = 'photos' and o.name = c));
end $f$;
do $do$ declare f text; begin
  foreach f in array array['effaces_connus(jsonb)','comptes_a_copier(text,uuid,integer)','remettre_lignes(text,jsonb,timestamptz,boolean)','fichiers_absents(text[])'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop; end $do$;

-- 4. Le ménage des copies passe toutes les heures : une nuit ratée est rattrapée dans l'heure
do $do$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  execute $x$select cron.schedule('sauvegarde-menage', '7 * * * *', $c$select net.http_post(url:='https://ojvtvkfuhqxzgktinoli.supabase.co/functions/v1/sauvegarde', body:=jsonb_build_object('action','menage','jeton',(select valeur->>'jeton' from public.reglages where cle='essai_domaine')), timeout_milliseconds:=60000)$c$)$x$;
end $do$;
