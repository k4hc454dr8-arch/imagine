import { createClient } from "npm:@supabase/supabase-js@2";
import { corpsDe, limite } from "./commun.ts";

// Comptoir des clips d'Imagine : prend la commande, vérifie à qui elle est et compte par client.
// La fabrication n'est PAS branchée ici : les commandes attendent dans la table « clips ».
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, global: { fetch: limite() } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const texte = (t: unknown, n: number) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const COLONNES = "id,demande,statut,progres,video,note,created_at";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
    if (!u.user) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);
    const moi = u.user.id, b = await corpsDe(req);
    const [{ data: c }, { data: r }] = await Promise.all([
      db.from("clients").select("admin").eq("user_id", moi).maybeSingle(),
      db.from("reglages").select("valeur").eq("cle", "clips").maybeSingle(),
    ]);
    const admin = !!c?.admin, regle = r?.valeur ?? {};
    if (!admin && !regle.ouvert) return json({ erreur: "Les clips arrivent bientôt." }, 403);
    const compte = async () => (await db.from("clips").select("id", { count: "exact", head: true }).eq("owner", moi).neq("statut", "erreur").gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())).count ?? 0;

    if (b.action === "lister") {
      const { data, error } = await db.from("clips").select(COLONNES).eq("owner", moi).neq("statut", "annulee").order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return json({ clips: data, branche: !!regle.branche, reste: admin ? null : Math.max(0, (regle.par_mois ?? 3) - await compte()) });
    }

    if (b.action === "commander") {
      const d = b.demande ?? {}, demande = {
        histoire: texte(d.histoire, 1500), musique: texte(d.musique, 400),
        ambiances: (Array.isArray(d.ambiances) ? d.ambiances : []).slice(0, 6).map((x: unknown) => texte(x, 30)).filter(Boolean),
        duree: [30, 60, 120].includes(d.duree) ? d.duree : 30, format: ["vertical", "carre", "paysage"].includes(d.format) ? d.format : "vertical",
      };
      if (demande.histoire.length < 10) return json({ erreur: "Racontez votre clip en une ou deux phrases." }, 400);
      if (demande.musique.length < 3) return json({ erreur: "Décrivez la musique en quelques mots." }, 400);
      if (!admin && await compte() >= (regle.par_mois ?? 3)) return json({ erreur: "Vous avez utilisé tous vos clips du mois." }, 402);
      const { data, error } = await db.from("clips").insert({ owner: moi, demande }).select(COLONNES).single();
      if (error?.code === "23505") return json({ erreur: "Vous avez déjà un clip en attente. Un seul à la fois." }, 409);
      if (error) throw error;
      return json({ clip: data });
    }

    if (b.action === "annuler") {
      if (!UUID.test(b.id ?? "")) return json({ erreur: "Clip introuvable." }, 404);
      // Seul le propriétaire, et jamais pendant la fabrication
      // Une commande pas encore commencée s'efface et ne compte pas ; un clip déjà fabriqué est masqué et reste compté
      const { data: jamais } = await db.from("clips").delete().eq("id", b.id).eq("owner", moi).eq("statut", "recue").select("id").maybeSingle();
      if (jamais) return json({ ok: true });
      const { data } = await db.from("clips").update({ statut: "annulee", maj: new Date().toISOString() }).eq("id", b.id).eq("owner", moi).in("statut", ["fini", "erreur"]).select("id").maybeSingle();
      return data ? json({ ok: true }) : json({ erreur: "Ce clip ne peut pas être retiré maintenant." }, 409);
    }
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "Erreur serveur, réessayez." }, 500);
  }
});
