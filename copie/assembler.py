#!/usr/bin/env python3
"""python3 assembler.py resultat.json dossier : range le résultat de export.sql et refuse toute ligne de Mini Malin."""
import base64, hashlib, json, os, shutil, sys
s = json.load(open(sys.argv[1], encoding='utf8')); D = sys.argv[2]; os.makedirs(D, exist_ok=True)
for n, x in s['donnees'].items():
    x = json.loads(x) if isinstance(x, str) else x; l = json.loads(base64.b64decode(x['lignes'])); assert len(l) == x['n'] and hashlib.md5('\n'.join(l).encode()).hexdigest() == x['md5'], n; s['donnees'][n] = {'n': x['n'], 'md5': x['md5'], 'lignes': l}
if any('famille' in t or 'minimalin' in t for t in s['donnees']): sys.exit('REFUSÉ : lignes de Mini Malin.')
if any(v for u in s['comptes'] or [] for k, v in u.items() if 'token' in k or k == 'encrypted_password'): sys.exit('REFUSÉ : mot de passe ou jeton.')
json.dump(s, open(D + '/base.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1); shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'restaurer.py'), D); print(len(s['donnees']), 'tables,', len(s['fichiers'] or []), 'fichiers à prendre')
