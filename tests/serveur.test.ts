// Un test par erreur trouvée le 25/12/2026. A = première série, B = deuxième série.
import { appel, faux, fichiers, HTML, neuf, parLaPorte, personne, projet, SOURCE, sql, vraiQue } from "./outils.ts";
const configato = (await sql`select html, publie_html from projects where slug = 'configato'`)[0]; // avant le premier nettoyage
const test = (nom: string, f: () => Promise<void>) => Deno.test({ name: nom, sanitizeOps: false, sanitizeResources: false, fn: async () => { await neuf(); await f(); } });
const J = 864e5, demain = (h: string, n = 2) => new Date(Date.now() + n * J).toISOString().slice(0, 10) + "T" + h;
const rdv = (slug: string, debut: string, plus = {}) => ({ action: "message", slug, type: "reservation", champs: { Nom: "Karim", "E-mail": "karim@test.fr" }, creneau: { avec: "lea", debut, duree: 60 }, ...plus });

test("A1 · Plus de 100 demandes : les anciennes restent visibles", async () => {
  const u = await personne(), p = await projet(u);
  await sql`insert into messages(project_id, type, champs, ip_hash) select ${p.id}, 'commande', '{"Nom":"x"}', 'x' from generate_series(1, 130)`;
  const a = await appel("publier", { action: "messages" }, u); vraiQue(a.messages.length === 100 && a.suite === true, "la suite doit être annoncée", { n: a.messages.length, suite: a.suite });
  const b = await appel("publier", { action: "messages", avant: a.messages.at(-1).id }, u), vus = new Set([...a.messages, ...b.messages].map((m) => m.id));
  vraiQue(vus.size === 130 && b.suite === false, "les 130 demandes doivent être visibles", vus.size);
});

test("A2 · Rendez-vous annulé : « merci » ne rebloque pas l'heure", async () => {
  const u = await personne(), p = await projet(u), quand = demain("10:00"), pris = async () => (await appel("publier", { action: "agenda", slug: p.slug })).occupes.length;
  const r = await appel("publier", rdv(p.slug, quand)); vraiQue(r.ok && await pris() === 1, "la réservation doit passer", r);
  const [m] = await sql`select id from messages`; await appel("publier", { action: "confirmer_message", message: m.id }, u);
  await appel("publier", { action: "supprimer_message", message: m.id }, u); vraiQue(await pris() === 0, "l'heure doit se libérer");
  await appel("publier", { action: "suivi_ecrire", slug: p.slug, jeton: r.suivi, texte: "ok merci" });
  vraiQue(await pris() === 0, "l'heure doit rester libre après « merci »");
  const l = (await appel("publier", { action: "messages" }, u)).messages[0]; vraiQue(l.heure_libre && !l.confirme_le && !l.supprime_le, "la demande revient, marquée annulée", l);
  vraiQue((await appel("publier", rdv(p.slug, quand), undefined, "2.2.2.2")).ok, "un autre client doit pouvoir prendre l'heure");
  vraiQue((await appel("publier", { action: "restaurer_message", message: m.id }, u)).pris === true, "reprendre une heure déjà prise doit être signalé");
});

test("A3 · L'employé IA dit quand le prix n'est pas encore en ligne", async () => {
  const u = await personne(), p = await projet(u, { html: HTML("10", "<p>changement en attente</p>") }); await sql`insert into employes(projet, actif) values (${p.id}, true)`;
  faux.ia = () => '{"message":"C\'est fait.","gestes":[{"type":"fiche","cle":"prix_pommes","valeur":"12","direct":true}]}';
  const r = await appel("employe", { action: "parler", id: p.id, fil: [{ de: "moi", t: "Oui, confirme la tarte à 12 €" }] }, u);
  vraiQue(r.faits?.length === 1, "le prix doit être changé", r); vraiQue(/aperçu/.test(r.faits[0].texte) && r.soucis.some((x: string) => /ancienne/.test(x)), "il doit prévenir que les clients voient l'ancien prix", r);
});

test("A4 · Agenda : heure de nuit, 24 h d'un coup, abus, faux nom, total absent", async () => {
  const p = await projet(await personne()), etat = async () => (await sql`select controle from messages order by id desc limit 1`)[0].controle?.etat;
  vraiQue((await appel("publier", rdv(p.slug, demain("03:00")))).statut === 400, "3 h du matin doit être refusé");
  vraiQue((await appel("publier", rdv(p.slug, demain("10:00"), { creneau: { avec: "lea", debut: demain("10:00"), duree: 1440 } }))).statut === 400, "24 h d'un coup doit être refusé");
  await appel("publier", rdv(p.slug, demain("10:00"), { creneau: { avec: "inventee", debut: demain("10:00"), duree: 60 } })); vraiQue(await etat() === "suspect", "un nom inconnu doit être signalé");
  for (let i = 0; i < 5; i++) await appel("publier", rdv(p.slug, demain(`1${i}:00`, 3)));
  vraiQue((await appel("publier", rdv(p.slug, demain("17:00", 3)))).statut === 429, "la 7e réservation du jour doit être refusée");
  await appel("publier", { action: "message", slug: p.slug, type: "commande", champs: { Nom: "x", "E-mail": "x@test.fr", Articles: "2 × Tarte aux pommes" } }, undefined, "3.3.3.3"); vraiQue(await etat() === "absent", "une commande sans total doit être signalée");
});

test("A5 · « Signaler » prévient l'administration par e-mail", async () => {
  await personne("patron@imagine.fr", true); const p = await projet(await personne());
  await appel("publier", { action: "signaler", slug: p.slug, motif: "C'est une arnaque" });
  vraiQue(faux.mails.some((m) => m.to[0] === "patron@imagine.fr" && m.text.includes("arnaque")), "l'administration doit recevoir le motif", faux.mails);
});

test("A6 · Un compte gratuit ne dépense pas l'IA sans fin", async () => {
  const u = await personne(), p = await projet(u, { actif_jusqua: null, publie_html: null }), change = () => appel("creer", { action: "modifier", id: p.id, token: "t", demande: "change le titre" }, u);
  await sql`insert into usage_ia(project_id, modele, entree, sortie) values (${p.id}, 'claude-sonnet-5-6', 100000, 140000)`;
  const r = await change(); vraiQue(r.statut === 402 && r.payer, "au-delà du budget, on invite à payer", r); vraiQue(!faux.iaRecu.length, "l'IA ne doit pas être appelée");
  await sql`update projects set actif_jusqua = now() + interval '9 days', paye_depuis = now()`; vraiQue((await change()).statut === 200, "un client qui paie n'est pas bloqué");
});

test("A7 · Une création refusée reste comptée contre les abus", async () => {
  const u = await personne(), essai = () => appel("creer", { action: "creer", idee: "Une idée assez longue" }, u); faux.ia = () => "REFUS";
  for (let i = 0; i < 3; i++) await essai(); const n = faux.iaRecu.length, r = await essai();
  vraiQue(n === 3 && faux.iaRecu.length === 3 && r.statut === 402, "le 4e essai raté du jour doit être arrêté avant l'IA", { appels: faux.iaRecu.length, r });
});

test("A8 · Les alertes laissent de la place aux codes de connexion", async () => {
  await personne("patron@imagine.fr", true); const p = await projet(await personne("jo@test.fr")); await sql`update reglages set valeur = valeur || '{"notifs_par_jour":2}' where cle = 'limites'`;
  try {
    for (let i = 0; i < 4; i++) await appel("publier", { action: "message", slug: p.slug, type: "contact", champs: { Nom: "x" + i } });
    vraiQue(faux.mails.filter((m) => m.to[0] === "jo@test.fr").length === 2, "2 alertes au maximum", faux.mails.map((m) => m.to[0])); vraiQue(faux.mails.filter((m) => m.to[0] === "patron@imagine.fr").length === 1, "l'administration est prévenue une fois");
    await appel("publier", { action: "lien_connexion", email: "nouveau@test.fr" }); vraiQue(faux.mails.at(-1)!.to[0] === "nouveau@test.fr", "le code de connexion doit partir quand même");
  } finally { await sql`update reglages set valeur = valeur || '{"notifs_par_jour":70}' where cle = 'limites'`; }
});

test("A9 · Plusieurs personnes derrière la même connexion peuvent créer", async () => {
  faux.ia = () => HTML(); for (let i = 1; i <= 5; i++) { const r = await appel("creer", { action: "creer", idee: "Une idée assez longue" }, await personne()); vraiQue(r.fin, `la personne n° ${i} doit pouvoir créer`, r); }
});

test("A10 · La date affichée est celle du prochain paiement", async () => {
  const u = await personne(), paie = Date.now() + 20 * J; await projet(u, { abonnement: "sub_1", abonnement_statut: "active", actif_jusqua: new Date(paie + 3 * J) });
  const s = (await appel("compte", { action: "lire" }, u)).sites[0]; vraiQue(Math.abs(Date.parse(s.jusqua) - paie) < 60000, "les 3 jours de marge ne doivent pas être affichés", s.jusqua);
});

test("A11 · Un petit changement n'efface pas la bonne version", async () => {
  const u = await personne(), p = await projet(u), bonne = HTML("15");
  await sql`update projects set html = ${HTML("10", "ABÎMÉ PAR L'IA")} where id = ${p.id}`; await appel("publier", { action: "fiche", id: p.id, valeurs: { prix_pommes: "15" } }, u);
  const l = (await appel("assistant", { action: "versions", id: p.id }, u)).versions; vraiQue(l?.length === 2, "les deux versions doivent être gardées", l);
  await appel("assistant", { action: "annuler", id: p.id, version: l[1].id }, u); vraiQue((await sql`select html from projects where id = ${p.id}`)[0].html === bonne, "la bonne version doit revenir, avec le prix d'aujourd'hui");
});

test("A12 · Passage de Stripe en réel : les anciens numéros de test ne bloquent pas", async () => {
  const u = await personne(); await sql`update clients set stripe_client = 'cus_test' where user_id = ${u}`; const p = await projet(u, { abonnement: "sub_test", abonnement_statut: "active", actif_jusqua: null, publie_html: null });
  faux.stripe = (m, c) => /_test/.test(c) && !c.includes("?") ? 404 : c === "customers" ? { id: "cus_reel" } : c.startsWith("checkout/sessions") && m === "POST" ? { id: "cs_1", url: "https://payer" } : { data: [] };
  const r = await appel("paiement", { action: "payer", id: p.id }, u); vraiQue(r.url === "https://payer", "la page de paiement doit s'ouvrir", r);
  vraiQue((await sql`select stripe_client from clients where user_id = ${u}`)[0].stripe_client === "cus_reel", "le client doit avoir un nouveau numéro");
});

test("B3 · Commande envoyée deux fois : une seule arrive", async () => {
  const p = await projet(await personne()), cle = crypto.randomUUID(), c = { action: "message", cle, slug: p.slug, type: "commande", champs: { Nom: "Jo", Téléphone: "0612345678", Total: "10 €" } };
  const [a, b] = [await appel("publier", c), await appel("publier", c)]; vraiQue(a.suivi && a.suivi === b.suivi, "le même suivi doit revenir", [a, b]); vraiQue((await sql`select 1 from messages`).length === 1, "une seule commande");
  await Promise.all([1, 2, 3].map(() => appel("publier", { ...c, cle: "11111111-1111-1111-1111-111111111111" }))); vraiQue((await sql`select 1 from messages`).length === 2, "même trois envois au même instant");
  const r = rdv(p.slug, demain("10:00"), { cle: crypto.randomUUID() }); await appel("publier", r); vraiQue((await appel("publier", r)).ok, "réessayer sa propre réservation ne doit pas dire « déjà pris »");
});

