import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const MODEL = "claude-sonnet-5-5";
const PAR_JOUR_TOTAL = 25;   // protège ton crédit pendant les tests
const PAR_JOUR_PERSONNE = 8;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEME = `Tu es le moteur de création d'Imagine. Tu fabriques des sites et des applis web complets à partir de la description d'une personne qui ne connaît rien à la technique.

Règles de sortie :
- Réponds UNIQUEMENT avec un fichier HTML complet, de <!doctype html> à </html>. Aucun texte avant ou après, pas de bloc de code markdown.
- Tout dans un seul fichier : CSS dans <style>, JavaScript dans <script>. Polices Google Fonts autorisées. Aucune autre ressource externe sauf images de https://images.unsplash.com si utile.
- Le site doit fonctionner tout de suite dans un aperçu : boutons, menus, onglets, formulaires (sans serveur : messages de confirmation simulés, données gardées dans localStorage entouré de try/catch).
- Pensé d'abord pour téléphone (responsive), beau, moderne, lisible, contrastes suffisants, en français sauf demande contraire.
- Contenu réaliste et cohérent avec la demande (pas de lorem ipsum). Si une info manque (nom, prix, dates), invente des exemples crédibles et faciles à remplacer.
- Mets un <title> court qui nomme le projet.`;

async function ipHash(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "inconnu";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("imagine:" + ip));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function quota(h: string) {
  const depuis = new Date(Date.now() - 86400000).toISOString();
  const { count: tot } = await db.from("gen_log").select("id", { count: "exact", head: true }).gte("created_at", depuis);
  if ((tot ?? 0) >= PAR_JOUR_TOTAL) return "Imagine a atteint sa limite de créations pour aujourd'hui. Réessayez demain.";
  const { count: moi } = await db.from("gen_log").select("id", { count: "exact", head: true }).eq("ip_hash", h).gte("created_at", depuis);
  if ((moi ?? 0) >= PAR_JOUR_PERSONNE) return "Vous avez atteint votre limite de créations pour aujourd'hui. Réessayez demain.";
  return null;
}

function nettoie(t: string) {
  let s = t.trim();
  s = s.replace(/^```[a-zA-Z]*\s*/, "").replace(/```\s*$/, "").trim();
  const i = s.toLowerCase().indexOf("<!doctype");
  if (i > 0) s = s.slice(i);
  const j = s.toLowerCase().lastIndexOf("</html>");
  if (j > 0) s = s.slice(0, j + 7);
  return s;
}

function titreDe(html: string) {
  const m = html.match(/<title>([^<]{1,120})<\/title>/i);
  return m ? m[1].trim() : null;
}

// Appelle Claude en streaming, renvoie le texte au navigateur au fur et à mesure,
// puis enregistre le résultat.
function flux(messages: unknown[], fin: (html: string) => Promise<string>) {
  const enc = new TextEncoder();
  return new ReadableStream({
    async start(ctrl) {
      const envoie = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") ?? "",
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({ model: MODEL, max_tokens: 20000, stream: true, system: SYSTEME, messages }),
        });
        if (!r.ok || !r.body) {
          const t = await r.text();
          console.error("anthropic", r.status, t.slice(0, 500));
          envoie({ erreur: r.status === 401 ? "Clé de l'IA invalide." : r.status === 400 && t.includes("credit") ? "Crédit de l'IA épuisé." : "L'IA ne répond pas, réessayez." });
          ctrl.close();
          return;
        }
        const rd = r.body.getReader();
        const dec = new TextDecoder();
        let buf = "", tout = "", n = 0;
        while (true) {
          const { done, value } = await rd.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let k;
          while ((k = buf.indexOf("\n")) >= 0) {
            const ligne = buf.slice(0, k).trim();
            buf = buf.slice(k + 1);
            if (!ligne.startsWith("data:")) continue;
            try {
              const ev = JSON.parse(ligne.slice(5));
              if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
                tout += ev.delta.text;
                n += ev.delta.text.length;
                envoie({ t: ev.delta.text });
              }
            } catch { /* ignore */ }
          }
        }
        const html = nettoie(tout);
        if (!html.toLowerCase().includes("<html")) {
          envoie({ erreur: "La création n'a pas abouti, réessayez." });
        } else {
          envoie({ fin: await fin(html) });
        }
      } catch (e) {
        console.error(e);
        envoie({ erreur: "Erreur pendant la création, réessayez." });
      }
      ctrl.close();
    },
  });
}

const fluxHeaders = { ...cors, "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    const action = b.action;

    if (action === "voir") {
      const { data } = await db.from("projects").select("id,title,html,kind,prompt,updated_at").eq("id", b.id).maybeSingle();
      if (!data) return json({ erreur: "Projet introuvable." }, 404);
      return json(data);
    }

    if (action === "etat") {
      return json({ ok: true, cle: !!Deno.env.get("ANTHROPIC_API_KEY") });
    }

    const h = await ipHash(req);

    if (action === "creer") {
      const idee = String(b.idee || "").trim();
      const kind = b.kind === "appli" ? "appli" : "site";
      if (idee.length < 10) return json({ erreur: "Décrivez votre projet en une ou deux phrases." }, 400);
      if (idee.length > 4000) return json({ erreur: "Description trop longue (4000 caractères max)." }, 400);
      const q = await quota(h);
      if (q) return json({ erreur: q }, 429);
      await db.from("gen_log").insert({ ip_hash: h, action });
      const token = crypto.randomUUID();
      const { data: p, error } = await db.from("projects").insert({ edit_token: token, kind, prompt: idee }).select("id").single();
      if (error) throw error;
      const demande = `Type de projet : ${kind === "appli" ? "une appli web (fonctionne comme une appli sur téléphone)" : "un site web"}.\n\nDescription de la personne :\n${idee}`;
      return new Response(flux([{ role: "user", content: demande }], async (html) => {
        await db.from("projects").update({ html, title: titreDe(html), status: "ready", versions: 1, updated_at: new Date().toISOString() }).eq("id", p.id);
        return { id: p.id, token };
      }), { headers: fluxHeaders });
    }

    if (action === "modifier") {
      const demande = String(b.demande || "").trim();
      if (demande.length < 3) return json({ erreur: "Dites ce que vous voulez changer." }, 400);
      if (demande.length > 3000) return json({ erreur: "Demande trop longue." }, 400);
      const { data: p } = await db.from("projects").select("id,edit_token,html,versions").eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token || !p.html) return json({ erreur: "Projet introuvable." }, 404);
      const q = await quota(h);
      if (q) return json({ erreur: q }, 429);
      await db.from("gen_log").insert({ ip_hash: h, action });
      const msg = `Voici le fichier HTML actuel du projet :\n\n${p.html}\n\nLa personne demande ce changement :\n${demande}\n\nRenvoie le fichier HTML complet mis à jour, en gardant tout le reste identique.`;
      return new Response(flux([{ role: "user", content: msg }], async (html) => {
        await db.from("projects").update({ html, title: titreDe(html), versions: (p.versions ?? 1) + 1, updated_at: new Date().toISOString() }).eq("id", p.id);
        return { id: p.id, token: b.token };
      }), { headers: fluxHeaders });
    }

    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "Erreur serveur." }, 500);
  }
});
