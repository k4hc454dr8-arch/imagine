/* Affiche un site créé par Imagine dans un cadre isolé.
   Le cadre n'a pas accès à la page qui l'entoure ; sa mémoire (localStorage) est gardée ici, séparée pour chaque site. */
(function () {
  const DANS = function (init, branche) {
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
    // Envoi au propriétaire du site : window.Imagine.envoyer(type, champs)
    let n = 0, auto = null; const attente = {};
    const envoyer = (type, champs) => new Promise((ok, non) => {
      clearTimeout(auto); auto = null;
      const id = ++n; attente[id] = [ok, non];
      let c = {}; try { c = JSON.parse(JSON.stringify(champs || {})); } catch (e) {}
      parent.postMessage({ imagine: "envoi", id, type: String(type || "message"), champs: c }, "*");
      setTimeout(() => { if (attente[id]) { delete attente[id]; non(new Error("Pas de réponse, réessayez.")); } }, 20000);
    });
    Object.defineProperty(window, "Imagine", { value: Object.freeze({ envoyer }) });
    addEventListener("message", (e) => {
      const d = e.data; if (e.source !== parent || !d || d.imagine !== "recu" || !attente[d.id]) return;
      const [ok, non] = attente[d.id]; delete attente[d.id]; d.erreur ? non(new Error(d.erreur)) : ok({ ok: true });
    });
    // Formulaire classique qui n'appelle pas la fonction ci-dessus : on transmet ses champs automatiquement.
    addEventListener("submit", (e) => {
      const f = e.target, c = {};
      if (branche || !f || !f.elements || f.getAttribute("role") === "search") return;
      for (const x of f.elements) {
        if (!x.value || x.disabled || /^(password|hidden|file|submit|button|reset|search|image)$/.test(x.type) || x.tagName === "BUTTON") continue;
        if (/^(checkbox|radio)$/.test(x.type) && !x.checked) continue;
        const lab = (x.labels && x.labels[0] && x.labels[0].textContent) || x.getAttribute("aria-label") || x.placeholder || x.name || x.id || "Champ";
        const v = x.tagName === "SELECT" && x.selectedOptions[0] ? x.selectedOptions[0].textContent : /^(checkbox|radio)$/.test(x.type) && x.value === "on" ? "oui" : x.value;
        const k = lab.replace(/\s+/g, " ").replace(/[*:]\s*$/, "").trim().slice(0, 80);
        c[c[k] ? k + " (2)" : k] = v.trim();
      }
      if (Object.keys(c).length) { clearTimeout(auto); auto = setTimeout(() => envoyer("message", c).catch(() => {}), 1500); }
    }, true);
    addEventListener("submit", (e) => { if (!e.defaultPrevented) e.preventDefault(); });
  };
  window.afficherSite = function (iframe, html, cle, surEnvoi) {
    const k = "imagine_mem_" + cle; let init = {};
    try { init = JSON.parse(localStorage.getItem(k)) || {}; } catch (e) {}
    const code = "<script>(" + DANS + ")(" + JSON.stringify(init).replace(/</g, "\\u003c") + "," + /Imagine\.envoyer/.test(html) + ")<\/script>";
    addEventListener("message", function ecoute(e) {
      if (!iframe.isConnected) return removeEventListener("message", ecoute);
      if (e.source !== iframe.contentWindow || !e.data) return;
      if (e.data.imagine === "memoire") { const t = JSON.stringify(e.data.o || {}); if (t.length < 300000) try { localStorage.setItem(k, t); } catch (x) {} }
      if (e.data.imagine === "envoi") {
        const rep = (erreur) => e.source.postMessage({ imagine: "recu", id: e.data.id, erreur }, "*");
        Promise.resolve(surEnvoi ? surEnvoi(e.data.type, e.data.champs) : null).then(() => rep(), (x) => rep((x && x.message) || "Envoi impossible, réessayez."));
      }
      if (e.data.imagine === "lien" && /^(tel|mailto|sms):/i.test(e.data.h)) location.href = e.data.h;
    });
    iframe.setAttribute("sandbox", "allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox");
    iframe.srcdoc = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + code) : code + html;
  };
})();
