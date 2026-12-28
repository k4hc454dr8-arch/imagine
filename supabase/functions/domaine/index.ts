import { createClient } from "npm:@supabase/supabase-js@2";
import { corpsDe, limite } from "./commun.ts";
import { chercher, libre } from "./noms.ts";
import { clesPresentes, ovh } from "./ovh.ts";
import { cf } from "./cloudflare.ts";
import { SCRIPT } from "./affichage.ts";
import { courriel } from "./courriel.ts";

// Noms de domaine : recherche, choix avant le paiement, puis achat chez OVH et branchement chez Cloudflare.
// Un achat ne part que si le projet est payé ET que reglages.achat_domaines l'autorise.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, global: { fetch: limite() } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const PRIX_MAX_HT = 8; // au-delà (nom « premium »), on n'achète pas
// deno-lint-ignore no-explicit-any
type Ligne = any;
const vue = (d: Ligne) => d && ({ domaine: d.domaine, etat: d.etat, note: d.note });
const maj = async (id: string, v: Record<string, unknown>) => { const { error } = await db.from("domaines").update({ ...v, maj: new Date().toISOString() }).eq("id", id); if (error) throw error; };

// Un nom bloqué ne doit jamais attendre en silence : l'administration est prévenue
async function previent(d: Ligne, pourquoi: string) {
  try {
    const { data } = await db.from("clients").select("user_id").eq("admin", true).order("created_at").limit(1), a = data?.[0] ? (await db.auth.admin.getUserById(data[0].user_id)).data.user?.email : null;
    if (a) await courriel(a, `Nom de domaine bloqué : ${d.domaine}`, `Étape : ${d.etat}\nCommande OVH : ${d.commande_ovh ?? "aucune"}\nRaison : ${pourquoi}\n\nLe client attend son nom. Regardez votre compte OVH.`);
  } catch (e) { console.error("alerte", (e as Error).message); }
}
const bloque = async (d: Ligne, note: string) => { await maj(d.id, { etat: "a_verifier", note }); await previent(d, note); };

// Prépare la commande sans la valider. OVH contrôle ici que le titulaire est accepté.
async function panier(domaine: string, contact: number) {
  const c = await ovh("POST", "/order/cart", { ovhSubsidiary: "FR", description: "Imagine " + domaine }), p = "/order/cart/" + c.cartId;
  await ovh("POST", p + "/assign");
  const offre = (await ovh("GET", `${p}/domain?domain=${domaine}`)).find((o: Ligne) => o.action === "create" && o.pricingMode === "create-default" && o.orderable);
  if (!offre) throw new Error("INDISPONIBLE");
  const it = await ovh("POST", p + "/domain", { domain: domaine, duration: "P1Y" });
  for (const [label, value] of [["OWNER_CONTACT", "/me/contact/" + contact], ["OWNER_LEGAL_AGE", "true"]]) await ovh("POST", `${p}/item/${it.itemId}/configuration`, { label, value });
  const total = (await ovh("GET", p + "/checkout")).prices;
  if (!(total.withoutTax.value <= PRIX_MAX_HT)) throw new Error("INDISPONIBLE");
  return { p, ttc: total.withTax.value };
}

const tel = (t: string) => { const n = t.replace(/[^\d+]/g, "").replace(/^(\+33|0033|0)/, ""); return /^[1-9]\d{8}$/.test(n) ? "+33." + n : ""; };
// deno-lint-ignore no-explicit-any
function titulaire(t: any): { contact?: Record<string, unknown>; erreur?: string } {
  const v = (k: string, n = 80) => String(t?.[k] ?? "").trim().slice(0, n), pro = t?.pro === true;
  for (const [k, nom] of [["prenom", "le prénom"], ["nom", "le nom"], ["adresse", "l'adresse"], ["ville", "la ville"], ...(pro ? [["societe", "le nom de l'entreprise"]] : [["naissance_ville", "la ville de naissance"]])]) if (!v(k)) return { erreur: `Indiquez ${nom}.` };
  if (!/^\d{5}$/.test(v("cp"))) return { erreur: "Le code postal doit avoir 5 chiffres." };
  if (!/^\S+@\S+\.\S+$/.test(v("email", 120))) return { erreur: "Vérifiez l'adresse e-mail." };
  if (!tel(v("tel"))) return { erreur: "Vérifiez le numéro de téléphone." };
  const siret = v("siret").replace(/\s/g, "");
  if (pro && !/^\d{14}$/.test(siret)) return { erreur: "Le SIRET doit avoir 14 chiffres." };
  const ne = v("naissance"), age = (Date.now() - Date.parse(ne)) / 31557600000;
  if (!pro && !(age >= 18 && age < 120)) return { erreur: "Le titulaire doit être majeur. Vérifiez la date de naissance." };
  if (!pro && !/^\d{5}$/.test(v("naissance_cp"))) return { erreur: "Indiquez le code postal de naissance (5 chiffres)." };
  return { contact: { firstName: v("prenom"), lastName: v("nom"), email: v("email", 120), phone: tel(v("tel")), language: "fr_FR", nationality: "FR", legalForm: pro ? "corporation" : "individual", address: { line1: v("adresse"), zip: v("cp"), city: v("ville"), country: "FR" },
    ...(pro ? { organisationName: v("societe"), companyNationalIdentificationNumber: siret } : { birthDay: ne, birthCity: v("naissance_ville"), birthZip: v("naissance_cp"), birthCountry: "FR" }) } };
}

