import { createClient } from "npm:@supabase/supabase-js@2";
import { corpsDe, limite } from "./commun.ts";

// Le compte du client : profil, photo, changement d'e-mail, aide, copie de ses données, suppression.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, global: { fetch: limite() } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const net = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const empreinte = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, "0")).join("");
const MAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
async function courriel(a: string, sujet: string, corps: string, repondre?: string) {
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:24px 12px;background:#fdf1e0"><div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;max-width:480px;margin:0 auto;background:#ffffff;border-radius:18px;padding:24px;color:#2a1a0e">${corps}</div></body></html>`;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(15000), headers: { Authorization: "Bearer " + (Deno.env.get("RESEND_KEY") ?? "").trim(), "Content-Type": "application/json" }, body: JSON.stringify({ from: `"Imagine" <imagine@confia-service.fr>`, to: [a], subject: sujet, html, text: corps.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), ...(repondre ? { reply_to: repondre } : {}) }) });
  if (!r.ok) throw new Error("Resend " + r.status + " " + (await r.text()).slice(0, 200));
}
// Prend une place AVANT d'agir : des demandes envoyées au même instant ne passent pas ensemble. Rien = plein.
async function quota(cible: string, max: number) {
  const { data, error } = await db.rpc("place_envois", { p_ip: "compte", p_cibles: [{ cible, max }] }); if (error) throw error;
  return !!data;
}
async function stripe(methode: string, chemin: string, corps?: Record<string, string>) {
  const r = await fetch("https://api.stripe.com/v1/" + chemin, { method: methode, signal: AbortSignal.timeout(20000), headers: { authorization: "Bearer " + (Deno.env.get("STRIPE_SECRET_KEY") ?? ""), "Stripe-Version": "2024-06-20", ...(corps ? { "content-type": "application/x-www-form-urlencoded" } : {}) }, body: corps ? new URLSearchParams(corps) : undefined });
  const j = await r.json(); if (!r.ok && j.error?.code !== "resource_missing") throw new Error("stripe " + r.status + " " + (j.error?.message ?? "")); return j;
}
const PHOTOS = db.storage.from("photos"), RACINE = PHOTOS.getPublicUrl("").data.publicUrl.replace(/\/$/, "") + "/";
const fichier = (u: string | null) => u?.startsWith(RACINE) ? u.slice(RACINE.length).split("?")[0] : null;
type Client = { nom: string | null; telephone: string | null; photo: string | null; avertir: boolean; admin: boolean; stripe_client: string | null; changement: { email: string; code: string; fin: number; essais: number } | null };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await corpsDe(req), { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") || "x"), user = u?.user;
    if (!user?.email) return json({ erreur: "Reconnectez-vous.", connexion: true }, 401);
    await db.from("clients").upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true }).throwOnError();
    const lire = async () => (await db.from("clients").select("nom,telephone,photo,avertir,admin,stripe_client,changement").eq("user_id", user.id).single().throwOnError()).data as Client;
    const change = (n: Record<string, unknown>) => db.from("clients").update(n).eq("user_id", user.id).throwOnError();
    const c = await lire(), profil = (x: Client) => ({ nom: x.nom ?? "", telephone: x.telephone ?? "", photo: x.photo ?? "", avertir: x.avertir !== false });

    if (b.action === "lire") {
      const { data: p } = await db.from("projects").select("id,title,slug,publie_le,actif_jusqua,abonnement,abonnement_statut").eq("owner", user.id).not("html", "is", null).order("updated_at", { ascending: false }).limit(50).throwOnError();
      return json({ ...profil(c), email: user.email, depuis: user.created_at, factures: !!c.stripe_client, sites: (p ?? []).map((x) => ({ id: x.id, titre: x.title || "Mon projet", en_ligne: !!x.publie_le, paye: !!x.actif_jusqua && Date.parse(x.actif_jusqua) > Date.now(), jusqua: x.actif_jusqua && x.abonnement ? new Date(Date.parse(x.actif_jusqua) - 3 * 86400000).toISOString() : x.actif_jusqua /* sans les 3 jours de marge : la vraie date de paiement */, abonne: !!x.abonnement, statut: x.abonnement_statut })) });
    }
    if (b.action === "enregistrer") {
      const n: Record<string, unknown> = {};
      if (typeof b.nom === "string") n.nom = b.nom.replace(/[<>\p{Cc}]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) || null;
      if (typeof b.telephone === "string") { const t = b.telephone.trim(); if (t && !/^\+?[\d .()-]{6,30}$/.test(t)) return json({ erreur: "Ce numéro n'a pas l'air complet." }, 400); n.telephone = t || null; }
      if (typeof b.avertir === "boolean") n.avertir = b.avertir;
      if (Object.keys(n).length) await change(n);
      return json(profil(await lire()));
    }
    if (b.action === "photo") {
      let url: string | null = null;
      if (b.image) {
        const m = String(b.image).match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/); if (!m || m[1].length > 700_000) return json({ erreur: "Cette photo n'est pas lisible." }, 400);
        const o = Uint8Array.from(atob(m[1]), (x) => x.charCodeAt(0)); if (o[0] !== 0xff || o[1] !== 0xd8) return json({ erreur: "Cette photo n'est pas lisible." }, 400);
        const chemin = `compte/${crypto.randomUUID()}.jpg`, { error } = await PHOTOS.upload(chemin, o, { contentType: "image/jpeg", cacheControl: "31536000" }); if (error) throw error;
        url = PHOTOS.getPublicUrl(chemin).data.publicUrl;
      }
      await change({ photo: url }); const v = fichier(c.photo); if (v) await PHOTOS.remove([v]);
      return json(profil(await lire()));
    }
    // Changer d'e-mail : un code part à la nouvelle adresse, rien ne change avant
    if (b.action === "changer_mail") {
      const email = String(b.email ?? "").trim().toLowerCase(); if (!MAIL.test(email) || email.length > 200) return json({ erreur: "Écrivez une adresse e-mail valide." }, 400);
      if (email === user.email.toLowerCase()) return json({ erreur: "C'est déjà votre adresse." }, 400);
      if (!(await quota("mail:" + user.id, 5))) return json({ erreur: "Trop de codes demandés aujourd'hui. Réessayez demain." }, 429);
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      await change({ changement: { email, code: await empreinte(user.id + code), fin: Date.now() + 1200000, essais: 0 } });
      await courriel(email, `${code} : confirmez votre nouvelle adresse`, `<h1 style="font-size:22px;margin:0 0 12px">Votre nouvelle adresse</h1><p>Écrivez ce code dans Imagine pour utiliser cette adresse :</p><p style="margin:16px 0;padding:16px;font-size:34px;font-weight:bold;letter-spacing:6px;text-align:center;background:#fdf1e0;border-radius:14px">${code}</p><p>Il marche 20 minutes. Si vous n'avez rien demandé, ne faites rien.</p>`);
      return json({ ok: true });
    }
    if (b.action === "valider_mail") {
      const k = c.changement; if (!k || k.fin < Date.now() || k.essais >= 5) return json({ erreur: "Ce code n'est plus valable. Demandez-en un autre." }, 400);
      // Compté d'un seul coup : cent codes essayés au même instant n'en font passer qu'un
      const { data: seul } = await db.from("clients").update({ changement: { ...k, essais: k.essais + 1 } }).eq("user_id", user.id).eq("changement->>code", k.code).eq("changement->>essais", String(k.essais)).select("user_id").throwOnError();
      if (!seul?.length) return json({ erreur: "Un autre essai est en cours. Réessayez." }, 409);
      if (await empreinte(user.id + String(b.code ?? "").replace(/\D/g, "")) !== k.code) return json({ erreur: "Ce code n'est pas le bon." }, 400);
      const { error } = await db.auth.admin.updateUserById(user.id, { email: k.email, email_confirm: true });
      if (error) return json({ erreur: /already|exist/i.test(error.message) ? "Cette adresse a déjà un compte." : "Impossible de changer l'adresse pour le moment." }, 400);
      await change({ changement: null });
      if (c.stripe_client) await stripe("POST", "customers/" + c.stripe_client, { email: k.email }).catch((e) => console.error(e));
      await courriel(user.email, "Votre adresse Imagine a changé", `<h1 style="font-size:22px;margin:0 0 12px">Votre adresse a changé</h1><p>Votre compte Imagine utilise maintenant <b>${net(k.email)}</b>.</p><p>Si ce n'est pas vous, répondez tout de suite à cet e-mail.</p>`, await adresseAide()).catch((e) => console.error(e));
      return json({ email: k.email });
    }
    if (b.action === "aide") {
      const t = String(b.texte ?? "").trim().slice(0, 3000); if (t.length < 5) return json({ erreur: "Écrivez votre message." }, 400);
      if (!(await quota("aide:" + user.id, 5))) return json({ erreur: "Vous avez déjà envoyé plusieurs messages aujourd'hui. On vous répond bientôt." }, 429);
      const a = await adresseAide(); if (!a) throw new Error("aucune adresse d'aide");
      await courriel(a, `Aide Imagine : ${(c.nom || user.email).slice(0, 60)}`, `<h1 style="font-size:22px;margin:0 0 12px">Message d'un client</h1><p style="white-space:pre-line">${net(t)}</p><hr><p>${net(c.nom || "Sans nom")}<br>${net(user.email)}<br>${net(c.telephone || "")}</p><p>Répondez à cet e-mail : votre réponse lui arrive directement.</p>`, user.email);
      return json({ ok: true });
    }
    if (b.action === "donnees") {
      const { data: p } = await db.from("projects").select("id,title,kind,prompt,html,slug,publie_le,actif_jusqua,created_at,updated_at").eq("owner", user.id).throwOnError(), ids = (p ?? []).map((x) => x.id);
      const { data: f } = await db.from("photos").select("*").eq("user_id", user.id), m: unknown[] = [];
      // La base rend 1000 lignes au plus à la fois : on demande la suite jusqu'au bout
      for (let der = 0; ids.length && m.length < 50000;) {
        const { data: l } = await db.from("messages").select("id,project_id,type,champs,created_at,confirme_le,etat,echanges(de,texte,created_at)").in("project_id", ids).gt("id", der).order("id").limit(500).throwOnError();
        m.push(...(l ?? [])); if ((l?.length ?? 0) < 500) break; der = l!.at(-1)!.id as number;
      }
      return json({ compte: { email: user.email, ...profil(c), depuis: user.created_at }, projets: p, messages: m, photos: (f ?? []).map((x) => ({ adresse: RACINE + x.chemin, description: x.description, date: x.created_at })) });
    }
    // Effacer un seul projet, avec son site, ses messages, ses photos et son abonnement
    if (b.action === "supprimer_projet") {
      if (b.mot !== "SUPPRIMER") return json({ erreur: "Écrivez SUPPRIMER pour confirmer." }, 400);
      const { data: p } = /^[0-9a-f-]{36}$/i.test(b.id ?? "") ? await db.from("projects").select("id,abonnement,html,publie_html").eq("id", b.id).eq("owner", user.id).maybeSingle().throwOnError() : { data: null };
      if (!p) return json({ erreur: "Projet introuvable." }, 404);
      const { count } = await db.from("domaines").select("projet", { count: "exact", head: true }).eq("projet", p.id).not("etat", "in", "(choisi,erreur)").throwOnError();
      if (count) return json({ erreur: "Ce projet a un nom de domaine à votre nom. Écrivez-nous dans « Aide » pour qu'on vous le rende avant de supprimer." }, 409);
      if (p.abonnement) await stripe("DELETE", "subscriptions/" + p.abonnement);
      const [{ data: f }, { data: d }, { data: autres }] = await Promise.all([db.from("photos").select("id,chemin").eq("user_id", user.id).eq("project_id", p.id).throwOnError(), db.from("dessins").select("chemin").eq("projet", p.id).throwOnError(), db.from("projects").select("html,publie_html").eq("owner", user.id).neq("id", p.id).throwOnError()]);
      // Une photo encore utilisée par un autre projet est gardée
      const ailleurs = (autres ?? []).map((x) => (x.html ?? "") + (x.publie_html ?? "")).join(""), perdues = (f ?? []).filter((x) => !ailleurs.includes(x.chemin)), l = [...perdues, ...(d ?? [])].map((x) => x.chemin as string);
      await db.from("domaines").delete().eq("projet", p.id).throwOnError();
      await db.from("projects").delete().eq("id", p.id).eq("owner", user.id).throwOnError();
      if (perdues.length) await db.from("photos").delete().in("id", perdues.map((x) => x.id)).throwOnError();
      if (l.length) await PHOTOS.remove(l);
      return json({ ok: true });
    }
    if (b.action === "supprimer") {
      if (b.mot !== "SUPPRIMER") return json({ erreur: "Écrivez SUPPRIMER pour confirmer." }, 400);
      if (c.admin) return json({ erreur: "Ce compte dirige Imagine : il ne peut pas être supprimé d'ici." }, 403);
      const { data: p } = await db.from("projects").select("id,abonnement").eq("owner", user.id).throwOnError(), ids = (p ?? []).map((x) => x.id);
      if (ids.length) {
        const { count } = await db.from("domaines").select("projet", { count: "exact", head: true }).in("projet", ids).not("etat", "in", "(choisi,erreur)").throwOnError();
        if (count) return json({ erreur: "Un nom de domaine est à votre nom. Écrivez-nous dans « Aide » pour qu'on vous le rende avant de supprimer." }, 409);
      }
      // L'abonnement s'arrête d'abord : jamais de prélèvement sur un compte effacé
      for (const x of p ?? []) if (x.abonnement) await stripe("DELETE", "subscriptions/" + x.abonnement);
      const { data: f } = await db.from("photos").select("*").eq("user_id", user.id);
      const l = [...(f ?? []).map((x) => x.chemin as string), fichier(c.photo)].filter((x): x is string => !!x && !/^(banque|creation|cartes)\//.test(x));
      if (l.length) await PHOTOS.remove(l);
      if (ids.length) { await db.from("domaines").delete().in("projet", ids).throwOnError(); await db.from("projects").delete().in("id", ids).eq("owner", user.id).throwOnError(); }
      for (const [t, col] of [["photos", "user_id"], ["clips", "owner"], ["journal", "user_id"], ["clients", "user_id"]]) await db.from(t).delete().eq(col, user.id).throwOnError();
      // La connexion elle-même n'est effacée que si aucune autre appli ne s'en sert
      const autres = await Promise.all(["melodie_comptes", "melodie_mouvements", "melodie_taches"].map((t) => db.from(t).select("user_id", { count: "exact", head: true }).eq("user_id", user.id)));
      if (autres.every((r) => !r.error && !r.count)) { const { error } = await db.auth.admin.deleteUser(user.id); if (error) throw error; }
      return json({ ok: true });
    }
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "Ça n'a pas marché. Réessayez." }, 500);
  }
});
async function adresseAide() {
  const { data } = await db.from("clients").select("user_id").eq("admin", true).order("created_at").limit(1);
  return data?.[0] ? (await db.auth.admin.getUserById(data[0].user_id)).data.user?.email : undefined;
}
