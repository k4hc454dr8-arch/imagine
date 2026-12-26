import { createClient } from "npm:@supabase/supabase-js@2";

// Comptes des visiteurs et données partagées des applis mises en ligne.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const non = (erreur: string, s = 400, plus = {}) => json({ erreur, ...plus }, s);
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (t: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
const hasard = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
async function melange(mdp: string, sel: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(mdp), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(sel), iterations: 210000 }, k, 256));
}
const il_y_a = (min: number) => new Date(Date.now() - min * 60000).toISOString();
async function trop(h: string, action: string, max: number, minutes: number) {
  const { count } = await db.from("journal").select("id", { count: "exact", head: true }).eq("ip_hash", h).eq("action", action).gte("created_at", il_y_a(minutes));
  return (count ?? 0) >= max;
}
const COLL = /^[a-z0-9_]{1,40}$/;
type Ligne = { id: number; contenu: unknown; prive: boolean; created_at: string; auteur: string; visiteurs: { pseudo: string } | null; reactions: { type: string; visiteur_id: string }[] };
const montre = (l: Ligne, moi: string | null) => {
  const reactions: Record<string, number> = {}, mes: string[] = [];
  for (const r of l.reactions ?? []) { reactions[r.type] = (reactions[r.type] ?? 0) + 1; if (r.visiteur_id === moi) mes.push(r.type); }
  return { id: l.id, objet: l.contenu, auteur: { id: l.auteur, pseudo: l.visiteurs?.pseudo ?? "?" }, date: l.created_at, a_moi: l.auteur === moi, prive: l.prive, reactions, mes_reactions: mes };
};
const CH = "id,contenu,prive,created_at,auteur,visiteurs!elements_auteur_fkey(pseudo),reactions(type,visiteur_id)";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json(), op = String(b.op || "");

    // Le propriétaire surveille ce que les visiteurs publient dans son appli
    if (op === "admin_lister" || op === "admin_supprimer" || op === "admin_bloquer") {
      if (!/^[0-9a-f-]{36}$/i.test(b.id || "")) return non("Projet introuvable.", 404);
      const { data: p } = await db.from("projects").select("id,edit_token,owner").eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token) return non("Projet introuvable.", 404);
      if (p.owner && (await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") || "x")).data.user?.id !== p.owner) return non("Reconnectez-vous.", 401, { connexion: true });
      if (op === "admin_supprimer") { await db.from("elements").delete().eq("project_id", p.id).eq("id", Number(b.element) || 0); return json({ r: true }); }
      if (op === "admin_bloquer") {
        const { data: v } = await db.from("visiteurs").update({ bloque: true }).eq("project_id", p.id).eq("id", b.visiteur).select("id");
        if (v?.length) { await db.from("visiteur_sessions").delete().eq("visiteur_id", b.visiteur); await db.from("elements").delete().eq("auteur", b.visiteur); }
        return json({ r: true });
      }
      const { count } = await db.from("visiteurs").select("id", { count: "exact", head: true }).eq("project_id", p.id);
      const { data } = await db.from("elements").select(CH + ",collection").eq("project_id", p.id).eq("prive", false).order("id", { ascending: false }).limit(60);
      return json({ r: { membres: count ?? 0, elements: ((data ?? []) as unknown as (Ligne & { collection: string })[]).map((l) => ({ ...montre(l, null), collection: l.collection })) } });
    }

    const lis = (c: string, v: string) => db.from("projects").select("id,publie_html,suspendu,actif_jusqua").eq(c, v).maybeSingle();
    let { data: site } = await lis("slug", String(b.slug || ""));
    // Page restée ouverte pendant un changement d'adresse
    if (!site) { const { data: v } = await db.from("adresses_anciennes").select("projet").eq("slug", String(b.slug || "")).maybeSingle(); if (v) site = (await lis("id", v.projet)).data; }
    if (!site?.publie_html || site.suspendu || !(Date.parse(site.actif_jusqua) > Date.now())) return non("Cette appli n'est plus en ligne.", 404);

    let moi: { id: string; pseudo: string } | null = null;
    const jeton = String(b.jeton || ""), jh = jeton ? await sha(jeton) : "";
    if (jeton) {
      const { data: s } = await db.from("visiteur_sessions").select("expire,visiteurs(id,pseudo,project_id,bloque)").eq("jeton_hash", jh).maybeSingle();
      const v = s?.visiteurs as unknown as { id: string; pseudo: string; project_id: string; bloque: boolean } | null;
      if (v && !v.bloque && v.project_id === site.id && Date.parse(s!.expire) > Date.now()) moi = { id: v.id, pseudo: v.pseudo };
    }

    if (op === "moi") return json({ r: moi });
    if (op === "sortir") { if (jh) await db.from("visiteur_sessions").delete().eq("jeton_hash", jh); return json({ r: null }); }

    if (op === "inscrire" || op === "entrer") {
      const pseudo = String(b.pseudo || "").trim().replace(/\s+/g, " "), mdp = String(b.mdp || ""), h = await sha("imagine:" + ((req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "inconnu"));
      if (!/^[\p{L}\p{N}_. -]{3,24}$/u.test(pseudo)) return non("Le pseudo doit faire 3 à 24 caractères, sans symbole spécial.");
      if (mdp.length < 8 || mdp.length > 100) return non("Le mot de passe doit faire au moins 8 caractères.");
      const motif = pseudo.replace(/[\\%_]/g, "\\$&");
      const { data: v } = await db.from("visiteurs").select("id,pseudo,sel,mdp,bloque").eq("project_id", site.id).ilike("pseudo", motif).maybeSingle();
      let id: string, nom: string;
      if (op === "inscrire") {
        if (await trop(h, "inscrire", 8, 1440)) return non("Trop de comptes créés aujourd'hui depuis cette connexion.", 429);
        if (v) return non("Ce pseudo est déjà pris.", 409);
        const sel = hasard(16);
        const { data: n, error } = await db.from("visiteurs").insert({ project_id: site.id, pseudo, sel, mdp: await melange(mdp, sel) }).select("id").single();
        if (error?.code === "23505") return non("Ce pseudo est déjà pris.", 409);
        if (error) throw error;
        await db.from("journal").insert({ ip_hash: h, action: "inscrire", project_id: site.id });
        id = n.id; nom = pseudo;
      } else {
        if (await trop(h, "echec", 10, 15)) return non("Trop d'essais. Réessayez dans 15 minutes.", 429);
        const bon = v && !v.bloque && (await melange(mdp, v.sel)) === v.mdp;
        if (!bon) { await db.from("journal").insert({ ip_hash: h, action: "echec", project_id: site.id }); return non("Pseudo ou mot de passe incorrect.", 401); }
        id = v.id; nom = v.pseudo;
      }
      const t = hasard(32);
      await db.from("visiteur_sessions").insert({ jeton_hash: await sha(t), visiteur_id: id, expire: new Date(Date.now() + 60 * 86400000).toISOString() });
      return json({ r: { id, pseudo: nom }, jeton: t });
    }

    if (op === "lister") {
      if (!COLL.test(b.collection || "")) return non("Nom de collection invalide.");
      const o = b.options ?? {};
      if (o.moi && !moi) return json({ r: [] });
      let q = db.from("elements").select(CH).eq("project_id", site.id).eq("collection", b.collection).order("id", { ascending: false }).limit(Math.min(Math.max(Number(o.limite) || 50, 1), 200));
      if (Number(o.avant)) q = q.lt("id", Number(o.avant));
      if (o.moi) q = q.eq("auteur", moi!.id); else q = moi ? q.or(`prive.eq.false,auteur.eq.${moi.id}`) : q.eq("prive", false);
      const { data, error } = await q;
      if (error) throw error;
      return json({ r: ((data ?? []) as unknown as Ligne[]).map((l) => montre(l, moi?.id ?? null)) });
    }

    if (!moi) return non("Connectez-vous pour continuer.", 401, { connexion: true });

    if (op === "supprimer_compte") { await db.from("visiteurs").delete().eq("id", moi.id); return json({ r: null }); }

    const objet = b.objet;
    if (op === "ajouter" || op === "modifier") {
      if (!objet || typeof objet !== "object" || Array.isArray(objet)) return non("Contenu invalide.");
      if (JSON.stringify(objet).length > 8000) return non("Ce contenu est trop long.");
    }
    if (op === "ajouter") {
      if (!COLL.test(b.collection || "")) return non("Nom de collection invalide.");
      const { count: jour } = await db.from("elements").select("id", { count: "exact", head: true }).eq("auteur", moi.id).gte("created_at", il_y_a(1440));
      const { count: minute } = await db.from("elements").select("id", { count: "exact", head: true }).eq("auteur", moi.id).gte("created_at", il_y_a(1));
      const { count: tot } = await db.from("elements").select("id", { count: "exact", head: true }).eq("project_id", site.id);
      if ((jour ?? 0) >= 300 || (minute ?? 0) >= 20) return non("Vous publiez trop vite. Faites une petite pause.", 429);
      if ((tot ?? 0) >= 10000) return non("Cette appli a atteint sa limite de données.", 429);
      const { data, error } = await db.from("elements").insert({ project_id: site.id, collection: b.collection, auteur: moi.id, contenu: objet, prive: !!b.options?.prive }).select(CH).single();
      if (error) throw error;
      return json({ r: montre(data as unknown as Ligne, moi.id) });
    }
    const n = Number(b.id) || 0;
    if (op === "modifier") {
      const { data } = await db.from("elements").update({ contenu: objet, updated_at: new Date().toISOString() }).eq("id", n).eq("project_id", site.id).eq("auteur", moi.id).select(CH).maybeSingle();
      return data ? json({ r: montre(data as unknown as Ligne, moi.id) }) : non("Vous ne pouvez modifier que vos propres publications.", 403);
    }
    if (op === "supprimer") {
      const { data } = await db.from("elements").delete().eq("id", n).eq("project_id", site.id).eq("auteur", moi.id).select("id");
      return data?.length ? json({ r: true }) : non("Vous ne pouvez supprimer que vos propres publications.", 403);
    }
    if (op === "reagir") {
      const type = String(b.type || "jaime");
      if (!/^[a-z0-9_]{1,20}$/.test(type)) return non("Réaction invalide.");
      const { data: e } = await db.from("elements").select("id,prive,auteur").eq("id", n).eq("project_id", site.id).maybeSingle();
      if (!e || (e.prive && e.auteur !== moi.id)) return non("Publication introuvable.", 404);
      const { data: ot } = await db.from("reactions").delete().eq("element_id", n).eq("visiteur_id", moi.id).eq("type", type).select("type");
      if (!ot?.length) await db.from("reactions").insert({ element_id: n, visiteur_id: moi.id, type });
      const { count } = await db.from("reactions").select("type", { count: "exact", head: true }).eq("element_id", n).eq("type", type);
      return json({ r: { actif: !ot?.length, total: count ?? 0 } });
    }
    return non("Action inconnue.");
  } catch (e) {
    console.error(e);
    return non("Erreur serveur, réessayez.", 500);
  }
});
