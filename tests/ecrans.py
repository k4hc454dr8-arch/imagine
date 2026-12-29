"""Un test par erreur d'écran. Un vrai navigateur ouvre Imagine avec un faux serveur : rien de réel n'est touché."""
import functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright
RACINE = os.environ.get('SOURCE') or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class Muet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Muet, directory=RACINE)); threading.Thread(target=srv.serve_forever, daemon=True).start()
B, PID = f'http://127.0.0.1:{srv.server_port}/', '11111111-1111-1111-1111-111111111111'
SITE = '<!doctype html><html><head><title>Test</title></head><body><button id="b">go</button><script>b.onclick=()=>window.Imagine.envoyer("commande",{Nom:"Jo",Total:"10 €"}).catch(()=>{})</script></body></html>'
PLEIN = '<!doctype html><html><head></head><body><script>setTimeout(()=>localStorage.setItem("x","a".repeat(1600000)),300);setTimeout(()=>localStorage.setItem("x","ok"),2500)</script></body></html>'
FORM = '<!doctype html><html><head><title>Test</title></head><body><form id="f"><input type="email" id="m" required><button>Commander</button></form><p id="o"></p><script>f.onsubmit=async(e)=>{e.preventDefault();%s;o.textContent="Merci, votre commande est enregistrée"}</script></body></html>'
PERD = FORM % '/* window.Imagine.envoyer oublié */localStorage.setItem("c",m.value)'
BON = FORM % 'await window.Imagine.envoyer("commande",{"E-mail":m.value,Articles:"1 × Tarte"})'
T = []
def test(nom): return lambda f: T.append((nom, f))
class Etat:
    def __init__(s): s.appels, s.cles, s.en_ligne, s.coupe, s.mentions, s.html, s.sans = [], [], True, 0, None, SITE, False
def faux(S):
    def route(r):
        q = r.request
        if '127.0.0.1' in q.url: return r.continue_()
        if 'supabase.co' not in q.url: return r.abort()
        H = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*'}
        if q.method == 'OPTIONS': return r.fulfill(status=200, headers=H)
        b, f = (q.post_data_json or {}) if q.post_data else {}, q.url.split('?')[0].split('/')[-1]; a = b.get('action'); S.appels.append((f, a or b.get('op'), b))
        def j(x): r.fulfill(status=200, headers={**H, 'content-type': 'application/json'}, body=json.dumps(x))
        if 'auth/v1' in q.url: return r.abort()
        if a == 'message':
            S.cles.append(b.get('cle'))
            if S.coupe: S.coupe -= 1; return r.abort()
            return j({'ok': True, 'suivi': PID})
        if a == 'site': return j({'ailleurs': 'neuf'} if b['slug'] == 'vieux' else {'html': PLEIN if b['slug'] == 'plein' else SITE, 'titre': 'Test', 'vie': {'annonces': [], 'ruptures': []}, 'mentions': {'nom': 'Jo Pâtisserie', 'contact': 'jo@ex.fr'}})
        if a == 'retirer': S.en_ligne = False; return j({'ok': True})
        if a == 'corriger': S.html = BON; return j({'ok': True})
        if a == 'publier' and S.sans and not S.mentions: return j({'erreur': 'Dites d\'abord qui édite ce site.', 'mentions': True})
        if a == 'publier': S.en_ligne = True; return j({'ok': True, 'slug': 'test', 'publie_le': '2026-12-25T10:00:00Z'})
        if a == 'mentions': S.mentions = b.get('valeurs') or S.mentions; return j({'mentions': S.mentions})
        if a == 'messages' and not b.get('compte'):
            h = b.get('avant') or 151
            l = [{'id': i, 'project_id': PID, 'type': 'reservation', 'champs': {'Nom': f'Client {i}'}, 'lu': True, 'created_at': '2026-12-24T10:00:00Z', 'site': 'Test', 'slug': 'test', 'echanges': [], 'heure_libre': i == 150, 'etat': 'annulee' if i == 150 else 'demandee', 'annule_par': 'patron' if i == 150 else None} for i in range(h - 1, max(h - 101, 0), -1)]
            return j({'non_lus': 0, 'messages': l, 'suite': len(l) == 100})
        return j({'suivi': {'demandes': []}, 'messages': {'non_lus': 0}, 'voir': {'id': PID, 'title': 'Test', 'kind': 'site', 'slug': 'test', 'html': S.html, 'status': 'ready', 'updated_at': '2026-12-23T10:00:00Z', 'publie_le': '2026-12-23T10:00:01Z' if S.en_ligne else None},
            'droits': {'connecte': True, 'admin': False, 'paye': True, 'abonnement': True, 'statut': 'active', 'sites': 1, 'creations': 3}, 'photos': {'photos': []}, 'etat': {'domaine': None, 'vie': [], 'recues': 0, 'attendent': 0, 'actif': None, 'seul': False, 'regles': '', 'gerees': []},
            'versions': {'versions': [{'id': 3, 'created_at': '2026-12-24T10:00:00Z'}, {'id': 2, 'created_at': '2026-12-23T10:00:00Z'}]},
            'lire': {'nom': '', 'telephone': '', 'photo': '', 'avertir': True, 'email': 'a@b.fr', 'factures': True, 'sites': [{'id': PID, 'titre': 'Test', 'en_ligne': True, 'paye': True, 'jusqua': '2027-01-22T10:00:00Z', 'abonne': True, 'statut': 'active'}]}}.get(a, {'ok': True}))
    return route
