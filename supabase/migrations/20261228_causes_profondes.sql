-- Causes profondes (26/12/2026). À passer APRÈS 20261227_verifier_envois.sql

-- 1. UN SEUL ÉTAT OFFICIEL PAR DEMANDE, gardé par la base : une demande annulée ne peut plus être confirmée, quel que soit le programme qui le demande
alter table public.messages add column if not exists annule_le timestamptz;
alter table public.messages add column if not exists annule_par text check (annule_par in ('client','patron'));
alter table public.messages add column if not exists douteux boolean not null default false;
create or replace function public.etat_demande() returns trigger language plpgsql security definer set search_path to 'public','extensions' as $f$
begin
  if new.annule_le is not null then
    if old.annule_le is not null and (new.confirme_le is not null or new.etape is not null) then raise exception 'demande annulée' using errcode = 'IM001'; end if;
    new.confirme_le := null; new.etape := null; new.annule_par := coalesce(new.annule_par, 'patron');
  else
    new.annule_par := null;
    if new.etape is not null and new.confirme_le is null then new.confirme_le := now(); end if;
    -- Agir sur une demande rangée la fait sortir de la corbeille (trouvé par le robot)
    if old.supprime_le is not null and new.etape is distinct from 'terminee' and (new.etape is distinct from old.etape or new.confirme_le is distinct from old.confirme_le) then new.supprime_le := null; end if;
  end if;
  return new;
end $f$;
-- Demandes déjà annulées avant cette mise à jour (faites avant de poser la règle)
update public.messages m set annule_le = coalesce(m.supprime_le, now()), annule_par = 'patron', confirme_le = null, etape = null
  where m.annule_le is null and exists (select 1 from public.creneaux c where c.message_id = m.id) and not exists (select 1 from public.creneaux c where c.message_id = m.id and not c.libre);
drop trigger if exists etat_demande on public.messages;
create trigger etat_demande before update of annule_le, annule_par, confirme_le, etape on public.messages for each row execute function public.etat_demande();
alter table public.messages add column if not exists etat text generated always as (
  case when annule_le is not null then 'annulee' when etape = 'terminee' then 'terminee' when etape = 'prete' then 'prete' when confirme_le is not null then 'confirmee' else 'demandee' end) stored;

-- L'heure suit l'état : annulée = libre. La corbeille ne décide plus de rien, elle range.
create or replace function public.creneau_corbeille() returns trigger language plpgsql security definer set search_path to 'public','extensions' as $f$
begin
  if new.annule_le is not null and old.annule_le is null then update creneaux set libre = true where message_id = new.id and not libre; end if;
  return new;
end $f$;
drop trigger if exists creneau_corbeille on public.messages;
create trigger creneau_corbeille after update of annule_le on public.messages for each row execute function public.creneau_corbeille();

-- Le commerçant revient sur SON annulation : seulement si l'heure est encore libre. Une annulation du client est définitive.
create or replace function public.reprendre_creneau(p_message bigint) returns boolean language plpgsql security definer set search_path to 'public','extensions' as $f$
begin
  perform 1 from messages where id = p_message and annule_par = 'client' for update; if found then return false; end if;
  update creneaux set libre = false where message_id = p_message and libre;
  update messages set annule_le = null, supprime_le = null where id = p_message and annule_le is not null; -- reprise et sortie de corbeille d'un seul coup
  return true;
exception when exclusion_violation then return false;
end $f$;

-- Un rendez-vous « sans préférence » au même moment qu'un autre : la base le signale, le commerçant décide
create or replace function public.reserver(p_projet uuid, p_type text, p_champs jsonb, p_ip text, p_controle jsonb, p_avec text, p_debut timestamp without time zone, p_duree integer)
 returns uuid language plpgsql security definer set search_path to 'public','extensions' as $f$
declare m bigint; s uuid; f timestamp := p_debut + make_interval(mins => p_duree); c jsonb := p_controle;
begin
  perform pg_advisory_xact_lock(hashtextextended('agenda' || p_projet::text, 0));
  if c is null and exists (select 1 from creneaux x where x.projet = p_projet and not x.libre and (x.avec = '') <> (p_avec = '') and tsrange(x.debut, x.fin) && tsrange(p_debut, f)) then
    c := jsonb_build_object('etat','suspect','recu',0,'note','Un autre rendez-vous existe déjà à cette heure. Vérifiez que quelqu''un est disponible.'); end if;
  insert into messages(project_id, type, champs, ip_hash, controle) values (p_projet, p_type, p_champs, p_ip, c) returning id, suivi into m, s;
  insert into creneaux(projet, message_id, avec, debut, fin) values (p_projet, m, p_avec, p_debut, f);
  return s;
exception when exclusion_violation then return null;
end $f$;

-- La corbeille garde une demande annulée tant que le rendez-vous n'est pas passé : le client doit pouvoir lire « annulé »
do $do$
declare j record; c text;
begin
  select jobid, command into j from cron.job where jobname = 'corbeille';
  if not found then raise notice 'tâche corbeille absente'; return; end if;
  c := $x$delete from public.messages m where m.supprime_le < now() - interval '7 days' and not exists (select 1 from public.creneaux c where c.message_id = m.id and c.fin > now() - interval '1 day')$x$;
  perform cron.alter_job(j.jobid, command := c);
