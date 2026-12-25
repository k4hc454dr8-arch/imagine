-- Deuxième série de corrections du 25/12/2026 (à passer APRÈS 20261225_corrections_audit.sql)
-- Commande envoyée deux fois : la même clé ne crée qu'une demande
alter table public.messages add column if not exists cle uuid;
create unique index if not exists messages_cle on public.messages(project_id, cle) where cle is not null;
-- Heure du commerce, et identité de l'éditeur du site
alter table public.projects add column if not exists fuseau text;
alter table public.projects add column if not exists mentions jsonb;

-- Anciennes adresses : elles restent au même projet et renvoient vers la nouvelle
create table if not exists public.adresses_anciennes (
  slug text primary key,
  projet uuid not null references public.projects(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists adresses_anciennes_projet on public.adresses_anciennes(projet);
alter table public.adresses_anciennes enable row level security;
revoke all on public.adresses_anciennes from anon, authenticated;
create or replace function public.garde_adresse() returns trigger language plpgsql security definer set search_path to 'public' as $f$
begin
  if new.slug is not distinct from old.slug then return new; end if;
  if exists (select 1 from adresses_anciennes where slug = new.slug and projet <> new.id) then raise unique_violation using message = 'adresse déjà utilisée'; end if;
  delete from adresses_anciennes where slug = new.slug and projet = new.id;
  -- Seulement pour un site qui a déjà été en ligne
  if old.slug is not null and old.actif_jusqua is not null then insert into adresses_anciennes(slug, projet) values (old.slug, old.id) on conflict (slug) do nothing; end if;
  return new;
end $f$;
revoke all on function public.garde_adresse() from public, anon, authenticated;
drop trigger if exists garde_adresse on public.projects;
create trigger garde_adresse before update of slug on public.projects for each row execute function public.garde_adresse();

-- Tâches automatiques : un changement interrompu reprend quel que soit l'âge du projet, un achat de nom coupé est repéré
do $do$
declare j record; c text;
begin
  for j in select jobid, jobname, command from cron.job where jobname in ('creations','domaines') loop
    c := case j.jobname when 'creations' then replace(j.command, $x$ and p.created_at > now() - interval '30 days'$x$, '') else replace(j.command, $x$('commande','livre','dns')$x$, $x$('achat_lance','commande','livre','dns')$x$) end;
    if c = j.command then raise exception 'tâche % : repère introuvable', j.jobname; end if;
    perform cron.alter_job(j.jobid, command := c);
  end loop;
end $do$;

-- L'IA ne met plus de mode d'emploi du patron sur le site public
update public.consignes set maj = now(), texte = texte || E'\n- Le site est vu par le public : n''y écris jamais un conseil, un mode d''emploi ou un lien destiné au propriétaire (ajouter ses photos, remplir ses prix, « demandez-moi de… »).'
where cle in ('creer','retouche') and position('destiné au propriétaire' in texte) = 0;

-- Configato : retire « Aide : ajouter mes photos », visible par tous les clients
do $do$
declare h text; n text; a int; z int;
begin
  select html into h from projects where slug = 'configato' and html = publie_html;
  if h is null then raise notice 'Configato : à faire à la main'; return; end if;
  a := position('<section class="page" id="photos">' in h);
  if a = 0 then return; end if;
  z := position('</section>' in substr(h, a));
  n := left(h, a - 1) || substr(h, a + z + 9);
  n := replace(n, '<p style="margin-top:10px"><a href="#photos" style="color:#ffd9a8">📷 Aide : ajouter mes photos</a></p>', '');
  n := replace(n, '"infos","photos"]', '"infos"]');
  if n like '%href="#photos"%' or n like '%id="photos"%' or n like '%"photos"]%' then raise exception 'Configato : il reste un lien vers la page d''aide'; end if;
  update projects set html = n, publie_html = n, updated_at = now(), publie_le = now() where slug = 'configato';
end $do$;
