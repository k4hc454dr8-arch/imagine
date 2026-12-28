import { createClient } from "npm:@supabase/supabase-js@2";
import { connexionDe, corpsDe, limite } from "./commun.ts";

// Partage à plusieurs : plusieurs téléphones utilisent les mêmes données d'une appli, reliés par un code.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, global: { fetch: limite() } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const non = (erreur: string, s = 400, plus = {}) => json({ erreur, ...plus }, s);
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (t: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
const TAILLE = 200_000, MEMBRES = 30, LETTRES = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sans I, L, O, 0, 1
function nouveauCode() {
  let c = "";
  while (c.length < 8) for (const x of crypto.getRandomValues(new Uint8Array(16))) if (x < 248 && c.length < 8) c += LETTRES[x % 31];
  return c;
}
// Prend une place AVANT d'agir : des demandes envoyées au même instant ne passent pas ensemble. Rien = plein.
async function place(h: string, action: string, max: number, minutes: number, projet: string) {
  const { data, error } = await db.rpc("place_journal", { p_ip: h, p_action: action, p_projet: projet, p_regles: [{ par: "ip", max, secondes: minutes * 60 }] }); if (error) throw error;
  return data as number | null;
}
const combien = async (g: string) => (await db.from("groupe_membres").select("jeton_hash", { count: "exact", head: true }).eq("groupe_id", g)).count ?? 1;
async function entrer(groupe: string, createur: boolean) {
  const jeton = hex(crypto.getRandomValues(new Uint8Array(32)));
  const { error } = await db.from("groupe_membres").insert({ jeton_hash: await sha(jeton), groupe_id: groupe, createur });
  if (error) throw error;
  return jeton;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await corpsDe(req), op = String(b.op || "");
    const lis = (c: string, v: string) => db.from("projects").select("id,suspendu,actif_jusqua").eq(c, v).not("publie_html", "is", null).maybeSingle();
    let { data: site } = await lis("slug", String(b.slug || ""));
    // Page restée ouverte pendant un changement d'adresse
    if (!site) { const { data: v } = await db.from("adresses_anciennes").select("projet").eq("slug", String(b.slug || "")).maybeSingle(); if (v) site = (await lis("id", v.projet)).data; }
    if (!site || site.suspendu || !(Date.parse(site.actif_jusqua) > Date.now())) return non("Cette appli n'est plus en ligne.", 404);
    const h = await connexionDe(req);

    const ecrit = op === "creer" || op === "ecrire";
    if (ecrit) {
      if (!b.etat || typeof b.etat !== "object") return non("Contenu invalide.");
      if (JSON.stringify(b.etat).length > TAILLE) return non("Cette liste est trop grosse pour être partagée. Supprimez les anciens éléments.", 413);
    }

    if (op === "creer") {
      if (!(await place(h, "partage", 10, 1440, site.id))) return non("Trop de partages créés aujourd'hui depuis cette connexion.", 429);
      for (let i = 0; i < 4; i++) {
        const code = nouveauCode();
        const { data: g, error } = await db.from("groupes").insert({ project_id: site.id, code, etat: b.etat }).select("id,version").single();
        if (error?.code === "23505") continue;
        if (error) throw error;
        return json({ r: { jeton: await entrer(g.id, true), code, version: g.version, membres: 1, createur: true } });
      }
      return non("Réessayez dans un instant.", 503);
    }

    if (op === "rejoindre") {
      const essai = await place(h, "partage_echec", 10, 15, site.id); if (!essai) return non("Trop d'essais. Réessayez dans 15 minutes.", 429);
      const code = String(b.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const { data: g } = code.length === 8 ? await db.from("groupes").select("id,code,version,etat").eq("project_id", site.id).eq("code", code).maybeSingle() : { data: null };
      if (!g) return non("Ce code n'existe pas. Vérifiez-le avec la personne qui vous l'a donné.", 404);
      await db.from("journal").delete().eq("id", essai); // bon code : cet essai ne compte pas
      const jeton = hex(crypto.getRandomValues(new Uint8Array(32))), { data: entre, error: ee } = await db.rpc("place_membre", { p_groupe: g.id, p_jeton: await sha(jeton), p_max: MEMBRES }); if (ee) throw ee;
      if (!entre) return non("Ce partage est complet.", 409);
      return json({ r: { jeton, code: g.code, version: g.version, etat: g.etat, membres: await combien(g.id), createur: false } });
    }

    // La suite demande d'être déjà dans le partage
    const jh = await sha(String(b.jeton || ""));
    const { data: m } = await db.from("groupe_membres").select("createur,vu,groupe_id").eq("jeton_hash", jh).maybeSingle();
    const { data: g } = m ? await db.from("groupes").select("id,code,version").eq("id", m.groupe_id).eq("project_id", site.id).maybeSingle() : { data: null };
    if (!m || !g) return non("Ce partage n'existe plus sur ce téléphone.", 410, { fini: true });
    if (Date.now() - Date.parse(m.vu) > 3600000) await db.from("groupe_membres").update({ vu: new Date().toISOString() }).eq("jeton_hash", jh);
    const complet = async () => (await db.from("groupes").select("version,etat").eq("id", g.id).single()).data!;

    if (op === "lire") return json({ r: Number(b.version) === g.version ? { version: g.version } : await complet() });

    if (op === "ecrire") {
      const v = Number(b.version) || 0;
      const { data: ok, error } = await db.from("groupes").update({ etat: b.etat, version: v + 1, maj: new Date().toISOString() }).eq("id", g.id).eq("version", v).select("version");
      if (error) throw error;
      // Quelqu'un a écrit entre-temps : le téléphone reçoit la dernière version, fusionne et recommence
      return ok?.length ? json({ r: { version: v + 1, ok: true } }) : json({ r: await complet() });
    }

    if (op === "infos") return json({ r: { code: g.code, membres: await combien(g.id), createur: m.createur } });

    if (op === "nouveau_code") {
      if (!m.createur) return non("Seule la personne qui a créé le partage peut changer le code.", 403);
      const code = nouveauCode();
      const { error } = await db.from("groupes").update({ code }).eq("id", g.id);
      if (error) throw error;
      await db.from("groupe_membres").delete().eq("groupe_id", g.id).neq("jeton_hash", jh);
      return json({ r: { code, membres: 1, createur: true } });
    }

    if (op === "quitter") {
      await db.from("groupe_membres").delete().eq("jeton_hash", jh);
      const { data: reste } = await db.from("groupe_membres").select("jeton_hash,createur").eq("groupe_id", g.id).order("created_at").limit(50);
      if (!reste?.length) await db.from("groupes").delete().eq("id", g.id);
      else if (!reste.some((x) => x.createur)) await db.from("groupe_membres").update({ createur: true }).eq("jeton_hash", reste[0].jeton_hash);
      return json({ r: true });
    }
    return non("Action inconnue.");
  } catch (e) {
    console.error(e);
    return non("Erreur serveur, réessayez.", 500);
  }
});