end $do$;

-- 2. L'employé ne traite pas seul un envoi douteux (rafale) ni une demande annulée
create or replace function public.a_gerer() returns setof bigint language sql stable security definer set search_path to 'public' as $f$
  select m.id from employes e join projects p on p.id=e.projet join messages m on m.project_id=p.id
  left join lateral (select x.id, x.de, x.created_at from echanges x where x.message_id=m.id order by x.id desc limit 1) d on true
  where e.seul and p.publie_html is not null and not coalesce(p.suspendu,false) and p.actif_jusqua>now() and m.supprime_le is null and m.annule_le is null and not m.douteux
    and (m.gere_pris is null or m.gere_pris < now()-interval '3 minutes')
    and (case when d.id is null then m.gere_jusqua is null and m.confirme_le is null and m.created_at>=e.depuis and m.gere_essais<3
         else d.de='client' and d.id>coalesce(m.gere_jusqua,0) and d.created_at>=e.depuis and d.created_at>now()-interval '1 day' and m.gere_essais<30 end)
  order by m.id
$f$;

-- 3. CHAQUE BOUTIQUE A SA PART D'E-MAILS. Une boutique inondée finit dans la réserve commune, jamais dans la part des autres.
create or replace function public.place_email(p_projet uuid, p_ip text default null) returns text language plpgsql security definer set search_path to 'public' as $f$
declare l jsonb; maxi int; part int; total int; n int; jour timestamptz := now() - interval '1 day';
begin
  perform pg_advisory_xact_lock(hashtextextended('alertes', 0));
  select valeur into l from reglages where cle = 'limites';
  maxi := coalesce((l->>'notifs_par_jour')::int, 70); part := coalesce((l->>'notifs_par_boutique')::int, 8);
  if p_ip is not null then
    select count(*) into n from envois where cible = 'alertes_ip:' || p_ip and created_at > jour; if n >= 15 then return 'connexion'; end if; end if;
  select count(*) into total from envois where cible = 'alertes' and created_at > jour; if total >= maxi then return 'plein'; end if;
  select count(*) into n from envois where cible = 'alertes:' || p_projet and created_at > jour;
  if n >= 40 or (n >= part and total >= maxi * 0.6) then return 'boutique'; end if;
  insert into envois(ip_hash, cible) values ('sonnette', 'alertes'), ('sonnette', 'alertes:' || p_projet);
  if p_ip is not null then insert into envois(ip_hash, cible) values ('sonnette', 'alertes_ip:' || p_ip); end if;
  return 'ok';
end $f$;

-- 5. UNE SEULE PORTE POUR LA MISE EN LIGNE : on retient quel site exact a été vérifié
alter table public.projects add column if not exists verifie text;
alter table public.projects add column if not exists sans_envoi_motif text;

do $do$ declare f text; begin
  foreach f in array array['etat_demande()','creneau_corbeille()','reprendre_creneau(bigint)','reserver(uuid,text,jsonb,text,jsonb,text,timestamp without time zone,integer)','a_gerer()','place_email(uuid,text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop; end $do$;

-- 4. L'IA n'invente plus de formulaire : elle pose le bloc fourni par Imagine
update public.consignes set maj = now(), texte = texte || E'\n- FORMULAIRES, règle qui remplace tout ce qui est dit plus haut sur les formulaires d\'envoi : pour une commande, une réservation, un devis, une inscription ou un contact, n\'écris jamais ton propre formulaire ni ton propre message de réussite. Pose un élément vide <div id="commande"></div> et appelle, chaque fois que cette page s\'affiche : const bloc = window.Imagine?.formulaire?.(document.getElementById("commande"), options). Le bloc demande Nom et Téléphone ou E-mail, montre les articles et le total, envoie, et affiche la réussite ou l\'erreur, aux couleurs du site.\n  options : type (\'commande\', \'reservation\', \'devis\', \'inscription\' ou \'contact\') ; articles: () => [{ nom, option, quantite, prix }] lus dans le panier (nom = label exact de la fiche, prix = valeur de la fiche) ; livraison: () => prix ou 0 ; champs: [{ nom: \'Date de retrait\', type: \'texte\', \'long\', \'date\', \'heure\', \'nombre\' ou \'choix\', choix: [\'Matin\'], obligatoire: true }] seulement pour les questions en plus ; creneau: () => ({ avec, debut, duree }) ou null si l\'heure n\'est pas choisie ; infos: () => ({ Prestation: \'Coupe\' }) ; apres: () => vider le panier et réafficher ; erreur: () => relire l\'agenda ; couleur: \'#hex\' du bouton.\n  Quand le panier change pendant que le bloc est visible, appelle bloc?.actualiser(). window.Imagine.envoyer reste réservé à l\'annulation d\'un rendez-vous. Dans une appli personnelle (carnet de clients, notes, suivi), ne transmets jamais au propriétaire ce que la personne écrit : garde-le dans localStorage.'
where cle in ('creer','retouche') and position('Imagine?.formulaire' in texte) = 0;