def connecte(p, fin='Date.now()+9e6'):
    p.goto(B + 'index.html'); p.evaluate("id=>{localStorage.clear();localStorage.setItem('imagine_session',JSON.stringify({jeton:'j',suite:'s',fin:%s}));localStorage.setItem('imagine_projets',JSON.stringify([{id,token:'t',title:'Test',kind:'site'}]));localStorage.setItem('imagine_modifs',JSON.stringify({[id]:1}))}" % fin, PID)
def ouvre(p, page): connecte(p); p.goto(B + 'index.html?x#' + page)
def fait(S, a): return any(x[1] == a for x in S.appels)

@test('A1 · Écran Messages : un bouton pour les demandes plus anciennes')
def _(p, S):
    ouvre(p, 'messages'); p.wait_for_selector('.msg'); p.get_by_text('Voir les demandes plus anciennes').click(); p.wait_for_function("document.querySelectorAll('.msg').length===150")
@test('A2 · Écran Messages : « Rendez-vous annulé », avec de quoi reprendre l\'heure')
def _(p, S):
    ouvre(p, 'messages'); p.get_by_text('Rendez-vous annulé').wait_for(); p.get_by_text('Reprendre cette heure').click(); p.wait_for_timeout(300); assert fait(S, 'restaurer_message'), "le bouton n'envoie rien"
@test('A10 · Écran Abonnements : la date du prochain paiement')
def _(p, S): ouvre(p, 'compte/abonnements'); p.get_by_text('prochain paiement le 22 janvier 2027').wait_for()
@test('A11 · Écran du projet : on choisit la version à remettre')
def _(p, S):
    ouvre(p, 'p/' + PID); p.locator('#annuler').click(); p.locator('[data-v="2"]').click(); p.locator('[data-v="2"]').click(); p.wait_for_timeout(300)
    assert any(x[1] == 'annuler' and x[2].get('version') == 2 for x in S.appels), "la version choisie n'est pas demandée"
@test('B1 · Retirer son site : on apprend que les 5 € continuent')
def _(p, S):
    ouvre(p, 'p/' + PID); p.locator('#retirer').wait_for(); p.wait_for_timeout(800); p.locator('#retirer').click(); p.get_by_text("n'arrête pas votre abonnement").wait_for(); assert not fait(S, 'retirer'), 'retiré sans prévenir'
    p.locator('[data-c=retire]').click(); p.locator('#gerer2:visible').wait_for()
@test('B2 · App pleine : un bandeau rouge, jamais une perte en silence')
def _(p, S): p.goto(B + 's/?plein'); p.locator('.pleine').wait_for(); p.locator('.pleine').wait_for(state='detached')
@test('B3 · Réessayer après une coupure garde la même clé de commande')
def _(p, S):
    p.goto(B + 's/?test'); S.coupe = 1; b = p.frame_locator('#f').locator('#b')
    for _ in 1, 2: b.click(); p.wait_for_timeout(500)
    assert len(S.cles) == 2 and S.cles[0] and S.cles[0] == S.cles[1], S.cles
