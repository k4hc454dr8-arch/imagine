import { createClient } from "npm:@supabase/supabase-js@2";
import { chercher } from "./noms.ts";
import { clesPresentes, ovh } from "./ovh.ts";
import { cf } from "./cloudflare.ts";

// Noms de domaine. Pour l'instant : recherche, et essai à blanc réservé à l'administration (aucun achat possible).
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function essaiCloudflare() {
  if (!Deno.env.get("CLOUDFLARE_TOKEN")) return { manque: ["CLOUDFLARE_TOKEN"] };
  const sortie: Record<string, unknown> = {};
  const pas = async (nom: string, f: () => Promise<unknown>) => { try { sortie[nom] = await f(); } catch (e) { sortie[nom] = "ERREUR " + (e as Error).message; } };
  let compte = "";
  await pas("cle", async () => (await cf("GET", "/user/tokens/verify")).status);
  await pas("comptes", async () => { const l = await cf("GET", "/accounts"); compte = l[0]?.id ?? ""; return l.length; });
  await pas("domaines", async () => (await cf("GET", "/zones")).length);
  if (compte) await pas("scripts", async () => (await cf("GET", `/accounts/${compte}/workers/scripts`)).length);
  if (compte) await pas("adresse", async () => (await cf("GET", `/accounts/${compte}/workers/subdomain`)).subdomain);
  return sortie;
}

async function essai(domaine: string) {
  const manque = clesPresentes();
  if (manque.length) return { manque };
  const sortie: Record<string, unknown> = {};
  const pas = async (nom: string, f: () => Promise<unknown>) => { try { sortie[nom] = await f(); } catch (e) { sortie[nom] = "ERREUR " + (e as Error).message; } };
  await pas("compte", async () => { const m = await ovh("GET", "/me"); return { ok: !!m.nichandle, pays: m.country, forme: m.legalform }; });
  await pas("moyens_de_paiement", async () => { const l = await ovh("GET", "/me/payment/method?default=true"); return l.length; });
  await pas("commande_a_blanc", async () => {
    const c = await ovh("POST", "/order/cart", { ovhSubsidiary: "FR", description: "Imagine essai" }), p = "/order/cart/" + c.cartId;
    await ovh("POST", p + "/assign");
    // deno-lint-ignore no-explicit-any
    const offres = (await ovh("GET", `${p}/domain?domain=${domaine}`)).map((o: any) => ({ action: o.action, orderable: o.orderable, mode: o.pricingMode, duree: o.duration, prix: o.prices.map((x: any) => [x.label, x.price.value]) }));
    const it = await ovh("POST", p + "/domain", { domain: domaine, duration: "P1Y" });
    const conf = await ovh("GET", `${p}/item/${it.itemId}/requiredConfiguration`);
    await ovh("POST", `${p}/item/${it.itemId}/configuration`, { label: "OWNER_LEGAL_AGE", value: "true" }).catch((e) => { sortie.age = e.message; });
    let total: unknown; try { total = (await ovh("GET", p + "/checkout")).prices; } catch (e) { total = "ERREUR " + (e as Error).message; }
    return { offres, conf, total };
  });
  return sortie;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    if (b.action === "essai") {
      const { data } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
      if (!data?.valeur?.jeton || data.valeur.jeton !== b.jeton || !/^[a-z0-9-]+\.(fr|com)$/.test(b.domaine ?? "")) return json({ erreur: "Interdit." }, 403);
      if (b.quoi === "cloudflare") return json(await essaiCloudflare());
      return json(await essai(b.domaine));
    }
    const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
    if (!u.user) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);
    if (b.action === "chercher") return json(await chercher(String(b.nom ?? "").slice(0, 100)));
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "La recherche ne répond pas, réessayez." }, 500);
  }
});