test("B4 · Un changement interrompu reprend, même sur un vieux projet", async () => {
  const p = await projet(await personne(), { created_at: new Date(Date.now() - 200 * J), travail: { type: "modifier", etape: 1, debut: 0 } });
  const [j] = await sql`select command from cron.job where jobname = 'creations'`; await sql.unsafe(j.command);
  vraiQue((await sql`select corps->>'id' id from net.appels`)[0]?.id === p.id, "la tâche automatique doit reprendre le projet");
});

test("B5 · Achat d'un nom en .fr bloqué : l'administration est prévenue", async () => {
  await personne("patron@imagine.fr", true); const u = await personne(), avance = () => appel("domaine", { action: "avancer", jeton: "cle-de-test" }), etat = async (d: string) => (await sql`select etat, essais from domaines where domaine = ${d}`)[0];
  const a = await projet(u, { abonnement: "s1" }), b = await projet(u, { abonnement: "s2" }), c = await projet(u, { abonnement: "s3" }), vieux = new Date(Date.now() - 2 * 36e5);
  await sql`insert into domaines ${sql([{ projet: a.id, domaine: "annule.fr", etat: "commande", commande_ovh: 1, essais: 0, maj: vieux }, { projet: b.id, domaine: "coupe.fr", etat: "achat_lance", commande_ovh: null, essais: 0, maj: vieux }, { projet: c.id, domaine: "panne.fr", etat: "livre", commande_ovh: 3, essais: 19, maj: vieux }])}`;
  faux.ovh = (_m, x) => x.includes("/order/1/") ? "cancelled" : new Error("panne"); await avance();
  for (const d of ["annule.fr", "coupe.fr", "panne.fr"]) vraiQue(faux.mails.some((m) => m.to[0] === "patron@imagine.fr" && m.subject.includes(d)), d + " : un e-mail doit partir", faux.mails.map((m) => m.subject));
  vraiQue((await etat("coupe.fr")).etat === "a_verifier", "un achat coupé ne doit jamais être recommencé tout seul"); vraiQue((await etat("panne.fr")).etat === "livre", "une simple panne doit être réessayée");
});

test("B6 · Pas de mode d'emploi du patron sur le site public", async () => {
  vraiQue(!/ajouter mes photos|Mettre mes vraies photos|"photos"\]/.test(configato.publie_html) && configato.publie_html.includes("Tartes maison") && configato.publie_html.includes('id="infos"'), "Configato ne doit plus montrer l'aide, et garder le reste", configato.publie_html);
  vraiQue((await sql`select 1 from consignes where cle in ('creer','retouche') and texte like '%destiné au propriétaire%'`).length === 2, "l'IA doit avoir la consigne");
});

test("B7 · Lien partagé d'un site en .fr : nom, phrase et photo", async () => {
  const p = await projet(await personne(), { publie_html: HTML("10", '<img src="https://ojvtvkfuhqxzgktinoli.supabase.co/storage/v1/object/public/photos/banque/12-g.jpg">') }); await sql`insert into domaines(projet, domaine, etat) values (${p.id}, 'jo.fr', 'actif')`;
  faux.page = Deno.readTextFileSync(SOURCE + "/s/index.html"); const { SCRIPT } = await import(`file://${SOURCE}/supabase/functions/domaine/affichage.ts`), w = (await import("data:text/javascript;base64," + btoa(unescape(encodeURIComponent(SCRIPT.replaceAll("https://ojvtvkfuhqxzgktinoli.supabase.co/functions", "http://faux.supabase.co/functions")))))).default;
  const h = await (await w.fetch(new Request("https://jo.fr/"))).text(); for (const x of ['og:title" content="Tartes de Jo"', 'og:description" content="Tartes &amp; gâteaux maison"', "photos/banque/12-g.jpg", `IMAGINE_SLUG="${p.slug}"`]) vraiQue(h.includes(x), "il manque : " + x);
});

test("B8 · Outre-mer : l'heure du commerce, pas celle de Paris", async () => {
  const u = await personne(), p = await projet(u), D = Date, t = D.parse("2027-01-15T14:00:00Z"); // 10 h en Guadeloupe, 15 h à Paris
  await appel("publier", { action: "publier", id: p.id, token: "t", fuseau: "America/Guadeloupe" }, u); await sql`update projects set actif_jusqua = '2027-06-01'`;
  // deno-lint-ignore no-explicit-any
  (globalThis as any).Date = class extends D { constructor(...a: any[]) { a.length ? super(...(a as [any])) : super(t); } static now() { return t; } };
  try { const r = await appel("publier", rdv(p.slug, "2027-01-15T14:00")); vraiQue(r.ok, "14 h doit être possible quand il est 10 h sur place", r); vraiQue((await appel("publier", rdv(p.slug, "2027-01-15T09:00"))).statut === 400, "9 h est bien passé"); } finally { globalThis.Date = D; }
});

test("B9 · L'employé IA voit toutes les demandes, même anciennes", async () => {
  const u = await personne(), p = await projet(u); await sql`insert into employes(projet, actif, seul, depuis) values (${p.id}, true, true, now() - interval '200 days')`;
  const [v] = await sql`insert into messages(project_id, type, champs, ip_hash, created_at, confirme_le) values (${p.id}, 'contact', '{"Nom":"Ancien"}', 'x', now() - interval '100 days', now()) returning id`;
  await sql`insert into messages(project_id, type, champs, ip_hash, gere_jusqua) select ${p.id}, 'contact', '{"Nom":"x"}', 'x', 0 from generate_series(1, 60)`;
  vraiQue((await appel("employe", { action: "etat", id: p.id }, u)).attendent === 60, "60 demandes attendent, il doit en compter 60");
  await sql`insert into echanges(message_id, de, texte) values (${v.id}, 'client', 'Vous êtes ouverts samedi ?')`; faux.ia = () => '{"decision":"repondre","texte":"Oui, à samedi.","note":"Répondu."}';
  await appel("employe", { action: "tour", jeton: "cle-de-test" }); vraiQue((await sql`select 1 from echanges where message_id = ${v.id} and de = 'patron'`).length === 1, "il doit répondre au client de l'ancienne demande");
});

test("B10 · Changement d'adresse : l'ancien lien marche et reste réservé", async () => {
  const u = await personne(), autre = await personne(), p = await projet(u, { slug: "vieille-adresse" }), q = await projet(autre);
  await appel("publier", { action: "publier", id: p.id, token: "t", slug: "belle-adresse" }, u); vraiQue((await appel("publier", { action: "site", slug: "vieille-adresse" })).ailleurs === "belle-adresse", "l'ancien lien doit mener au nouveau");
  vraiQue((await appel("publier", { action: "publier", id: q.id, token: "t", slug: "vieille-adresse" }, autre)).statut === 409, "un autre ne doit pas pouvoir la prendre");
});

test("B11 · Carte refusée : 3 jours, un e-mail, et de quoi payer", async () => {
  const u = await personne("jo@test.fr"), p = await projet(u, { abonnement: "sub_1", abonnement_statut: "active" }), s = Math.floor(Date.now() / 1000); await sql`update clients set stripe_client = 'cus_1' where user_id = ${u}`;
  faux.stripe = (_m, c) => c.startsWith("subscriptions/") ? { id: "sub_1", status: "past_due", current_period_start: s, current_period_end: s + 30 * 86400, metadata: { projet: p.id } } : c.startsWith("billing_portal") ? { id: "bpc", url: "https://carte" } : { id: "cus_1" };
  const r = await appel("paiement", { action: "payer", id: p.id }, u), [x] = await sql`select actif_jusqua from projects where id = ${p.id}`, jours = (x.actif_jusqua - Date.now()) / J;
  vraiQue(jours > 2.9 && jours < 3.1, "le site doit rester 3 jours", jours); vraiQue(faux.mails.some((m) => m.to[0] === "jo@test.fr"), "un e-mail doit partir"); vraiQue(r.url === "https://carte", "la page pour changer de carte doit s'ouvrir", r);
});

test("B13 · On peut supprimer un seul projet, et tout ce qui va avec", async () => {
  const u = await personne(), p = await projet(u, { abonnement: "sub_1" }), reste = await projet(u), arret: string[] = []; faux.stripe = (m, c) => { arret.push(m + " " + c); return {}; };
  await sql`insert into photos(user_id, project_id, chemin) values (${u}, ${p.id}, 'a/perdue.jpg'), (${u}, ${reste.id}, 'a/gardee.jpg')`; await appel("publier", { action: "message", slug: p.slug, type: "contact", champs: { Nom: "x" } });
  vraiQue((await appel("compte", { action: "supprimer_projet", id: p.id, mot: "SUPPRIMER" }, await personne())).statut === 404, "personne d'autre ne peut le supprimer");
  const r = await appel("compte", { action: "supprimer_projet", id: p.id, mot: "SUPPRIMER" }, u); vraiQue(r.ok, "la suppression doit passer", r);
  vraiQue((await sql`select id from projects`).map((x) => x.id).join() === reste.id && !(await sql`select 1 from messages`).length, "seul l'autre projet doit rester"); vraiQue(arret.includes("DELETE subscriptions/sub_1"), "l'abonnement doit s'arrêter", arret); vraiQue(faux.effaces.join() === "a/perdue.jpg", "seules ses photos partent", faux.effaces);
});

test("B14 · Les mentions légales du commerçant arrivent sur son site", async () => {
  const u = await personne(), p = await projet(u), v = { nom: "Jo Pâtisserie", contact: "jo@test.fr" };
  vraiQue((await appel("publier", { action: "mentions", id: p.id, valeurs: { nom: "x" } }, u)).statut === 400, "un contact est obligatoire"); await appel("publier", { action: "mentions", id: p.id, valeurs: { adresse: "1 rue A", ...v } }, u);
  vraiQue((await appel("publier", { action: "site", slug: p.slug })).mentions?.nom === "Jo Pâtisserie", "le visiteur doit les recevoir");
});

test("C1 · Un site qui perd ses commandes ne part pas en ligne", async () => {
  const u = await personne(), S = (x: string) => `<!doctype html><html><head><title>x</title></head><body>${x}</body></html>`, essai = async (html: string, plus = {}) => { const p = await projet(u, { html: S(html), publie_html: null, publie_le: null }); return [await appel("publier", { action: "publier", id: p.id, token: "t", ...plus }, u), p] as const; };
  const panier = '<button>Panier</button><form><input type="email"><button>Confirmer la commande</button></form>';
  let [r, p] = await essai(panier); vraiQue(r.statut === 409 && r.reparer, "un panier qui n'envoie rien doit être arrêté", r); vraiQue(!(await sql`select publie_html h from projects where id = ${p.id}`)[0].h, "rien ne doit être en ligne");
  [r] = await essai("<p>Ceci est une démonstration</p>" + panier + "<script>Imagine.envoyer()</script>"); vraiQue(r.reparer, "une démonstration doit être arrêtée");
  [r] = await essai('<input type="tel"><button onclick="ok()">Envoyer</button>'); vraiQue(r.reparer, "un bouton sans formulaire doit être arrêté");
  for (const h of [panier + "<script>await window.Imagine.envoyer('commande',{})</script>", '<form><input type="email"><button>Écrire</button></form><script>window.Imagine.formulaire(x)</script>', "<h1>Mes photos</h1>"]) { [r] = await essai(h); vraiQue(r.ok, "un bon site doit passer : " + h.slice(0, 60), r); }
  [r, p] = await essai(panier, { sans_envoi: true }); vraiQue(r.ok, "le propriétaire peut dire qu'il n'en a pas besoin", r); vraiQue((await appel("publier", { action: "publier", id: p.id, token: "t" }, u)).ok, "et on ne lui redemande pas");
});

