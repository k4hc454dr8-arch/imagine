import { createClient } from "npm:@supabase/supabase-js@2";

// Mise en ligne des projets, comptes clients et signalements.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const COMPTE_REQUIS = false; // à passer à true avant l'ouverture au public
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function ipHash(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "inconnu";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("imagine:" + ip));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function client(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await db.auth.getUser(t);
  return data.user ?? null;
}
const UUID = /^[0-9a-f-]{36}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();

    // Un visiteur ouvre un site
    if (b.action === "site") {
      const { data } = await db.from("projects").select("publie_html,publie_titre,suspendu").eq("slug", String(b.slug || "")).maybeSingle();
      if (!data?.publie_html) return json({ erreur: "Ce site n'existe pas ou n'est plus en ligne." }, 404);
      if (data.suspendu) return json({ erreur: "Ce site a été suspendu." }, 403);
      return json({ html: data.publie_html, titre: data.publie_titre });
    }

    if (b.action === "signaler") {
      const motif = String(b.motif || "").trim().slice(0, 1000), slug = String(b.slug || "").slice(0, 40);
      if (motif.length < 5) return json({ erreur: "Expliquez le problème en quelques mots." }, 400);
      const { data: p } = await db.from("projects").select("id").eq("slug", slug).maybeSingle();
      if (!p) return json({ erreur: "Site introuvable." }, 404);
      const h = await ipHash(req);
      const { count } = await db.from("signalements").select("id", { count: "exact", head: true }).eq("ip_hash", h).gte("created_at", new Date(Date.now() - 86400000).toISOString());
      if ((count ?? 0) >= 5) return json({ erreur: "Vous avez déjà envoyé plusieurs signalements aujourd'hui." }, 429);
      await db.from("signalements").insert({ slug, motif, ip_hash: h });
      return json({ ok: true });
    }

    const user = await client(req);

    if (b.action === "mes_projets") {
      if (!user) return json({ erreur: "Reconnectez-vous.", deconnecte: true }, 401);
      // Rattache au compte les projets créés sur ce téléphone avant la connexion
      const l = Array.isArray(b.projets) ? b.projets.slice(0, 50) : [];
      for (const x of l) {
        if (UUID.test(x?.id) && x?.token) await db.from("projects").update({ owner: user.id }).eq("id", x.id).eq("edit_token", String(x.token)).is("owner", null);
      }
      const { data } = await db.from("projects").select("id,edit_token,title,kind,slug,updated_at").eq("owner", user.id).not("html", "is", null).order("updated_at", { ascending: false }).limit(50);
      return json({ email: user.email, projets: (data ?? []).map((p) => ({ id: p.id, token: p.edit_token, title: p.title, kind: p.kind, slug: p.slug, date: Date.parse(p.updated_at) })) });
    }

    if (b.action === "publier" || b.action === "retirer") {
      if (!UUID.test(b.id)) return json({ erreur: "Projet introuvable." }, 404);
      const { data: p } = await db.from("projects").select("id,edit_token,html,title,status,slug,suspendu,owner,travail").eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token) return json({ erreur: "Projet introuvable." }, 404);
      if (b.action === "retirer") {
        await db.from("projects").update({ publie_html: null, publie_le: null }).eq("id", p.id);
        return json({ ok: true });
      }
      if (COMPTE_REQUIS && !user) return json({ erreur: "Connectez-vous dans « Compte » pour mettre votre projet en ligne." }, 401);
      if (p.suspendu) return json({ erreur: "Ce site a été suspendu suite à un signalement." }, 403);
      if (!p.html || !/<\/html>/i.test(p.html)) return json({ erreur: "Ce projet n'est pas terminé." }, 409);
      if (p.travail) return json({ erreur: "Un changement est en cours. Attendez qu'il soit fini." }, 409);
      const slug = String(b.slug || p.slug || "").toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) return json({ erreur: "L'adresse doit faire 3 à 40 caractères : lettres sans accent, chiffres et tirets." }, 400);
      const le = new Date().toISOString();
      const { error } = await db.from("projects").update({ slug, publie_html: p.html, publie_titre: p.title, publie_le: le, ...(user && !p.owner ? { owner: user.id } : {}) }).eq("id", p.id);
      if (error?.code === "23505") return json({ erreur: "Cette adresse est déjà prise. Choisissez-en une autre." }, 409);
      if (error) throw error;
      return json({ ok: true, slug, publie_le: le });
    }
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "Erreur serveur, réessayez." }, 500);
  }
});
