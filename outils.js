/* Fonctions offertes aux sites créés par Imagine : messages au propriétaire, comptes des visiteurs, données partagées.
   outilsReels : site en ligne. outilsEssai : aperçu, tout reste sur ce téléphone. */
(function () {
  const lit = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const ecrit = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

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
    return async (nom, a) => {
      if (nom === "envoyer") {
        let r; try { r = await post("publier", { action: "message", type: a.type, champs: a.champs }); } catch (e) { info("Non envoyé : " + e.message); throw e; }
        if (suivi && r.suivi) suivi(r.suivi);
        info("✓ Bien transmis. La réponse arrivera dans « Mes commandes », en bas."); return { ok: true };
      }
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
    let b = lit(K, null) || { co: false, n: 0, l: [] };
    const garde = () => { if (cle !== "controle") ecrit(K, b); };
    const vue = (x) => ({ id: x.id, objet: x.o, auteur: MOI, date: x.d, a_moi: b.co, prive: x.p, reactions: x.r.length ? Object.fromEntries(x.r.map((t) => [t, 1])) : {}, mes_reactions: b.co ? x.r : [] });
    const doit = () => { if (!b.co) throw new Error("Connectez-vous pour continuer."); };
    const un = (id) => { const x = b.l.find((y) => y.id === Number(id)); if (!x) throw new Error("Publication introuvable."); return x; };
    return async (nom, a) => {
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

  /* Contrôle automatique : ouvre le site dans un cadre invisible, touche ses boutons et note les erreurs. */
  window.controler = function (html) {
    return new Promise((ok) => {
      const f = document.createElement("iframe"), e = new Set();
      f.title = "Contrôle"; f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
      f.style.cssText = "position:fixed;left:0;top:0;width:390px;height:800px;opacity:.01;pointer-events:none;z-index:-1;border:0";
      const fin = () => { removeEventListener("message", ec); clearTimeout(t); f.remove(); ok([...e].slice(0, 12)); };
      const ec = (m) => { if (m.source !== f.contentWindow || !m.data) return; if (m.data.imagine === "souci") e.add(String(m.data.t).slice(0, 300)); if (m.data.imagine === "controle_fini") fin(); };
      const t = setTimeout(fin, 15000);
      addEventListener("message", ec); document.body.append(f);
      afficherSite(f, html, "controle", outilsEssai("controle", () => {}), true);
    });
  };
})();