@test('B10 · Ancienne adresse : on arrive sur la nouvelle avec ses commandes')
def _(p, S):
    p.goto(B + 'README.md'); p.evaluate("localStorage.setItem('imagine_suivi_vieux','[\"a\"]')"); p.goto(B + 's/?vieux'); p.wait_for_url('**/s/?neuf'); assert p.evaluate("localStorage.getItem('imagine_suivi_neuf')") == '["a"]', 'commandes perdues'
@test('B12 · Réseau coupé : on reste connecté')
def _(p, S):
    connecte(p, '0'); p.wait_for_timeout(300); p.evaluate("publier({action:'droits'}).catch(()=>{})"); assert p.evaluate("!!JSON.parse(localStorage.getItem('imagine_session'))"), 'déconnecté'
    assert p.evaluate("publier({action:'droits'}).then(()=>'passe',e=>e.message)") == 'Connexion impossible', 'la demande part sans connexion : le serveur répondrait « reconnectez-vous »'
@test('B13 · Supprimer un projet, et son compte de visiteur')
def _(p, S):
    ouvre(p, 'p/' + PID); p.locator('#efface').click(); p.fill('#spm', 'supprimer'); p.locator('[data-ok]').click(); p.wait_for_timeout(500); assert fait(S, 'supprimer_projet'), 'projet non supprimé'
    p.evaluate("localStorage.setItem('imagine_visiteur_test','\"jeton\"')"); p.on('dialog', lambda d: d.accept()); p.goto(B + 's/?test'); p.locator('#sig').click(); p.locator('#supc').click(); p.wait_for_timeout(500); assert fait(S, 'supprimer_compte'), 'compte visiteur non supprimé'
@test('B14 · Mentions légales : le commerçant les remplit, le visiteur les lit')
def _(p, S):
    ouvre(p, 'p/' + PID); p.locator('#mentions summary').click(); p.fill('[data-m=nom]', 'Jo'); p.fill('[data-m=contact]', 'jo@ex.fr'); p.locator('#mentions button.pill').click(); p.wait_for_timeout(300); assert S.mentions and S.mentions['nom'] == 'Jo', 'non enregistrées'
    p.goto(B + 's/?test'); p.locator('#sig').click(); p.get_by_text('Jo Pâtisserie').wait_for()

@test('C1 · Fausse commande avant la mise en ligne : perdue = on répare, arrivée = on publie')
def _(p, S):
    S.en_ligne, S.html = False, PERD; ouvre(p, 'p/' + PID); p.locator('#valider').click(); p.locator('#repare').wait_for(timeout=15000); assert not fait(S, 'publier'), 'mis en ligne quand même'
    p.locator('[data-r=ia]').click(); p.get_by_text("C'est réparé").wait_for(timeout=20000); assert any(x[1] == 'corriger' and any('Imagine.formulaire' in e for e in x[2]['erreurs']) for x in S.appels), "l'IA n'a pas la consigne"
    S.html = BON; p.locator('#valider').click(); p.get_by_text('elle vous arrive bien').wait_for(timeout=15000); p.wait_for_timeout(500); assert fait(S, 'publier'), 'pas mis en ligne'
@test('C2 · La règle du téléphone et celle du serveur disent la même chose')
def _(p, S):
    import re
    lis = lambda f, d, z: re.sub(r'\s+|:\s*string', '', re.search(d + r'([\s\S]*?)' + z, open(os.path.join(RACINE, f), encoding='utf8').read()).group(1))
    assert lis('outils.js', r'envoisManquants = function \(html\) \{', r'\n  \};') == lis('supabase/functions/publier/envois.ts', r'string \| null \{', r'\n\}'), 'les deux règles sont différentes'

def essaie(p, html):
    p.goto(B + 'README.md'); p.set_content('<body></body>'); [p.add_script_tag(path=os.path.join(RACINE, x)) for x in ('cadre.js', 'outils.js')]
    return p.evaluate("h=>controler(h).then(s=>({arrives:s.arrives,perdus:s.perdus}))", html)