// Fait avancer un nom de domaine d'autant d'étapes que possible
async function avancer(d: Ligne) {
  if (d.etat !== "achat_lance" && d.essais >= 20 && Date.parse(d.maj) > Date.now() - 3600000) return; // après 20 échecs : un essai par heure
  const { data: pris } = await db.from("domaines").update({ verrou: new Date().toISOString() }).eq("id", d.id).eq("etat", d.etat).or("verrou.is.null,verrou.lt." + new Date(Date.now() - 120000).toISOString()).select().maybeSingle();
  if (!pris) return;
  try {
    if (d.etat === "achat_lance") {
      // Coupé au milieu de l'achat : on ne recommande jamais tout seul, on fait vérifier
      if (Date.parse(d.maj) < Date.now() - 900000) await bloque(d, "Achat interrompu : vérifiez chez OVH si la commande est passée.");
    } else if (d.etat === "choisi") {
      const { data: p } = await db.from("projects").select("abonnement,actif_jusqua,suspendu").eq("id", d.projet).single();
      if (!p?.abonnement || p.suspendu || !(Date.parse(p.actif_jusqua) > Date.now())) return;
      const { data: a } = await db.from("reglages").select("valeur").eq("cle", "achat_domaines").single();
      if (!a?.valeur.ouvert && !(a?.valeur.projets ?? []).includes(d.projet)) return maj(d.id, { note: "Achat en attente d'autorisation" });
      if (!(await ovh("GET", "/me/payment/method?default=true")).length) return maj(d.id, { note: "Achat en attente" });
      const c = await panier(d.domaine, d.contact_ovh);
      await maj(d.id, { etat: "achat_lance", prix_ttc: c.ttc, note: null }); // avant l'achat : jamais deux commandes
      try {
        const o = await ovh("POST", c.p + "/checkout", { autoPayWithPreferredPaymentMethod: true, waiveRetractationPeriod: true });
        await maj(d.id, { etat: "commande", commande_ovh: o.orderId });
      } catch (e) { await bloque(d, (e as Error).message); }
    } else if (d.etat === "commande") {
      const st = await ovh("GET", `/me/order/${d.commande_ovh}/status`);
      if (st === "delivered") await maj(d.id, { etat: "livre", note: null });
      else if (["cancelled", "cancelling", "documentsRequested"].includes(st) || (st === "notPaid" && Date.parse(d.maj) < Date.now() - 3600000)) await bloque(d, "Commande OVH : " + st);
    } else if (d.etat === "livre") {
      const zone = (await cf("GET", "/zones?name=" + d.domaine))[0] ?? await cf("POST", "/zones", { name: d.domaine, type: "full", account: { id: (await cf("GET", "/accounts"))[0].id } });
      await maj(d.id, { zone_cf: zone.id });
      const o = await ovh("GET", "/domain/" + d.domaine);
      if (o.nameServerType !== "external") await ovh("PUT", "/domain/" + d.domaine, { nameServerType: "external" });
      if ((await ovh("GET", `/domain/${d.domaine}/dsRecord`).catch(() => [])).length) await ovh("POST", `/domain/${d.domaine}/dsRecord`, { keys: [] });
      await ovh("POST", `/domain/${d.domaine}/nameServers/update`, { nameServers: zone.name_servers.map((host: string) => ({ host })) });
      await maj(d.id, { etat: "dns", note: null, essais: 0 });
    } else if (d.etat === "dns") {
      const z = await cf("GET", "/zones/" + d.zone_cf);
      if (z.status !== "active") { await cf("PUT", `/zones/${d.zone_cf}/activation_check`).catch(() => {}); return; }
      for (const hostname of [d.domaine, "www." + d.domaine]) await cf("PUT", `/accounts/${z.account.id}/workers/domains`, { hostname, service: "imagine-sites", environment: "production", zone_id: d.zone_cf });
      await maj(d.id, { etat: "actif", note: null });
    }
  } catch (e) {
    const m = (e as Error).message, n = d.essais + 1; console.error(d.domaine, d.etat, m);
    if (m === "INDISPONIBLE") await maj(d.id, { etat: "erreur", note: "Ce nom vient d'être pris. Choisissez-en un autre, sans rien repayer." });
    else { await maj(d.id, { essais: n, note: m }); if (n === 20) await previent(d, m + " (20 essais, Imagine continue une fois par heure)"); }
  } finally { await db.from("domaines").update({ verrou: null }).eq("id", d.id); }
}

