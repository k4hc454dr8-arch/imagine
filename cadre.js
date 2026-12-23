/* Affiche un site créé par Imagine dans un cadre isolé.
   Le cadre n'a pas accès à la page qui l'entoure ; sa mémoire (localStorage) est gardée ici, séparée pour chaque site. */
(function () {
  const DANS = function (init, branche, controle) {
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
    let n = 0, auto = null; const attente = {};
    const demande = (nom, args, delai) => new Promise((ok, non) => {
      const id = ++n; attente[id] = [ok, non];
      let a = {}; try { a = JSON.parse(JSON.stringify(args || {})); } catch (e) {}
      parent.postMessage({ imagine: "demande", id, nom, args: a }, "*");
      if (delai) setTimeout(() => { if (attente[id]) { delete attente[id]; non(new Error("Pas de réponse, réessayez.")); } }, delai);
    });
    const envoyer = (type, champs) => { clearTimeout(auto); auto = null; return demande("envoyer", { type: String(type || "message"), champs }, 20000); };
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
      envoyer,
      compte: Object.freeze({ moi: () => demande("moi", {}, 20000), connecter: () => demande("connecter", {}, 0), sortir: () => demande("sortir", {}, 20000) }),
      donnees: Object.freeze({
        ajouter: (collection, objet, options) => demande("ajouter", { collection, objet, options }, 20000),
        lister: (collection, options) => demande("lister", { collection, options }, 20000),
        modifier: (id, objet) => demande("modifier", { id, objet }, 20000),
        supprimer: (id) => demande("supprimer", { id }, 20000),
        reagir: (id, type) => demande("reagir", { id, type }, 20000),
      }),
      partage,
    }) });
    addEventListener("message", (e) => {
      const d = e.data; if (e.source !== parent || !d || d.imagine !== "recu" || !attente[d.id]) return;
      const [ok, non] = attente[d.id]; delete attente[d.id]; d.erreur ? non(new Error(d.erreur)) : ok(d.r);
    });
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
        const vus = new Set();
        for (let i = 0; i < 30; i++) {
          const b = [...document.querySelectorAll("button,[role=button],[role=tab],a[href^='#'],summary")].find((x) => { const k = x.id || x.outerHTML.slice(0, 160); return !vus.has(k) && !x.disabled && x.offsetParent !== null; });
          if (!b) break;
          vus.add(b.id || b.outerHTML.slice(0, 160));
          touche = " en touchant le bouton « " + (b.textContent.trim() || b.getAttribute("aria-label") || b.id || "sans texte").slice(0, 40) + " »" + (b.getAttribute("onclick") ? " (onclick : " + b.getAttribute("onclick").slice(0, 80) + ")" : "");
          try { b.click(); } catch (e) {}
          await new Promise((r) => setTimeout(r, 90));
        }
        large();
        setTimeout(() => parent.postMessage({ imagine: "controle_fini" }, "*"), 600);
      }, 1200));
    }
    // Formulaire classique qui n'appelle pas la fonction ci-dessus : on transmet ses champs automatiquement,
    // seulement s'il demande un téléphone ou un e-mail (sinon c'est une liste ou un outil, pas un message).
    addEventListener("submit", (e) => {
      const f = e.target, c = {}; let joignable = false;
      if (branche || !f || !f.elements || f.getAttribute("role") === "search") return;
      for (const x of f.elements) {
        if (!x.value || x.disabled || /^(password|hidden|file|submit|button|reset|search|image)$/.test(x.type) || x.tagName === "BUTTON") continue;
        if (/^(checkbox|radio)$/.test(x.type) && !x.checked) continue;
        const lab = (x.labels && x.labels[0] && x.labels[0].textContent) || x.getAttribute("aria-label") || x.placeholder || x.name || x.id || "Champ";
        if (/^(tel|email)$/.test(x.type) || /mail|t[ée]l|portable|contact/i.test(lab + " " + x.name)) joignable = true;
        const v = x.tagName === "SELECT" && x.selectedOptions[0] ? x.selectedOptions[0].textContent : /^(checkbox|radio)$/.test(x.type) && x.value === "on" ? "oui" : x.value;
        const k = lab.replace(/\s+/g, " ").replace(/[*:]\s*$/, "").trim().slice(0, 80);
        c[c[k] ? k + " (2)" : k] = v.trim();
      }
      if (joignable) { clearTimeout(auto); auto = setTimeout(() => envoyer("message", c).catch(() => {}), 1500); }
    }, true);
    addEventListener("submit", (e) => { if (!e.defaultPrevented) e.preventDefault(); });
  };
  window.afficherSite = function (iframe, html, cle, outils, controle) {
    const k = "imagine_mem_" + cle; let init = {};
    try { init = (!controle && JSON.parse(localStorage.getItem(k))) || {}; } catch (e) {}
    const code = "<script>(" + DANS + ")(" + JSON.stringify(init).replace(/</g, "\\u003c") + "," + /Imagine\??\.(envoyer|donnees|partage)/.test(html) + "," + !!controle + ")<\/script>";
    addEventListener("message", function ecoute(e) {
      if (!iframe.isConnected) return removeEventListener("message", ecoute);
      if (e.source !== iframe.contentWindow || !e.data) return;
      if (e.data.imagine === "memoire" && !controle) { const t = JSON.stringify(e.data.o || {}); if (t.length < 300000) try { localStorage.setItem(k, t); } catch (x) {} }
      if (e.data.imagine === "demande") {
        const rep = (x) => e.source && e.source.postMessage({ imagine: "recu", id: e.data.id, ...x }, "*");
        Promise.resolve().then(() => outils(String(e.data.nom), e.data.args || {})).then((r) => rep({ r }), (x) => rep({ erreur: (x && x.message) || "Action impossible, réessayez." }));
      }
      if (e.data.imagine === "lien" && !controle && /^(tel|mailto|sms):/i.test(e.data.h)) location.href = e.data.h;
    });
    iframe.setAttribute("sandbox", controle ? "allow-scripts allow-forms" : "allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox");
    iframe.srcdoc = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + code) : code + html;
  };
})();