// ─── Causes profondes (26/12/2026) : un test par défaut du troisième passage ───
const contact = { Nom: "Jo", "E-mail": "jo@client.fr" }, commande = (slug: string, champs = {}, plus = {}) => ({ action: "message", slug, type: "commande", champs: { ...contact, Articles: "1 × Tarte aux pommes – 10 €", Total: "10 €", ...champs }, ...plus });
const employeSeul = (id: string) => sql`insert into employes(projet, actif, seul, depuis) values (${id}, true, true, now() - interval '1 day')`, tour = () => appel("employe", { action: "tour", jeton: "cle-de-test" }), OUI = () => '{"decision":"confirmer","texte":"C\'est confirmé.","note":"Confirmé."}';

test("D1 · Rendez-vous annulé par le client : plus personne ne peut le confirmer", async () => {
  const u = await personne("patron@test.fr"), p = await projet(u), quand = demain("10:00"), r = await appel("publier", rdv(p.slug, quand)), annule = (jetons: string[]) => appel("publier", { action: "message", slug: p.slug, type: "reservation", champs: { Nom: "Karim", Statut: "Annulation" }, libere: { avec: "lea", debut: quand }, jetons });
  await annule([crypto.randomUUID()]); vraiQue((await sql`select etat from messages where suivi = ${r.suivi}`)[0].etat === "demandee", "sans la clé du client, rien ne doit s'annuler"); vraiQue((await sql`select type from messages order by id desc limit 1`)[0].type === "contact", "le commerçant reçoit une demande à vérifier");
  const a = await annule([r.suivi]); vraiQue(a.ok && a.suivi === r.suivi, "c'est la même demande qui change d'état", a); const [m] = await sql`select id, etat from messages where suivi = ${r.suivi}`; vraiQue(m.etat === "annulee", "elle doit être annulée", m);
  for (const x of [{ action: "confirmer_message", texte: "C'est bon" }, { action: "etape_message", etape: "prete" }]) vraiQue((await appel("publier", { ...x, message: m.id }, u)).statut === 409, x.action + " doit être refusé");
  vraiQue((await appel("publier", { action: "employe", jeton: "cle-de-test", projet: p.id, message: m.id, texte: "Confirmé", confirme: true })).statut === 409, "l'employé non plus"); vraiQue(!faux.mails.some((x) => x.to[0] === "karim@test.fr"), "aucun « confirmé » ne part au client", faux.mails);
  let base = ""; try { await sql`update messages set confirme_le = now() where id = ${m.id}`; } catch (e) { base = (e as { code: string }).code; } vraiQue(base === "IM001", "même la base doit refuser", base);
  vraiQue((await appel("publier", { action: "restaurer_message", message: m.id }, u)).etat === "annulee", "le commerçant ne revient pas sur une annulation du client"); vraiQue((await appel("publier", rdv(p.slug, quand), undefined, "2.2.2.2")).ok, "l'heure est rendue");
  await employeSeul(p.id); await sql`delete from messages where id <> ${m.id}`; faux.ia = OUI; await tour(); vraiQue(!(await sql`select confirme_le c from messages where id = ${m.id}`)[0].c, "l'employé seul ne la touche pas");
});

test("D2 · Rendez-vous supprimé par le commerçant : le client le voit annulé et reçoit un e-mail", async () => {
  const u = await personne(), p = await projet(u), quand = demain("10:00"), r = await appel("publier", rdv(p.slug, quand)), [m] = await sql`select id from messages`, vu = async () => (await appel("publier", { action: "suivi", slug: p.slug, jetons: [r.suivi] })).demandes[0];
  await appel("publier", { action: "confirmer_message", message: m.id }, u); vraiQue((await vu()).etat === "confirmee", "confirmé d'abord");
  await appel("publier", { action: "supprimer_message", message: m.id }, u); const v = await vu(); vraiQue(v.etat === "annulee" && !v.confirme_le && v.echanges.length === 1, "le client doit lire « annulée », avec un mot", v);
  vraiQue(faux.mails.some((x) => x.to[0] === "karim@test.fr" && /annulée/.test(x.text)), "et recevoir un e-mail", faux.mails);
  const [j] = await sql`select command from cron.job where jobname = 'corbeille'`; await sql`update messages set supprime_le = now() - interval '8 days'`; await sql.unsafe(j.command); vraiQue((await vu())?.etat === "annulee", "il doit encore le lire tant que la date n'est pas passée");
  const x = await appel("publier", { action: "restaurer_message", message: m.id }, u); vraiQue(x.etat === "demandee" && (await vu()).etat === "demandee", "le commerçant peut revenir en arrière, puis reconfirmer", x);
  await appel("publier", commande(p.slug)); const [c] = await sql`select id from messages order by id desc limit 1`; faux.mails = []; await appel("publier", { action: "supprimer_message", message: c.id, motif: "faux" }, u); vraiQue(!faux.mails.length && (await sql`select etat from messages where id = ${c.id}`)[0].etat === "annulee", "une fausse demande s'annule sans e-mail");
});

test("D3 · Un tricheur ne saute pas le contrôle du prix", async () => {
  const u = await personne(), p = await projet(u); await employeSeul(p.id); faux.ia = OUI;
  const triches: [string, object, object][] = [["libere ajouté", { Articles: "5 × Tarte aux pommes", Total: "1 €" }, { libere: { avec: "lea", debut: demain("10:00") } }], ["articles dans une autre case", { "Détail": "50 × Tarte aux pommes" }, {}], ["sans total", { Total: "" }, {}], ["produit inventé", { Articles: "1 × Tarte aux pommes\n1 × Gâteau géant" }, {}]];
  for (const [nom, c, plus] of triches) { await appel("publier", commande(p.slug, c, plus)); await tour(); const [m] = await sql`select confirme_le, controle from messages order by id desc limit 1`; vraiQue(!m.confirme_le && m.controle?.etat !== "ok", nom + " : l'employé ne doit pas confirmer", m); }
  await appel("publier", commande(p.slug)); await tour(); vraiQue((await sql`select etat from messages order by id desc limit 1`)[0].etat === "confirmee", "une commande juste passe toujours");
  await appel("publier", commande(p.slug, { Total: "1 €" })); const [m] = await sql`select id from messages order by id desc limit 1`; vraiQue((await appel("publier", { action: "employe", jeton: "cle-de-test", projet: p.id, message: m.id, texte: "ok", confirme: true, auto: true })).statut === 409, "même si l'IA insiste, le serveur refuse");
});

test("D4 · Une boutique inondée ne prend pas les e-mails des autres", async () => {
  const l = []; for (let i = 0; i < 4; i++) l.push(await projet(await personne(`m${i}@test.fr`))); const v = await projet(await personne("victime@test.fr"));
  for (const [i, p] of l.entries()) for (let k = 0; k < 60; k++) await appel("publier", { action: "message", slug: p.slug, type: "contact", champs: { Nom: "x" } }, undefined, `9.9.${i}.${k % 3}`);
  faux.mails = []; await appel("publier", commande(v.slug), undefined, "5.5.5.5"); vraiQue(faux.mails.some((m) => m.to[0] === "victime@test.fr"), "la 5e boutique doit être prévenue");
});

test("D7 · Un prix changé pendant une réparation de l'IA n'est jamais perdu", async () => {
  const u = await personne(), p = await projet(u), vieux = globalThis.fetch; let fait = false; faux.ia = () => "<<<<<<< CHERCHE\n<title>Tartes de Jo</title>\n=======\n<title>Neuf</title>\n>>>>>>> REMPLACE";
  // deno-lint-ignore no-explicit-any
  globalThis.fetch = (async (a: any, o: any) => { if (String(a.url ?? a).includes("anthropic") && !fait) { fait = true; await appel("publier", { action: "fiche", id: p.id, valeurs: { prix_pommes: "99" } }, u); } return vieux(a, o); }) as typeof fetch;
  try { vraiQue((await appel("assistant", { action: "corriger", id: p.id, token: "t", erreurs: ["x"] }, u)).ok, "la réparation doit passer"); } finally { globalThis.fetch = vieux; }
  const h = (await sql`select html from projects where id = ${p.id}`)[0].html; vraiQue(h.includes("<title>Neuf</title>") && h.includes('"valeur":"99"'), "la réparation ET le nouveau prix doivent être là", h);
});

test("D8 · Une rafale de faux messages ne ferme pas la boutique", async () => {
  const p = await projet(await personne()); await sql`insert into messages(project_id, type, champs, ip_hash) select ${p.id}, 'contact', '{"Nom":"x"}', 'robot' || (g % 15) from generate_series(1, 300) g`;
  const r = await appel("publier", commande(p.slug), undefined, "5.5.5.5"); vraiQue(r.ok, "un vrai client doit passer", r); vraiQue((await sql`select douteux from messages order by id desc limit 1`)[0].douteux, "mais mis à part : l'employé ne confirme pas seul");
});

test("D9 · Wi-Fi partagé : les achats ailleurs ne comptent pas", async () => {
  const l = []; for (let i = 0; i < 8; i++) l.push(await projet(await personne())); for (let i = 0; i < 40; i++) { const r = await appel("publier", commande(l[i % 8].slug, { Nom: "c" + i })); vraiQue(r.ok, `le client n° ${i + 1} doit passer`, r); }
  vraiQue(!(await sql`select 1 from messages where douteux`).length, "et sans être mis à part");
});

test("D10 · Le paiement passe par la même porte : un site non vérifié ne part pas en ligne", async () => {
  const u = await personne("jo@test.fr"), s = Math.floor(Date.now() / 1000), bon = HTML("10", "<script>window.Imagine.formulaire(x)</script>"); await sql`update clients set stripe_client = 'cus_1' where user_id = ${u}`;
  const paye = async (change: boolean) => { const p = await projet(u, { html: bon, actif_jusqua: null, publie_html: null, publie_le: null }); vraiQue((await appel("publier", { action: "publier", id: p.id, token: "t" }, u)).payer, "il reste à payer"); if (change) await sql`update projects set html = ${HTML("10", '<button>Confirmer la commande</button>')} where id = ${p.id}`;
    faux.stripe = (_m, c) => c.startsWith("checkout/sessions/") ? { client_reference_id: u, status: "complete", metadata: { projet: p.id }, subscription: { id: "sub_" + p.id, status: "trialing", current_period_end: s + 30 * 86400, metadata: { projet: p.id } } } : {}; const r = await appel("paiement", { action: "verifier", session: "cs_1" }, u); return [r, !!(await sql`select publie_html h from projects where id = ${p.id}`)[0].h, p] as const; };
  let [r, ligne, p] = await paye(false); vraiQue(r.paye && ligne && !r.attente, "un site vérifié part en ligne tout seul", r);
  faux.mails = []; [r, ligne, p] = await paye(true); vraiQue(r.paye && !ligne && r.attente, "un site changé depuis doit attendre", r); vraiQue(faux.mails.some((m) => m.to[0] === "jo@test.fr" && /Mettre en ligne/.test(m.text)), "le commerçant est prévenu");
  await sql`update projects set html = ${bon} where id = ${p.id}`; vraiQue((await appel("publier", { action: "publier", id: p.id, token: "t" }, u)).ok, "et il le met en ligne sans repayer");
  vraiQue((await appel("publier", { action: "publier", id: p.id, token: "t", vu: "2020-01-01T00:00:00Z" }, u)).change, "une version différente de celle essayée est refusée");
  for (const f of ["publier", "paiement"]) vraiQue(Deno.readTextFileSync(`${SOURCE}/supabase/functions/${f}/envois.ts`) === Deno.readTextFileSync(`${SOURCE}/supabase/functions/publier/envois.ts`), "les deux règles doivent être identiques");
});

