import { createClient } from "npm:@supabase/supabase-js@2";
import { corpsDe, limite } from "./commun.ts";
import { stripe, modeCle } from "./stripe.ts";
import { pageUnique, vivant } from "./unique.ts";
import { courriel } from "./courriel.ts";
import { empreinte, refus } from "./envois.ts";

// Paiement de la mise en ligne (une fois) puis abonnement mensuel, avec Stripe.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, global: { fetch: limite() } });
const APPLI = "https://k4hc454dr8-arch.github.io/imagine/";
const TEST_SEULEMENT = true; // sécurité : refuse une clé réelle tant qu'on n'a pas décidé d'ouvrir
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f-]{36}$/i;
const reglage = async (cle: string) => (await db.from("reglages").select("valeur").eq("cle", cle).maybeSingle()).data?.valeur;
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function client(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await db.auth.getUser(t);
  return data.user ?? null;
}
// deno-lint-ignore no-explicit-any
type Abo = any;
// Un numéro créé en mode test n'existe pas en mode réel (et inversement) : null, on repart de zéro
const existe = async (chemin: string): Promise<Abo> => { try { const o = await stripe(chemin); return o.deleted ? null : o; } catch (e) { if (/^stripe 404 /.test((e as Error).message)) return null; throw e; } };
// Met le projet à jour d'après l'état réel de l'abonnement chez Stripe (3 jours de marge pour un paiement en retard)
async function applique(abo: Abo) {
  const id = abo?.metadata?.projet;
  if (!UUID.test(id ?? "")) return null;
  const bon = ["active", "trialing", "past_due"].includes(abo.status);
  // Carte refusée : Stripe a déjà avancé la période, on compte donc 3 jours depuis le jour du prélèvement raté
  const fin = bon ? new Date(((abo.status === "past_due" ? abo.current_period_start : abo.current_period_end) + 3 * 86400) * 1000) : new Date();
  const { data: p } = await db.from("projects").select("owner,abonnement,abonnement_statut,actif_jusqua,html,title,slug,publie_html,paye_depuis,travail,suspendu,verifie,sans_envoi,sans_envoi_motif").eq("id", id).maybeSingle();
  if (!p) return null;
  if (!bon && p.abonnement && p.abonnement !== abo.id) return null; // ancien abonnement : ne touche pas au nouveau
  // Dernier filet : si un autre abonnement paie déjà ce site, celui-ci s'arrête sans jamais être prélevé au mois
  if (bon && p.abonnement && p.abonnement !== abo.id) {
    const autre = await stripe("subscriptions/" + p.abonnement).catch(() => null);
    if (vivant(autre)) {
      console.error("abonnement en double", id, abo.id);
      if (!abo.cancel_at_period_end) await stripe("subscriptions/" + abo.id, { cancel_at_period_end: true });
      return { actif: true };
    }
  }
  const maj: Record<string, unknown> = { abonnement: abo.id, abonnement_statut: abo.cancel_at_period_end && bon ? "fin_prevue" : abo.status, actif_jusqua: fin.toISOString(), ...(bon && !p.paye_depuis ? { paye_depuis: new Date().toISOString() } : {}) };
  // Premier paiement : le site part en ligne tout seul, par la même porte que le bouton : seulement la version exacte qui a été vérifiée
  const premier = bon && !p.publie_html && p.abonnement !== abo.id, pret = premier && p.slug && p.html && !p.travail && !p.suspendu && p.verifie === await empreinte(p.html) && !refus(p);
  if (pret) Object.assign(maj, { publie_html: p.html, publie_titre: p.title, publie_le: new Date().toISOString() });
  const { error } = await db.from("projects").update(maj).eq("id", id);
  if (error) throw error;
  if (premier && !pret && p.owner && !p.suspendu) {
    const { data: u } = await db.auth.admin.getUserById(p.owner);
    if (u.user?.email) await courriel(u.user.email, "Paiement reçu : il reste un bouton à toucher", `Votre paiement pour « ${p.title ?? "votre site"} » est bien passé.\n\nVotre site a changé depuis sa dernière vérification. Pour être sûr que vos commandes vous arrivent, ouvrez votre projet dans Imagine et touchez « Mettre en ligne ». Il n'y a rien de plus à payer.\n\n${APPLI}#p/${id}`).catch((e) => console.error(e));
  }
  if (abo.status === "past_due" && p.abonnement_statut !== "past_due" && p.owner) {
    const { data: u } = await db.auth.admin.getUserById(p.owner);
    if (u.user?.email) await courriel(u.user.email, "Votre paiement Imagine n'est pas passé", `Le paiement mensuel de « ${p.title ?? "votre site"} » a été refusé.\n\nVotre site reste en ligne 3 jours. Pour le garder ensuite, ouvrez Imagine, allez dans Compte, « Abonnements et factures », puis changez de carte.\n\n${APPLI}#compte/abonnements`).catch((e) => console.error(e));
  }
  return { actif: bon, attente: premier && !pret };
}
// Stripe prévient Imagine à chaque renouvellement ou arrêt : l'adresse est créée toute seule au premier paiement
async function webhook() {
  const mode = modeCle(), w = await reglage("webhook_" + mode);
  if (w?.secret) return;
  const r = await stripe("webhook_endpoints", { url: Deno.env.get("SUPABASE_URL") + "/functions/v1/paiement", description: "Imagine", api_version: "2024-06-20", enabled_events: ["checkout.session.completed", "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid"] });
  await db.from("reglages").upsert({ cle: "webhook_" + mode, valeur: { id: r.id, secret: r.secret } });
}
// Page Stripe du client : factures, carte, résiliation
async function portail(client: string, mode: string, projet: string): Promise<string> {
  let conf = (await reglage("portail_" + mode))?.id;
  if (!conf) {
    conf = (await stripe("billing_portal/configurations", { business_profile: { headline: "Gérer votre abonnement Imagine" }, features: { invoice_history: { enabled: true }, payment_method_update: { enabled: true }, subscription_cancel: { enabled: true, mode: "at_period_end" } } })).id;
    await db.from("reglages").upsert({ cle: "portail_" + mode, valeur: { id: conf } });
  }
  return (await stripe("billing_portal/sessions", { customer: client, configuration: conf, locale: "fr", return_url: APPLI + "?projet=" + projet })).url;
}
async function signe(corps: string, entete: string) {
  const p = Object.fromEntries(entete.split(",").map((x) => x.split("=") as [string, string])), w = await reglage("webhook_" + modeCle());
  if (!w?.secret || !p.t || Math.abs(Date.now() / 1000 - Number(p.t)) > 300) return false;
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(w.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const attendu = hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(p.t + "." + corps)));
  return entete.split(",").some((x) => { const v = x.startsWith("v1=") ? x.slice(3) : ""; if (v.length !== attendu.length) return false; let d = 0; for (let i = 0; i < v.length; i++) d |= v.charCodeAt(i) ^ attendu.charCodeAt(i); return d === 0; });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const mode = modeCle();
    const pret = mode === "test" || (mode === "live" && !TEST_SEULEMENT);

    const sig = req.headers.get("stripe-signature");
    if (sig) {
      const corps = await req.text();
      if (!pret || !(await signe(corps, sig))) return new Response("signature invalide", { status: 400 });
      const ev = JSON.parse(corps), o = ev.data?.object ?? {};
      const abo = ev.type.startsWith("customer.subscription.") ? o.id : o.subscription;
      if (typeof abo === "string") await applique(await stripe("subscriptions/" + abo));
      return new Response("ok");
    }

    const b = await corpsDe(req);
    if (b.action === "etat") return json({ pret, mode });
    if (!pret) return json({ erreur: "Le paiement ouvre bientôt. Votre projet et votre adresse sont gardés." }, 503);
    const user = await client(req);
    if (!user) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);

    // Retour de la page de paiement : on vérifie auprès de Stripe, sans croire l'adresse du navigateur
    if (b.action === "verifier") {
      if (!/^cs_[A-Za-z0-9_]+$/.test(b.session ?? "")) return json({ erreur: "Paiement introuvable." }, 404);
      const s = await stripe("checkout/sessions/" + b.session + "?expand[]=subscription");
      if (s.client_reference_id !== user.id) return json({ erreur: "Paiement introuvable." }, 404);
      if (s.status !== "complete" || !s.subscription) return json({ paye: false });
      const r = await applique(s.subscription);
      return json({ paye: true, projet: s.metadata?.projet, attente: !!(r as { attente?: boolean } | null)?.attente });
    }

    if (!UUID.test(b.id ?? "")) return json({ erreur: "Projet introuvable." }, 404);
    const { data: p } = await db.from("projects").select("id,kind,title,html,slug,owner,suspendu,abonnement,actif_jusqua").eq("id", b.id).eq("owner", user.id).maybeSingle();
    if (!p) return json({ erreur: "Projet introuvable." }, 404);
    const { data: c } = await db.from("clients").select("stripe_client").eq("user_id", user.id).maybeSingle();

    if (b.action === "payer") {
      if (p.suspendu) return json({ erreur: "Ce site a été suspendu." }, 403);
      if (!p.html || !p.slug) return json({ erreur: "Choisissez d'abord l'adresse de votre site." }, 400);
      if (p.abonnement) {
        const a = await existe("subscriptions/" + p.abonnement);
        if (!a) { p.abonnement = null; await db.from("projects").update({ abonnement: null, abonnement_statut: null }).eq("id", p.id).throwOnError(); }
        else if (["active", "trialing", "past_due"].includes(a.status)) {
          await applique(a);
          // Carte refusée : la personne règle ce mois-là au lieu de tourner en rond
          if (a.status === "past_due" && c?.stripe_client) return json({ url: await portail(c.stripe_client, mode, p.id) });
          return json({ deja: true });
        }
      }
      const t = await reglage("tarif");
      let sc = c?.stripe_client;
      if (sc && !(await existe("customers/" + sc))) { await db.from("clients").update({ stripe_client: null }).eq("user_id", user.id).eq("stripe_client", sc).throwOnError(); sc = null; }
      if (!sc) {
        sc = (await stripe("customers", { email: user.email, metadata: { imagine: user.id } })).id;
        await db.from("clients").upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true });
        await db.from("clients").update({ stripe_client: sc }).eq("user_id", user.id).is("stripe_client", null).throwOnError();
        sc = (await db.from("clients").select("stripe_client").eq("user_id", user.id).single().throwOnError()).data!.stripe_client; // deux onglets : le même client pour les deux
      }
      await webhook();
      const mot = p.kind === "appli" ? "app" : "site", deja = !!p.abonnement; // un ancien client qui revient ne repaie pas la mise en ligne
      const r = await pageUnique(stripe, sc, p.id, {
        mode: "subscription", customer: sc, client_reference_id: user.id, locale: "fr", metadata: { projet: p.id },
        line_items: [
          { quantity: 1, price_data: { currency: "eur", unit_amount: t.mois, recurring: { interval: "month" }, product_data: { name: `Imagine · votre ${mot} en ligne (par mois)` } } },
          ...(deja ? [] : [{ quantity: 1, price_data: { currency: "eur", unit_amount: t.mise_en_ligne, product_data: { name: `Imagine · mise en ligne de votre ${mot}` } } }]),
        ],
        subscription_data: { metadata: { projet: p.id }, ...(deja ? {} : { trial_period_days: t.jours_inclus }) },
        success_url: APPLI + "?paiement={CHECKOUT_SESSION_ID}", cancel_url: APPLI + "?projet=" + p.id,
      });
      if (r.abo) { await applique(r.abo); return json({ deja: true }); }
      return json({ url: r.url });
    }

    if (b.action === "gerer") {
      if (!c?.stripe_client || !(await existe("customers/" + c.stripe_client))) return json({ erreur: "Aucun abonnement." }, 404);
      return json({ url: await portail(c.stripe_client, mode, p.id) });
    }
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "Le paiement ne répond pas, réessayez." }, 500);
  }
});
