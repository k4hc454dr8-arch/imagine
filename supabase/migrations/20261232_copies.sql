-- Copies de secours (26/12/2026) : ménage selon la date, et une famille de Mini Malin effacée ne revient jamais

-- 1. Chaque famille effacée laisse une trace : son numéro au hasard et la date. Ni prénom, ni code, ni progrès.
create table if not exists minimalin.effacees (id uuid primary key, quand timestamptz not null default now(), voulu boolean not null default true);
alter table minimalin.effacees enable row level security; revoke all on minimalin.effacees from public, anon, authenticated;
create or replace function minimalin.note_effacee() returns trigger language plpgsql security definer set search_path to '' as $f$
declare c text; v boolean;
begin
  get diagnostics c = pg_context; v := c ~ 'minimalin_supprimer|minimalin_creer|menage'; -- voulu : par le parent ou par le ménage de l'appli. Sinon : à la main, peut-être par accident
  if tg_op = 'TRUNCATE' then insert into minimalin.effacees(id, voulu) select id, false from minimalin.familles on conflict (id) do nothing; return null; end if;
  insert into minimalin.effacees(id, voulu) values (old.id, v) on conflict (id) do update set voulu = minimalin.effacees.voulu or excluded.voulu, quand = now();
  delete from minimalin.effacees where quand < now() - interval '90 days'; -- bien plus long que les copies
  return null;
end $f$;
revoke all on function minimalin.note_effacee() from public, anon, authenticated, service_role;
drop trigger if exists note_effacee on minimalin.familles; create trigger note_effacee after delete on minimalin.familles for each row execute function minimalin.note_effacee();
drop trigger if exists note_vidage on minimalin.familles; create trigger note_vidage before truncate on minimalin.familles for each statement execute function minimalin.note_effacee();

-- Cette liste est aussi gardée avec les copies, au cas où la base elle-même serait perdue : on réunit les deux
create or replace function public.familles_effacees(p_connues jsonb default '[]') returns jsonb language plpgsql security definer set search_path to '' as $f$
begin
  insert into minimalin.effacees(id, quand, voulu) select (x->>'id')::uuid, (x->>'quand')::timestamptz, (x->>'voulu')::boolean from jsonb_array_elements(p_connues) x where (x->>'quand')::timestamptz > now() - interval '90 days' on conflict (id) do nothing;
  return (select coalesce(jsonb_agg(to_jsonb(e) order by e.quand, e.id), '[]') from minimalin.effacees e);
end $f$;
revoke all on function public.familles_effacees(jsonb) from public, anon, authenticated; grant execute on function public.familles_effacees(jsonb) to service_role;

-- 2. Remettre : jamais une famille effacée. Et une copie faite avant l'ajout d'une colonne se remet quand même.
drop function public.remettre_lignes(text, jsonb);
create function public.remettre_lignes(p_table text, p_lignes jsonb, p_accident boolean default false) returns integer language plpgsql security definer set search_path to 'public' as $f$
declare c text; x jsonb; n int := 0; k int; s text := case when p_table like 'minimalin.%' then 'minimalin' else 'public' end; t text := replace(p_table, 'minimalin.', '');
begin
  if p_table not in ('clients','projects','versions_site','messages','echanges','creneaux','vie','employes','photos','dessins','domaines','visiteurs','elements','reactions','groupes','groupe_membres','adresses_anciennes','signalements','journal','usage_ia','consignes','melodie_comptes','melodie_mouvements','melodie_commandes','melodie_taches','melodie_essais','minimalin.familles') then raise exception 'table refusée'; end if;
  for x in select * from jsonb_array_elements(p_lignes) loop
    -- Effacée par un parent ou par le ménage : jamais. Effacée à la main : seulement si on déclare un accident.
    if p_table = 'minimalin.familles' and exists (select 1 from minimalin.effacees e where e.id = (x->>'id')::uuid and (e.voulu or not p_accident)) then continue; end if;
    select string_agg(quote_ident(column_name), ',') into c from information_schema.columns where table_schema = s and table_name = t and is_generated = 'NEVER' and x ? column_name;
    begin
      execute format('insert into %I.%I (%s) overriding system value select %s from jsonb_populate_record(null::%I.%I, $1) on conflict do nothing', s, t, c, c, s, t) using x;
      get diagnostics k = row_count; n := n + k;
    exception when foreign_key_violation or exclusion_violation then null; -- son projet ou son compte n'existe plus, ou l'heure a été reprise
    end;
  end loop;
  return n;
end $f$;
revoke all on function public.remettre_lignes(text, jsonb, boolean) from public, anon, authenticated; grant execute on function public.remettre_lignes(text, jsonb, boolean) to service_role;

-- 3. Le ménage des copies passe toutes les heures : une nuit ratée est rattrapée dans l'heure
do $do$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  execute $x$select cron.schedule('sauvegarde-menage', '7 * * * *', $c$select net.http_post(url:='https://ojvtvkfuhqxzgktinoli.supabase.co/functions/v1/sauvegarde', body:=jsonb_build_object('action','menage','jeton',(select valeur->>'jeton' from public.reglages where cle='essai_domaine')), timeout_milliseconds:=60000)$c$)$x$;
end $do$;
