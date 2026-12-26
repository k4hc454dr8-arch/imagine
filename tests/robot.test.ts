// Le robot : il joue au hasard clients, commerçants, employé IA et tricheurs, parfois au même instant, et vérifie après chaque coup que les règles tiennent.
// Il annonce son numéro de tirage : GRAINE=123 rejoue exactement la même partie. COUPS=5000 pour une longue partie.
import { appel, faux, HTML, neuf, personne, projet, sql, vraiQue } from "./outils.ts";
const COUPS = Number(Deno.env.get("COUPS") || 300), GRAINES = Deno.env.get("GRAINE") ? [Number(Deno.env.get("GRAINE"))] : [1, 2, Math.floor(Math.random() * 1e6)];
const J = 864e5, jour = (n: number) => new Date(Date.now() + n * J).toISOString().slice(0, 10), FORM = "<script>window.Imagine.formulaire(x,{creneau:1})</script>";

async function partie(graine: number) {
  await neuf(); let etat = graine >>> 0; const hasard = () => { etat = (etat + 0x6d2b79f5) >>> 0; let t = etat; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const un = <T>(l: T[]) => l[Math.floor(hasard() * l.length)], n = (max: number) => Math.floor(hasard() * max), journal: string[] = [];
  const cles: { slug: string; suivi: string; avec: string; debut: string }[] = [], boutiques: { id: string; slug: string; owner: string; prix: string }[] = [], annuleesVues = new Set<string>(); let ip = 0;
  for (let i = 0; i < 3; i++) { const u = await personne(`patron${i}@test.fr`), h = HTML("10", FORM), p = await projet(u, { html: h, publie_html: h }); boutiques.push({ id: p.id, slug: p.slug, owner: u, prix: "10" }); if (i < 2) await sql`insert into employes(projet, actif, seul, depuis) values (${p.id}, true, true, now() - interval '1 day')`; }
  const nouvelle = () => `10.${(ip >> 8) & 255}.${ip++ & 255}.1`, message = async (b: { id: string }) => { const l = await sql`select id, suivi, etat, type from messages where project_id = ${b.id} order by id desc limit 12`; return l.length ? un([...l]) : null; };
  // deno-lint-ignore no-explicit-any
  const coups: Record<string, () => Promise<any>> = {
    reserver: async () => { const b = un(boutiques), avec = un(["lea", "lea", "sam", ""]), debut = `${jour(2 + n(3))}T${10 + n(6)}:${un(["00", "30"])}`, r = await appel("publier", { action: "message", cle: crypto.randomUUID(), slug: b.slug, type: "reservation", champs: { Nom: "C" + n(99), "E-mail": `c${n(99)}@client.fr` }, creneau: { avec, debut, duree: un([30, 60, 90]) } }, undefined, nouvelle()); if (r.suivi) cles.push({ slug: b.slug, suivi: r.suivi, avec, debut }); return r; },
    commander: () => { const b = un(boutiques), q = 1 + n(4), juste = `${(Number(b.prix) * q).toFixed(2).replace(".", ",")} €`; return appel("publier", { action: "message", slug: b.slug, type: "commande", champs: { Nom: "C", Téléphone: "0612345678", Articles: `${q} × Tarte aux pommes`, Total: juste } }, undefined, nouvelle()); },
    tricher: () => { const b = un(boutiques); return appel("publier", { action: "message", slug: b.slug, type: un(["commande", "reservation"]), champs: { Nom: "T", ...(hasard() < .7 ? { Téléphone: "0612345678" } : {}), Articles: un(["9 × Tarte aux pommes", "1 × Rien", ""]), ...un([{ Total: "1 €" }, {}, { Détail: "40 × Tarte aux pommes", Total: "10 €" }]) }, ...(hasard() < .5 ? { libere: { avec: "lea", debut: jour(2) + "T10:00" }, jetons: [crypto.randomUUID()] } : {}) }, undefined, nouvelle()); },
    annulerClient: () => { if (!cles.length) return Promise.resolve({}); const c = un(cles), vole = hasard() < .15; return appel("publier", { action: "message", slug: c.slug, type: "reservation", champs: { Statut: "Annulation", Nom: "C" }, libere: { avec: c.avec, debut: c.debut }, jetons: [vole ? crypto.randomUUID() : c.suivi] }, undefined, nouvelle()); },
    ecrireClient: () => { if (!cles.length) return Promise.resolve({}); const c = un(cles); return appel("publier", { action: "suivi_ecrire", slug: c.slug, jeton: c.suivi, texte: "merci" }); },
    confirmer: async () => { const b = un(boutiques), m = await message(b); return m ? appel("publier", { action: "confirmer_message", message: m.id, oui: hasard() < .9 ? undefined : false, texte: "Votre demande est confirmée" }, b.owner) : {}; },
    etape: async () => { const b = un(boutiques), m = await message(b); return m ? appel("publier", { action: "etape_message", message: m.id, etape: un(["prete", "terminee", null]) }, b.owner) : {}; },
    jeter: async () => { const b = un(boutiques), m = await message(b); return m ? appel("publier", { action: "supprimer_message", message: m.id, motif: un(["annuler", "fait", "faux", undefined]) }, b.owner) : {}; },
    remettre: async () => { const b = un(boutiques), m = await message(b); return m ? appel("publier", { action: "restaurer_message", message: m.id }, b.owner) : {}; },
    intrus: async () => { const m = await message(boutiques[0]); return m ? appel("publier", { action: un(["confirmer_message", "supprimer_message", "restaurer_message"]), message: m.id }, boutiques[1].owner) : {}; },
    employe: () => { faux.ia = () => un(['{"decision":"confirmer","texte":"C\'est confirmé.","note":"ok"}', '{"decision":"repondre","texte":"Bonjour.","note":"ok"}', "n'importe quoi"]); return appel("employe", { action: "tour", jeton: "cle-de-test" }); },
    prix: async () => { const b = un(boutiques), v = String(5 + n(40)), r = await appel("publier", { action: "fiche", id: b.id, valeurs: { prix_pommes: v } }, b.owner); if (r.ok) b.prix = v; return r; },
    reparer: () => { const b = un(boutiques); faux.ia = () => "<<<<<<< CHERCHE\n</body>\n=======\n<p>r</p></body>\n>>>>>>> REMPLACE"; return appel("assistant", { action: "corriger", id: b.id, token: "t", erreurs: ["x"] }, b.owner); },
    changer: () => { const b = un(boutiques); faux.ia = () => "<<<<<<< CHERCHE\n</body>\n=======\n<i>c</i></body>\n>>>>>>> REMPLACE"; return appel("creer", { action: "modifier", id: b.id, token: "t", demande: "ajoute un mot" }, b.owner); },
    revenir: async () => { const b = un(boutiques), l = (await appel("assistant", { action: "versions", id: b.id }, b.owner)).versions ?? []; return l.length ? appel("assistant", { action: "annuler", id: b.id, version: un<{ id: number }>(l).id }, b.owner) : {}; },
    casser: async () => { const b = un(boutiques); await sql`update projects set html = ${HTML(b.prix, "<button>Confirmer la commande</button>")}, updated_at = now() where id = ${b.id}`; const r = await appel("publier", { action: "publier", id: b.id, token: "t" }, b.owner); vraiQue(r.statut === 409, "un site cassé doit être arrêté", r); await sql`update projects set html = ${HTML(b.prix, FORM)}, updated_at = now() where id = ${b.id}`; return appel("publier", { action: "publier", id: b.id, token: "t" }, b.owner); },
    adresse: async () => { const b = un(boutiques), s = "a-" + graine + "-" + ip++, r = await appel("publier", { action: "publier", id: b.id, token: "t", slug: s }, b.owner); if (r.ok) b.slug = s; return r; },
  };
  const poids = ["reserver", "reserver", "reserver", "reserver", "commander", "commander", "tricher", "annulerClient", "annulerClient", "ecrireClient", "confirmer", "confirmer", "confirmer", "etape", "jeter", "jeter", "remettre", "intrus", "employe", "prix", "prix", "reparer", "changer", "revenir", "casser", "adresse"], ENSEMBLE = poids.filter((x) => !["employe", "casser", "adresse", "prix", "revenir", "reparer"].includes(x));

  const regles = async () => {
    const vide = async (dit: string, l: Promise<readonly unknown[]> | PromiseLike<readonly unknown[]>) => { const r = await l; vraiQue(!r.length, "RÈGLE CASSÉE : " + dit, r[0]); };
    await vide("jamais deux clients à la même heure avec la même personne", sql`select a.message_id, b.message_id autre from creneaux a join creneaux b on a.projet = b.projet and (a.avec = b.avec or a.avec = '' or b.avec = '') and a.id < b.id and tsrange(a.debut, a.fin) && tsrange(b.debut, b.fin) join messages x on x.id = a.message_id join messages y on y.id = b.message_id where x.etat <> 'annulee' and y.etat <> 'annulee'`);
    await vide("annulé n'est jamais confirmé", sql`select id from messages where annule_le is not null and (confirme_le is not null or etape is not null)`);
    await vide("annulé rend l'heure, et seulement annulé", sql`select m.id, m.etat, c.libre from messages m join creneaux c on c.message_id = m.id where c.libre <> (m.etat = 'annulee')`);
    await vide("un rendez-vous à venir n'est jamais jeté sans être annulé ou terminé", sql`select m.id, m.etat from messages m join creneaux c on c.message_id = m.id where m.supprime_le is not null and m.etat not in ('annulee', 'terminee')`);
    await vide("l'employé ne confirme seul que des comptes justes", sql`select id, controle from messages where gere_decision = 'confirmer' and (douteux or case when controle is null then type = 'commande' else controle->>'etat' <> 'ok' end)`);
    await vide("toute commande ou réservation a de quoi répondre", sql`select id, champs from messages where type in ('commande', 'reservation', 'devis') and champs::text !~ '@|06\\d{8}'`);
    for (const b of boutiques) { const [p] = await sql`select html, publie_html from projects where id = ${b.id}`; vraiQue(p.html.includes(`"valeur":"${b.prix}"`), "RÈGLE CASSÉE : le dernier prix choisi par le commerçant est toujours là", { voulu: b.prix, vu: p.html.match(/"valeur":"[^"]*"/)?.[0] }); vraiQue(p.publie_html.includes("Imagine.formulaire"), "RÈGLE CASSÉE : un site qui perd ses commandes n'est jamais en ligne"); }
    if (cles.length) { const c = un(cles), b = boutiques.find((x) => x.slug === c.slug) ?? null, r = await appel("publier", { action: "suivi", slug: c.slug, jetons: [c.suivi] }), [m] = await sql`select etat from messages where suivi = ${c.suivi}`; vraiQue(r.demandes?.[0]?.etat === m.etat, "RÈGLE CASSÉE : le client et le commerçant voient le même état" + (b ? "" : " (ancienne adresse)"), { client: r.demandes?.[0]?.etat ?? r, vrai: m.etat }); }
    for (const m of await sql`select m.id, m.suivi, m.champs->>'E-mail' mail from messages m where annule_par = 'patron' and exists (select 1 from echanges e where e.message_id = m.id and e.texte like '%est annulée%')`) if (m.mail && !annuleesVues.has(m.suivi)) { annuleesVues.add(m.suivi); const [{ n: total }] = await sql`select count(*)::int n from envois where cible = 'alertes'`; vraiQue(total >= 42 || faux.mails.some((x) => x.to[0] === m.mail && x.text.includes("annulée")), "RÈGLE CASSÉE : un client annulé par le commerçant est prévenu", m); }
  };

  let k = 0;
  try {
    for (; k < COUPS; k++) {
      // Une fois sur quatre, quatre personnes agissent au même instant
      const noms = hasard() < .08 ? ["prix", un(["reparer", "changer", "revenir"])] : hasard() < .25 ? [1, 2, 3, 4].map(() => un(ENSEMBLE)) : [un(poids)]; journal.push(noms.join(" + "));
      for (const r of await Promise.all(noms.map((x) => coups[x]()))) vraiQue((r?.statut ?? 200) < 500, "RÈGLE CASSÉE : le serveur ne tombe jamais en panne", r);
      await regles(); if (k % 60 === 59) await sql`truncate envois`; // un nouveau jour pour les e-mails
    }
  } catch (e) { throw new Error(`${(e as Error).message}\n    Tirage ${graine}, coup n° ${k + 1}. Derniers coups : ${journal.slice(-6).join(" → ")}\n    Pour rejouer : GRAINE=${graine} tests/lancer.sh`); }
  const [c] = await sql`select count(*)::int n, count(*) filter (where etat = 'annulee')::int a, count(*) filter (where confirme_le is not null)::int c, count(*) filter (where gere_decision = 'confirmer')::int g from messages`;
  vraiQue(c.a > 5 && c.c > 5, "la partie doit vraiment avoir joué des annulations et des confirmations", c); console.log(`   tirage ${graine} : ${COUPS} coups, ${c.n} demandes, ${c.a} annulées, ${c.c} confirmées, dont ${c.g} par l'employé`);
}
for (const g of GRAINES) Deno.test({ name: `Robot · tirage ${g}`, sanitizeOps: false, sanitizeResources: false, fn: () => partie(g) });
Deno.test("Robot · fin", { sanitizeOps: false, sanitizeResources: false }, () => sql.end());
