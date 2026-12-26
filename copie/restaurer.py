#!/usr/bin/env python3
"""Recrée la base (Imagine et Mélodie avec leurs lignes, Mini Malin vide) dans un PostgreSQL VIDE, puis vérifie chaque table et chaque fichier.
Usage : python3 restaurer.py postgres://utilisateur@adresse:port/base"""
import hashlib, json, os, subprocess, sys
D = os.path.dirname(os.path.abspath(__file__)); URL = sys.argv[1]; s = json.load(open(D + '/base.json', encoding='utf8')); d = s['donnees']
if any('famille' in t or 'minimalin' in t for t in d): sys.exit('REFUSÉ : cette copie contient des lignes de Mini Malin.')
def psql(sql):
    r = subprocess.run(['psql', URL, '-XqAt', '-v', 'ON_ERROR_STOP=1'], input=sql, text=True, capture_output=True)
    if r.returncode: sys.exit('ÉCHEC : ' + r.stderr[:1500])
    return r.stdout
def q(t): return "'" + t.replace("'", "''") + "'"
def droits(quoi, acl, mot):
    o = [f'revoke all on {quoi} from public, anon, authenticated, service_role;']
    return o + [f'grant {mot} on {quoi} to {r};' for r in ('anon', 'authenticated', 'service_role') if '{' + r + '=' in (acl or '') or ',' + r + '=' in (acl or '')]
o = ["begin; set client_min_messages=warning; set timezone='UTC'; set check_function_bodies=off; create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; create schema extensions; create schema cron; create schema net; create schema minimalin; create extension btree_gist schema extensions; create extension pgcrypto schema extensions;",
 "create table cron.job(jobid bigint generated always as identity, jobname text, schedule text, command text); create function net.http_post(url text, body jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 0) returns bigint language sql as 'select 1::bigint';"]
for t, l, forme in (('users', s['comptes'], s['comptes_forme']), ('identities', s['identites'], s['identites_forme'])):
    o.append(f"create table auth.{t}({forme}, primary key (id));")
    for u in l or []: o.append(f"do $c$ declare c text; begin select string_agg(quote_ident(attname),',') into c from pg_attribute where attrelid='auth.{t}'::regclass and attnum>0 and attgenerated=''; execute 'insert into auth.{t}('||c||') select '||c||' from jsonb_populate_record(null::auth.{t}, $1)' using {q(json.dumps(u, ensure_ascii=False))}::jsonb; end $c$;")
for c in s['taches']: o.append(f"insert into cron.job(jobname,schedule,command) values ({q(c['nom'])},{q(c['quand'])},{q(c['commande'])});")
o.append('set search_path=public,extensions;')
o += [f"create sequence {x['nom']};" for x in s['series'] if x['libre']] + [t['ddl'] + ';' for t in s['tables']]
for n, t in d.items():
    if t['lignes']: o.append(f"do $c$ declare c text; begin select string_agg(quote_ident(attname),',' order by attnum) into c from pg_attribute where attrelid='public.{n}'::regclass and attnum>0 and not attisdropped and attgenerated=''; execute 'insert into public.{n}('||c||') overriding system value select '||regexp_replace(c,'([^,]+)','(r).\\1','g')||' from (select x::public.{n} r from jsonb_array_elements_text($1) x) z' using {q(json.dumps(t['lignes'], ensure_ascii=False))}::jsonb; end $c$;")
o += [x + ';' for x in s['contraintes'] + s['index']] + [f['def'].rstrip().rstrip(';') + ';' for f in s['fonctions']] + [t + ';' for t in s['declencheurs'] or []]
for t in s['tables']: o += droits(t['nom'], t['acl'], 'all') + ([f"alter table {t['nom']} enable row level security;"] if t['rls'] else [])
for f in s['fonctions']: o += droits('function ' + f['nom'], f['acl'], 'execute')
o.append('grant usage on schema public, extensions to anon, authenticated, service_role; grant all on all sequences in schema public to service_role;')
o += [f"select setval('{x['nom']}',{x['v']});" for x in s['series'] if x['v']]
psql('\n'.join(o) + '\ncommit;'); mauvais = 0
for n, t in d.items():
    r = psql(f"set timezone='UTC'; select count(*)||' '||md5(coalesce(string_agg(x::text, E'\\n' order by x::text collate \"C\"),'')) from public.{n} x").split()
    if r != [str(t['n']), t['md5']]: mauvais += 1; print('✗', n)
c = psql("select (select count(*) from auth.users)||' '||(select count(*) from auth.identities)").split(); mauvais += c != [str(len(s['comptes'] or [])), str(len(s['identites'] or []))]; print(f"{c[0]} comptes et {c[1]} identités, sans mot de passe ni jeton")
print(f"{len(d)} tables, {mauvais} différente(s) ; Mini Malin : {psql('select count(*) from minimalin.familles').strip()} famille")
if s.get('fichiers') and os.path.isdir(D + '/fichiers'):
    b = sum(hashlib.md5(open(f"{D}/fichiers/{x['seau']}/{x['nom']}", 'rb').read()).hexdigest() == x['etag'] for x in s['fichiers']); mauvais += b != len(s['fichiers']); print(f"{b} fichiers identiques sur {len(s['fichiers'])}")
print('TOUT EST IDENTIQUE' if not mauvais else 'DIFFÉRENCES'); sys.exit(1 if mauvais else 0)
