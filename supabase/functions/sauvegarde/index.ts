import { createClient } from "npm:@supabase/supabase-js@2";
import { courriel } from "./courriel.ts";

// Copie de secours d'Imagine, de Mélodie et de Mini Malin, chaque nuit, dans un dossier privé. L'offre gratuite de Supabase n'en fait aucune.
// Un fichier par appli, remis seulement si on le demande par son nom. Les clés secrètes ne sont jamais copiées.
// Ménage selon la date du fichier, toutes les heures : 7 jours, sans exception pour les familles de Mini Malin ; pour Imagine et Mélodie, la dernière copie réussie reste toujours.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const DOSSIER = "sauvegardes", JOURS = 7;
// Dans l'ordre où il faut les remettre : un message a besoin de son projet
const TABLES: [string, string[]][] = [["clients", ["user_id"]], ["projects", ["id"]], ["versions_site", ["id"]], ["messages", ["id"]], ["echanges", ["id"]], ["creneaux", ["id"]], ["vie", ["id"]], ["employes", ["projet"]], ["photos", ["id"]], ["dessins", ["chemin"]], ["domaines", ["id"]], ["visiteurs", ["id"]], ["elements", ["id"]], ["reactions", ["element_id", "visiteur_id", "type"]], ["groupes", ["id"]], ["groupe_membres", ["jeton_hash"]], ["adresses_anciennes", ["slug"]], ["signalements", ["id"]], ["journal", ["id"]], ["usage_ia", ["id"]], ["consignes", ["cle"]]];
const APPLIS: Record<string, [string, string[]][]> = { imagine: TABLES, melodie: [["melodie_comptes", ["user_id"]], ["melodie_mouvements", ["id"]], ["melodie_commandes", ["id"]], ["melodie_taches", ["id"]], ["melodie_essais", ["cle"]]], minimalin: [["minimalin.familles", ["id"]]] };
const PAQUET = 200;
async function lis(table: string, cles: string[]) {
  const l: unknown[] = [];
  if (table === "minimalin.familles") for (let apres: string | null = null;;) {
    const { data } = await db.rpc("familles_a_copier", { p_apres: apres, p_nombre: PAQUET }).throwOnError(); l.push(...data); if (data.length < PAQUET) return l; apres = data[data.length - 1].id;
  }
  for (let de = 0;; de += PAQUET) {
    let q = db.from(table).select("*"); for (const c of cles) q = q.order(c);
    const { data } = await q.range(de, de + PAQUET - 1).throwOnError(); l.push(...(data ?? [])); if ((data?.length ?? 0) < PAQUET) return l;
  }
}
const presse = async (t: string) => new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
const ouvre = async (b: Blob) => JSON.parse(await new Response(b.stream().pipeThrough(new DecompressionStream("gzip"))).text());
// imagine-2026-12-27T02-41-00.json.gz. Un fichier « .attente » n'est pas encore vérifié : il ne compte pas comme une copie réussie.
const NOM = /^(imagine|melodie|minimalin)-(\d{4}-\d\d-\d\d)T[\d-]+\.json\.gz$/, ANCIEN = /^(\d{4}-\d\d-\d\d)\.json\.gz$/, ATTENTE = /-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)\.json\.gz\.attente$/, EFFACEES = "familles-effacees.json";
const seau = () => db.storage.from(DOSSIER);
const tous = async () => { const { data, error } = await seau().list("", { limit: 1000, sortBy: { column: "name", order: "asc" } }); if (error) throw error; return (data ?? []).map((x) => x.name).sort(); };
const lire = async (nom: string) => { const { data, error } = await seau().download(nom); if (error) throw error; return data!; };
async function retire(noms: string[]) {
  if (!noms.length) return; const { error } = await seau().remove(noms); if (error) throw error;
  const reste = (await tous()).filter((n) => noms.includes(n)); if (reste.length) throw new Error("fichiers pas effacés : " + reste.join(", "));
}
// Écrit à part, relu, puis nommé : une copie coupée en route ne remplace jamais une bonne
async function range(appli: string, quand: string, o: Record<string, unknown>) {
  const nom = `${appli}-${quand.slice(0, 19).replace(/:/g, "-")}.json.gz`, corps = await presse(JSON.stringify(o)), up = await seau().upload(nom + ".attente", corps, { contentType: "application/gzip", upsert: true }); if (up.error) throw up.error;
  const vu = await ouvre(await lire(nom + ".attente")); for (const [t] of APPLIS[appli]) if (vu[t]?.length !== (o[t] as unknown[]).length) throw new Error("copie incomplète : " + t);
  if ((await tous()).includes(nom)) await retire([nom]); // séparation reprise après une coupure
  const mv = await seau().move(nom + ".attente", nom); if (mv.error) throw mv.error; return { nom, octets: corps.length };
}
// Les copies d'avant mélangeaient les trois applis : on les sépare, pour que les familles partent à leur date
async function separe(noms: string[]) {
  for (const n of noms) {
    const o = await ouvre(await lire(n)); for (const [appli, tables] of Object.entries(APPLIS)) if (tables.every(([t]) => Array.isArray(o[t]))) await range(appli, n.slice(0, 10) + "T00:00:00", { le: o.le, ...Object.fromEntries(tables.map(([t]) => [t, o[t]])), ...(appli === "imagine" ? { reglages: o.reglages } : {}) });
    await retire([n]);
  }
}
// La liste des familles effacées suit aussi les copies, en dehors de la base
async function effacees() {
  let connues: unknown = []; if ((await tous()).includes(EFFACEES)) connues = JSON.parse(await (await lire(EFFACEES)).text());
  const { data } = await db.rpc("familles_effacees", { p_connues: connues }).throwOnError();
  if (JSON.stringify(data) !== JSON.stringify(connues)) { const { error } = await seau().upload(EFFACEES, new TextEncoder().encode(JSON.stringify(data)), { contentType: "application/json", upsert: true }); if (error) throw error; }
}
const jour = (il_y_a: number) => new Date(Date.now() - il_y_a * 86400000).toISOString().slice(0, 10);
function aEffacer(noms: string[], limite: string, maintenant = Date.now()) {
  const dernier: Record<string, string> = {}; for (const n of noms) { const m = n.match(NOM); if (m) dernier[m[1]] = n; } // noms triés : le dernier lu est le plus récent
  return noms.filter((n) => {
    const m = n.match(NOM), a = n.match(ATTENTE); if (a) return maintenant - Date.parse(`${a[1]}T${a[2]}:${a[3]}:${a[4]}Z`) > 3600000;
    return !!m && m[2] <= limite && (m[1] === "minimalin" || n !== dernier[m[1]]);
  });
}
// Chaque morceau est essayé même si un autre rate. Les familles d'abord : c'est une promesse faite aux parents.
async function menage() {
  const rates: string[] = [], essaie = async (quoi: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { console.error(quoi, e); rates.push(`${quoi} (${(e as Error).message})`); } };
  await essaie("anciennes copies", async () => separe((await tous()).filter((n) => ANCIEN.test(n))));
  const partis = aEffacer(await tous(), jour(JOURS)), mm = partis.filter((n) => n.startsWith("minimalin-"));
  await essaie("effacer les familles", () => retire(mm)); await essaie("effacer les vieilles copies", () => retire(partis.filter((n) => !mm.includes(n)))); await essaie("liste des effacées", effacees);
  return { partis, rates };
}
async function copie() {
  const quand = new Date().toISOString(), rates: string[] = [], faites: Record<string, unknown> = {}; rates.push(...(await menage()).rates);
  for (const [appli, tables] of Object.entries(APPLIS)) try {
    const o: Record<string, unknown> = { le: quand }, lignes: Record<string, number> = {}; for (const [t, c] of tables) { const l = await lis(t, c); o[t] = l; lignes[t] = l.length; }
    if (appli === "imagine") o.reglages = (await db.from("reglages").select("cle,valeur").in("cle", ["limites", "tarif", "achat_domaines"]).throwOnError()).data;
    faites[appli] = { ...(await range(appli, quand, o)), lignes };
  } catch (e) { console.error(appli, e); rates.push(`copie de ${appli} (${(e as Error).message})`); }
  if (rates.length) throw new Error(rates.join(" ; ") + ". Copies réussies : " + (Object.keys(faites).join(", ") || "aucune"));
  return { faites };
}
// Remet ce qui manque, pour tout ou pour un seul projet. Rien d'existant n'est changé, et une famille effacée ne revient pas.
async function remet(nom: string, projet?: string, accident = false) {
  const appli = nom.match(NOM)?.[1]; if (!appli) throw new Error("nom de copie inconnu"); if (appli === "minimalin") await effacees();
  const o = await ouvre(await lire(nom)), n: Record<string, number> = {};
  // deno-lint-ignore no-explicit-any
  const m = new Set<number>(), garde = (t: string, x: any) => !projet || (t === "projects" ? x.id === projet : t === "messages" ? x.project_id === projet && !!m.add(x.id) : t === "echanges" ? m.has(x.message_id) : x.projet === projet || x.project_id === projet);
  for (const [t] of APPLIS[appli]) {
    // deno-lint-ignore no-explicit-any
    const l = ((o[t] ?? []) as any[]).filter((x) => garde(t, x)); n[t] = 0;
    for (let i = 0; i < l.length; i += PAQUET) { const { data, error } = await db.rpc("remettre_lignes", { p_table: t, p_lignes: l.slice(i, i + PAQUET), p_accident: accident }); if (error) throw error; n[t] += data as number; }
  }
  return { remis: n };
}