CARNET = '<!doctype html><html><head><title>Mes clients</title></head><body><form id="f"><input id="n" placeholder="Nom"><input id="t" type="tel" placeholder="Téléphone"><button>Ajouter</button></form><ul id="l"></ul><script>f.onsubmit=e=>{e.preventDefault();l.insertAdjacentHTML("beforeend","<li>Enregistré : "+n.value+"</li>")}</script></body></html>'
@test('D5 · Le carnet de clients d\'une appli reste sur le téléphone')
def _(p, S):
    global SITE; vieux, SITE = SITE, CARNET
    try: p.goto(B + 's/?test'); f = p.frame_locator('#f'); f.locator('#n').fill('Mme Durand'); f.locator('#t').fill('0611223344'); f.locator('button').click(); f.get_by_text('Mme Durand').wait_for(); p.wait_for_timeout(2200); assert not fait(S, 'message'), 'une fiche privée est partie chez le créateur'
    finally: SITE = vieux
@test('D6 · Commande d\'essai : ni panier perdu, ni fausse alerte')
def _(p, S):
    F = lambda c, j='': '<!doctype html><html><head><title>x</title></head><body>' + c + '<script>' + j + '</script></body></html>'
    M = '<form id="f"><input type="email" id="m"><button>Commander</button></form><p id="o"></p>'
    for nom, h in {'panier perdu, contact branché': F('<div id="z"><button id="k">Confirmer la commande</button></div>' + M, 'k.onclick=()=>{z.textContent="Merci, commande enregistrée"};f.onsubmit=async e=>{e.preventDefault();await window.Imagine.envoyer("contact",{"E-mail":m.value})}'),
        'merci avant la réponse': F(M, 'f.onsubmit=e=>{e.preventDefault();window.Imagine.envoyer("commande",{"E-mail":m.value,Articles:"x"});o.textContent="Merci, commande enregistrée"}'),
        'sans les articles': F(M, 'f.onsubmit=async e=>{e.preventDefault();await window.Imagine.envoyer("commande",{"E-mail":m.value})}')}.items(): assert essaie(p, h)['perdus'], 'pas vu : ' + nom
    for nom, h in {'restaurant au téléphone': F('<p>Pour passer commande, appelez le 01</p>'), 'carnet privé': CARNET, 'bon site': BON, 'bloc Imagine': F('<div id="c"></div>', 'window.Imagine.formulaire(document.getElementById("c"),{type:"commande",articles:()=>[{nom:"Tarte",quantite:2,prix:"10"}]})')}.items():
        r = essaie(p, h); assert not r['perdus'], f'fausse alerte : {nom} {r["perdus"]}'
@test('D13 · Le bloc de commande : contact obligatoire, bon total, « envoyé » seulement si c\'est arrivé')
def _(p, S):
    global SITE; vieux = SITE; SITE = '<!doctype html><html><head><title>T</title></head><body><div style="height:700px"></div><div id="c"></div><div style="height:1500px"></div><script>let P=[];const go=()=>window.Imagine.formulaire(document.getElementById("c"),{type:"commande",articles:()=>P,livraison:()=>3,champs:[{nom:"Date de retrait",type:"date",obligatoire:true}],apres:()=>{P=[]}});go();document.title="x";setTimeout(()=>{P=[{nom:"Tarte",quantite:2,prix:"10,50"}]},600)</script></body></html>'
    try:
        p.goto(B + 's/?test'); f = p.frame_locator('#f'); b = f.locator('button[type=submit]'); b.click(); f.get_by_text('panier est vide').wait_for(); p.wait_for_timeout(700); f.locator('[name="Date de retrait"]').fill('2027-03-01'); f.locator('[name=Nom]').fill('Jo'); b.click(); f.get_by_text('un téléphone ou un e-mail, pour').wait_for(); assert not fait(S, 'message'), 'parti sans contact'
        f.locator('[name="E-mail"]').fill('jo@ex.fr'); S.coupe = 1; b.click(); f.locator('[role=alert]:visible').wait_for(); assert not f.get_by_text('Demande envoyée').count(), 'réussite annoncée malgré la coupure'; assert f.locator('[name=Nom]').input_value() == 'Jo', 'saisie perdue'
        b.click(); f.get_by_text('Demande envoyée').wait_for(); p.wait_for_timeout(300); assert p.frames[1].evaluate("(()=>{const r=document.querySelector('[role=status]').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"), 'réussite hors de l\'écran'; c = [x[2] for x in S.appels if x[1] == 'message'][-1]['champs']; assert c['Total'] == '24 €' and c['Articles'] == '2 × Tarte – 21 €\n1 × Livraison – 3 €' and c['Date de retrait'] == '01/03/2027', c
    finally: SITE = vieux