// Renouvelé tant que le client est abonné, et plus après : OVH renouvelle tout seul par défaut, aux frais d'Imagine
async function renouvelle(id: string, voulu: boolean) {
  const { data: d } = await db.from("domaines").select("*,projects(owner,title)").eq("id", id).single(); if (!d) return;
  const ou = "/domain/" + d.domaine + "/serviceInfos";
  try {
    const i = await ovh("GET", ou);
    if (i.renew?.automatic !== voulu || i.renew?.deleteAtExpiration) {
      await ovh("PUT", ou, { renew: { ...(i.renew ?? {}), automatic: voulu, deleteAtExpiration: false } });
      if ((await ovh("GET", ou)).renew?.automatic !== voulu) throw new Error("OVH n'a pas pris le changement"); // on relit : la réponse d'OVH est vide
    }
    const { data: fait } = await db.from("domaines").update({ renouvelle: voulu, essais: 0, note: null, maj: new Date().toISOString() }).eq("id", id).select("id").throwOnError();
    if (!voulu && fait?.length && d.projects?.owner) {
      const a = (await db.auth.admin.getUserById(d.projects.owner)).data.user?.email;
      if (a) await courriel(a, `Votre nom ${d.domaine}`, `Votre abonnement Imagine est arrêté. Le nom ${d.domaine} reste à vous jusqu'à la fin de l'année déjà payée${i.expiration ? " (" + new Date(i.expiration).toLocaleDateString("fr-FR") + ")" : ""}, mais il ne sera plus renouvelé.\n\nPour le garder ailleurs, écrivez-nous dans « Aide » : nous vous donnons le code de transfert. Si vous vous réabonnez avant cette date, il sera de nouveau renouvelé.`).catch((e) => console.error(e));
    }
  } catch (e) {
    const m = (e as Error).message; console.error("renouvellement", d.domaine, m); await maj(id, { essais: d.essais + 1, note: m });
    if (d.essais === 0) await previent(d, `${voulu ? "À RENOUVELER : le client est abonné" : "À NE PLUS RENOUVELER : l'abonnement est arrêté"}. Imagine n'a pas pu le régler chez OVH (${m}). Faites-le à la main, Imagine réessaie toutes les 6 heures.`);
  }
}

// Installe le programme qui affiche les sites chez Cloudflare
async function installer() {
  const compte = (await cf("GET", "/accounts"))[0].id, base = `/accounts/${compte}/workers`;
  const sous = (await cf("GET", base + "/subdomain").catch(() => null))?.subdomain ?? (await cf("PUT", base + "/subdomain", { subdomain: "imagine-" + compte.slice(0, 8) })).subdomain;
  const f = new FormData();
  f.append("metadata", new Blob([JSON.stringify({ main_module: "index.js", compatibility_date: "2026-10-01" })], { type: "application/json" }));
  f.append("index.js", new Blob([SCRIPT], { type: "application/javascript+module" }), "index.js");
  await cf("PUT", base + "/scripts/imagine-sites", f);
  await cf("POST", base + "/scripts/imagine-sites/subdomain", { enabled: true });
  return { adresse: `https://imagine-sites.${sous}.workers.dev/` };
}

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