test("D11 · Une commande sans téléphone ni e-mail est refusée, avec le bon mot", async () => {
  const p = await projet(await personne()), essai = async (champs: object) => (await appel("publier", { action: "message", slug: p.slug, type: "commande", champs: { Nom: "Jo", Total: "10 €", ...champs } })).statut;
  vraiQue(await essai({}) === 400, "rien pour répondre"); vraiQue(await essai({ Téléphone: "06" }) === 400, "un faux numéro"); for (const c of [{ Téléphone: "06 12 34 56 78" }, { Portable: "+33 6 12 34 56 78" }, { "Vos coordonnées": "jo@test.fr" }, { Contact: "0690123456" }]) vraiQue(await essai(c) === 200, "doit passer : " + JSON.stringify(c));
  await essai({ Téléphone: "06 12 34 56 78 06 98 76 54 32", Note: "4242 4242 4242 4242" }); const [m] = await sql`select champs from messages order by id desc limit 1`; vraiQue(m.champs.Téléphone.includes("54 32") && m.champs.Note === "[numéro masqué]", "deux numéros restent lisibles, une carte est cachée", m.champs);
});

test("D12 · Page restée ouverte pendant un changement d'adresse : la commande arrive", async () => {
  const u = await personne(), p = await projet(u, { slug: "aaa-aaa" }); await appel("publier", { action: "publier", id: p.id, token: "t", slug: "bbb-bbb" }, u); vraiQue((await appel("publier", commande("aaa-aaa"))).ok, "la commande doit arriver");
});

// ─── Quatrième passage : avant la mise en service ───
test("E1 · Prix enregistré à l'instant où l'IA commence un changement : jamais perdu", async () => {
  const u = await personne(), p = await projet(u); faux.ia = () => "<<<<<<< CHERCHE\n<title>Tartes de Jo</title>\n=======\n<title>Neuf</title>\n>>>>>>> REMPLACE"; let oui = 0;
  for (let i = 0; i < 12; i++) {
    await sql`update projects set html = ${HTML("10")}, travail = null, updated_at = now() where id = ${p.id}`; await sql`truncate journal cascade`;
    const [, r] = await Promise.all([appel("creer", { action: "modifier", id: p.id, token: "t", demande: "change le titre" }, u), appel("publier", { action: "fiche", id: p.id, valeurs: { prix_pommes: "77" } }, u)]);
    if (r.ok) { oui++; const h = (await sql`select html from projects where id = ${p.id}`)[0].html; vraiQue(h.includes('"valeur":"77"'), "accepté puis perdu (essai " + i + ")", h.slice(0, 300)); }
  }
  vraiQue(oui > 0, "au moins un prix doit passer"); await sql`update projects set html = ${HTML("10")}, travail = null where id = ${p.id}`; faux.iaRecu = [];
  const l = await Promise.all([1, 2, 3].map(() => appel("creer", { action: "modifier", id: p.id, token: "t", demande: "change le titre" }, u))); vraiQue(l.filter((x) => x.statut === 409).length >= 1 || faux.iaRecu.length <= 3, "deux changements ne travaillent pas ensemble", l.map((x) => x.statut));
});

test("E2 · Un ancien téléphone déconnecté ne lit plus les clients et ne retire plus le site", async () => {
  const u = await personne(), p = await projet(u), autre = await personne(); await appel("publier", commande(p.slug)); await sql`insert into visiteurs(project_id, pseudo, sel, mdp) values (${p.id}, 'Zoé', 'x', 'x')`;
  for (const qui of [undefined, autre]) {
    vraiQue(!(await appel("publier", { action: "messages", projets: [{ id: p.id, token: "t" }] }, qui)).messages.length, "aucun message ne doit sortir");
    vraiQue((await appel("publier", { action: "retirer", id: p.id, token: "t" }, qui)).statut === 401 && (await sql`select publie_html h from projects where id = ${p.id}`)[0].h, "le site doit rester");
    vraiQue((await appel("donnees", { op: "admin_lister", id: p.id, token: "t" }, qui)).statut === 401, "les membres non plus"); vraiQue((await appel("assistant", { action: "corriger", id: p.id, token: "t", erreurs: ["x"] }, qui)).statut >= 401, "ni l'IA");
  }
  vraiQue((await appel("publier", { action: "messages", projets: [{ id: p.id, token: "t" }] }, u)).messages.length === 1 && (await appel("donnees", { op: "admin_lister", id: p.id, token: "t" }, u)).r.membres === 1, "le propriétaire garde tout"); vraiQue((await appel("publier", { action: "retirer", id: p.id, token: "t" }, u)).ok, "et peut retirer");
});

test("E3 · Un envoi géant ne remplit pas la base", async () => {
  const p = await projet(await personne()), c: Record<string, string> = { ...contact }; for (let i = 0; i < 28; i++) c["champ " + i] = "x".repeat(3000);
  vraiQue((await appel("publier", commande(p.slug, c))).statut === 400, "90 000 lettres doivent être refusées"); vraiQue((await appel("publier", commande(p.slug, { Message: "x".repeat(2500) }))).ok, "un long message normal passe");
});

test("E4 · Un rendez-vous terminé ne s'annule plus depuis le téléphone du client", async () => {
  const u = await personne(), p = await projet(u), quand = demain("10:00"), r = await appel("publier", rdv(p.slug, quand)), [m] = await sql`select id from messages`; await appel("publier", { action: "etape_message", message: m.id, etape: "terminee" }, u);
  vraiQue((await appel("publier", { action: "message", slug: p.slug, type: "reservation", champs: { Statut: "Annulation" }, libere: { avec: "lea", debut: quand }, jetons: [r.suivi] })).statut === 409 && (await sql`select etat from messages where id = ${m.id}`)[0].etat === "terminee", "il doit rester terminé");
});

test("E5 · Changement d'adresse : les comptes et les partages d'une page ouverte marchent encore", async () => {
  const u = await personne(), p = await projet(u, { slug: "aaa-aaa" }); await appel("publier", { action: "publier", id: p.id, token: "t", slug: "bbb-bbb" }, u);
  vraiQue((await appel("donnees", { slug: "aaa-aaa", op: "lister", collection: "avis" })).statut === 200, "les avis"); vraiQue((await appel("partage", { slug: "aaa-aaa", op: "creer", etat: { l: [] } })).r?.code, "le partage");
});

test("E6 · La copie de mes données contient toutes les demandes, pas les 1000 premières", async () => {
  const u = await personne(), p = await projet(u); await sql`insert into messages(project_id, type, champs, ip_hash) select ${p.id}, 'contact', '{"Nom":"x"}', 'x' from generate_series(1, 1203)`;
  const r = await appel("compte", { action: "donnees" }, u); vraiQue(r.messages.length === 1203, "il doit y en avoir 1203", r.messages.length);
});

test("E7 · Une photo posée ou un prix rempli après la vérification ne bloque pas la mise en ligne payée", async () => {
  const { empreinte } = await import(`file://${SOURCE}/supabase/functions/paiement/envois.ts`), h = (prix: string, img: string, b = "") => HTML(prix, `<img src="${img}">${b}<script>window.Imagine.formulaire(x)</script>`), a = await empreinte(h("", "banque://apple-pie/paysage"));
  vraiQue(a === await empreinte(h("12", "https://abc.supabase.co/storage/v1/object/public/photos/banque/12-g.jpg")), "même site"); vraiQue(a !== await empreinte(h("12", "banque://apple-pie", "<button>Commander</button>")), "un bouton de plus : autre site");
});

test("E8 · 20 noms de domaine en attente n'en bloquent pas un autre", async () => {
  const u = await personne(); for (let i = 0; i < 9; i++) { const p = await projet(u, { abonnement: "s" + i }); await sql`insert into domaines(projet, domaine, etat, commande_ovh, maj) values (${p.id}, ${"nom" + i + ".fr"}, 'commande', ${i + 1}, now() - interval '10 minutes' + ${i} * interval '1 second')`; }
  faux.ovh = (_m, c) => c.includes("/order/9/") ? "delivered" : "checking"; await appel("domaine", { action: "avancer", jeton: "cle-de-test" }); vraiQue((await sql`select etat from domaines where domaine = 'nom8.fr'`)[0].etat !== "commande", "le 9e doit avancer");
});