Deno.serve(async (req) => {
  try {
    const b = await req.json().catch(() => ({})), { data } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
    if (!data?.valeur?.jeton || data.valeur.jeton !== b.jeton) return json({ erreur: "Interdit." }, 403);
    if (b.action === "liste") return json({ copies: (await tous()).filter((n) => NOM.test(n) || ANCIEN.test(n)) });
    if (b.action === "menage") { const r = await menage(); return json({ ok: !r.rates.length, ...r }, r.rates.length ? 500 : 200); }
    if (b.action === "remettre") return json(await remet(String(b.nom), b.projet, b.accident === true));
    if (b.action !== "copier") return json({ erreur: "Action inconnue." }, 400);
    try { return json({ ok: true, ...(await copie()) }); }
    catch (e) {
      const { data: a } = await db.from("clients").select("user_id").eq("admin", true).order("created_at").limit(1), m = a?.[0] ? (await db.auth.admin.getUserById(a[0].user_id)).data.user?.email : null;
      if (m) await courriel(m, "Imagine : la copie de secours a échoué", `La copie de cette nuit n'est pas complète.\nRaison : ${(e as Error).message}\n\nLa dernière copie réussie d'Imagine et de Mélodie est toujours gardée.`).catch(() => {});
      throw e;
    }
  } catch (e) { console.error(e); return json({ erreur: "La copie n'a pas marché." }, 500); }
});
