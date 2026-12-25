// Programme installé chez Cloudflare : reçoit la visite sur configato.fr et affiche le bon site Imagine.
export const SCRIPT = `
const PAGE = "https://k4hc454dr8-arch.github.io/imagine/s/", API = "https://ojvtvkfuhqxzgktinoli.supabase.co/functions/v1/publier";
const net = (t) => String(t || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// Nom, phrase et photo de la boutique, lus par Google, WhatsApp et les réseaux
const vitrine = (s, h) => '<link rel="canonical" href="https://' + h + '/"><meta name="description" content="' + net(s.description) + '"><meta property="og:type" content="website"><meta property="og:title" content="' + net(s.titre) + '"><meta property="og:description" content="' + net(s.description) + '"><meta property="og:url" content="https://' + h + '/">' + (s.image ? '<meta property="og:image" content="' + net(s.image) + '"><meta name="twitter:card" content="summary_large_image">' : "");
const texte = (t, s) => new Response('<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Imagine</title><p style="font:18px system-ui;text-align:center;margin:30vh 24px">' + net(t), { status: s, headers: { "content-type": "text/html;charset=utf-8" } });
export default {
  async fetch(req) {
    const u = new URL(req.url), h = u.hostname;
    if (req.method !== "GET" && req.method !== "HEAD") return texte("Action impossible.", 405);
    if (u.protocol === "http:" || h.startsWith("www.")) return Response.redirect("https://" + h.replace(/^www[.]/, "") + u.pathname + u.search, 301);
    if (u.pathname === "/robots.txt") return new Response("User-agent: *\\nAllow: /\\n");
    if (/[.][a-z0-9]{2,5}$/i.test(u.pathname)) return new Response(null, { status: 404 });
    if (u.pathname !== "/") return Response.redirect("https://" + h + "/", 302);
    try {
      const cherche = h.endsWith(".workers.dev") ? { slug: u.searchParams.get("site") || "" } : { domaine: h };
      const s = await (await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "adresse", ...cherche }) })).json();
      if (!s.slug) return texte(s.erreur || "Ce site n'est pas encore en ligne.", 404);
      const p = await fetch(PAGE, { cf: { cacheTtl: 300, cacheEverything: true } });
      if (!p.ok) return texte("Le site revient dans un instant.", 503);
      const html = (await p.text()).replace(/<title>[^<]*<[/]title>/, () => "<title>" + net(s.titre) + "</title>").replace(/<!--vitrine-->[^]*?<!--fin-->/, "").replace("<head>", () => '<head><base href="' + PAGE + '"><script>window.IMAGINE_SLUG=' + JSON.stringify(s.slug).replace(/</g, "\\\\u003c") + "</script>" + vitrine(s, h));
      return new Response(html, { headers: { "content-type": "text/html;charset=utf-8", "cache-control": "public, max-age=60", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
    } catch (e) { return texte("Le site revient dans un instant.", 503); }
  },
};
`;
