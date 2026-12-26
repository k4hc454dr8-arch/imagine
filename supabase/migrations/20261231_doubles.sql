-- Rendez-vous en double : « sans préférence » (avec = '') et une personne choisie ne peuvent plus tomber à la même heure.
-- Personne ne sait qui prendra le premier : on demande au client de choisir la personne, ou une autre heure.
create or replace function public.croise(p_projet uuid, p_avec text, p_debut timestamp without time zone, p_fin timestamp without time zone) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from creneaux x where x.projet = p_projet and not x.libre and (x.avec = '') <> (p_avec = '') and tsrange(x.debut, x.fin) && tsrange(p_debut, p_fin))
$f$;
revoke all on function public.croise(uuid,text,timestamp,timestamp) from public, anon, authenticated; grant execute on function public.croise(uuid,text,timestamp,timestamp) to service_role;

create or replace function public.reserver(p_projet uuid, p_type text, p_champs jsonb, p_ip text, p_controle jsonb, p_avec text, p_debut timestamp without time zone, p_duree integer)
 returns uuid language plpgsql security definer set search_path to 'public','extensions' as $f$
declare m bigint; s uuid; f timestamp := p_debut + make_interval(mins => p_duree);
begin
  perform pg_advisory_xact_lock(hashtextextended('agenda' || p_projet::text, 0));
  if croise(p_projet, p_avec, p_debut, f) then return null; end if;
  insert into messages(project_id, type, champs, ip_hash, controle) values (p_projet, p_type, p_champs, p_ip, p_controle) returning id, suivi into m, s;
  insert into creneaux(projet, message_id, avec, debut, fin) values (p_projet, m, p_avec, p_debut, f);
  return s;
exception when exclusion_violation then return null;
end $f$;

create or replace function public.reprendre_creneau(p_message bigint) returns boolean language plpgsql security definer set search_path to 'public','extensions' as $f$
declare p uuid;
begin
  select project_id into p from messages where id = p_message;
  perform pg_advisory_xact_lock(hashtextextended('agenda' || p::text, 0));
  perform 1 from messages where id = p_message and annule_par = 'client' for update; if found then return false; end if;
  if exists (select 1 from creneaux c where c.message_id = p_message and c.libre and croise(c.projet, c.avec, c.debut, c.fin)) then return false; end if;
  update creneaux set libre = false where message_id = p_message and libre;
  update messages set annule_le = null, supprime_le = null where id = p_message and annule_le is not null;
  return true;
exception when exclusion_violation then return false;
end $f$;

-- Les prochains sites choisissent eux-mêmes une personne libre
update public.consignes set texte = replace(texte, $t$'' s'il n'y en a qu'un ;$t$, $t$'' s'il n'y en a qu'un (si le client dit « peu importe », envoie toi-même l'identifiant d'une personne libre à cette heure) ;$t$) where position($t$'' s'il n'y en a qu'un ;$t$ in texte) > 0;