// Prend une place AVANT d'agir : des demandes envoyées au même instant ne passent pas ensemble. Rien = plein.
async function place(h: string, action: string, regle: { par: string; max: number; secondes?: number }, user: string | null, projet: string | null) {
  const { data, error } = await db.rpc("place_journal", { p_ip: h, p_action: action, p_user: user, p_projet: projet, p_regles: [regle] }); if (error) throw error;
  return data as number | null;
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
    const b = await corpsDe(req);
    if (["essai", "avancer", "installer"].includes(b.action)) {
      const { data } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
      if (!data?.valeur?.jeton || data.valeur.jeton !== b.jeton) return json({ erreur: "Interdit." }, 403);
      if (b.action === "installer") return json(await installer().catch((e) => ({ erreur: e.message })));
      if (b.action === "avancer") {
        const { data: l1 } = await db.from("domaines").select("*").in("etat", ["achat_lance", "commande", "livre", "dns"]).order("maj").limit(20);
        const { data: l2 } = await db.from("domaines").select("*,projects!inner(abonnement)").eq("etat", "choisi").not("projects.abonnement", "is", null).order("maj").limit(20);
        const l = [...(l1 ?? []), ...(l2 ?? [])];
        for (const d of l) await avancer(d);
        const { data: r, error: er } = await db.rpc("renouvellements"); if (er) throw er;
        for (const x of (r ?? []) as { id: string; voulu: boolean }[]) await renouvelle(x.id, x.voulu);
        return json({ ok: true, n: l.length, renouvellements: r?.length ?? 0 });
      }
      if (!/^[a-z0-9-]+\.(fr|com)$/.test(b.domaine ?? "")) return json({ erreur: "Interdit." }, 403);
      if (b.quoi === "fiche") { const l = await ovh("GET", "/domain/contact"), n = Math.max(...l.map((x: Ligne) => x.id)); return json({ contact: n, essai: await panier(b.domaine, n).then((x) => x.ttc, (e) => e.message) }); }
      if (b.quoi === "cloudflare") return json(await essaiCloudflare());
      return json(await essai(b.domaine));
    }
    const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
    if (!u.user) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);
    if (b.action === "chercher") return json(await chercher(String(b.nom ?? "").slice(0, 100)));

    if (!/^[0-9a-f-]{36}$/i.test(b.id ?? "")) return json({ erreur: "Projet introuvable." }, 404);
    const { data: p } = await db.from("projects").select("id,suspendu").eq("id", b.id).eq("owner", u.user.id).maybeSingle();
    if (!p) return json({ erreur: "Projet introuvable." }, 404);
    const { data: d } = await db.from("domaines").select("*").eq("projet", p.id).maybeSingle();
    if (b.action === "etat") return json({ domaine: vue(d) });
    if (b.action === "retirer") { if (d && !["choisi", "erreur"].includes(d.etat)) return json({ erreur: "Ce nom est déjà acheté." }, 400); if (d) await db.from("domaines").delete().eq("id", d.id); return json({ ok: true }); }
    if (b.action === "choisir") {
      if (p.suspendu) return json({ erreur: "Ce site a été suspendu." }, 403);
      if (d && !["choisi", "erreur"].includes(d.etat)) return json({ erreur: "Ce site a déjà son nom de domaine." }, 400);
      if (b.accord !== true) return json({ erreur: "Cochez la case pour continuer." }, 400);
      const domaine = String(b.domaine ?? "").toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]\.fr$/.test(domaine)) return json({ erreur: "Ce nom n'est pas possible." }, 400);
      const t = titulaire(b.titulaire); if (t.erreur) return json({ erreur: t.erreur }, 400);
      if (!(await place("", "domaine", { par: "user", max: 8, secondes: 86400 }, u.user.id, p.id))) return json({ erreur: "Trop d'essais aujourd'hui. Réessayez demain." }, 429);
      const { data: autre } = await db.from("domaines").select("id,projet,etat,maj,projects(abonnement)").eq("domaine", domaine).neq("projet", p.id).maybeSingle();
      // deno-lint-ignore no-explicit-any
      if (autre) { if (autre.etat !== "choisi" || (autre as any).projects?.abonnement || Date.parse(autre.maj) > Date.now() - 2 * 86400000) return json({ erreur: "Ce nom vient d'être choisi par quelqu'un d'autre." }, 409); await db.from("domaines").delete().eq("id", autre.id); }
      if (await libre(domaine) !== true) return json({ erreur: "Ce nom n'est plus libre. Choisissez-en un autre." }, 409);
      let contact: number, ttc: number;
      let fiche = false;
      try { contact = (await ovh("POST", "/domain/contact", t.contact)).id; fiche = true; ttc = (await panier(domaine, contact)).ttc; }
      catch (e) { const m = (e as Error).message; console.error("choisir", fiche ? "panier" : "contact", m); return json({ erreur: m === "INDISPONIBLE" ? "Ce nom n'est pas disponible à la vente. Choisissez-en un autre." : /OVH 400/.test(m) && !fiche ? "Les informations du titulaire sont refusées. Vérifiez-les, puis réessayez." : "La réservation ne répond pas, réessayez." }, 400); }
      const { data: n, error } = await db.from("domaines").upsert({ projet: p.id, domaine, contact_ovh: contact, prix_ttc: ttc, etat: "choisi", note: null, essais: 0, maj: new Date().toISOString() }, { onConflict: "projet" }).select().single();
      if (error) throw error;
      return json({ domaine: vue(n) });
    }
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "La recherche ne répond pas, réessayez." }, 500);
  }
});