@test('D14 · Écran Messages : supprimer une réservation demande quoi dire au client')
def _(p, S):
    ouvre(p, 'messages'); c = p.locator('.msg').nth(1); c.locator('[data-sup]').click(); p.locator('[data-m=annuler]').click(); p.wait_for_timeout(300); assert any(x[1] == 'supprimer_message' and x[2].get('motif') == 'annuler' for x in S.appels), 'le choix ne part pas'

@test('H3 · Commande d\'essai : étapes, panier vide et jour fermé, jusqu\'au bout ; sinon on le dit')
def _(p, S):
    F = lambda c, j: '<!doctype html><html><head><title>x</title></head><body>' + c + '<script>' + j + '</script></body></html>'
    ETAPES = F('<div id="z"></div>', """let e=1,s,h;const d=()=>{z.innerHTML=e==1?'<button>Accueil</button><button data-s>Coupe femme · 45 €</button>':e==2?'<button>Retour</button><button data-h>14:30</button>':'<button>Retour</button><form id="f"><input id="n" placeholder="Nom"><input id="t" type="tel"><button>Confirmer le rendez-vous</button></form><p id="o"></p>'};d();
      document.onclick=x=>{const b=x.target;if('s' in b.dataset){e=2;d()}else if('h' in b.dataset){e=3;d()}else if(/Retour|Accueil/.test(b.textContent)){e=1;d()}};document.onsubmit=async x=>{x.preventDefault();if(!n.value||!t.value)return;await window.Imagine.envoyer('reservation',{Nom:n.value,'Téléphone':t.value});o.textContent='Demande envoyée'}""")
    PANIER = F('<button id="c">Commander</button><button id="a">Ajouter au panier</button><p id="o"></p><form id="f" hidden><input id="t" type="tel"><button>Confirmer la commande</button></form>', "let P=0;a.onclick=()=>{P++};c.onclick=()=>{if(!P)o.textContent='Votre panier est vide';else f.hidden=false};f.onsubmit=async x=>{x.preventDefault();await window.Imagine.envoyer('commande',{'Téléphone':t.value,Articles:'1 × Tarte'});o.textContent='ok'}")
    FERME = F('<form id="f"><input type="date" id="j"><label><input type="radio" name="m" value="matin" style="display:none">Matin</label><input id="t" type="tel"><button>Envoyer ma demande</button></form><p id="o"></p>', "f.onsubmit=async x=>{x.preventDefault();const k=new Date(j.value+'T12:00').getDay();if([%s].includes(k)||!document.querySelector('[name=m]:checked')){o.textContent='Choisissez un autre jour';return}await window.Imagine.envoyer('reservation',{'Téléphone':t.value,Date:j.value});o.textContent='ok'}")
    r = essaie(p, ETAPES); assert r['arrives'] and not r['perdus'], ('étapes', r)
    r = essaie(p, PANIER); assert r['arrives'] and not r['perdus'], ('panier vide', r)
    import datetime; j4 = (datetime.date.today() + datetime.timedelta(days=4)).isoweekday() % 7; r = essaie(p, FERME % j4); assert r['arrives'], ('jour fermé', r)
    IMPOSSIBLE = FERME % '0,1,2,3,4,5,6'; r = p.evaluate("h=>controler(h).then(s=>({a:s.arrives,p:s.perdus,r:s.reste}))", IMPOSSIBLE); assert r == {'a': [], 'p': [], 'r': True}, ('doit dire que ce n\'est pas fini', r)
    S.html = IMPOSSIBLE; S.en_ligne = False; p.set_default_timeout(25000); ouvre(p, 'p/' + PID); p.locator('#valider').click(); p.get_by_text('Une vérification à faire vous-même').wait_for(); assert not fait(S, 'publier'), 'parti sans prévenir'; p.get_by_text('C\'est essayé, mettre en ligne').click(); p.get_by_text('Votre site est en ligne').first.wait_for()
