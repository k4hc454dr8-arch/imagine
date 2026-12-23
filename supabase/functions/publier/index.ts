import { createClient } from "npm:@supabase/supabase-js@2";

// Mise en ligne des projets, comptes clients et signalements.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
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
      const { data } = await db.from("projects").select("publie_html,publie_titre,suspendu,actif_jusqua").eq("slug", String(b.slug || "")).maybeSingle();
      if (!data?.publie_html) return json({ erreur: "Ce site n'existe pas ou n'est plus en ligne." }, 404);
      if (data.suspendu) return json({ erreur: "Ce site a été suspendu." }, 403);
      if (!(Date.parse(data.actif_jusqua) > Date.now())) return json({ erreur: "Ce site est en pause." }, 403);
      return json({ html: data.publie_html, titre: data.publie_titre });
    }

    // Quel site afficher pour ce nom de domaine ?
    if (b.action === "adresse") {
      let id: string | null = null;
      if (b.domaine) { const { data } = await db.from("domaines").select("projet").eq("domaine", String(b.domaine).toLowerCase().slice(0, 80)).in("etat", ["dns", "actif"]).maybeSingle(); id = data?.projet ?? null; if (!id) return json({ erreur: "Ce site n'est pas encore en ligne." }, 404); }
      const q = db.from("projects").select("slug,publie_titre").not("publie_html", "is", null);
      const { data } = await (id ? q.eq("id", id) : q.eq("slug", String(b.slug || ""))).maybeSingle();
      return data ? json({ slug: data.slug, titre: data.publie_titre }) : json({ erreur: "Ce site n'est pas en ligne." }, 404);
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

    // Un visiteur envoie un message, une réservation ou une commande au propriétaire du site
    if (b.action === "message") {
      const { data: p } = await db.from("projects").select("id,suspendu,publie_html,actif_jusqua").eq("slug", String(b.slug || "")).maybeSingle();
      if (!p?.publie_html || p.suspendu || !(Date.parse(p.actif_jusqua) > Date.now())) return json({ erreur: "Ce site n'est plus en ligne." }, 404);
      const champs: Record<string, string> = {};
      for (const [k, v] of Object.entries(b.champs && typeof b.champs === "object" ? b.champs : {}).slice(0, 30)) {
        const cle = String(k).trim().slice(0, 80);
        let val = (typeof v === "string" ? v : Array.isArray(v) ? v.map((x) => typeof x === "object" ? Object.values(x ?? {}).join(" · ") : String(x)).join("\n") : v && typeof v === "object" ? Object.values(v).join(" · ") : String(v ?? "")).trim().slice(0, 3000);
        // Jamais de mot de passe ni de carte bancaire
        if (/mot de passe|password|passwd|cvv|cvc|cryptogramme|num[ée]ro de carte|card.?number|iban/i.test(cle)) continue;
        val = val.replace(/\b(?:\d[ -]?){15,18}\d\b|\b(?:\d{4}[ -]?){3}\d{4}\b/g, "[numéro masqué]");
        if (cle && val) champs[cle] = val;
      }
      if (!Object.keys(champs).length) return json({ erreur: "Le message est vide." }, 400);
      const h = await ipHash(req), depuis = new Date(Date.now() - 86400000).toISOString();
      const { count: moi } = await db.from("messages").select("id", { count: "exact", head: true }).eq("ip_hash", h).gte("created_at", depuis);
      const { count: tot } = await db.from("messages").select("id", { count: "exact", head: true }).eq("project_id", p.id).gte("created_at", depuis);
      if ((moi ?? 0) >= 20 || (tot ?? 0) >= 300) return json({ erreur: "Trop d'envois aujourd'hui. Réessayez demain." }, 429);
      const type = ["contact", "reservation", "commande", "devis", "inscription"].includes(b.type) ? b.type : "message";
      const { error } = await db.from("messages").insert({ project_id: p.id, type, champs, ip_hash: h });
      if (error) throw error;
      return json({ ok: true });
    }

    const user = await client(req);

    // Le propriétaire lit, marque comme lus ou supprime ses messages
    if (b.action === "messages" || b.action === "lus" || ["supprimer_message", "restaurer_message", "confirmer_message"].includes(b.action)) {
      const l = (Array.isArray(b.projets) ? b.projets : []).filter((x: { id?: string; token?: string }) => UUID.test(x?.id ?? "") && x?.token).slice(0, 50);
      const titres = new Map<string, string>();
      if (l.length) {
        const { data } = await db.from("projects").select("id,title,edit_token").in("id", l.map((x: { id: string }) => x.id));
        for (const p of data ?? []) if (l.some((x: { id: string; token: string }) => x.id === p.id && x.token === p.edit_token)) titres.set(p.id, p.title ?? "Mon projet");
      }
      if (user) {
        const { data } = await db.from("projects").select("id,title").eq("owner", user.id).limit(100);
        for (const p of data ?? []) titres.set(p.id, p.title ?? "Mon projet");
      }
      const ids = [...titres.keys()];
      if (!ids.length) return json({ messages: [], non_lus: 0 });
      if (b.action === "supprimer_message") {
        // Corbeille : effacé pour de bon au bout de 7 jours
        await db.from("messages").update({ supprime_le: new Date().toISOString() }).eq("id", Number(b.message) || 0).in("project_id", ids).throwOnError();
        return json({ ok: true });
      }
      if (b.action === "restaurer_message") {
        await db.from("messages").update({ supprime_le: null }).eq("id", Number(b.message) || 0).in("project_id", ids).throwOnError();
        return json({ ok: true });
      }
      if (b.action === "confirmer_message") {
        await db.from("messages").update({ confirme_le: b.oui === false ? null : new Date().toISOString() }).eq("id", Number(b.message) || 0).in("project_id", ids).throwOnError();
        return json({ ok: true });
      }
      if (b.action === "lus") {
        await db.from("messages").update({ lu: true }).in("project_id", ids).eq("lu", false).lte("id", Number(b.jusqua) || 0);
        return json({ ok: true });
      }
      const { count } = await db.from("messages").select("id", { count: "exact", head: true }).in("project_id", ids).eq("lu", false).is("supprime_le", null);
      if (b.compte) return json({ non_lus: count ?? 0 });
      const { data } = await db.from("messages").select("id,project_id,type,champs,lu,created_at,confirme_le,supprime_le").in("project_id", ids).order("id", { ascending: false }).limit(100);
      return json({ non_lus: count ?? 0, messages: (data ?? []).map((m) => ({ ...m, site: titres.get(m.project_id) })) });
    }

    // Ce que la personne peut encore faire (affiché dans l'appli)
    if (b.action === "droits") {
      if (!user) { const { data } = await db.from("reglages").select("valeur").eq("cle", "tarif").single(); return json({ connecte: false, tarif: data?.valeur }); }
      const { data, error } = await db.rpc("droits", { p_user: user.id, p_project: UUID.test(b.id ?? "") ? b.id : null });
      if (error) throw error;
      return json({ connecte: true, ...data });
    }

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
      const { data: p } = await db.from("projects").select("id,edit_token,html,title,status,slug,suspendu,owner,travail,actif_jusqua").eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token) return json({ erreur: "Projet introuvable." }, 404);
      if (b.action === "retirer") {
        await db.from("projects").update({ publie_html: null, publie_le: null }).eq("id", p.id);
        return json({ ok: true });
      }
      if (!user) return json({ erreur: "Connectez-vous pour mettre votre projet en ligne.", connexion: true }, 401);
      if (p.owner && p.owner !== user.id) return json({ erreur: "Projet introuvable." }, 404);
      if (p.suspendu) return json({ erreur: "Ce site a été suspendu suite à un signalement." }, 403);
      if (!p.html || !/<\/html>/i.test(p.html)) return json({ erreur: "Ce projet n'est pas terminé." }, 409);
      if (p.travail) return json({ erreur: "Un changement est en cours. Attendez qu'il soit fini." }, 409);
      const slug = String(b.slug || p.slug || "").toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) return json({ erreur: "L'adresse doit faire 3 à 40 caractères : lettres sans accent, chiffres et tirets." }, 400);
      // Mise en ligne réservée aux projets payés (l'administrateur publie gratuitement)
      let actif = p.actif_jusqua;
      if (!(Date.parse(actif) > Date.now())) {
        const { data: d } = await db.rpc("droits", { p_user: user.id, p_project: null });
        if (!d?.admin) {
          const { error } = await db.from("projects").update({ slug, owner: user.id }).eq("id", p.id);
          if (error?.code === "23505") return json({ erreur: "Cette adresse est déjà prise. Choisissez-en une autre." }, 409);
          return json({ erreur: "Votre adresse est réservée. Il reste à régler la mise en ligne.", payer: true }, 402);
        }
        actif = "2999-01-01T00:00:00Z";
      }
      const le = new Date().toISOString();
      const { error } = await db.from("projects").update({ slug, publie_html: p.html, publie_titre: p.title, publie_le: le, actif_jusqua: actif, owner: user.id }).eq("id", p.id);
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
