-- Le propriétaire a dit que son site n'a pas besoin de recevoir de demandes : on ne lui repose pas la question
alter table public.projects add column if not exists sans_envoi boolean not null default false;