@test('H2 · Mise en ligne : on demande qui édite le site, puis on continue tout seul')
def _(p, S):
    S.html = BON; S.en_ligne = False; S.sans = True; p.set_default_timeout(20000); ouvre(p, 'p/' + PID); p.locator('#valider').click(); p.locator('#mentions details[open]').wait_for(); assert not S.en_ligne
    p.fill('[data-m=nom]', 'Jo EI'); p.fill('[data-m=adresse]', '1 rue A, Lyon'); p.fill('[data-m=contact]', 'jo@ex.fr'); p.locator('#mentions button.pill').click(); p.get_by_text('Votre site est en ligne').first.wait_for(); assert S.mentions['nom'] == 'Jo EI'
    S.__init__(); S.html = BON; S.en_ligne = False; S.sans = True; ouvre(p, 'p/' + PID); p.locator('#valider').click(); p.get_by_text('Mon site est personnel').click(); p.get_by_text('Votre site est en ligne').first.wait_for(); assert S.mentions == {'particulier': True}, S.mentions
@test('H4 · Le bouton de mise à jour est bien écrit')
def _(p, S):
    p.route('**/creer*', lambda r: r.fallback()); connecte(p); src = open(os.path.join(RACINE, 'index.html'), encoding='utf8').read(); assert "mon ${mot}</button>'" not in src, 'le client lit « ${mot} »'

@test('J1 · Imagine ne se zoome pas, comme une vraie appli ; un site dans un navigateur, si')
def _(p, S):
    global SITE; vieux = SITE; SITE = LONG = '<!doctype html><html><head><title>L</title></head><body><h1>Haut</h1><div style="height:3000px">x</div></body></html>'
    c = p.context.browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2); c.route('**/*', faux(S)); c.set_default_timeout(8000)
    def doigts(q, pas):  # de vrais doigts : une liste de positions par instant
        d = c.new_cdp_session(q); q.wait_for_timeout(500); pt = lambda l: [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(l)]
        for i, l in enumerate(pas): d.send('Input.dispatchTouchEvent', {'type': 'touchMove' if i else 'touchStart', 'touchPoints': pt(l)}); q.wait_for_timeout(16)
        d.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); q.wait_for_timeout(500)
    def pince(q, y=400): doigts(q, [[(180 - k * 9, y), (210 + k * 9, y)] for k in range(14)]); return q.evaluate('visualViewport.scale')
    glisse = lambda q, x: doigts(q, [[(x, 600 - k * 20)] for k in range(20)])
    refuse = "()=>{const e=new Event('gesturestart',{cancelable:true,bubbles:true});document.body.dispatchEvent(e);return e.defaultPrevented}"
    try:
        q = c.new_page(); connecte(q); assert abs(pince(q) - 1) < .01, 'l\'accueil se zoome'; assert q.evaluate(refuse), 'iPhone : pincement pas refusé'
        S.html = LONG; q.goto(B + 'index.html?x#p/' + PID); pv = q.locator('#pv iframe, iframe#pv').first; pv.scroll_into_view_if_needed(); b = pv.bounding_box(); assert abs(pince(q, b['y'] + min(b['height'] / 2, 200)) - 1) < .01, 'l\'aperçu se zoome'
        f = next(x for x in q.frames if x != q.main_frame); assert f.evaluate(refuse), 'iPhone : aperçu pas protégé'
        q.evaluate('scrollTo(0,0)'); glisse(q, 8); assert q.evaluate('scrollY') > 50, 'on ne peut plus faire défiler'
        w = c.new_page(); w.goto(B + 's/?test'); w.frame_locator('#f').get_by_text('Haut').wait_for(); assert pince(w) > 1.5, 'les visiteurs ne peuvent plus agrandir'
        a = c.new_page(); a.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true})"); a.goto(B + 's/?test'); a.frame_locator('#f').get_by_text('Haut').wait_for(); assert abs(pince(a) - 1) < .01, 'le site installé se zoome'; assert next(x for x in a.frames if x != a.main_frame).evaluate(refuse)
        glisse(a, 195); assert next(x for x in a.frames if x != a.main_frame).evaluate('scrollY') > 50, 'le site installé ne défile plus'
    finally: SITE = vieux; c.close()

