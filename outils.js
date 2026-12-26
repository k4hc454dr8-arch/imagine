/* Fonctions offertes aux sites créés par Imagine : messages au propriétaire, comptes des visiteurs, données partagées.
   outilsReels : site en ligne. outilsEssai : aperçu, tout reste sur ce téléphone. */
(function () {
  const lit = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const ecrit = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  const plan = async (a, info) => {
    const r = (await (await fetch("https://ojvtvkfuhqxzgktinoli.supabase.co/functions/v1/carte", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ adresse: a.adresse }) })).json()).r;
    if (r && r.ville && info) info("Pour afficher la carte, écrivez la rue, le code postal et la ville dans l'adresse.");
    return r;
  };

  /* Fenêtre de connexion : c'est Imagine qui l'affiche, le site ne voit jamais le mot de passe. */
  function fenetre(titre, envoyer) {
    return new Promise((ok) => {
      const d = document.createElement("dialog"); d.className = "cnx"; let neuf = false, fini = null;
      d.innerHTML = `<style>.cnx{border:0;border-radius:22px;padding:22px;width:min(92vw,380px);color:#2a1f17;background:#fff;font:16px/1.45 system-ui,sans-serif}.cnx::backdrop{background:rgba(30,20,10,.55)}.cnx h2{margin:0 0 4px;font-size:21px}.cnx p{margin:0 0 12px;font-size:14px;color:#6b5847}.cnx label{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}.cnx input{width:100%;height:48px;border:1px solid #cdbda9;border-radius:12px;padding:0 12px;font:inherit;background:#fff;color:inherit;box-sizing:border-box}.cnx .er{color:#b3261e;font-weight:600;margin:10px 0 0;min-height:20px}.cnx button{font:inherit;min-height:46px;border-radius:12px;border:0;width:100%;margin-top:8px;background:none;color:#6b5847;cursor:pointer}.cnx .ok{background:#b5451b;color:#fff;font-weight:700}.cnx .ok:disabled{opacity:.55}</style>
      <form><h2></h2><p class="t"></p><label for="cx1">Pseudo</label><input id="cx1" autocomplete="username" autocapitalize="none" maxlength="24" required><label for="cx2">Mot de passe</label><input id="cx2" type="password" minlength="8" maxlength="100" required><p class="er" role="alert"></p><button class="ok"></button><button type="button" class="ch"></button><button type="button" class="an">Annuler</button></form>`;
      const q = (s) => d.querySelector(s);
      const maj = () => { q("h2").textContent = neuf ? "Créer un compte" : "Se connecter"; q(".t").textContent = (neuf ? "Choisissez un pseudo et un mot de passe d'au moins 8 caractères, que vous n'utilisez pas ailleurs. Notez-le : il ne peut pas être renvoyé." : titre); q(".ok").textContent = neuf ? "Créer mon compte" : "Se connecter"; q(".ch").textContent = neuf ? "J'ai déjà un compte" : "Pas de compte ? En créer un"; q("#cx2").autocomplete = neuf ? "new-password" : "current-password"; q(".er").textContent = ""; };
      q(".ch").onclick = () => { neuf = !neuf; maj(); };
      q(".an").onclick = () => d.close();
      d.onclose = () => { d.remove(); ok(fini); };
      q("form").onsubmit = async (e) => {
        e.preventDefault(); q(".ok").disabled = true; q(".er").textContent = "";
        try { fini = await envoyer(neuf ? "inscrire" : "entrer", q("#cx1").value, q("#cx2").value); d.close(); }
        catch (x) { q(".er").textContent = x.message; q(".ok").disabled = false; }
      };
      maj(); document.body.append(d); d.showModal();
    });
  }

  /* Partage à plusieurs : fenêtre affichée par Imagine. S : ce que le téléphone retient du partage. */
  const joli = (c) => c.slice(0, 4) + " " + c.slice(4);
  function fenetrePartage(titre, P, etat, invite) {
    return new Promise((ok) => {
      const d = document.createElement("dialog"); d.className = "ptg"; let fini = { relie: !!P.lit(), idem: true };
      const css = `<style>.ptg{border:0;border-radius:24px;padding:22px;width:min(92vw,390px);max-height:88dvh;overflow:auto;color:#2a1f17;background:#fff;font:16px/1.45 system-ui,sans-serif;box-sizing:border-box}.ptg::backdrop{background:rgba(30,20,10,.55)}.ptg h2{margin:0 0 6px;font-size:21px}.ptg p{margin:0 0 12px;font-size:15px;color:#5d4a3b}.ptg label{display:block;font-size:14px;font-weight:600;margin:16px 0 6px}.ptg input{width:100%;height:52px;border:1px solid #cdbda9;border-radius:14px;padding:0 12px;font:700 20px system-ui;letter-spacing:2px;text-transform:uppercase;text-align:center;background:#fff;color:inherit;box-sizing:border-box}.ptg .code{font:800 32px/1.2 ui-monospace,monospace;letter-spacing:3px;text-align:center;background:#eaf6ff;border:1px solid #a9d5f3;color:#12374f;border-radius:16px;padding:14px 6px;margin:0 0 12px;user-select:all;-webkit-user-select:all}.ptg .er{color:#b3261e;font-weight:600;margin:10px 0 0}.ptg .er:empty{display:none}.ptg button{font:600 16px system-ui;min-height:48px;border-radius:14px;border:0;width:100%;margin-top:8px;background:none;color:#5d4a3b;cursor:pointer}.ptg .ok{background:#b5451b;color:#fff}.ptg .sec{border:1px solid #cdbda9;color:#2a1f17}.ptg .dg{color:#b3261e}.ptg button:disabled{opacity:.55}</style>`;
      const q = (s) => d.querySelector(s);
      const agir = (b, f) => async () => {
        const l = [...d.querySelectorAll("button")]; l.forEach((x) => (x.disabled = true)); q(".er").textContent = "";
        try { await f(); } catch (x) { if (q(".er")) q(".er").textContent = x.message; } finally { l.forEach((x) => (x.disabled = false)); }
      };
      const vueDebut = () => {
        d.innerHTML = css + `<h2>Utiliser à plusieurs</h2><p>${invite ? "On vous invite à partager cette appli. Vous verrez la même chose, en direct, sur chaque téléphone." : "Chacun ouvre l'appli sur son téléphone et voit la même chose, en direct. Vos données sont aussi sauvegardées."}</p>${invite ? "" : '<button type="button" class="ok" id="pt1">Créer un partage</button>'}<label for="pt2">${invite ? "Code de l'invitation" : "J'ai reçu un code"}</label><input id="pt2" maxlength="9" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="ABCD 2345"><p style="margin:8px 0 0;font-size:13px">En rejoignant, ce qui est noté dans l'appli sur ce téléphone est remplacé par le contenu partagé.</p><button type="button" class="${invite ? "ok" : "sec"}" id="pt3">Rejoindre</button><p class="er" role="alert"></p><button type="button" class="an">Annuler</button>`;
        if (invite) q("#pt2").value = joli(invite);
        if (q("#pt1")) q("#pt1").onclick = agir(0, async () => { const r = await P.op("creer", { etat }); P.ecrit({ jeton: r.jeton, code: r.code, version: r.version, base: etat }); fini = { relie: true, version: r.version, base: etat }; vueCode(r); });
        q("#pt3").onclick = agir(0, async () => {
          const c = q("#pt2").value.toUpperCase().replace(/[^A-Z0-9]/g, ""); if (c.length !== 8) throw new Error("Le code contient 8 lettres et chiffres.");
          const r = await P.op("rejoindre", { code: c }); if (P.lit()) await P.op("quitter").catch(() => {});
          // La base n'est retenue qu'une fois le contenu posé dans l'appli
          P.ecrit({ jeton: r.jeton, code: r.code, version: 0, base: null, neuf: true }); fini = { relie: true, neuf: true, version: r.version, etat: r.etat }; d.close();
        });
        q(".an").onclick = () => d.close();
      };
      const vueCode = (r) => {
        const lien = (window.IMAGINE_SLUG ? location.origin + "/" : location.href.split("#")[0]) + "#partage=" + r.code;
        d.innerHTML = css + `<h2>Partage activé ✓</h2><p>${r.membres > 1 ? r.membres + " téléphones sont reliés." : "Donnez ce code à la personne de votre choix. Elle le tape dans cette appli, au même endroit."}</p><p class="code">${joli(r.code)}</p><button type="button" class="ok" id="pt4">Envoyer l'invitation</button><button type="button" class="sec an">Fermer</button><p style="margin:14px 0 0;font-size:13px">Toute personne qui a ce code peut voir et modifier. Gardez-le aussi pour vous : il permet de tout retrouver sur un nouveau téléphone.</p>${r.createur ? '<button type="button" id="pt5">Changer le code et déconnecter les autres</button>' : ""}<button type="button" class="dg" id="pt6">Arrêter le partage sur ce téléphone</button><p class="er" role="alert"></p>`;
        q("#pt4").onclick = async () => {
          const text = "Rejoins-moi sur « " + (titre || "l'appli") + " ». Code : " + joli(r.code);
          try { if (navigator.share) await navigator.share({ title: titre || "Invitation", text, url: lien }); else { await navigator.clipboard.writeText(text + "\n" + lien); q("#pt4").textContent = "Invitation copiée ✓"; } } catch (e) { if (e.name !== "AbortError") q(".er").textContent = "Envoi impossible ici. Donnez simplement le code."; }
        };
        if (q("#pt5")) q("#pt5").onclick = agir(0, async () => { if (!confirm("Les autres téléphones seront déconnectés et l'ancien code ne marchera plus. Continuer ?")) return; const n = await P.op("nouveau_code"); P.ecrit({ ...P.lit(), code: n.code }); vueCode(n); });
        q("#pt6").onclick = agir(0, async () => { if (!confirm(r.membres > 1 ? "Ce téléphone ne suivra plus les changements des autres. Ce qui est affiché reste ici. Continuer ?" : "Vous êtes seul dans ce partage : la sauvegarde sera effacée du serveur. Ce qui est affiché reste sur ce téléphone. Continuer ?")) return; await P.op("quitter"); P.ecrit(null); fini = { relie: false }; d.close(); });
        q(".an").onclick = () => d.close();
      };
      d.onclose = () => { d.remove(); ok(fini); };
      document.body.append(d);
      if (P.lit() && !invite) { d.innerHTML = css + '<h2>Partage</h2><p>Un instant…</p>'; d.showModal(); P.op("infos").then((r) => { P.ecrit({ ...P.lit(), code: r.code }); if (d.open) vueCode(r); }, (e) => { if (!d.open) return; if (!P.lit()) { fini = { relie: false }; vueDebut(); } else { d.innerHTML = css + '<h2>Partage</h2><p class="er"></p><button type="button" class="sec an">Fermer</button>'; q(".er").textContent = e.message; q(".an").onclick = () => d.close(); } }); }
      else { vueDebut(); d.showModal(); }
    });
  }

  window.outilsReels = function (base, slug, titre, info, suivi) {
    const K = "imagine_visiteur_" + slug;
    const post = async (f, corps) => {
      let r; try { r = await (await fetch(base + f, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, ...corps }) })).json(); } catch (e) { r = { erreur: "Connexion impossible. Réessayez." }; }
      if (r.erreur) { if (r.connexion) ecrit(K, null); throw new Error(r.erreur); }
      return r;
    };
    let qui = null, vu = 0; // évite de redemander « qui suis-je » à chaque action
    const op = async (op, a = {}) => {
      if (op === "moi" && qui && Date.now() - vu < 60000) return qui;
      let r; try { r = await post("donnees", { ...a, op, jeton: lit(K, null) || "" }); } catch (e) { if (!lit(K, null)) qui = null; throw e; }
      if (r.jeton) ecrit(K, r.jeton);
      if (op === "moi" || op === "inscrire" || op === "entrer") { qui = r.r; vu = Date.now(); }
      return r.r;
    };
    const KP = "imagine_partage_" + slug;
    const P = {
      lit: () => lit(KP, null), ecrit: (v) => { if (v) ecrit(KP, v); else try { localStorage.removeItem(KP); } catch (e) {} },
      op: async (op, x = {}) => {
        let r; try { r = await (await fetch(base + "partage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug, op, jeton: P.lit()?.jeton || "", ...x }) })).json(); } catch (e) { throw new Error("Connexion impossible. Réessayez."); }
        if (r.erreur) { if (r.fini) P.ecrit(null); const e = new Error(r.erreur); e.fini = r.fini; e.trop = /trop grosse/.test(r.erreur); throw e; }
        return r.r;
      },
    };
    // Lien d'invitation : …#partage=CODE
    let invite = (location.hash.match(/^#partage=([a-z0-9]{8})$/i) || [])[1]?.toUpperCase();
    if (invite) { history.replaceState(null, "", location.pathname + location.search); if (P.lit()?.code === invite) invite = null; }
    const envois = new Map(); // un envoi répété après une coupure garde la même clé : une seule commande arrive
    const cleDe = (a) => { const t = JSON.stringify(a), x = envois.get(t); if (x && Date.now() - x.d < 900000) return x.c; const c = crypto.randomUUID(); envois.set(t, { c, d: Date.now() }); return c; };
    return async (nom, a) => {
      if (nom === "carte") return plan(a);
      if (nom === "partage_etat") {
        if (invite) { const i = invite; invite = null; const r = await fenetrePartage(titre, P, null, i); if (!r.idem) return r; }
        const s = P.lit(); if (!s) return { relie: false };
        if (s.neuf) { const r = await P.op("lire", { version: 0 }).catch((e) => { if (e.fini) return null; throw e; }); return r ? { relie: true, neuf: true, ...r } : { relie: false }; }
        return { relie: true, version: s.version, base: s.base };
      }
      if (nom === "partage_ouvrir") { const r = await fenetrePartage(titre, P, a.etat); return r.idem ? null : r; }
      if (nom === "partage_base") { const s = P.lit(); if (s) { delete s.neuf; P.ecrit({ ...s, version: a.version, base: a.base }); } return true; }
      if (nom === "partage_sync") {
        if (!P.lit()) return { fini: true };
        try { return await P.op(a.etat ? "ecrire" : "lire", a); }
        catch (e) { if (e.fini) { info("Le partage est terminé sur ce téléphone. Vos données y restent."); return { fini: true }; } if (e.trop) { info(e.message); return { trop: true }; } throw e; }
      }
      if (nom === "envoyer") {
        let r; try { r = await post("publier", { action: "message", cle: cleDe(a), type: a.type, champs: a.champs, ...(a.creneau ? { creneau: a.creneau } : {}), ...(a.libere ? { libere: a.libere, jetons: lit("imagine_suivi_" + slug, []) } : {}) }); } catch (e) { info("Non envoyé : " + e.message); throw e; }
        if (r.suivi) setTimeout(() => envois.delete(JSON.stringify(a)), 60000); // au-delà d'une minute, c'est une nouvelle commande
        if (suivi && r.suivi) suivi(r.suivi);
        info("✓ Bien transmis. La réponse arrivera dans « Mes commandes », en bas."); return { ok: true };
      }
      if (nom === "agenda") return (await post("publier", { action: "agenda", du: a.du, au: a.au })).occupes;
      if (nom === "moi") return lit(K, null) ? op("moi") : null;
      if (nom === "sortir") { const r = await op("sortir").catch(() => null); ecrit(K, null); qui = null; return r; }
      if (nom === "connecter") {
        const m = lit(K, null) ? await op("moi") : null; if (m) return m;
        return fenetre("Pour participer sur « " + (titre || "ce site") + " ».", (o, pseudo, mdp) => op(o, { pseudo, mdp }));
      }
      if (["ajouter", "lister", "modifier", "supprimer", "reagir"].includes(nom)) return op(nom, a);
      throw new Error("Fonction inconnue.");
    };
  };

  window.outilsEssai = function (cle, info, enLigne) {
    const K = "imagine_essai_" + cle, MOI = { id: "moi", pseudo: "Vous" };
    let b = lit(K, null) || { co: false, n: 0, l: [] }, rdv = [];
    const garde = () => { if (cle !== "controle") ecrit(K, b); };
    const vue = (x) => ({ id: x.id, objet: x.o, auteur: MOI, date: x.d, a_moi: b.co, prive: x.p, reactions: x.r.length ? Object.fromEntries(x.r.map((t) => [t, 1])) : {}, mes_reactions: b.co ? x.r : [] });
    const doit = () => { if (!b.co) throw new Error("Connectez-vous pour continuer."); };
    const un = (id) => { const x = b.l.find((y) => y.id === Number(id)); if (!x) throw new Error("Publication introuvable."); return x; };
    return async (nom, a) => {
      if (nom === "carte") return cle === "controle" ? null : plan(a, info);
      if (nom === "partage_etat") return { relie: false };
      if (nom === "partage_ouvrir") { info(enLigne ? "Ceci est l'aperçu. Pour partager, touchez « Ouvrir mon vrai site »." : "Aperçu : le partage marchera une fois votre appli en ligne. Un code permettra à chacun de la rejoindre."); return null; }
      if (nom === "agenda") return rdv.slice();
      if (nom === "envoyer" && a.type === "reservation" && a.creneau) { const c = a.creneau, avec = String(c.avec || "").toLowerCase(), t = Date.parse(c.debut + "Z"), f = (x) => new Date(x).toISOString().slice(0, 16); if (t) rdv.push({ avec, debut: f(t), fin: f(t + (c.duree || 30) * 60000) }); }
      if (nom === "envoyer" && a.libere) rdv = rdv.filter((x) => !(x.debut === a.libere.debut && x.avec === String(a.libere.avec || "").toLowerCase()));
      if (nom === "envoyer" && cle === "controle") return new Promise((ok) => setTimeout(() => ok({ ok: true }), 700)); // le temps de voir si le site dit merci trop tôt
      if (nom === "envoyer") { info(enLigne ? "Ceci est l'aperçu : rien n'a été envoyé. Pour un vrai essai, touchez « Ouvrir mon vrai site »." : "Aperçu : une fois le site en ligne, cet envoi arrivera dans « Messages »."); return { ok: true }; }
      if (nom === "moi") return b.co ? MOI : null;
      if (nom === "connecter") { if (!b.co) info("Aperçu : vous êtes connecté sous le nom « Vous ». En ligne, chaque visiteur aura son compte."); b.co = true; garde(); return MOI; }
      if (nom === "sortir") { b.co = false; garde(); return null; }
      if (nom === "lister") { const o = a.options || {}; return b.l.filter((x) => x.c === a.collection && (!o.avant || x.id < o.avant) && (b.co || !(x.p || o.moi))).sort((x, y) => y.id - x.id).slice(0, Math.min(o.limite || 50, 200)).map(vue); }
      doit();
      if (nom === "ajouter") { const x = { id: ++b.n, c: String(a.collection), o: a.objet, p: !!(a.options && a.options.prive), d: new Date().toISOString(), r: [] }; b.l.push(x); b.l = b.l.slice(-300); garde(); return vue(x); }
      if (nom === "modifier") { const x = un(a.id); x.o = a.objet; garde(); return vue(x); }
      if (nom === "supprimer") { un(a.id); b.l = b.l.filter((x) => x.id !== Number(a.id)); garde(); return true; }
      if (nom === "reagir") { const x = un(a.id), t = a.type || "jaime", y = x.r.includes(t); x.r = y ? x.r.filter((z) => z !== t) : [...x.r, t]; garde(); return { actif: !y, total: y ? 0 : 1 }; }
      throw new Error("Fonction inconnue.");
    };
  };

  /* Même règle que supabase/functions/publier/envois.ts : ce site perdrait-il des commandes ? */
  window.envoisManquants = function (html) {
    const code = html.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, " "), bouton = (mots) => new RegExp("<button\\b[^>]*>(?:<(?!/button)[^>]*>|[^<]){0,80}?(?:" + mots + ")", "i").test(code);
    if (/ceci est une d[ée]monstration|paiement simul[ée]|commande simul[ée]e|aucune commande r[ée]elle/i.test(code)) return "Ce site dit à vos clients que c'est une démonstration.";
    if (/Imagine\s*(?:\?\.|\.)\s*(?:envoyer|formulaire)\b/.test(code)) return null;
    if (bouton("(?:finaliser|confirmer|valider|passer) (?:la |ma |votre )?commande|commander|panier")) return "Les commandes de ce site ne vous arriveraient pas.";
    return /type=\\?["']?(?:tel|email)\b/i.test(code) && bouton("envoyer|r[ée]server|contacter|demander|devis|inscri|[ée]crire") ? "Les demandes de ce site ne vous arriveraient pas." : null;
  };
  // Ce que l'IA doit faire pour réparer
  window.GUIDE_ENVOI = [
    "Remplace le formulaire fautif par le bloc fourni par Imagine : un élément vide <div id=\"commande\"></div>, puis window.Imagine.formulaire(element, options) à chaque affichage de cette page. Il demande Nom et Téléphone ou E-mail, fait le total, envoie, et affiche la réussite ou l'erreur. N'écris ni formulaire, ni message de réussite à côté.",
    "options : { type: 'commande', 'reservation', 'devis', 'inscription' ou 'contact' ; articles: () => [{ nom, option, quantite, prix }] lus dans le panier (nom exact de la fiche) ; livraison: () => prix ou 0 ; champs: [{ nom, type: 'texte', 'long', 'date', 'heure', 'nombre' ou 'choix', choix: [], obligatoire: true }] pour les autres questions ; creneau: () => ({ avec, debut, duree }) pour un rendez-vous ; infos: () => ({ Prestation: '…' }) ; apres: () => vider le panier et réafficher }.",
    "Quand le panier change pendant que le bloc est affiché, appelle la fonction actualiser() renvoyée par Imagine.formulaire.",
    "Enlève toute mention de démonstration ou de paiement simulé.",
  ];

  /* Contrôle automatique : ouvre le site dans un cadre invisible, touche ses boutons et note les erreurs. */
  window.controler = function (html) {
    return new Promise((ok) => {
      const f = document.createElement("iframe"), e = new Set(), m = envoisManquants(html), bilan = { arrives: [], perdus: [], reste: /Imagine\s*(?:\?\.|\.)\s*(?:envoyer|formulaire)\b/.test(html) }; if (m) { e.add(m); bilan.perdus.push(m); }
      f.title = "Contrôle"; f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
      f.style.cssText = "position:fixed;left:0;top:0;width:390px;height:800px;opacity:.01;pointer-events:none;z-index:-1;border:0";
      const fin = () => { removeEventListener("message", ec); clearTimeout(t); f.remove(); ok(Object.assign([...e].slice(0, 12), bilan)); };
      const ec = (m) => { if (m.source !== f.contentWindow || !m.data) return; if (m.data.imagine === "souci") e.add(String(m.data.t).slice(0, 300)); if (m.data.imagine === "controle_fini") { bilan.arrives.push(...(m.data.arrives || [])); bilan.perdus.push(...(m.data.perdus || [])); bilan.reste = !!m.data.reste; fin(); } };
      const t = setTimeout(fin, 45000);
      addEventListener("message", ec); document.body.append(f);
      afficherSite(f, html, "controle", outilsEssai("controle", () => {}), true);
    });
  };
})();
