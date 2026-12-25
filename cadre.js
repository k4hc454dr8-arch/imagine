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
    let n = 0, auto = null, partis = 0; const attente = {};
    const demande = (nom, args, delai) => new Promise((ok, non) => {
      if (nom === "envoyer" || nom === "ajouter") partis++;
      const id = ++n; attente[id] = [ok, non];
      let a = {}; try { a = JSON.parse(JSON.stringify(args || {})); } catch (e) {}
      parent.postMessage({ imagine: "demande", id, nom, args: a }, "*");
      if (delai) setTimeout(() => { if (attente[id]) { delete attente[id]; non(new Error("Pas de réponse, réessayez.")); } }, delai);
    });
    const envoyer = (type, champs, o) => { clearTimeout(auto); auto = null; return demande("envoyer", { type: String(type || "message"), champs, creneau: o && o.creneau, libere: o && o.libere }, 20000); };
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
      envoyer, carte: (el, adresse) => carte(el, adresse),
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
      const arrives = [], perdus = [], essayes = new Set(), voit = (x) => x.offsetParent !== null;
      const remplit = (x) => {
        if (x.disabled || x.readOnly || !voit(x)) return;
        const nom = ((x.labels && x.labels[0] && x.labels[0].textContent) || "") + " " + (x.placeholder || "") + " " + x.name + " " + x.id, plus = (j) => new Date(Date.now() + j * 864e5).toISOString().slice(0, 10);
        if (x.type === "checkbox") { if (x.required && !x.checked) x.click(); return; }
        if (x.type === "radio") { const g = [...(x.form || document).querySelectorAll("input[type=radio]")].filter((y) => y.name === x.name); if (!g.some((y) => y.checked)) x.click(); return; }
        if (/^(submit|button|reset|image|file|hidden|password|search)$/.test(x.type) || x.tagName === "BUTTON" || x.value && x.type !== "text") return;
        if (x.tagName === "SELECT") { const o = [...x.options].find((y) => y.value && !y.disabled); if (o) x.value = o.value; }
        else if (!x.value) {
          let v = x.type === "email" || /mail/i.test(nom) ? "essai@imagine.test" : x.type === "tel" || /t[ée]l|portable|mobile/i.test(nom) ? "0612345678" : x.type === "date" ? plus(4) : x.type === "time" ? "10:30" : x.type === "datetime-local" ? plus(4) + "T10:30" : x.type === "number" ? String(x.min || 1) : /postal|\bcp\b/i.test(nom) ? "69002" : /ville/i.test(nom) ? "Lyon" : /adresse|rue/i.test(nom) ? "1 rue de l'Essai" : /nom/i.test(nom) ? "Essai Imagine" : "Essai automatique";
          if (x.type === "date" && x.min && v < x.min) v = x.min;
          if (x.maxLength > 0) v = v.slice(0, x.maxLength); x.value = v;
        }
        x.dispatchEvent(new Event("input", { bubbles: true })); x.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const formulaires = async () => {
        for (const f of [...document.forms]) {
          const cle = f.id || f.outerHTML.slice(0, 200); if (essayes.has(cle) || essayes.size > 8 || !voit(f) || f.getAttribute("role") === "search" || ![...f.elements].some((x) => /^(tel|email)$/.test(x.type) && voit(x))) continue;
          essayes.add(cle); const b = f.querySelector("button[type=submit],button:not([type]),input[type=submit]"), titre = ((b && (b.textContent || b.value)) || "Envoyer").replace(/\s+/g, " ").trim().slice(0, 50); touche = " en envoyant le formulaire « " + titre + " »";
          for (const x of [...f.elements]) try { remplit(x); } catch (e) {}
          if (!f.noValidate && !f.checkValidity()) continue;
          const avant = new Set(document.body.innerText.split("\n").map((t) => t.trim())), p0 = partis; try { f.requestSubmit(b && b.type === "submit" ? b : undefined); } catch (e) { continue; }
          for (let i = 0; i < 15 && partis === p0; i++) await new Promise((r) => setTimeout(r, 100));
          if (partis > p0) { arrives.push(titre); await new Promise((r) => setTimeout(r, 200)); continue; }
          const neuf = document.body.innerText.split("\n").map((t) => t.trim()).filter((t) => t && !avant.has(t)).join(" ");
          // Sans aucun appel à Imagine dans le site, un formulaire simple est transmis automatiquement
          if (branche && /merci|bien (?:re[çc]u|envoy|parti|enregistr)|envoy[ée]e?|enregistr[ée]e?|confirm[ée]e?/i.test(neuf) && !/merci de |veuillez|indiquez|obligatoire|invalide|erreur|r[ée]essayez/i.test(neuf)) { perdus.push(titre); dit("Le formulaire « " + titre + " » dit au client que c'est envoyé, mais rien n'arrive au propriétaire."); }
          else if (!branche) arrives.push(titre);
        }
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
        const vus = new Set();
        for (let i = 0; i < 30; i++) {
          const b = [...document.querySelectorAll("button,[role=button],[role=tab],a[href^='#'],summary")].find((x) => { const k = x.id || x.outerHTML.slice(0, 160); return !vus.has(k) && !x.disabled && x.offsetParent !== null; });
          if (!b) break;
          vus.add(b.id || b.outerHTML.slice(0, 160));
          touche = " en touchant le bouton « " + (b.textContent.trim() || b.getAttribute("aria-label") || b.id || "sans texte").slice(0, 40) + " »" + (b.getAttribute("onclick") ? " (onclick : " + b.getAttribute("onclick").slice(0, 80) + ")" : "");
          try { b.click(); } catch (e) {}
          await new Promise((r) => setTimeout(r, 90)); await formulaires();
        }
        await formulaires(); large();
        setTimeout(() => parent.postMessage({ imagine: "controle_fini", arrives, perdus }, "*"), 600);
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
    // Formulaire classique qui n'appelle pas la fonction ci-dessus : on transmet ses champs automatiquement,
    // seulement s'il demande un téléphone ou un e-mail (sinon c'est une liste ou un outil, pas un message).
    addEventListener("submit", (e) => {
      const f = e.target, c = {}; let joignable = false;
      if (branche || controle || !f || !f.elements || f.getAttribute("role") === "search") return;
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
    const code = "<script>(" + DANS + ")(" + JSON.stringify(init).replace(/</g, "\\u003c") + "," + /Imagine\??\.(envoyer|donnees|partage)/.test(html) + "," + !!controle + ")<\/script>";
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