@test('J2 · Glisser le doigt change de rubrique, sauf là où il faut rester')
def _(p, S):
    c = p.context.browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2); c.route('**/*', faux(S)); c.set_default_timeout(8000); q = c.new_page(); connecte(q); q.goto(B + 'index.html?x'); q.wait_for_timeout(900); d = c.new_cdp_session(q); er = []; q.on('pageerror', lambda e: er.append(str(e)))
    def va(dx, x=None, y=300, dy=0, pas=10, attend=16):
        x = x if x is not None else (330 if dx < 0 else 60)
        for k in range(pas + 1): d.send('Input.dispatchTouchEvent', {'type': 'touchMove' if k else 'touchStart', 'touchPoints': [{'x': x + dx * k / pas, 'y': y + dy * k / pas, 'id': 0}]}); q.wait_for_timeout(attend)
        d.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); q.wait_for_timeout(500); return q.evaluate("location.hash.slice(1)+'|'+(document.querySelector('nav.bar [aria-current]')?.dataset.go||'')")
    pose = lambda h: (q.evaluate('h=>{location.hash=h}', h), q.wait_for_timeout(700))
    try:
        for veut in ('projets|projets', 'messages|messages', 'compte|compte', 'compte|compte'): r = va(-200); assert r == veut, ('vers la gauche', veut, r)
        for veut in ('messages|messages', 'projets|projets', '|creer', '|creer'): r = va(200); assert r == veut, ('vers la droite', veut, r)
        pose('projets'); n = len(S.appels); r = va(-200, 330, q.locator('.item').first.bounding_box()['y'] + 20); assert r.startswith('messages'), ('parti d\'un projet : on change de rubrique sans l\'ouvrir', r)
        pose('projets'); assert va(-40).startswith('projets'), 'petit geste'; assert va(-90, dy=300).startswith('projets'), 'geste vers le bas'; assert va(-200, 385).startswith('projets') and va(200, 5).startswith('projets'), 'le bord est au téléphone'; assert va(-200, pas=12, attend=110).startswith('projets'), 'geste lent'
        for h in ('p/' + PID, 'compte/profil', 'legal/cgv', 'baguette'): pose(h); assert va(-200).startswith(q.evaluate('location.hash.slice(1)')) and q.evaluate('location.hash.slice(1)') == h, ('on doit rester', h, q.evaluate('location.hash')); va(200); assert q.evaluate('location.hash.slice(1)') == h, ('on doit rester', h)
        pose('messages'); q.locator('.msg').first.wait_for(); q.evaluate("()=>{const t=document.createElement('textarea');t.id='essai';document.querySelector('#view').append(t);t.value='Bonjour'}"); assert va(-200).startswith('messages'), 'texte pas envoyé'; q.evaluate("document.querySelector('#essai').value=''"); q.evaluate("()=>{const g=document.createElement('dialog');g.id='g';document.body.append(g);g.showModal()}"); assert va(-200).startswith('messages'), 'fenêtre ouverte'; q.evaluate("document.querySelector('#g').remove()"); assert va(-200).startswith('compte'), 'puis on peut repartir'
        pose('projets'); q.evaluate("()=>{const r=document.createElement('div');r.id='r';r.style='overflow-x:auto;display:flex';r.innerHTML='<div style=\"flex:none;width:900px;height:120px\">x</div>';document.querySelector('#view').prepend(r)}"); y = q.locator('#r').bounding_box()['y'] + 50; assert va(-200, y=y).startswith('projets') and q.evaluate("document.querySelector('#r').scrollLeft") > 50, 'une rangée garde son défilement'
        pose('messages'); q.locator('.msg').first.wait_for(); q.locator('.ecrire textarea').first.scroll_into_view_if_needed(); q.locator('.ecrire textarea').first.focus(); q.wait_for_timeout(600); b = q.locator('.ecrire textarea').first.bounding_box(); r = va(-200, min(330, b['x'] + b['width'] - 10), b['y'] + 10); assert r.startswith('messages'), ('on écrit dans ce champ', r, b, q.evaluate('document.activeElement.className'))
        assert not er, er; assert q.evaluate('document.documentElement.scrollWidth') <= 390, 'la page déborde'
    finally: c.close()

rates = 0
with sync_playwright() as pw:
    nav = pw.chromium.launch()
    for nom, f in T:
        S, c = Etat(), nav.new_context(viewport={'width': 390, 'height': 844}); c.route('**/*', faux(S)); c.set_default_timeout(6000); p = c.new_page(); casse = []; p.on('pageerror', lambda e: casse.append(str(e)))
        try: f(p, S); assert not casse, 'erreur dans la page : ' + casse[0]; print('✓', nom)
        except Exception as e: rates += 1; print('✗', nom, '\n    ', str(e).split('\n')[0][:200])
        c.close()
    nav.close()
print(f'{len(T) - rates} réussis, {rates} ratés'); sys.exit(1 if rates else 0)
