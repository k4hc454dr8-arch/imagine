/* Affiche un site créé par Imagine dans un cadre isolé.
   Le cadre n'a pas accès à la page qui l'entoure ; sa mémoire (localStorage) est gardée ici, séparée pour chaque site. */
(function () {
  /* Comme une vraie application : ni pincement, ni double toucher, ni zoom tout seul en écrivant dans un champ.
     Imagine : toujours. Site d'un client : seulement ouvert depuis l'écran d'accueil ; dans un navigateur, ses visiteurs peuvent toujours agrandir. */
  const FIGE = function () {
    const s = document.createElement("style"); s.textContent = "html,body{touch-action:pan-x pan-y!important}"; (document.head || document.documentElement).append(s);
    for (const g of ["gesturestart", "gesturechange"]) document.addEventListener(g, (e) => e.preventDefault(), { passive: false }); // iPhone
    addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false }); // pavé tactile d'un ordinateur
  };
  let fige = false;
  window.commeUneAppli = function () {
    if (fige) return; fige = true; FIGE();
    const m = document.querySelector("meta[name=viewport]"); if (m) m.content = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";
  };
  const DANS = function (init, controle) {
    const mem = (o, dit) => ({
      getItem: (k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null),
      setItem: (k, v) => { o[k] = String(v); dit(o); },
      removeItem: (k) => { delete o[k]; dit(o); },
      clear: () => { for (const k in o) delete o[k]; dit(o); },
      key: (i) => Object.keys(o)[i] ?? null,
      get length() { return Object.keys(o).length; },
    });
    const def = (n, v) => { try { Object.defineProperty(window, n, { value: v, configurable: true }); } catch (e) {} };
    def("localStorage", mem(init, (o) => parent.postMessage({ imagine: "memoire", o }, "*")));
    def("sessionStorage", mem({}, () => {}));
    addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
      const h = a.getAttribute("href");
      if (/^(tel|mailto|sms):/i.test(h)) { e.preventDefault(); parent.postMessage({ imagine: "lien", h }, "*"); }
      else if (/^https?:/i.test(h)) { a.target = "_blank"; a.rel = "noopener"; }
    }, true);
    // Liens internes (#produits, index.html, vide) : sans ça, le téléphone chargerait la page Imagine dans le cadre.
    addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest("a[href]"); if (!a || e.defaultPrevented) return;
      const h = a.getAttribute("href").trim();
      if (/^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith("//")) return;
      e.preventDefault();
      const i = h.indexOf("#"), id = i < 0 ? "" : decodeURIComponent(h.slice(i + 1));
      if (id) { try { location.hash = id; } catch (x) {} }
      const c = id && (document.getElementById(id) || document.getElementsByName(id)[0]);
      if (c) c.scrollIntoView({ behavior: "smooth" }); else if (!id || id === "top") scrollTo({ top: 0, behavior: "smooth" });
    });
    // Fonctions offertes au site ; le travail est fait par la page Imagine qui l'entoure (voir outils.js)
    let n = 0, partis = 0; const attente = {}, recus = [];
    const demande = (nom, args, delai) => new Promise((ok, non) => {
      if (nom === "envoyer" || nom === "ajouter") partis++;
      const id = ++n; attente[id] = [ok, non];
      let a = {}; try { a = JSON.parse(JSON.stringify(args || {})); } catch (e) {}
      parent.postMessage({ imagine: "demande", id, nom, args: a }, "*");
      if (delai) setTimeout(() => { if (attente[id]) { delete attente[id]; non(new Error("Pas de réponse, réessayez.")); } }, delai);
    });
    const envoyer = (type, champs, o) => { recus.push({ type: String(type || "message"), champs: champs || {}, libere: o && o.libere }); return demande("envoyer", { type: String(type || "message"), champs, creneau: o && o.creneau, libere: o && o.libere }, 20000); };
    /* Partage à plusieurs : l'appli donne lire() et ecrire(etat), le reste se fait ici.
       base = dernière version commune connue ; elle sert à fusionner sans perdre les changements de chacun. */
    const objet = (x) => x && typeof x === "object" && !Array.isArray(x);
    const pareil = (a, b) => {
      if (a === b) return true;
      if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => pareil(x, b[i]));
      if (!objet(a) || !objet(b)) return false;
      const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => Object.prototype.hasOwnProperty.call(b, x) && pareil(a[x], b[x]));
    };
    const cleDe = (listes) => {
      const tout = listes.flat(), unique = (f) => listes.every((l) => new Set(l.map(f)).size === l.length);
      if (tout.every((x) => x === null || typeof x !== "object")) return unique((x) => x) ? (x) => x : null;
      if (!tout.every(objet)) return null;
      for (const k of ["id", "cle", "nom", "n", "name", "titre", "date"]) if (tout.every((x) => /^(string|number)$/.test(typeof x[k])) && unique((x) => x[k])) return (x) => x[k];
      return null;
    };
    const fusion = (b, m, t) => {
      if (pareil(m, t) || pareil(b, t)) return m;
      if (pareil(b, m)) return t;
      if (m === undefined) return t; // supprimé ici mais changé ailleurs : on garde
      if (t === undefined) return m;
      if (objet(m) && objet(t)) {
        const o = {}, B = objet(b) ? b : {};
        for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) { if (k === "__proto__") continue; const v = fusion(B[k], m[k], t[k]); if (v !== undefined) o[k] = v; }
        return o;
      }
      if (Array.isArray(m) && Array.isArray(t)) {
        const B = Array.isArray(b) ? b : [], c = cleDe([B, m, t]);
        if (c) {
          const mb = new Map(B.map((x) => [c(x), x])), mm = new Map(m.map((x) => [c(x), x])), mt = new Map(t.map((x) => [c(x), x]));
          const un = pareil(B.map(c), m.map(c)) ? t : m, deux = un === t ? m : t, r = [];
          for (const k of new Set([...un.map(c), ...deux.map(c)])) { const v = fusion(mb.get(k), mm.get(k), mt.get(k)); if (v !== undefined) r.push(v); }
          return r;
        }
        if (m.length === t.length) return m.map((x, i) => fusion(B[i], x, t[i]));
      }
      return m;
    };
    const partage = (() => {
      let app = null, base = null, version = 0, relie = false, occupe = false, suite = null, bouge = Date.now(), lu = 0, refus = "";
      const net = (x) => JSON.parse(JSON.stringify(x));
      const local = () => net(app.lire());
      const statut = () => { try { app.statut && app.statut(relie); } catch (e) {} };
      // On ne redessine pas l'appli pendant que la personne écrit
      const ecritEnCours = () => { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(checkbox|radio|button|submit|range)$/.test(a.type) || !!document.querySelector("dialog[open]"); };
      const pose = async (v, etat) => { version = v; base = etat; await demande("partage_base", { version, base }, 8000).catch(() => {}); };
      const recoit = async (r) => {
        const mien = local(), n = fusion(base, mien, r.etat);
        if (!pareil(n, mien)) app.ecrire(net(n));
        await pose(r.version, r.etat);
      };
      const coupe = () => { relie = false; base = null; statut(); };
      const tour = async () => {
        if (!relie || occupe) return; occupe = true;
        try {
          for (let i = 0; i < 4 && relie; i++) {
            const mien = local(), change = !pareil(mien, base);
            if (change) { bouge = Date.now(); if (JSON.stringify(mien) === refus) break; }
            else if (i || Date.now() - lu < (Date.now() - bouge < 120000 ? 3500 : 12000)) break;
            const r = await demande("partage_sync", change ? { version, etat: mien } : { version }, 20000);
            lu = Date.now();
            if (r && r.fini) { coupe(); break; }
            if (r && r.trop) { refus = JSON.stringify(mien); break; }
            if (r.ok) { await pose(r.version, mien); break; }
            if (!r.etat) break;
            bouge = Date.now();
            if (ecritEnCours()) break;
            await recoit(r);
          }
        } catch (e) {} finally { occupe = false; }
      };
      const lance = () => { if (!suite) suite = setInterval(() => { if (!document.hidden) tour(); }, 1000); };
      const prend = async (r) => {
        if (!r) return;
        if (!r.relie) { if (relie) coupe(); return; }
        if (r.neuf) { app.ecrire(net(r.etat)); await pose(r.version, r.etat); }
        else { base = r.base; version = r.version; }
        lu = 0; relie = true; statut(); lance();
      };
      document.addEventListener("visibilitychange", () => { if (!document.hidden) { lu = 0; tour(); } });
      return Object.freeze({
        activer: (o) => {
          if (!o || typeof o.lire !== "function" || typeof o.ecrire !== "function") return Promise.reject(new Error("activer attend { lire, ecrire }."));
          app = o; return demande("partage_etat", {}, 0).then(prend).then(() => relie, () => false);
        },
        ouvrir: async () => {
          if (!app) throw new Error("Appelez Imagine.partage.activer d'abord.");
          if (relie) await tour();
          await prend(await demande("partage_ouvrir", { etat: local() }, 0)); return relie;
        },
      });
    })();
    Object.defineProperty(window, "Imagine", { value: Object.freeze({
      envoyer, formulaire: (el, o) => formulaire(el, o), carte: (el, adresse) => carte(el, adresse),
      compte: Object.freeze({ moi: () => demande("moi", {}, 20000), connecter: () => demande("connecter", {}, 0), sortir: () => demande("sortir", {}, 20000) }),
      donnees: Object.freeze({
        ajouter: (collection, objet, options) => demande("ajouter", { collection, objet, options }, 20000),
        lister: (collection, options) => demande("lister", { collection, options }, 20000),
        modifier: (id, objet) => demande("modifier", { id, objet }, 20000),
        supprimer: (id) => demande("supprimer", { id }, 20000),
        reagir: (id, type) => demande("reagir", { id, type }, 20000),
      }),
      agenda: Object.freeze({ occupes: (o) => demande("agenda", { du: o && o.du, au: o && o.au }, 20000) }),
      partage,
    }) });
    addEventListener("message", (e) => {
      const d = e.data; if (e.source !== parent || !d || d.imagine !== "recu" || !attente[d.id]) return;
      const [ok, non] = attente[d.id]; delete attente[d.id]; d.erreur ? non(new Error(d.erreur)) : ok(d.r);
    });
    /* Le bloc de commande, réservation, devis ou contact fourni par Imagine. Le site dit seulement ce qu'il vend ; ici on demande de quoi répondre,
       on fait le compte, on envoie, et on ne dit « envoyé » qu'une fois la demande vraiment arrivée. */
    const saisies = {}, blocs = []; const argent = (x) => { const t = String(x ?? "").replace(/[\s€]|euros?/gi, "").replace(",", "."); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
    const formulaire = (el, o) => {
      if (!el || !el.style) throw new Error("Imagine.formulaire attend l'élément où s'afficher.");
      o = o || {}; const type = ["commande", "reservation", "devis", "inscription", "contact"].includes(o.type) ? o.type : "contact", garde = saisies[type] = saisies[type] || {};
      const fait = (t, css, x) => Object.assign(document.createElement(t), { style: css || "" }, x || {}), eur = (v) => v.toFixed(2).replace(".", ",").replace(",00", "") + " €", appel = (f) => (typeof f === "function" ? f() : f);
      let sur = "", r = null; try { const c = getComputedStyle(document.documentElement); sur = o.couleur || ["--accent", "--principal", "--primary", "--primaire", "--couleur"].map((v) => c.getPropertyValue(v).trim()).find(Boolean) || ""; } catch (e) {}
      const lignes = () => (type === "commande" || o.articles ? appel(o.articles) || [] : []).map((a) => ({ nom: String((a && a.nom) || "").trim(), option: String((a && a.option) || "").trim(), n: Math.max(1, Math.round(Number(a && a.quantite) || 1)), prix: argent(a && a.prix) })).filter((a) => a.nom);
      const compte = () => { const l = lignes(), p = argent(appel(o.livraison)) || 0; return { l, p, total: l.length && l.every((a) => a.prix !== null) ? Math.round((l.reduce((s, a) => s + a.prix * a.n, 0) + p) * 100) / 100 : null }; };
      el.textContent = ""; const f = fait("form", "display:grid;gap:14px;font-size:16px;line-height:1.45;text-align:left", { noValidate: true }); f.dataset.imagine = type;
      const recap = fait("div", "display:grid;gap:4px"); f.append(recap);
      const trait = "1.5px solid color-mix(in srgb,currentColor 35%,transparent)", cases = [];
      const ajoute = (c) => {
        const nom = String(c.nom || "").trim(); if (!nom || cases.some((x) => x.nom === nom)) return; const b = fait("label", "display:grid;gap:5px;font-weight:600"); b.append(nom + (c.obligatoire ? "" : c.aide ? "" : " (facultatif)"));
        const T = { date: "date", heure: "time", nombre: "number", tel: "tel", email: "email" }, i = document.createElement(c.type === "choix" ? "select" : c.type === "long" ? "textarea" : "input");
        if (i.tagName === "INPUT") i.type = T[c.type] || "text"; if (c.type === "long") i.rows = 3; else if (c.type !== "choix") i.autocomplete = { tel: "tel", email: "email" }[c.type] || (nom === "Nom" ? "name" : "off");
        if (c.type === "choix") for (const x of ["", ...(c.choix || [])]) i.append(fait("option", "", { value: String(x), textContent: x === "" ? "Choisissez…" : String(x) }));
        if (c.type === "date") i.min = c.min || new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
        if (i.tagName !== "SELECT") i.maxLength = c.type === "long" ? 1500 : 200;
        i.name = nom; i.style.cssText = "font:inherit;font-weight:400;color:inherit;background:color-mix(in srgb,currentColor 4%,transparent);border:" + trait + ";border-radius:12px;padding:12px 14px;width:100%;box-sizing:border-box;min-height:48px";
        if (garde[nom] !== undefined) i.value = garde[nom]; i.oninput = i.onchange = () => { garde[nom] = i.value; };
        b.append(i); if (c.aide) b.append(fait("small", "font-weight:400;opacity:.8", { textContent: c.aide })); f.append(b); cases.push({ nom, i, c });
      };
      for (const c of Array.isArray(o.champs) ? o.champs : []) if (c && !/^(nom|t[ée]l[ée]phone|e-?mail)$/i.test(String(c.nom))) ajoute(c);
      ajoute({ nom: "Nom", obligatoire: true }); ajoute({ nom: "Téléphone", type: "tel", aide: "Téléphone ou e-mail : un seul suffit." }); ajoute({ nom: "E-mail", type: "email", aide: "Vous serez prévenu de la réponse." });
      if (type !== "contact" || (o.champs || []).every((c) => c.type !== "long")) ajoute({ nom: "Message", type: "long", obligatoire: type === "contact", aide: type === "contact" ? "" : undefined });
      const err = fait("p", "margin:0;color:#b3261e;background:#fff;border-radius:10px;padding:10px 12px;font-weight:600"); err.hidden = true; err.setAttribute("role", "alert");
      const mot = o.bouton || { commande: "Envoyer ma commande", reservation: "Demander ce rendez-vous", devis: "Demander un devis", inscription: "M'inscrire", contact: "Envoyer" }[type];
      const b = fait("button", "font:inherit;font-weight:700;border:0;border-radius:14px;padding:14px 18px;min-height:52px;cursor:pointer;background:#1d1d1f;color:#fff", { type: "submit", textContent: mot }); if (sur) { b.style.background = sur; }
      f.append(err, b); el.append(f);
      try { const m = (getComputedStyle(b).backgroundColor.match(/[\d.]+/g) || []).map(Number); if (m.length >= 3 && m[0] * .3 + m[1] * .59 + m[2] * .11 > 160) b.style.color = "#111"; } catch (e) {}
      const actualiser = () => {
        const c = compte(); recap.textContent = "";
        for (const a of c.l) { const d = fait("div", "display:flex;justify-content:space-between;gap:12px"); d.append(fait("span", "", { textContent: a.n + " × " + a.nom + (a.option ? " (" + a.option + ")" : "") }), fait("span", "white-space:nowrap", { textContent: a.prix === null ? "prix à confirmer" : eur(a.prix * a.n) })); recap.append(d); }
        if (c.l.length && c.p) { const d = fait("div", "display:flex;justify-content:space-between"); d.append(fait("span", "", { textContent: "Livraison" }), fait("span", "", { textContent: eur(c.p) })); recap.append(d); }
        if (c.total !== null) { const d = fait("div", "display:flex;justify-content:space-between;font-weight:700;font-size:18px;border-top:" + trait + ";padding-top:8px;margin-top:4px"); d.append(fait("span", "", { textContent: "Total" }), fait("span", "", { textContent: eur(c.total) })); recap.append(d); }
        recap.hidden = !c.l.length;
      };
      const rate = (t, i) => { err.textContent = t; err.hidden = false; if (i) i.focus(); else err.scrollIntoView({ block: "nearest" }); };
      f.onsubmit = async (e) => {
        e.preventDefault(); if (b.disabled) return; err.hidden = true; const v = (x) => (cases.find((y) => y.nom === x) || { i: { value: "" } }).i, c = compte();
        if (type === "commande" && !c.l.length) return rate("Votre panier est vide. Ajoutez d'abord un article.");
        for (const x of cases) if (x.c.obligatoire && !x.i.value.trim()) return rate("Remplissez « " + x.nom + " ».", x.i);
        const tel = v("Téléphone").value.replace(/\D/g, ""), mail = v("E-mail").value.trim();
        if (!tel && !mail) return rate("Indiquez un téléphone ou un e-mail, pour qu'on puisse vous répondre.", v("Téléphone"));
        if (tel && (tel.length < 8 || tel.length > 15)) return rate("Vérifiez votre numéro de téléphone.", v("Téléphone")); if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) return rate("Vérifiez votre e-mail.", v("E-mail"));
        const champs = {}; for (const [k, x] of Object.entries(appel(o.infos) || {})) if (x !== undefined && x !== null && String(x).trim()) champs[k] = String(x);
        for (const x of cases) if (x.i.value.trim()) champs[x.nom] = x.i.type === "date" ? x.i.value.split("-").reverse().join("/") : x.i.value.trim();
        if (c.l.length) { champs.Articles = c.l.map((a) => a.n + " × " + a.nom + (a.option ? " (" + a.option + ")" : "") + (a.prix === null ? "" : " – " + eur(a.prix * a.n))).concat(c.p ? ["1 × Livraison – " + eur(c.p)] : []).join("\n"); if (c.total !== null) champs.Total = eur(c.total); }
        const cr = appel(o.creneau); if (type === "reservation" && o.creneau && !cr) return rate("Choisissez d'abord une heure.");
        b.disabled = true; b.textContent = "Envoi en cours…";
        try { await envoyer(type, champs, cr ? { creneau: cr } : undefined); }
        catch (x) { b.disabled = false; b.textContent = mot; rate(x.message || "L'envoi n'a pas fonctionné. Réessayez."); try { o.erreur && o.erreur(x.message); } catch (y) {} return; }
        for (const k of Object.keys(garde)) if (!/^(Nom|Téléphone|E-mail)$/.test(k)) delete garde[k];
        el.textContent = ""; const ok = fait("div", "display:grid;gap:10px;text-align:left"); ok.setAttribute("role", "status"); ok.append(fait("p", "margin:0;font-weight:700;font-size:18px", { textContent: "✓ Demande envoyée" }), fait("p", "margin:0", { textContent: "La réponse arrivera dans « Mes commandes », en bas de l'écran." }));
        const re = fait("button", "font:inherit;color:inherit;background:none;border:" + trait + ";border-radius:12px;min-height:44px;padding:8px 14px;cursor:pointer;justify-self:start", { type: "button", textContent: "Faire une autre demande" }); re.onclick = () => formulaire(el, o); ok.append(re); el.append(ok);
        try { o.apres && o.apres(champs); } catch (y) { console.error(y); }
        setTimeout(() => { if (ok.isConnected) ok.scrollIntoView({ block: "center" }); }, 60); // la page vient de raccourcir : la réussite reste sous les yeux
      };
      if (controle && type === "commande") blocs.push(lignes); // l'essai vérifie que le panier arrive jusqu'ici
      actualiser(); return Object.freeze({ actualiser });
    };
    // Carte : plan de l'adresse avec repère et itinéraire, dessinés par Imagine
    const carte = async (el, adresse) => {
      if (!el || !el.style) return; const a = String(adresse || "").replace(/\s+/g, " ").trim(); el.style.display = "none"; el.textContent = "";
      if (a.length < 5) return;
      const r = await demande("carte", { adresse: a }, 45000).catch(() => null); if (!r || r.ville || !el.isConnected) return;
      const q = encodeURIComponent(r.adresse || a), fait = (t, css, x) => Object.assign(document.createElement(t), x || {}, { style: css }), pomme = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
      const bloc = fait("div", "border:1px solid color-mix(in srgb,currentColor 20%,transparent);border-radius:16px;overflow:hidden;background:color-mix(in srgb,currentColor 4%,transparent)");
      if (r.image) {
        const v = fait("a", "position:relative;display:block;aspect-ratio:8/5;overflow:hidden", { href: "https://www.google.com/maps/search/?api=1&query=" + q }); v.setAttribute("aria-label", "Ouvrir le plan : " + (r.adresse || a));
        v.append(fait("img", "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block", { src: r.image, alt: "Plan du quartier", loading: "lazy" }));
        v.insertAdjacentHTML("beforeend", '<svg viewBox="0 0 24 32" aria-hidden="true" style="position:absolute;left:50%;top:50%;width:34px;height:45px;transform:translate(-50%,-100%);filter:drop-shadow(0 3px 4px rgba(0,0,0,.4))"><path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.5 12 32 12 32s12-11.5 12-20.1C24 5.3 18.600 0 12 0z" fill="#d62f2f" stroke="#fff" stroke-width="1.2"/><circle cx="12" cy="11.8" r="4.5" fill="#fff"/></svg><span style="position:absolute;right:6px;bottom:4px;font:10px system-ui;color:#333;background:rgba(255,255,255,.8);padding:1px 5px;border-radius:4px">© IGN</span>');
        bloc.append(v);
      }
      const bas = fait("div", "padding:12px 14px;display:flex;flex-wrap:wrap;gap:8px"), texte = fait("p", "margin:0;flex:1 0 100%;font-weight:600"); texte.textContent = r.adresse || a; bas.append(texte);
      const lien = (t, h) => { const x = fait("a", "display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border-radius:22px;border:1.5px solid currentColor;color:inherit;text-decoration:none;font-weight:600", { href: h }); x.textContent = t; bas.append(x); };
      lien(pomme ? "Y aller avec Google Maps" : "Itinéraire", "https://www.google.com/maps/dir/?api=1&destination=" + q); if (pomme) lien("Y aller avec Plans", "https://maps.apple.com/?daddr=" + q);
      bloc.append(bas); el.append(bloc); el.style.display = "";
    };
    // « Toucher pour changer » : la personne touche un élément, on dit à Imagine ce que c'est ; le site ne réagit pas pendant ce temps
    if (!controle) {
      let vise = false, repere = null, choisi = null;
      const place = () => { if (!repere || !choisi) return; const r = choisi.getBoundingClientRect(); Object.assign(repere.style, { left: r.left - 4 + "px", top: r.top - 4 + "px", width: r.width + 8 + "px", height: r.height + 8 + "px", display: r.width ? "block" : "none" }); };
      addEventListener("message", (e) => {
        const d = e.data; if (e.source !== parent || !d) return;
        if (d.imagine === "viser") {
          vise = !!d.actif; choisi = null;
          if (!repere) { repere = document.createElement("div"); repere.style.cssText = "position:fixed;z-index:2147483647;border:3px solid #2a8fd6;border-radius:10px;background:rgba(42,143,214,.12);pointer-events:none;display:none"; }
          if (vise) document.documentElement.append(repere); else repere.remove();
          repere.style.display = "none";
        }
        if (d.imagine === "remplace") { const w = document.createTreeWalker(document.body, 4); while (w.nextNode()) if (w.currentNode.data.replace(/\s+/g, " ").trim() === d.avant && !/^(SCRIPT|STYLE)$/.test(w.currentNode.parentElement.tagName)) w.currentNode.data = d.apres; setTimeout(place, 50); }
      });
      addEventListener("scroll", place, true);
      for (const t of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "submit", "change", "focusin"]) addEventListener(t, (e) => { if (vise) { e.stopImmediatePropagation(); if (t === "submit" || t === "mousedown") e.preventDefault(); } }, { capture: true, passive: !/submit|mousedown/.test(t) });
      const mots = (n) => (n.data || "").replace(/\s+/g, " ").trim();
      addEventListener("click", (e) => {
        if (!vise) return; e.preventDefault(); e.stopImmediatePropagation();
        let x = e.target; if (!x || x === document.documentElement || x === document.body) return;
        const bouton = x.closest("button,[role=button],summary,label") || (x.closest("a") && !x.closest("a").querySelector("img,h1,h2,h3") ? x.closest("a") : null);
        let n = null;
        if (bouton) { x = bouton; const w = document.createTreeWalker(x, 4); while (w.nextNode()) if (mots(w.currentNode)) { n = w.currentNode; break; } }
        else {
          const c = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null, z = c && c.startContainer;
          if (z && z.nodeType === 3 && mots(z) && x.contains(z)) { const g = document.createRange(); g.selectNodeContents(z); const r = g.getBoundingClientRect(); if (e.clientX > r.left - 20 && e.clientX < r.right + 20 && e.clientY > r.top - 12 && e.clientY < r.bottom + 12) { n = z; x = z.parentElement; } }
        }
        const st = getComputedStyle(x), image = x.tagName === "IMG" ? x.currentSrc || x.src : n ? "" : (st.backgroundImage.match(/url\("?(https?:[^")]+)/) || [])[1] || "";
        choisi = x; place();
        const T = x.tagName, quoi = image ? "Image" : bouton && T !== "A" ? "Bouton" : /^H[1-6]$/.test(T) || (x.parentElement && /^H[1-6]$/.test(x.parentElement.tagName)) ? "Titre" : T === "A" ? (parseFloat(st.paddingLeft) > 6 ? "Bouton" : "Lien") : /^(INPUT|SELECT|TEXTAREA)$/.test(T) ? "Champ" : n ? "Texte" : "Bloc";
        // Où : le titre visible le plus proche au-dessus
        let ou = ""; for (const h of document.querySelectorAll("h1,h2,h3")) if (h !== x && !h.contains(x) && h.offsetParent && h.compareDocumentPosition(x) & 4) ou = mots({ data: h.textContent });
        parent.postMessage({ imagine: "vise", v: { quoi, texte: n ? mots(n) : "", contenu: mots({ data: x.innerText || x.getAttribute("aria-label") || x.placeholder || "" }).slice(0, 120), image, ou: ou.slice(0, 80), couleur: st.color, fond: st.backgroundColor } }, "*");
      }, true);
    }
    // Amène l'aperçu jusqu'à une photo, en ouvrant la bonne page si elle est cachée.
    const pause = (n) => new Promise((r) => setTimeout(r, n));
    addEventListener("message", async (e) => {
      const d = e.data; if (e.source !== parent || !d || d.imagine !== "montre" || controle) return;
      const cible = () => [...document.querySelectorAll("img,[style*='url(']")].find((x) => x.offsetParent !== null && ((x.currentSrc || x.src || "") + (x.getAttribute("style") || "")).includes(d.url));
      await pause(document.readyState === "complete" ? 0 : 700);
      let x = cible();
      if (!x) for (const b of [...document.querySelectorAll("nav a,nav button,header a,header button,[role=tab]")].slice(0, 12)) { if (b.offsetParent === null || /^(https?|tel|mailto|sms):/i.test(b.getAttribute("href") || "")) continue; b.click(); await pause(250); if ((x = cible())) break; }
      if (x) {
        const va = () => x.scrollIntoView({ block: "center" });
        x.loading = "eager"; va(); await pause(500); va();
        const av = [x.style.outline, x.style.outlineOffset]; x.style.outline = "4px solid #ff8a1f"; x.style.outlineOffset = "-4px"; setTimeout(() => { x.style.outline = av[0]; x.style.outlineOffset = av[1]; }, 2500);
      }
      parent.postMessage({ imagine: "montree", ok: !!x }, "*");
    });
    if (controle) {
      let touche = "";
      const dit = (t) => parent.postMessage({ imagine: "souci", t }, "*");
      /* Fausse commande : remplit chaque formulaire qui demande un téléphone ou un e-mail, l'envoie, et regarde si quelque chose part vraiment.
         « Merci, c'est envoyé » alors que rien n'est parti = commande perdue. */
      const arrives = [], perdus = [], sortes = new Set(), passes = new Set(), essayes = new Set(), voit = (x) => x.offsetParent !== null; let insiste = false, essaisDates = 0; // insiste : 2e passage, on coche aussi ce qui n'est pas marqué obligatoire
      const remplit = (x) => {
        const coche = x.type === "checkbox" || x.type === "radio"; if (x.disabled || x.readOnly || !voit(x) && !(coche && [...(x.labels || [])].some(voit))) return; // une case est souvent cachée derrière son joli bouton
        const nom = ((x.labels && x.labels[0] && x.labels[0].textContent) || "") + " " + (x.placeholder || "") + " " + x.name + " " + x.id, plus = (j) => new Date(Date.now() + j * 864e5).toISOString().slice(0, 10);
        if (x.type === "checkbox") { const g = insiste && x.name ? [...document.getElementsByName(x.name)] : []; if (x.required && !x.checked || g.length > 1 && !g.some((y) => y.checked)) x.click(); return; }
        if (x.type === "radio") { const g = [...(x.form || document).querySelectorAll("input[type=radio]")].filter((y) => y.name === x.name); if (!g.some((y) => y.checked)) x.click(); return; }
        if (/^(submit|button|reset|image|file|hidden|password|search)$/.test(x.type) || x.tagName === "BUTTON" || x.value && x.type !== "text" && !(insiste && x.type === "date" && essaisDates > 1)) return;
        if (x.tagName === "SELECT") { const o = [...x.options].find((y) => y.value && !y.disabled); if (o) x.value = o.value; }
        else if (!x.value || insiste && x.type === "date") {
          const rang = [...document.querySelectorAll("input[type=date]")].indexOf(x); // jours tous différents, et d'autres jours si le premier choix est un jour fermé
          let v = x.type === "email" || /mail/i.test(nom) ? "essai@imagine.test" : x.type === "tel" || /t[ée]l|portable|mobile/i.test(nom) ? "0612345678" : x.type === "date" ? plus(4 + Math.max(0, rang) + (insiste ? essaisDates : 0)) : x.type === "time" ? "10:30" : x.type === "datetime-local" ? plus(4) + "T10:30" : x.type === "number" ? String(x.min || 1) : /postal|\bcp\b/i.test(nom) ? "69002" : /ville/i.test(nom) ? "Lyon" : /adresse|rue/i.test(nom) ? "1 rue de l'Essai" : /nom/i.test(nom) ? "Essai Imagine" : "Essai automatique";
          if (x.type === "date" && x.min && v < x.min) v = new Date(Date.parse(x.min) + Math.max(0, rang) * 864e5).toISOString().slice(0, 10);
          if (x.maxLength > 0) v = v.slice(0, x.maxLength); x.value = v;
        }
        x.dispatchEvent(new Event("input", { bubbles: true })); x.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const VEUT = /command|r[ée]serv|envoy|contact|demand|devis|inscri|rendez-vous|\brdv\b|valider|confirmer/i, DIT = /merci|bien (?:re[çc]u|envoy|parti|enregistr|transmis)|(?:demande|commande|message|r[ée]servation)[^.!?]{0,25}(?:envoy|enregistr|confirm|transmis|re[çc]u|valid)|c['’]est (?:envoy|not|parti)/i, PASDIT = /merci de |veuillez|indiquez|obligatoire|invalide|erreur|r[ée]essayez|\bvide\b|ajoutez|choisissez|sera |une fois /i;
      const attends = (n) => new Promise((r) => setTimeout(r, n)), lisse = () => document.body.innerText.split("\n").map((t) => t.trim()).filter(Boolean), neufs = (avant) => lisse().filter((t) => !avant.has(t) && t.length < 200);
      const annonce = (l) => l.some((t) => DIT.test(t) && !PASDIT.test(t));
      const perdu = (t) => { if (!perdus.includes(t)) perdus.push(t); };
      const juge = (titre) => { // ce qui vient de partir est-il utilisable par le commerçant ?
        for (const x of recus.splice(0)) { sortes.add(x.type);
          const k = Object.keys(x.champs).join(" ; "), v = Object.values(x.champs).map(String); if (x.libere) continue;
          if (x.type === "commande" && !/article|produit|panier|commande|prestation|choix|menu|d[ée]tail|g[âa]teau|plat/i.test(k)) perdu("Avec « " + titre + " », la commande vous arrive sans les articles.");
          if (/^(commande|reservation|devis)$/.test(x.type) && !v.some((t) => /@/.test(t) || t.replace(/\D/g, "").length >= 8)) perdu("Avec « " + titre + " », la demande vous arrive sans téléphone ni e-mail.");
        }
      };
      const formulaires = async () => {
        for (const f of [...document.forms]) {
          const cle = f.id || f.outerHTML.slice(0, 200); if (essayes.has(cle) || passes.has(cle) || essayes.size > 8 || !voit(f) || f.getAttribute("role") === "search" || ![...f.elements].some((x) => /^(tel|email)$/.test(x.type) && voit(x))) continue;
          essayes.add(cle); const b = f.querySelector("button[type=submit],button:not([type]),input[type=submit]"), titre = ((b && (b.textContent || b.value)) || "Envoyer").replace(/\s+/g, " ").trim().slice(0, 50); touche = " en envoyant le formulaire « " + titre + " »";
          if (f.dataset.imagine) { arrives.push(titre); continue; } // le bloc d'Imagine envoie toujours, ou dit pourquoi il ne peut pas
          for (const x of [...f.elements]) try { remplit(x); } catch (e) {}
          if (!f.noValidate && !f.checkValidity()) continue;
          recus.length = 0; const avant = new Set(lisse()), p0 = partis; try { f.requestSubmit(b && b.type === "submit" ? b : undefined); } catch (e) { continue; }
          for (let i = 0; i < 15 && partis === p0; i++) await attends(100);
          if (partis > p0) {
            // La réponse met un instant à revenir pendant l'essai : un « merci » déjà affiché ment si l'envoi échoue
            const direct = recus.length > 0; await attends(250);
            if (direct && annonce(neufs(avant))) perdu("Le bouton « " + titre + " » dit merci au client avant de savoir si l'envoi a marché.");
            await attends(700); juge(titre); arrives.push(titre); passes.add(cle); continue;
          }
          const l = neufs(avant);
          if (annonce(l) && (VEUT.test(titre) || /envoy|transmis|commande|r[ée]serv/i.test(l.join(" ")))) { perdu(titre); dit("Le formulaire « " + titre + " » dit au client que c'est envoyé, mais rien n'arrive au propriétaire."); }
        }
      };
      // Un bouton hors formulaire (« Confirmer la commande ») : même question
      const bouton = async (b, titre) => {
        const f = b.closest("form"); if (f && (b.type === "submit" || !b.type) && [...f.elements].some((x) => /^(tel|email)$/.test(x.type) && voit(x))) return; // rempli puis envoyé juste après
        if (f || !/command|r[ée]server|envoyer|valider|confirmer|finaliser/i.test(titre)) { try { b.click(); } catch (e) {} return attends(90); }
        recus.length = 0; const avant = new Set(lisse()), p0 = partis; try { b.click(); } catch (e) {} await attends(90);
        const faux = () => partis === p0 && neufs(avant).some((t) => /(?:commande|demande|r[ée]servation|message)[^.!?]{0,30}(?:envoy|enregistr|confirm|transmis|re[çc]u|valid)/i.test(t) && !PASDIT.test(t) && (/confirmer|valider|finaliser|envoyer|passer/i.test(titre) || /^\W*(?:merci|c['’]est)/i.test(t))); // « Commander » ouvre souvent une simple page

        if (faux()) { await attends(900); if (faux()) { perdu(titre); dit("Le bouton « " + titre + " » dit au client que c'est envoyé, mais rien n'arrive au propriétaire."); } }
        if (partis > p0) { await attends(900); juge(titre); arrives.push(titre); }
      };
      window.alert = () => {}; window.confirm = () => true; window.prompt = () => null; window.open = () => null; window.print = () => {};
      addEventListener("error", (e) => {
        if (e.target && e.target !== window) { if (e.target.tagName === "IMG") dit("Image introuvable : " + (e.target.currentSrc || e.target.src).slice(0, 200)); }
        else if (e.message && !/ResizeObserver/.test(e.message)) dit("Erreur JavaScript : " + e.message + touche + (e.lineno ? " (vers la ligne " + e.lineno + ")" : ""));
      }, true);
      addEventListener("unhandledrejection", (e) => dit("Erreur JavaScript non gérée : " + ((e.reason && e.reason.message) || e.reason) + touche));
      addEventListener("load", () => setTimeout(async () => {
        const large = () => { const de = document.documentElement; if (de.scrollWidth > innerWidth + 4) dit("La page déborde en largeur sur téléphone (" + de.scrollWidth + " px pour un écran de " + innerWidth + " px)."); };
        if (document.body.innerText.trim().length < 20 && !document.querySelector("canvas,svg,img")) dit("La page s'affiche vide.");
        large();
        const vus = new Set(); let ajoutes = false;
        for (let i = 0; i < 30; i++) {
          const b = [...document.querySelectorAll("button,[role=button],[role=tab],a[href^='#'],summary")].find((x) => { const k = x.id || x.outerHTML.slice(0, 160); return !vus.has(k) && !x.disabled && x.offsetParent !== null; });
          if (!b) break;
          vus.add(b.id || b.outerHTML.slice(0, 160)); if (/ajouter|au panier/i.test(b.textContent)) ajoutes = true;
          touche = " en touchant le bouton « " + (b.textContent.trim() || b.getAttribute("aria-label") || b.id || "sans texte").slice(0, 40) + " »" + (b.getAttribute("onclick") ? " (onclick : " + b.getAttribute("onclick").slice(0, 80) + ")" : "");
          await bouton(b, (b.textContent || "").replace(/\s+/g, " ").trim().slice(0, 50)); await formulaires();
        }
        await formulaires(); large();
        /* Rien n'est parti et rien n'a menti : la commande se passe en plusieurs étapes (prestation, date, heure, coordonnées) ou le panier était vide.
           On la refait dans l'ordre, comme un client pressé. */
        const code = [...document.scripts].slice(1).map((x) => x.textContent).join(" "), veut = ["commande", "reservation"].filter((t) => new RegExp("Imagine\\s*(?:\\?\\.|\\.)\\s*envoyer\\s*\\(\\s*[\"'`]" + t + "[\"'`]").test(code));
        const reste = () => !perdus.length && (veut.length ? !veut.some((t) => sortes.has(t)) : !arrives.length) && /Imagine\s*(?:\?\.|\.)\s*(?:envoyer|formulaire)\b/.test(code);
        if (reste()) {
          insiste = true;
          const fois = {}, dedans = () => [...document.querySelectorAll("button,[role=button],input[type=submit],input[type=button],a[href^='#'],[onclick]")].filter((x) => voit(x) && !x.disabled && x.getAttribute("aria-disabled") !== "true"); let connus = new Set(), fin = Date.now() + 14000;
          const nomDe = (x) => (x.textContent || x.value || x.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 90), cleDe = (x) => (x.id || "") + "|" + nomDe(x);
          const note = (x) => {
            const t = nomDe(x); if (!t || /retour|annuler|fermer|supprimer|retirer|enlever|vider|modifier|pr[ée]c[ée]dent|accueil|partager|mentions|favori|^[−–\-×✕‹<+]$/i.test(t)) return -99;
            const n = /finaliser|confirmer|valider|envoyer|passer (?:la|ma) commande/i.test(t) ? 60 : /continuer|suivant|[ée]tape/i.test(t) ? 55 : /ajouter|au panier/i.test(t) ? 45 : /^\D{0,4}\d{1,2} ?[:h] ?\d{0,2}$/i.test(t) ? 50 : /command|r[ée]serv|rendez-vous|\brdv\b|panier|devis|inscri/i.test(t) ? 30 : 5;
            return n + (connus.size && !connus.has(cleDe(x)) ? 30 : 0) - 35 * (fois[cleDe(x)] || 0);
          };
          for (let i = 0; i < 45 && Date.now() < fin && reste(); i++) { essayes.clear(); essaisDates = i % 7;
            for (const x of document.querySelectorAll("input,select,textarea")) try { remplit(x); } catch (e) {}
            const l = dedans(); let b = null, m = -60; for (const x of l) { const n = note(x); if (n > m) { m = n; b = x; } } if (!b) break;
            connus = new Set(l.map(cleDe)); fois[cleDe(b)] = (fois[cleDe(b)] || 0) + 1; touche = " en touchant le bouton « " + nomDe(b).slice(0, 40) + " »";
            const p0 = partis; await bouton(b, nomDe(b).slice(0, 50)); await attends(60); await formulaires();
            if (partis > p0 && recus.length) { await attends(900); juge(nomDe(b).slice(0, 50)); arrives.push(nomDe(b).slice(0, 50)); }
          }
        }
        if (blocs.length && ajoutes && !blocs.some((l) => { try { return l().length; } catch (e) { dit("Erreur JavaScript : " + e.message + " (articles du bloc de commande)"); return true; } })) dit("Des articles ont été ajoutés au panier, mais le bloc de commande les voit toujours vides : vérifie la fonction articles.");
        setTimeout(() => parent.postMessage({ imagine: "controle_fini", arrives, perdus, reste: reste() }, "*"), 600);
      }, 1200));
    }
    // Produits épuisés (dits par le commerçant à son employé) : signe « Épuisé » et boutons bloqués, dans n'importe quel site
    if (!controle) {
      let noms = [], faits = [], obs = null, retard = null;
      const simple = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
      const defais = () => { for (const f of faits.splice(0)) try { f(); } catch (e) {} };
      const bloque = (b) => {
        if (b.dataset.imagineEpuise) return; const av = [b.style.opacity, b.style.pointerEvents, b.getAttribute("aria-disabled"), b.disabled];
        b.dataset.imagineEpuise = "1"; b.style.opacity = ".4"; b.style.pointerEvents = "none"; b.setAttribute("aria-disabled", "true"); if ("disabled" in b && b.tagName !== "A") b.disabled = true;
        faits.push(() => { delete b.dataset.imagineEpuise; b.style.opacity = av[0]; b.style.pointerEvents = av[1]; av[2] === null ? b.removeAttribute("aria-disabled") : b.setAttribute("aria-disabled", av[2]); if ("disabled" in b) b.disabled = av[3]; });
      };
      const marque = () => {
        if (!document.body) return; if (obs) obs.disconnect(); defais();
        if (noms.length) {
          const w = document.createTreeWalker(document.body, 4), l = []; while (w.nextNode()) { const n = w.currentNode, s = simple(n.data); if (s && noms.includes(s) && !n.parentElement.closest("script,style,nav,option,[data-imagine-badge]")) l.push(n); }
          for (const o of document.querySelectorAll("option")) { const s = simple(o.textContent); if (!o.disabled && noms.some((n) => s === n || s.startsWith(n) && !/^ ?[a-z]/.test(s.slice(n.length)))) { const t = o.textContent; o.disabled = true; o.textContent = t + " (épuisé)"; faits.push(() => { o.disabled = false; o.textContent = t; }); } }
          for (const n of l) {
            const p = n.parentElement, b = document.createElement("span"); b.dataset.imagineBadge = "1"; b.textContent = "Épuisé"; b.style.cssText = "display:inline-block;margin:0 0 0 8px;padding:2px 9px;border-radius:12px;background:#7a1f1f;color:#fff;font:700 12px/1.5 system-ui,sans-serif;letter-spacing:0;text-transform:none;vertical-align:middle;white-space:nowrap";
            n.after(b); faits.push(() => b.remove());
            // La carte du produit : le plus petit bloc qui contient un bouton, sans déborder sur les autres produits
            const act = "button,a[href],input,select,[role=button]"; let c = p.closest("button,label,a[href]") || p, k = 0;
            while (c && c !== document.body && !c.matches(act) && !c.querySelector(act) && k++ < 6) c = c.parentElement;
            if (!c || c === document.body || /^(MAIN|SECTION|FORM|HEADER|FOOTER|NAV)$/.test(c.tagName) && c.querySelectorAll(act).length > 6) continue;
            const e = c.matches(act) ? [c] : [...c.querySelectorAll(act)]; if (e.length <= 6) e.filter((x) => x.tagName !== "A" || /command|ajout|reserv|panier|achet/.test(simple(x.textContent))).forEach(bloque);
          }
        }
        if (noms.length) { obs = obs || new MutationObserver(() => { clearTimeout(retard); retard = setTimeout(marque, 120); }); obs.observe(document.body, { childList: true, subtree: true, characterData: true }); }
      };
      addEventListener("message", (e) => { if (e.source === parent && e.data && e.data.imagine === "vie") { noms = (e.data.ruptures || []).map(simple).filter(Boolean); if (document.readyState === "loading") addEventListener("DOMContentLoaded", marque, { once: true }); else marque(); } });
    }
    // Rien ne part tout seul : ce qu'une personne écrit dans une appli (son carnet de clients, ses notes) reste sur son téléphone.
    // Seuls Imagine.formulaire et Imagine.envoyer transmettent quelque chose au propriétaire.
    addEventListener("submit", (e) => { if (!e.defaultPrevented) e.preventDefault(); });
  };
  // Annonces et ruptures posées par l'employé : v = { annonces: [texte], ruptures: [nom] }
  window.majVie = function (iframe, v) {
    iframe.vie = v || { annonces: [], ruptures: [] };
    let z = iframe.previousElementSibling; if (!z || !z.classList.contains("annonces")) { if (!iframe.vie.annonces.length) z = null; else { z = document.createElement("div"); z.className = "annonces"; z.setAttribute("role", "status"); z.style.cssText = "flex:none;background:#ffe08a;color:#2d1c00;font:600 15px/1.4 system-ui,sans-serif;text-align:center;padding:9px 14px"; iframe.before(z); } }
    if (z) { z.textContent = ""; z.hidden = !iframe.vie.annonces.length; for (const t of iframe.vie.annonces) { const p = document.createElement("p"); p.style.margin = "2px 0"; p.textContent = "📢 " + t; z.append(p); } }
    if (iframe.contentWindow) iframe.contentWindow.postMessage({ imagine: "vie", ruptures: iframe.vie.ruptures }, "*");
  };
  // Plus de place sur le téléphone : on le dit tout de suite, au lieu de perdre la suite en silence
  function pleine(iframe, oui) {
    let z = iframe.parentNode.querySelector(".pleine"); if (!oui) { if (z) z.remove(); return; } if (z) return;
    z = document.createElement("div"); z.className = "pleine"; z.setAttribute("role", "alert"); z.style.cssText = "flex:none;background:#b3261e;color:#fff;font:600 15px/1.4 system-ui,sans-serif;text-align:center;padding:9px 14px";
    z.textContent = "⚠️ Mémoire pleine : vos derniers ajouts ne sont pas enregistrés. Effacez d'anciens éléments."; iframe.before(z);
  }
  window.afficherSite = function (iframe, html, cle, outils, controle) {
    const k = "imagine_mem_" + cle; let init = {};
    try { init = (!controle && JSON.parse(localStorage.getItem(k))) || {}; } catch (e) {}
    const code = "<script>(" + DANS + ")(" + JSON.stringify(init).replace(/</g, "\\u003c") + "," + !!controle + ")" + (fige ? ";(" + FIGE + ")()" : "") + "<\/script>";
    addEventListener("message", function ecoute(e) {
      if (!iframe.isConnected) return removeEventListener("message", ecoute);
      if (e.source !== iframe.contentWindow || !e.data) return;
      if (e.data.imagine === "memoire" && !controle) { const t = JSON.stringify(e.data.o || {}); let ok = t.length < 1500000; if (ok) try { localStorage.setItem(k, t); } catch (x) { ok = false; } pleine(iframe, !ok); }
      if (e.data.imagine === "demande") {
        const rep = (x) => e.source && e.source.postMessage({ imagine: "recu", id: e.data.id, ...x }, "*");
        Promise.resolve().then(() => outils(String(e.data.nom), e.data.args || {})).then((r) => rep({ r }), (x) => rep({ erreur: (x && x.message) || "Action impossible, réessayez." }));
      }
      if (e.data.imagine === "lien" && !controle && /^(tel|mailto|sms):/i.test(e.data.h)) location.href = e.data.h;
    });
    if (!controle) iframe.addEventListener("load", () => majVie(iframe, iframe.vie));
    iframe.setAttribute("sandbox", controle ? "allow-scripts allow-forms" : "allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox");
    iframe.srcdoc = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + code) : code + html;
  };
})();