test("F1 · Le commerçant lit toujours le vrai jour et la vraie heure d'un rendez-vous", async () => {
  const p = await projet(await personne()), quand = demain("10:00", 5), j = new Date(quand + "Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }), essai = async (champs: object, debut: string) => { const r = await appel("publier", { ...rdv(p.slug, debut), champs: { ...contact, ...champs }, creneau: { avec: "lea", debut, duree: 60 } }, undefined, crypto.randomUUID()); vraiQue(r.ok, "doit passer", r); return (await sql`select champs from messages order by id desc limit 1`)[0].champs; };
  const a = await essai({}, quand); vraiQue(a.Date?.includes(j) && a.Heure?.startsWith("10:00"), "oubliés par le site", a);
  const b = await essai({ Date: j, Heure: "11h" }, quand.replace("T10", "T11")); vraiQue(!b["Créneau réservé"], "déjà écrits : pas de doublon", b);
  const c = await essai({ Date: "demain", Heure: "9h" }, quand.replace("T10", "T14")); vraiQue(c["Créneau réservé"]?.includes("14:00"), "écrits faux : le vrai moment est ajouté", c);
});

test("F2 · Une commande livrée et juste n'est pas prise pour une triche", async () => {
  const h = HTML().replace('"valeur":"10"}', '"valeur":"10"},{"cle":"l","label":"Livraison","type":"prix","valeur":"5"},{"cle":"b","label":"Bûche glacée","type":"prix","valeur":"30"}'), p = await projet(await personne(), { html: h, publie_html: h }), etat = async (c: object) => { await appel("publier", commande(p.slug, c)); return (await sql`select controle from messages order by id desc limit 1`)[0].controle?.etat; };
  vraiQue(await etat({ Mode: "Livraison", "Adresse de livraison": "3 rue X", Message: "la tarte aux pommes bien cuite svp", Articles: "1 × Tarte aux pommes – 10 €\n1 × Livraison – 5 €", Total: "15 €" }) === "ok", "livraison normale"); vraiQue(await etat({ Message: "et une bûche glacée aussi" }) === "inconnu", "un autre produit cité doit être vérifié");
});

test("F3 · Triple clic sur « Confirmer » : un seul message au client", async () => {
  const u = await personne(), p = await projet(u); await appel("publier", commande(p.slug)); const [m] = await sql`select id from messages`; faux.mails = [];
  await Promise.all([1, 2, 3].map(() => appel("publier", { action: "confirmer_message", message: m.id, texte: "Confirmé" }, u))); vraiQue((await sql`select 1 from echanges`).length === 1 && faux.mails.length === 1, "un seul", { mails: faux.mails.length });
});

test("F4 · Une saisie abîmée ne fait jamais tomber le serveur", async () => {
  const u = await personne(), p = await projet(u), Z = String.fromCharCode(0), r = await appel("publier", commande(p.slug, { Message: "a" + Z + "b", ["c" + Z]: "d", Note: "le texte \\u0000 écrit" })); vraiQue(r.ok, "la commande passe", r);
  const [m] = await sql`select champs from messages`; vraiQue(m.champs.Message === "ab" && m.champs.c === "d" && m.champs.Note.includes("u0000"), "nettoyée, sans toucher au reste", m.champs);
  vraiQue((await appel("partage", { slug: p.slug, op: "creer", etat: { a: "x" + Z } })).r?.code, "le partage"); for (const n of [1e20, {}, "x", -1, null]) vraiQue((await appel("publier", { action: "confirmer_message", message: n }, u)).statut === 404, "numéro absurde");
});

// ─── Erreurs GRAVES (26/12/2026) ───
const depense = (projet: string, dollars: number, quand = "0 days") => sql`insert into usage_ia(project_id, modele, entree, sortie, created_at) values (${projet}, 'claude-sonnet-5-6', 0, ${Math.round(dollars * 1e5)}, now() - ${quand}::interval)`;
test("G1 · L'IA d'un abonné ne coûte jamais plus que ce que ses 5 € laissent", async () => {
  const u = await personne("jo@test.fr"), p = await projet(u, { paye_depuis: new Date(Date.now() - 90 * J) }), parle = () => appel("assistant", { action: "discuter", id: p.id, token: "t", fil: [{ de: "moi", t: "salut" }] }, u); faux.ia = () => '{"message":"ok","decision":"repondre","texte":"Bonjour","note":"x"}';
  await depense(p.id, 1.4); await depense(p.id, 300, "40 days"); vraiQue((await parle()).statut === 200, "sous la limite, l'ancien mois ne compte plus"); await depense(p.id, 0.2); faux.iaRecu = [];
  const r = await parle(); vraiQue(r.statut === 402 && /30 jours/.test(r.erreur), "au-delà, on s'arrête avec le bon mot", r); vraiQue((await appel("creer", { action: "modifier", id: p.id, token: "t", demande: "change le titre" }, u)).statut === 402, "changer aussi"); vraiQue((await appel("creer", { action: "creer", idee: "Un autre site complet" }, u)).statut === 402, "créer aussi"); vraiQue((await appel("assistant", { action: "corriger", id: p.id, token: "t", erreurs: ["x"] }, u)).statut === 429, "réparer aussi");
  await sql`insert into employes(projet, actif, seul, depuis) values (${p.id}, true, true, now() - interval '1 day')`; vraiQue((await appel("employe", { action: "parler", id: p.id, fil: [{ de: "moi", t: "coucou" }] }, u)).statut === 429, "l'employé aussi");
  await appel("publier", commande(p.slug)); await tour(); const [m] = await sql`select gere_decision from messages`; vraiQue(m.gere_decision === "laisser" && !faux.iaRecu.length, "la commande d'un inconnu est laissée au commerçant, sans payer l'IA", m);
  vraiQue((await appel("publier", { action: "fiche", id: p.id, valeurs: { prix_pommes: "12" } }, u)).ok, "ses prix restent modifiables"); await projet(u, { paye_depuis: new Date(Date.now() - 90 * J) }); vraiQue((await parle()).statut === 200, "deux sites payés : deux budgets");
  await sql`insert into usage_ia(user_id, modele, entree, sortie) values (${u}, 'claude-sonnet-5-6', 0, 200000)`; vraiQue((await parle()).statut === 402, "les idées sans projet comptent aussi"); await sql`update clients set admin = true where user_id = ${u}`; vraiQue((await parle()).statut === 200, "l'administrateur n'est pas limité");
});

test("G1b · Premier mois plus large, et il ne pèse pas sur le deuxième", async () => {
  const u = await personne(), p = await projet(u, { paye_depuis: new Date(Date.now() - 10 * J) }), parle = async () => (await appel("assistant", { action: "discuter", id: p.id, token: "t", fil: [{ de: "moi", t: "salut" }] }, u)).statut; faux.ia = () => '{"message":"ok"}';
  await depense(p.id, 1.4, "12 days"); await depense(p.id, 4.5, "5 days"); vraiQue(await parle() === 200, "35 € payés : 5 $ le premier mois, l'essai d'avant ne compte pas"); await depense(p.id, 0.6, "5 days"); vraiQue(await parle() === 402, "puis on s'arrête");
  await sql`update projects set paye_depuis = now() - interval '31 days'`; vraiQue(await parle() === 200, "au 31e jour, il repart à neuf"); await depense(p.id, 1.6); vraiQue(await parle() === 402, "avec la limite normale");
});

test("G1c · Les essais gratuits ont un plafond par jour, sans gêner ceux qui paient", async () => {
  const a = await personne(), b = await personne(), c = await personne(), pa = await projet(a, { actif_jusqua: null }), pc = await projet(c, { paye_depuis: new Date() }), cree = (u: string) => appel("creer", { action: "creer", idee: "Une idée assez longue" }, u); faux.ia = () => HTML();
  await depense(pa.id, 0.9); vraiQue((await cree(b)).fin, "sous le plafond"); await depense(pa.id, 0.2); const d = await personne(), r = await cree(d); vraiQue(r.statut === 402 && /demain/.test(r.erreur) && !r.payer, "au-delà, demain", r); vraiQue((await cree(c)).fin, "le client qui paie passe"); await depense(pc.id, 3); await sql`delete from usage_ia where project_id = ${pa.id}`; vraiQue((await cree(d)).fin, "ce que dépense un abonné ne ferme pas les essais");
});

test("G2 · Codes de connexion : personne ne peut vider les e-mails ni bloquer un compte", async () => {
  const code = (email: string, ip: string) => appel("publier", { action: "lien_connexion", email }, undefined, ip), vieillit = () => sql`update envois set created_at = created_at - interval '61 minutes'`; let n = 0;
  await personne("cible@test.fr");
  for (let h = 0; h < 12; h++) { for (let i = 0; i < 20; i++) if ((await code(`x${h}-${i}@test.fr`, "6.6.6.6")).ok) n++; await vieillit(); } vraiQue(n === 25, "25 par jour depuis une connexion", n);
  for (let c = 0; c < 6; c++) for (let i = 0; i < 12; i++) await code(`y${c}-${i}@test.fr`, "7.7.7." + c); vraiQue(faux.mails.length === 40, "40 adresses inconnues par jour au plus", faux.mails.length);
  vraiQue((await code("inconnue@test.fr", "8.8.8.8")).repli === true, "au-delà : l'e-mail de secours, jamais un refus"); vraiQue((await code("cible@test.fr", "8.8.8.8")).code, "un compte existant reçoit toujours son code");
  for (let i = 0; i < 8; i++) { await sql`update envois set created_at = created_at - interval '50 seconds'`; await code("cible@test.fr", "9.9.9.9"); } vraiQue((await code("cible@test.fr", "1.2.3.4")).code, "un inconnu qui insiste ne bloque pas le vrai propriétaire");
  vraiQue((await code("cible@test.fr", "1.2.3.4")).statut === 429, "deux clics de suite : un seul e-mail");
});

test("G3 · Nom en .fr : renouvelé si le client paie, arrêté sinon, et jamais en silence", async () => {
  await personne("patron@test.fr", true); const u = await personne("jo@test.fr"), a = await projet(u), b = await projet(u, { actif_jusqua: new Date(Date.now() - J) }), chez: Record<string, boolean> = { "a.fr": true, "b.fr": true }, avance = () => appel("domaine", { action: "avancer", jeton: "cle-de-test" }), etat = async (d: string) => (await sql`select renouvelle from domaines where domaine = ${d}`)[0].renouvelle; let casse = false, puts = 0;
  await sql`insert into domaines(projet, domaine, etat) values (${a.id}, 'aaa.fr', 'actif'), (${b.id}, 'bbb.fr', 'actif')`; Object.assign(chez, { "aaa.fr": true, "bbb.fr": true });
  const vieux = globalThis.fetch;
  // deno-lint-ignore no-explicit-any
  globalThis.fetch = (async (x: any, o: any) => { const s = String(x.url ?? x), m = s.match(/domain\/(aaa\.fr|bbb\.fr)\/serviceInfos/); if (!m) return vieux(x, o); if (o?.method === "PUT") { puts++; if (casse) return new Response('{"message":"non"}', { status: 403 }); chez[m[1]] = JSON.parse(o.body).renew.automatic; return new Response("null"); } return new Response(JSON.stringify({ expiration: "2027-06-01", renew: { automatic: chez[m[1]], deleteAtExpiration: false, forced: false, period: 12 } })); }) as typeof fetch;
  try {
    await avance(); vraiQue(chez["aaa.fr"] && !chez["bbb.fr"] && await etat("aaa.fr") === true && await etat("bbb.fr") === false && puts === 1, "payé renouvelé, arrêté non", { chez, puts }); vraiQue(faux.mails.filter((m) => m.to[0] === "jo@test.fr" && m.text.includes("bbb.fr")).length === 1, "le client est prévenu une fois");
    await avance(); vraiQue(puts === 1 && faux.mails.length === 1, "rien n'est refait"); await sql`update projects set actif_jusqua = now() + interval '30 days' where id = ${b.id}`; await avance(); vraiQue(chez["bbb.fr"] === true, "il revient : de nouveau renouvelé");
    casse = true; await sql`update projects set actif_jusqua = now() - interval '1 day' where id = ${b.id}`; await avance(); await avance(); vraiQue(faux.mails.filter((m) => m.to[0] === "patron@test.fr" && /à la main/.test(m.text)).length === 1, "si OVH refuse, l'administration est prévenue, une fois", faux.mails.map((m) => m.subject));
    const [j] = await sql`select command from cron.job where jobname = 'domaines'`; await sql`update domaines set maj = now() - interval '7 hours'`; await sql.unsafe(j.command); vraiQue((await sql`select 1 from net.appels`).length === 1, "la tâche automatique se réveille");
  } finally { globalThis.fetch = vieux; }
});

test("H1 · Jamais deux rendez-vous à la même heure, même « sans préférence »", async () => {
  const p = await projet(await personne()), h = (t: string, avec: string, plus = {}) => appel("publier", rdv(p.slug, demain(t), { champs: { Nom: t + avec, "E-mail": "k@test.fr" }, creneau: { avec, debut: demain(t), duree: 60 }, ...plus }));
  vraiQue((await h("10:00", "lea")).ok, "Léa à 10 h"); const r = await h("10:30", ""); vraiQue(r.statut === 409 && /avec qui/.test(r.erreur), "sans préférence, à cheval sur Léa : on demande de choisir", r);
  const s = await h("14:00", ""); vraiQue(s.ok, "sans préférence, heure libre"); vraiQue((await h("14:30", "lea")).statut === 409, "Léa ne peut plus être prise en même temps"); vraiQue((await h("11:00", "")).ok, "juste après, c'est libre");
  const l = await Promise.all([h("16:00", "lea"), h("16:00", ""), h("16:30", "lea"), h("16:15", "")]); vraiQue(l.filter((x) => x.ok).length === 1, "quatre en même temps : un seul passe", l.map((x) => x.statut));
  // Annulé puis repris : l'heure a pu être donnée entre-temps
  const [m] = await sql`select message_id id from creneaux where avec = '' and debut = ${demain("14:00")}::text::timestamp`; await sql`update messages set annule_le = now(), annule_par = 'patron' where id = ${m.id}`; vraiQue((await h("14:00", "lea")).ok, "l'heure annulée est rendue");
  const [k] = await sql`select reprendre_creneau(${m.id}) ok`; vraiQue(k.ok === false, "on ne reprend pas une heure déjà donnée"); const [n] = await sql`select count(*)::int n from creneaux a join creneaux b on a.id < b.id and a.projet = b.projet and not a.libre and not b.libre and tsrange(a.debut, a.fin) && tsrange(b.debut, b.fin)`; vraiQue(n.n === 0, "aucun chevauchement en base", n);
});

test("H2 · Pas de première mise en ligne sans dire qui édite le site", async () => {
  const u = await personne(), p = await projet(u, { publie_html: null, publie_le: null, mentions: null }), va = () => appel("publier", { action: "publier", id: p.id, token: "t" }, u), dit = (valeurs: object) => appel("publier", { action: "mentions", id: p.id, valeurs }, u);
  const r = await va(); vraiQue(r.statut === 409 && r.mentions, "on le demande", r); vraiQue((await dit({ nom: "Jo", contact: "jo@ex.fr" })).statut === 400, "l'adresse est obligatoire"); vraiQue((await dit({ nom: "Jo", adresse: "1 rue A", contact: "jo@ex.fr" })).ok !== false && (await va()).ok, "puis ça passe");
  const q = await projet(u, { publie_html: null, publie_le: null, mentions: null }); await appel("publier", { action: "mentions", id: q.id, valeurs: { particulier: true } }, u); vraiQue((await appel("publier", { action: "publier", id: q.id, token: "t" }, u)).ok, "un site personnel passe");
  const v = await projet(u, { mentions: null }); vraiQue((await appel("publier", { action: "publier", id: v.id, token: "t" }, u)).ok, "un site déjà ouvert n'est pas bloqué");
});

const S = (b: object) => appel("sauvegarde", { jeton: "cle-de-test", ...b }), dit = (d: Date | number) => new Date(d).toISOString().slice(0, 10), ilya = (n: number) => dit(Date.now() - n * J), deQui = (a: string) => [...fichiers.keys()].filter((n) => n.startsWith(a + "-2")).sort();
const contenu = async (n: string) => JSON.parse(await new Response(new Blob([fichiers.get(n)! as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
const range = async (n: string, o: unknown) => fichiers.set(n, new Uint8Array(await new Response(new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()));
const familles = async (de: number, a: number) => { await sql`insert into minimalin.familles(code_hash, data) select 'h' || g, jsonb_build_object('n', g) from generate_series(${de}::int, ${a}::int) g`; }, combien = async () => (await sql`select count(*)::int n from minimalin.familles`)[0].n;

test("G4 · Copie de secours : tout revient après un effacement, rien n'est écrasé", async () => {
  fichiers.clear(); const u = await personne(), p = await projet(u, { slug: "aaa-aaa" }), q = await projet(u); vraiQue((await appel("sauvegarde", { action: "copier" })).statut === 403 && (await appel("sauvegarde", { action: "menage" })).statut === 403, "interdit sans la clé");
  await appel("publier", rdv(p.slug, demain("10:00"))); await appel("publier", commande(q.slug)); await sql`insert into messages(project_id, type, champs, ip_hash) select ${p.id}, 'contact', '{"Nom":"x"}', 'x' from generate_series(1, 450)`; const [m0] = await sql`select id from messages order by id limit 1`; await appel("publier", { action: "repondre_message", message: m0.id, texte: "Bonjour" }, u);
  const compte = async () => (await sql`select (select count(*) from projects) p, (select count(*) from messages) m, (select count(*) from echanges) e, (select count(*) from creneaux) c`)[0], avant = JSON.stringify(await compte());
  const r = await S({ action: "copier" }), nom = r.faites.imagine.nom; vraiQue(r.ok && r.faites.imagine.lignes.messages === 452, "copie complète", r); const brut = JSON.stringify(await contenu(nom)); vraiQue(!brut.includes("cle-de-test") && !brut.includes('"secret"'), "aucune clé secrète dedans");
  await sql`delete from projects`; const x = await S({ action: "remettre", nom, projet: p.id }); vraiQue(x.remis.projects === 1 && x.remis.messages === 451, "un seul projet peut revenir", x); await S({ action: "remettre", nom }); vraiQue(JSON.stringify(await compte()) === avant, "tout est revenu", [avant, await compte()]);
  await sql`update projects set title = 'Changé depuis' where id = ${p.id}`; await S({ action: "remettre", nom }); vraiQue((await sql`select title from projects where id = ${p.id}`)[0].title === "Changé depuis" && JSON.stringify(await compte()) === avant, "rien n'est écrasé ni doublé"); vraiQue((await appel("publier", rdv(p.slug, demain("10:00")), undefined, "2.2.2.2")).statut === 409, "l'heure réservée est de nouveau bloquée");
});

test("G5 · Un fichier par appli, remis séparément ; une appli en panne n'empêche pas les autres", async () => {
  fichiers.clear(); const u = await personne(); await sql`insert into melodie_comptes values (${u}, 60, '{a,b}')`; await sql`insert into melodie_mouvements(user_id, delta) values (${u}, 5), (${u}, -2)`; await sql`insert into melodie_commandes(recette) values ('{"t":"é"}')`; await familles(1, 450);
  const etat = async () => JSON.stringify((await sql`select (select md5(string_agg(x::text, '|' order by x::text)) from melodie_mouvements x) m, (select md5(string_agg(x::text, '|')) from melodie_comptes x) c, (select md5(string_agg(x::text, '|')) from melodie_commandes x) o`)[0]), avant = await etat();
  const r = await S({ action: "copier" }); vraiQue(r.ok && r.faites.minimalin.lignes["minimalin.familles"] === 450 && r.faites.melodie.lignes.melodie_mouvements === 2, "tout est copié", r);
  vraiQue(!("minimalin.familles" in await contenu(r.faites.imagine.nom)) && !("minimalin.familles" in await contenu(r.faites.melodie.nom)), "les familles ne sont que dans leur fichier");
  await sql`delete from melodie_mouvements`; await sql`delete from melodie_comptes`; await sql`delete from melodie_commandes`; await S({ action: "remettre", nom: r.faites.imagine.nom }); vraiQue((await sql`select count(*)::int n from melodie_comptes`)[0].n === 0, "remettre Imagine ne touche pas aux autres"); await S({ action: "remettre", nom: r.faites.melodie.nom, accident: true }); vraiQue(await etat() === avant, "Mélodie revient à l'identique");
  await sql`alter table melodie_taches rename to melodie_taches_x`; await sql`notify pgrst, 'reload schema'`; faux.mails.length = 0; await sql`update clients set admin = true where user_id = ${u}`;
  try { await new Promise((r) => setTimeout(r, 1100)); const k = await S({ action: "copier" }); vraiQue(k.statut === 500 && deQui("imagine").length === 2 && deQui("minimalin").length === 2 && deQui("melodie").length === 1 && faux.mails.some((m) => /melodie/.test(JSON.stringify(m))), "les autres sont copiées et on prévient", [k, [...fichiers.keys()], faux.mails.length]); }
  finally { await sql`alter table melodie_taches_x rename to melodie_taches`; await sql`notify pgrst, 'reload schema'`; for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 400)); if ((await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/melodie_taches", { headers: { authorization: "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") } })).status === 200) break; } }
});

test("G6 · 7 jours selon la date, même après des nuits ratées ; la dernière copie réussie d'Imagine et de Mélodie reste", async () => {
  fichiers.clear(); const mets = (jours: number[]) => { for (const n of jours) for (const a of ["imagine", "melodie", "minimalin"]) fichiers.set(`${a}-${ilya(n)}T02-41-00.json.gz`, new Uint8Array([1])); };
  // Une nuit sur deux a raté : par nombre, on garderait 14 jours ; par date, 7
  mets([14, 12, 10, 8, 7, 6, 4, 2, 0]); let r = await S({ action: "menage" }); vraiQue(r.ok, "ménage", r); for (const a of ["imagine", "melodie", "minimalin"]) vraiQue(JSON.stringify(deQui(a).map((n) => n.slice(a.length + 1, a.length + 11))) === JSON.stringify([6, 4, 2, 0].map(ilya)), "il reste les 7 derniers jours de " + a, deQui(a));
  // Plus aucune copie depuis 20 jours
  fichiers.clear(); mets([40, 30, 20]); await S({ action: "menage" }); vraiQue(deQui("imagine").length === 1 && deQui("imagine")[0].includes(ilya(20)) && deQui("melodie").length === 1, "la dernière reste, même vieille", [...fichiers.keys()]); vraiQue(deQui("minimalin").length === 0, "les familles partent toujours");
  // Une copie coupée en route n'est pas une copie réussie, et ne fait pas partir la bonne
  faux.panneSeau = (m) => m === "COUPE"; r = await S({ action: "copier" }); vraiQue(r.statut === 500 && deQui("imagine").filter((n) => !n.endsWith(".attente")).join().includes(ilya(20)), "la bonne est toujours là", [...fichiers.keys()]); await S({ action: "menage" }); vraiQue(deQui("imagine").some((n) => n.includes(ilya(20)) && !n.endsWith(".attente")), "après le ménage aussi");
  faux.panneSeau = () => false; fichiers.set(`minimalin-${ilya(1)}T02-41-00.json.gz.attente`, new Uint8Array([1])); await new Promise((r) => setTimeout(r, 1100)); await S({ action: "copier" }); await S({ action: "menage" }); vraiQue(!deQui("imagine").join().includes(ilya(20)) && deQui("imagine").some((n) => n.includes(ilya(0)) && !n.endsWith(".attente")), "une nouvelle réussie : la vieille peut partir", [...fichiers.keys()]); vraiQue(!deQui("minimalin").some((n) => n.includes(ilya(1))), "un brouillon de familles ne traîne pas");
  // Un effacement qui rate se voit, et n'empêche pas le reste
  fichiers.clear(); mets([9, 8, 0]); faux.panneSeau = (m, n) => m === "DELETE" && n.startsWith("melodie"); r = await S({ action: "menage" }); vraiQue(r.statut === 500 && r.rates.length === 1 && deQui("minimalin").length === 1, "on le sait, et les familles sont parties", r);
});

test("G7 · Les anciennes copies mélangées sont séparées, et leurs familles partent à leur date", async () => {
  fichiers.clear(); const u = await personne(), p = await projet(u); await familles(1, 3); const r = await S({ action: "copier" }), [a, b, c] = await Promise.all(["imagine", "melodie", "minimalin"].map((x) => contenu(r.faites[x].nom)));
  fichiers.clear(); for (const n of [9, 3]) await range(ilya(n) + ".json.gz", { ...a, ...b, ...c }); await S({ action: "menage" });
  vraiQue(![...fichiers.keys()].some((n) => /^\d/.test(n)) && deQui("minimalin").length === 1 && deQui("minimalin")[0].includes(ilya(3)), "séparées, les familles de 9 jours sont parties", [...fichiers.keys()]); vraiQue(!JSON.stringify(await contenu(deQui("imagine")[0])).includes("minimalin"), "plus de familles avec Imagine");
  await sql`delete from projects`; await S({ action: "remettre", nom: deQui("imagine")[0] }); vraiQue((await sql`select id from projects`)[0]?.id === p.id, "elle se remet toujours");
});

test("G8 · Une famille effacée ne revient jamais d'une ancienne copie", async () => {
  fichiers.clear(); await familles(1, 10); await sql`update minimalin.familles set maj = now() - interval '2 years' where code_hash = 'h2'`; const nom = (await S({ action: "copier" })).faites.minimalin.nom, remets = async (plus = {}) => (await S({ action: "remettre", nom, ...plus })).remis["minimalin.familles"];
  await sql`select minimalin_supprimer('h1')`; await sql`select minimalin.menage()`; vraiQue(await combien() === 8, "un parent et le ménage ont effacé"); vraiQue(await remets() === 0 && await combien() === 8, "rien ne revient");
  // Accident : quelqu'un vide la table à la main
  await sql`delete from minimalin.familles where code_hash in ('h3', 'h4')`; await sql`truncate minimalin.familles`; vraiQue(await remets() === 0, "sans le dire, rien ne revient"); vraiQue(await remets({ accident: true }) === 8 && await combien() === 8, "accident déclaré : les 8 reviennent"); vraiQue(!(await sql`select 1 from minimalin.familles where code_hash in ('h1', 'h2')`).length, "mais jamais celles effacées par un parent ou par le ménage");
  // Effacée par un parent après être revenue d'un accident
  await sql`select minimalin_supprimer('h5')`; vraiQue(await remets({ accident: true }) === 0, "le choix du parent passe toujours devant");
  // La base est perdue avec sa liste : la liste gardée avec les copies suffit
  await S({ action: "menage" }); await sql`alter table minimalin.familles disable trigger all`; await sql`delete from minimalin.familles`; await sql`alter table minimalin.familles enable trigger all`; await sql`delete from public.effaces`; vraiQue(await remets({ accident: true }) === 7 && !(await sql`select 1 from minimalin.familles where code_hash in ('h1', 'h2', 'h5')`).length, "base perdue : 7 reviennent, pas les 3 effacées", await combien());
  const liste = new TextDecoder().decode(fichiers.get("effaces.json")); vraiQue(!/h\d|data|"n"/.test(liste), "la liste ne dit rien sur la famille", liste.slice(0, 200));
  // Mini Malin ajoute une colonne après la copie
  await sql`alter table minimalin.familles add column neuve int not null default 7`; try { await sql`alter table minimalin.familles disable trigger all`; await sql`delete from minimalin.familles`; await sql`alter table minimalin.familles enable trigger all`; vraiQue(await remets({ accident: true }) === 7, "une ancienne copie se remet quand même"); } finally { await sql`alter table minimalin.familles drop column neuve`; }
});

// Un compte complet : connexion, profil, photo, projet, crédits Mélodie
const complet = async (email: string) => {
  const u = await personne(email), p = await projet(u, { slug: email.split("@")[0] + "-x" }); await sql`insert into auth.identities(user_id, provider_id, identity_data) values (${u}, ${u}, ${sql.json({ sub: u, email })})`; await sql`update clients set nom = 'Lina', telephone = '0600000000', photo = ${"https://x.supabase.co/storage/v1/object/public/photos/compte/" + u + ".jpg"} where user_id = ${u}`;
  await sql`insert into photos(user_id, project_id, chemin) values (${u}, ${p.id}, ${u + "/a.jpg"})`; await sql`insert into storage.objects values ('photos', ${u + "/a.jpg"}), ('photos', ${"compte/" + u + ".jpg"})`; await sql`insert into melodie_comptes values (${u}, 60, '{}')`; await sql`insert into melodie_mouvements(user_id, delta) values (${u}, 60)`; await sql`insert into melodie_taches values (${u}, 'chant', ${u})`; await sql`insert into melodie_commandes(recette, demandeur) values ('{}', ${u})`; await sql`insert into messages(project_id, type, champs, ip_hash) values (${p.id}, 'contact', '{"Nom":"Client"}', 'x')`; return { u, p };
};
const photo = async (u: string) => JSON.stringify((await sql`select (select to_jsonb(x) - 'encrypted_password' - 'confirmation_token' - 'recovery_token' from auth.users x where id = ${u}) connexion, (select jsonb_agg(to_jsonb(x)) from auth.identities x where user_id = ${u}) identite, (select to_jsonb(x) from clients x where user_id = ${u}) profil, (select jsonb_agg(to_jsonb(x)) from photos x where user_id = ${u}) photos, (select jsonb_agg(to_jsonb(x) - 'updated_at') from projects x where owner = ${u}) projets, (select to_jsonb(x) from melodie_comptes x where user_id = ${u}) credits, (select jsonb_agg(to_jsonb(x)) from melodie_mouvements x where user_id = ${u}) mouvements`)[0]);
const rienDe = async (u: string) => (await sql`select (select count(*) from auth.users where id = ${u}) + (select count(*) from clients where user_id = ${u}) + (select count(*) from photos where user_id = ${u}) + (select count(*) from projects where owner = ${u}) + (select count(*) from melodie_comptes where user_id = ${u}) + (select count(*) from melodie_mouvements where user_id = ${u}) n`)[0].n === "0";
const deuxCopies = async () => { const f = (await S({ action: "copier" })).faites; return async (plus = {}) => [await S({ action: "remettre", nom: f.imagine.nom, ...plus }), await S({ action: "remettre", nom: f.melodie.nom, ...plus })]; };

test("G9 · Un compte perdu par accident revient avec son profil, ses photos et ses crédits, sans mot de passe ni jeton dans la copie", async () => {
  fichiers.clear(); const { u } = await complet("lina@test.fr"), avant = await photo(u), remets = await deuxCopies();
  for (const n of [...fichiers.keys()].filter((n) => n.endsWith(".gz"))) { const t = JSON.stringify(await contenu(n)); vraiQue(!/SECRET/.test(t), "aucun mot de passe ni jeton dans " + n); } vraiQue(JSON.stringify(await contenu(deQui("melodie")[0])).includes("lina@test.fr"), "Mélodie a les comptes aussi");
  await sql`delete from auth.users where id = ${u}`; vraiQue((await sql`select owner from projects`)[0].owner === null && (await sql`select count(*)::int n from melodie_comptes`)[0].n === 0, "compte perdu : profil, photos et crédits partis avec");
  const [x] = await remets(); vraiQue(!x.complet && /accident/.test(x.message) && !(await sql`select 1 from auth.users where id = ${u}`).length, "sans le déclarer : rien, et on le dit", x.message);
  const [a, b] = await remets({ accident: true }); vraiQue(await photo(u) === avant, "tout est revenu, à l'identique", [avant, await photo(u)]); vraiQue(a.complet && b.complet, "remise complète", [a, b]); const [k] = await sql`select encrypted_password, confirmation_token, recovery_token from auth.users where id = ${u}`; vraiQue(k.encrypted_password === "" && k.confirmation_token === "" && k.recovery_token === "", "secrets vides, pas absents : la connexion par code marche", k);
});

test("G9b · La remise marche aussi quand la base cherche par l'index, comme sur le vrai serveur", async () => {
  fichiers.clear(); const { u } = await complet("index@test.fr"), avant = await photo(u), remets = await deuxCopies(); await sql`delete from auth.users where id = ${u}`; await sql`alter function remettre_lignes(text, jsonb, timestamptz, boolean) set enable_seqscan = off`; await sql`alter function remettre_lignes(text, jsonb, timestamptz, boolean) set plan_cache_mode = force_generic_plan`;
  try { const [a, b] = await remets({ accident: true }); vraiQue(a.complet && b.complet && await photo(u) === avant, "tout revient", [a.message, b.message]); } finally { await sql`alter function remettre_lignes(text, jsonb, timestamptz, boolean) reset all`; }
});

test("G10 · Un compte effacé exprès ne revient pas, même en déclarant un accident", async () => {
  fichiers.clear(); const a = await complet("a@test.fr"), b = await complet("b@test.fr"), c = await complet("c@test.fr"), d = await complet("d@test.fr"), remets = await deuxCopies(), dAvant = await photo(d.u);
  // a : effacé par le service des comptes. b : efface son compte Imagine avec le vrai programme, garde Mélodie. c : efface Mélodie, garde Imagine.
  await parLaPorte("supabase_auth_admin", `delete from auth.users where id = '${a.u}'`); const e = await appel("compte", { action: "supprimer", mot: "SUPPRIMER" }, b.u); vraiQue(e.ok, "b efface Imagine", e); await parLaPorte("authenticator", `delete from melodie_mouvements where user_id = '${c.u}'; delete from melodie_taches where user_id = '${c.u}'; delete from melodie_commandes where demandeur = '${c.u}'; delete from melodie_comptes where user_id = '${c.u}'`);
  for (const plus of [{}, { accident: true }] as { accident?: boolean }[]) {
    const [i, m] = await remets(plus); const n = async (t: string, col: string, u: string) => Number((await sql.unsafe(`select count(*) n from ${t} where ${col} = '${u}'`))[0].n); vraiQue(await rienDe(a.u), "a ne revient pas");
    vraiQue(await n("clients", "user_id", b.u) + await n("photos", "user_id", b.u) + await n("projects", "owner", b.u) === 0 && await n("melodie_comptes", "user_id", b.u) === 1, "b : Imagine reste effacé, Mélodie intact"); vraiQue(await n("melodie_comptes", "user_id", c.u) + await n("melodie_mouvements", "user_id", c.u) + await n("melodie_taches", "user_id", c.u) + await n("melodie_commandes", "demandeur", c.u) === 0 && await n("clients", "user_id", c.u) === 1, "c : Mélodie reste effacé, Imagine intact");
    vraiQue(!(await sql`select 1 from messages where project_id = ${b.p.id}`).length, "ni les messages de ses projets"); vraiQue(await photo(d.u) === dAvant, "d n'a pas bougé"); if (plus.accident) vraiQue(i.complet && m.complet, "effacé exprès n'est pas « manquant »", [i.message, m.message]); vraiQue(i.effaces_expres.clients === 2 && m.effaces_expres.melodie_comptes === 2, "et c'est dit", [i.message, m.message]);
  }
  // b revient, puis une nouvelle copie, puis un accident : cette fois, il doit revenir
  await sql`insert into clients(user_id, nom) values (${b.u}, 'Retour')`; await sql`update public.effaces set voulu_le = voulu_le - interval '1 hour'`; fichiers.delete("effaces.json"); /* on vieillit la trace, ici et dans sa copie */ await new Promise((r) => setTimeout(r, 1100)); const encore = await deuxCopies(); await sql`delete from auth.users where id = ${b.u}`; await encore({ accident: true }); vraiQue((await sql`select nom from clients where user_id = ${b.u}`)[0]?.nom === "Retour", "une copie faite après son retour est valable"); vraiQue(await rienDe(a.u), "a toujours pas");
});

test("G11 · Une remise incomplète dit ce qui manque", async () => {
  fichiers.clear(); const a = await complet("e@test.fr"), b = await complet("f@test.fr"), remets = await deuxCopies(); vraiQue((await remets())[0].complet, "rien à remettre : complet");
  // L'adresse de a est reprise par un nouveau compte ; un fichier photo de b a disparu
  await sql`delete from auth.users`; await sql`insert into auth.users(email) values ('e@test.fr')`; await sql`delete from storage.objects where name = ${b.u + "/a.jpg"}`; const [i, m] = await remets({ accident: true }), dit = (r: { manque: { table: string; raison: string }[] }, t: string, x: RegExp) => r.manque.some((k) => k.table === t && x.test(k.raison));
  vraiQue(!i.complet && /INCOMPLÈTE/.test(i.message) && dit(i, "auth.users", /déjà pris/) && dit(i, "clients", /son compte manque/) && dit(i, "projects", /propriétaire manque/), "a : adresse prise, profil et propriétaire", i); vraiQue(i.manque.some((k: { table: string; exemples: string[] }) => k.table === "images" && k.exemples[0] === b.u + "/a.jpg"), "b : le fichier perdu est nommé", i.manque); vraiQue(!m.complet && dit(m, "melodie_comptes", /son compte manque/), "Mélodie aussi", m.message); vraiQue((await sql`select credits from melodie_comptes where user_id = ${b.u}`)[0].credits === 60, "le reste est revenu");
  // Ancienne copie sans les comptes ; projet absent de la copie
  const o = await contenu(deQui("imagine")[0]); delete o["auth.users"]; delete o["auth.identities"]; await range(`imagine-${ilya(1)}T02-41-00.json.gz`, o); const v = await S({ action: "remettre", nom: `imagine-${ilya(1)}T02-41-00.json.gz` }); vraiQue(!v.complet && dit(v, "auth.users", /pas dans cette copie/), "ancienne copie : on le dit", v.message); const w = await S({ action: "remettre", nom: deQui("imagine")[0], projet: crypto.randomUUID() }); vraiQue(!w.complet && /pas dans cette copie/.test(w.message), "projet inconnu", w.message);
});

test("G12 · Le programme de Mélodie n'est jamais dans ce dépôt", async () => { let la = true; try { await Deno.stat(SOURCE + "/supabase/functions/melodie"); } catch { la = false; } vraiQue(!la, "supabase/functions/melodie doit rester absent : l'ancienne version effacerait la bonne"); });

// ─── Troisième audit (28/12/2026) : limites contournées, adresses, délais, caractère interdit ───
const enMemeTemps = <T>(n: number, f: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));
// deno-lint-ignore no-explicit-any
const nb = (l: any[], s: number) => l.filter((x) => x.statut === s).length;
test("I1 · 100 mots de passe au même instant : 10 au plus sont vérifiés", async () => {
  const p = await projet(await personne()), D = (op: string, mdp: string, ip = "7.7.7.7") => appel("donnees", { slug: p.slug, op, pseudo: "Karim", mdp }, undefined, ip);
  vraiQue((await D("inscrire", "motdepasse1", "8.8.8.8")).jeton, "le compte se crée");
  const l = await enMemeTemps(100, () => D("entrer", "mauvais-mot")); vraiQue(nb(l, 401) === 10 && nb(l, 429) === 90, "10 essais, pas plus", [nb(l, 401), nb(l, 429)]);
  vraiQue((await D("entrer", "motdepasse1", "8.8.8.8")).jeton, "le vrai membre entre depuis chez lui"); for (let i = 0; i < 12; i++) vraiQue((await D("entrer", "motdepasse1", "8.8.8.8")).jeton, "un bon mot de passe ne compte jamais comme un essai");
  vraiQue(nb(await enMemeTemps(30, (i) => appel("donnees", { slug: p.slug, op: "inscrire", pseudo: "robot" + i, mdp: "motdepasse1" }, undefined, "7.7.7.8")), 200) === 8, "8 comptes par jour et par connexion");
});
test("I2 · Une box en IPv6 ne se fait pas passer pour beaucoup d'appareils", async () => {
  const p = await projet(await personne()), l = await enMemeTemps(40, (i) => appel("donnees", { slug: p.slug, op: "entrer", pseudo: "Karim", mdp: "mauvais-mot" }, undefined, `2a01:cb00:12:34${(i % 16).toString(16)}0:${i}::${i}`)); vraiQue(nb(l, 401) === 10, "une seule box, 10 essais", nb(l, 401));
  const { box, connexionDe } = await import(`file://${SOURCE}/supabase/functions/publier/commun.ts`); vraiQue(box("2a01:cb00:12:3401::1") === box("2a01:cb00:12:34ff:1:2:3:4") && box("2a01:cb00:12:3401::1") !== box("2a01:cb00:12:3501::1") && box("::ffff:1.2.3.4") === "1.2.3.4" && box("2a01:1::") === box("2a01:0001:0:0:5::9"), "même début = même box");
  const h = (o: HeadersInit) => connexionDe(new Request("http://x", { headers: o })); vraiQue(await h({ "cf-connecting-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1" }) === await h({ "x-forwarded-for": "9.9.9.9" }), "une fausse adresse écrite par le visiteur ne compte pas");
});
test("I3 · Partage : codes devinés et places limitées, même au même instant", async () => {
  const p = await projet(await personne()), P = (o: unknown, ip: string) => appel("partage", { slug: p.slug, ...o as object }, undefined, ip), l = await enMemeTemps(60, () => P({ op: "rejoindre", code: "ABCDEFGH" }, "6.6.6.6")); vraiQue(nb(l, 404) === 10 && nb(l, 429) === 50, "10 codes essayés au plus", [nb(l, 404), nb(l, 429)]);
  vraiQue(nb(await enMemeTemps(30, () => P({ op: "creer", etat: {} }, "6.6.6.7")), 200) === 10, "10 partages créés par jour"); const { r } = await P({ op: "creer", etat: { l: [1] } }, "6.6.6.8");
  const m = await enMemeTemps(50, (i) => P({ op: "rejoindre", code: r.code }, "10.0.0." + i)); vraiQue(nb(m, 200) === 29 && nb(m, 409) === 21, "30 téléphones au plus dans un partage", [nb(m, 200), nb(m, 409)]); vraiQue(m.find((x) => x.r)!.r.etat.l[0] === 1, "et ils voient la liste");
});
test("I4 · Une connexion ne remplit pas l'agenda en envoyant tout d'un coup", async () => {
  const p = await projet(await personne()), l = await enMemeTemps(20, (i) => appel("publier", rdv(p.slug, demain(`${8 + (i % 10)}:00`.padStart(5, "0"), 3 + Math.floor(i / 10))))); vraiQue(nb(l, 200) === 6 && nb(l, 429) === 14, "6 rendez-vous par jour, pas 20", l.map((x) => x.statut));
  vraiQue((await appel("publier", rdv(p.slug, demain("15:00", 6)), undefined, "2.2.2.2")).ok, "un autre client réserve toujours");
});
test("I5 · Rafales au même instant : messages, publications, signalements, discussions", async () => {
  const u = await personne(), p = await projet(u), l = await enMemeTemps(100, (i) => appel("publier", { action: "message", slug: p.slug, type: "contact", champs: { Nom: "x" + i, Message: "a" } })); vraiQue(nb(l, 200) === 60, "60 messages par connexion", nb(l, 200)); vraiQue((await sql`select 1 from messages`).length === 60, "et 60 en base");
  vraiQue((await appel("publier", commande(p.slug), undefined, "5.5.5.5")).ok, "un vrai client passe");
  vraiQue(nb(await enMemeTemps(20, () => appel("publier", { action: "signaler", slug: p.slug, motif: "faux site" }, undefined, "4.4.4.4")), 200) === 5, "5 signalements");
  const { suivi } = await appel("publier", commande(p.slug), undefined, "5.5.5.6"); vraiQue(nb(await enMemeTemps(60, (i) => appel("publier", { action: "suivi_ecrire", slug: p.slug, jeton: suivi, texte: "m" + i })), 200) === 40, "40 messages par discussion");
  const j = (await appel("donnees", { slug: p.slug, op: "inscrire", pseudo: "Lina", mdp: "motdepasse1" })).jeton, e = await enMemeTemps(50, (i) => appel("donnees", { slug: p.slug, op: "ajouter", jeton: j, collection: "avis", objet: { b: i, a: 1 } })); vraiQue(nb(e, 200) === 20 && nb(e, 429) === 30, "20 publications par minute", [nb(e, 200), nb(e, 429)]); vraiQue(e.find((x) => x.r)!.r.auteur.pseudo === "Lina", "avec leur auteur");
  const s = await enMemeTemps(20, () => appel("publier", { action: "suivi_retrouver", slug: p.slug, email: "karim@test.fr" }, undefined, "4.4.4.5")); vraiQue(nb(s, 200) === 3, "3 e-mails de suivi par heure", nb(s, 200));
});
test("I6 · Employé IA, corrections et codes : comptés un par un", async () => {
  const u = await personne(), p = await projet(u, { actif_jusqua: new Date(Date.now() - J) }); await sql`insert into employes(projet, actif) values (${p.id}, true)`; faux.ia = () => '{"message":"ok","gestes":[]}';
  const l = await enMemeTemps(40, () => appel("employe", { action: "parler", id: p.id, fil: [{ de: "moi", t: "Bonjour" }] }, u)); vraiQue(nb(l, 200) === 15 && faux.iaRecu.length === 15, "15 essais offerts, l'IA n'est pas appelée plus", [nb(l, 200), faux.iaRecu.length]);
  vraiQue((await appel("compte", { action: "changer_mail", email: "neuf@test.fr" }, u)).ok, "le code part"); const c = await enMemeTemps(50, (i) => appel("compte", { action: "valider_mail", code: String(100000 + i) }, u)); vraiQue(nb(c, 400) <= 5 && nb(c, 409) >= 45, "5 codes essayés au plus", [nb(c, 400), nb(c, 409)]);
  const bon = /(\d{6}) :/.exec(faux.mails.find((m) => /confirmez/.test(m.subject))!.subject)![1]; const [k] = await sql`select changement->>'essais' n from clients where user_id = ${u}`; vraiQue(Number(k.n) <= 5, "au plus 5 essais comptés", k); void bon;
  vraiQue(nb(await enMemeTemps(15, () => appel("compte", { action: "aide", texte: "Bonjour, aide" }, u)), 200) <= 5, "5 messages d'aide");
});
test("I7 · Créations offertes : la limite par connexion tient entre comptes différents", async () => {
  const u = await enMemeTemps(16, () => personne()), f = async (i: number) => (await sql`select autorise(${u[i]}, 'creer', null, 'meme-box') a`)[0].a; for (let i = 0; i < 8; i++) vraiQue((await f(i)).ok, "les 8 premiers comptes");
  const l = await enMemeTemps(8, (i) => f(8 + i)); vraiQue(l.filter((x) => x.ok).length === 2, "10 comptes par connexion, pas plus", l.filter((x) => x.ok).length);
});
test("I8 · Aucune demande abîmée ne fait tomber un programme", async () => {
  const u = await personne(), p = await projet(u), Z = "\\u0000", M = "\\ud83d"; // caractère nul, moitié d'émoji
  for (const f of ["publier", "employe", "compte", "creer", "assistant", "paiement", "domaine", "donnees", "partage", "sauvegarde", "carte", "clips", "images", "voix"]) for (const c of ["", "null", "[]", "5", "{", '"x"', `{"action":"a${Z}","op":"b${M}","id":"${Z}","slug":"${Z}${M}"}`]) for (const q of [undefined, u]) { const r = await appel(f, c, q); vraiQue(r.statut < 500 || (f === "paiement" && r.statut === 503), `${f} reçoit ${c || "rien"}`, r); }
  const j = (await appel("donnees", { slug: p.slug, op: "inscrire", pseudo: "Lina", mdp: "motdepasse1" })).jeton, r = await appel("donnees", `{"slug":"${p.slug}","op":"ajouter","jeton":"${j}","collection":"avis","objet":{"t":"bon${Z}jour${M}","ga${Z}teau":"🍰"}}`); vraiQue(r.r?.objet.t.startsWith("bonjour") && r.r.objet.gateau === "🍰", "le texte est gardé, nettoyé", r);
});
test("I9 · Aucun appel n'attend sans fin, et les outils communs sont les mêmes partout", async () => {
  const D = `${SOURCE}/supabase/functions`, un = Deno.readTextFileSync(D + "/publier/commun.ts");
  for (const { name: d } of Deno.readDirSync(D)) { vraiQue(Deno.readTextFileSync(`${D}/${d}/commun.ts`) === un, d + " a une autre copie");
    for (const { name: f } of Deno.readDirSync(`${D}/${d}`)) { const t = Deno.readTextFileSync(`${D}/${d}/${f}`); if (f === "commun.ts" || f === "affichage.ts") continue; vraiQue(!/x-forwarded-for/.test(t), `${d}/${f} lit l'adresse tout seul`); vraiQue(!/createClient\((?![^;]*limite\()/.test(t.replace(/import .*/g, "")), `${d}/${f} : la base sans délai`);
      for (const m of t.matchAll(/(?<![\w.] |async )\bfetch\((?!req)/g)) vraiQue(/signal/.test(t.slice(m.index, m.index! + 900)), `${d}/${f} : appel sans délai`, t.slice(m.index, m.index! + 80)); } }
  const { limite } = await import(`file://${D}/publier/commun.ts`), lent = Deno.serve({ port: 0, onListen: () => {} }, () => new Promise<Response>((f) => setTimeout(() => f(new Response("tard")), 1500))), vrai = globalThis.fetch;
  try { globalThis.fetch = (a, o) => new Promise((ok, non) => { o?.signal?.addEventListener("abort", () => non(o.signal!.reason)); setTimeout(() => ok(new Response("tard")), 1500); }); const t0 = Date.now(), e = await limite(200)("http://lent").then(() => null, (e: Error) => e.name); vraiQue(e === "TimeoutError" && Date.now() - t0 < 1000, "un service muet est abandonné", e); } finally { globalThis.fetch = vrai; await lent.shutdown(); }
});
test("I10 · Les compteurs et l'ancien code famille ne s'appellent pas depuis un téléphone", async () => {
  const l = await sql`select p.proname n from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'place\\_%' or p.proname like 'minimalin\\_%') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`; vraiQue(!l.length, "fermées", l);
});

Deno.test("Fermeture de la base d'essai", { sanitizeOps: false, sanitizeResources: false }, () => sql.end());
