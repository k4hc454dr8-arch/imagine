import { createClient } from "npm:@supabase/supabase-js@2";
import { corpsDe, limite } from "./commun.ts";
import { courriel } from "./courriel.ts";

// Copie de secours d'Imagine, de Mélodie et de Mini Malin, chaque nuit, dans un dossier privé. L'offre gratuite de Supabase n'en fait aucune.
// Un fichier par appli, remis seulement si on le demande par son nom. Les clés secrètes ne sont jamais copiées.
// Ménage selon la date du fichier, toutes les heures : 7 jours, sans exception pour les familles de Mini Malin ; pour Imagine et Mélodie, la dernière copie réussie reste toujours.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, global: { fetch: limite(100000) } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const DOSSIER = "sauvegardes", JOURS = 7;
// Dans l'ordre où il faut les remettre : un message a besoin de son projet
const COMPTES: [string, string[]][] = [["auth.users", ["id"]], ["auth.identities", ["id"]]]; // sans mot de passe ni jeton ; dans Imagine et dans Mélodie, pour que chaque fichier se suffise
const TABLES: [string, string[]][] = [...COMPTES, ["clients", ["user_id"]], ["projects", ["id"]], ["versions_site", ["id"]], ["messages", ["id"]], ["echanges", ["id"]], ["creneaux", ["id"]], ["vie", ["id"]], ["employes", ["projet"]], ["photos", ["id"]], ["dessins", ["chemin"]], ["domaines", ["id"]], ["visiteurs", ["id"]], ["elements", ["id"]], ["reactions", ["element_id", "visiteur_id", "type"]], ["groupes", ["id"]], ["groupe_membres", ["jeton_hash"]], ["adresses_anciennes", ["slug"]], ["signalements", ["id"]], ["journal", ["id"]], ["usage_ia", ["id"]], ["consignes", ["cle"]]];
const APPLIS: Record<string, [string, string[]][]> = { imagine: TABLES, melodie: [...COMPTES, ["melodie_comptes", ["user_id"]], ["melodie_mouvements", ["id"]], ["melodie_commandes", ["id"]], ["melodie_taches", ["id"]], ["melodie_essais", ["cle"]]], minimalin: [["minimalin.familles", ["id"]]] };
const PAQUET = 200;
async function lis(table: string, cles: string[]) {
  const l: unknown[] = [];
  if (table.includes(".")) for (let apres: string | null = null;;) {
    const { data } = await (table.startsWith("auth.") ? db.rpc("comptes_a_copier", { p_table: table, p_apres: apres, p_nombre: PAQUET }) : db.rpc("familles_a_copier", { p_apres: apres, p_nombre: PAQUET })).throwOnError(); l.push(...data); if (data.length < PAQUET) return l; apres = data[data.length - 1].id;
  }
  for (let de = 0;; de += PAQUET) {
    let q = db.from(table).select("*"); for (const c of cles) q = q.order(c);
    const { data } = await q.range(de, de + PAQUET - 1).throwOnError(); l.push(...(data ?? [])); if ((data?.length ?? 0) < PAQUET) return l;
  }
}
const presse = async (t: string) => new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
const ouvre = async (b: Blob) => JSON.parse(await new Response(b.stream().pipeThrough(new DecompressionStream("gzip"))).text());
// imagine-2026-12-27T02-41-00.json.gz. Un fichier « .attente » n'est pas encore vérifié : il ne compte pas comme une copie réussie.
const NOM = /^(imagine|melodie|minimalin)-(\d{4}-\d\d-\d\d)T[\d-]+\.json\.gz$/, ANCIEN = /^(\d{4}-\d\d-\d\d)\.json\.gz$/, ATTENTE = /-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)\.json\.gz\.attente$/, EFFACES = "effaces.json";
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
  const vu = await ouvre(await lire(nom + ".attente")); for (const [t] of APPLIS[appli]) if (o[t] !== undefined && vu[t]?.length !== (o[t] as unknown[]).length) throw new Error("copie incomplète : " + t);
  if ((await tous()).includes(nom)) await retire([nom]); // séparation reprise après une coupure
  const mv = await seau().move(nom + ".attente", nom); if (mv.error) throw mv.error; return { nom, octets: corps.length };
}
// Les copies d'avant mélangeaient les trois applis : on les sépare, pour que les familles partent à leur date
async function separe(noms: string[]) {
  for (const n of noms) {
    const o = await ouvre(await lire(n)); for (const [appli, tables] of Object.entries(APPLIS)) if (tables.every(([t]) => Array.isArray(o[t]) || t.startsWith("auth."))) await range(appli, n.slice(0, 10) + "T00:00:00", { le: o.le, ...Object.fromEntries(tables.map(([t]) => [t, o[t]])), ...(appli === "imagine" ? { reglages: o.reglages } : {}) });
    await retire([n]);
  }
}
// La liste de ce qui a été effacé suit aussi les copies, en dehors de la base
async function effaces() {
  let connues: unknown = []; if ((await tous()).includes(EFFACES)) connues = JSON.parse(await (await lire(EFFACES)).text());
  const { data } = await db.rpc("effaces_connus", { p_connus: connues }).throwOnError();
  if (JSON.stringify(data) !== JSON.stringify(connues)) { const { error } = await seau().upload(EFFACES, new TextEncoder().encode(JSON.stringify(data)), { contentType: "application/json", upsert: true }); if (error) throw error; }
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
  await essaie("effacer les familles", () => retire(mm)); await essaie("effacer les vieilles copies", () => retire(partis.filter((n) => !mm.includes(n)))); await essaie("liste des effacés", effaces);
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
// Remet ce qui n'est plus là, pour tout ou pour un seul projet. Rien d'existant n'est changé, rien d'effacé exprès ne revient, et tout ce qui manque encore est dit.
const ENFANTS: Record<string, [string, string]> = { echanges: ["message_id", "messages"], reactions: ["element_id", "elements"], groupe_membres: ["groupe_id", "groupes"] };
// deno-lint-ignore no-explicit-any
type Ligne = any;
async function remet(nom: string, projet?: string, accident = false) {
  const appli = nom.match(NOM)?.[1]; if (!appli) throw new Error("nom de copie inconnu"); await effaces();
  const o = await ouvre(await lire(nom)), le = o.le ?? nom.match(NOM)![2] + "T00:00:00Z", remis: Record<string, number> = {}, deja: Record<string, number> = {}, effacesExpres: Record<string, number> = {}, manque: { table: string; raison: string; combien: number; exemples: string[] }[] = [], partis: Record<string, Set<string>> = {};
  const note = (table: string, raison: string, id?: string) => { let m = manque.find((x) => x.table === table && x.raison === raison); if (!m) manque.push(m = { table, raison, combien: 0, exemples: [] }); m.combien++; if (id && m.exemples.length < 5) m.exemples.push(id); };
  const proprio = projet ? o.projects?.find((x: Ligne) => x.id === projet)?.owner : null; if (projet && !o.projects?.some((x: Ligne) => x.id === projet)) note("projects", "ce projet n'est pas dans cette copie", projet);
  const m = new Set<number>(), garde = (t: string, x: Ligne) => !projet || (t === "projects" ? x.id === projet : t === "auth.users" ? x.id === proprio : t === "auth.identities" || t === "clients" ? x.user_id === proprio : t === "messages" ? x.project_id === projet && !!m.add(x.id) : t === "echanges" ? m.has(x.message_id) : x.projet === projet || x.project_id === projet);
  for (const [t] of APPLIS[appli]) {
    remis[t] = 0; deja[t] = 0; partis[t] = new Set(); if (!Array.isArray(o[t])) { note(t, "pas dans cette copie, faite avant qu'on la garde"); continue; }
    const [col, parent] = ENFANTS[t] ?? [], tout = (o[t] as Ligne[]).filter((x) => garde(t, x)), l = tout.filter((x) => !(col && partis[parent].has(String(x[col])))); if (tout.length > l.length) effacesExpres[t] = tout.length - l.length;
    for (let i = 0; i < l.length; i += PAQUET) {
      const { data: r, error } = await db.rpc("remettre_lignes", { p_table: t, p_lignes: l.slice(i, i + PAQUET), p_le: le, p_accident: accident }); if (error) { for (const _ of l.slice(i, i + PAQUET)) note(t, "erreur : " + error.message); continue; }
      remis[t] += r.remis; deja[t] += r.deja; for (const id of r.partis) partis[t].add(id); if (r.partis.length) effacesExpres[t] = (effacesExpres[t] ?? 0) + r.partis.length; for (const x of r.manque) note(t, x.raison, x.id);
    }
  }
  // Les copies de nuit gardent les lignes, pas les images : on vérifie que les fichiers sont encore là
  if (appli === "imagine") {
    const f = [...(o.photos ?? []).filter((x: Ligne) => garde("photos", x) && !partis.photos.has(String(x.id))), ...(o.dessins ?? []).filter((x: Ligne) => garde("dessins", x) && !partis.dessins.has(x.chemin))].map((x: Ligne) => x.chemin), p = (o.clients ?? []).filter((x: Ligne) => garde("clients", x) && !partis.clients.has(x.user_id)).map((x: Ligne) => String(x.photo ?? "").split("/public/photos/")[1]?.split("?")[0]).filter(Boolean);
    const { data } = await db.rpc("fichiers_absents", { p_chemins: [...f, ...p] }).throwOnError(); for (const c of data) note("images", "le fichier n'existe plus", c);
  }
  const n = manque.reduce((s, x) => s + x.combien, 0), nb = (r: Record<string, number>) => Object.values(r).reduce((s, x) => s + x, 0);
  return { complet: !n, message: `${nb(remis)} ligne(s) remise(s), ${nb(deja)} déjà là, ${nb(effacesExpres)} effacée(s) exprès et laissée(s) de côté. ` + (n ? `REMISE INCOMPLÈTE, il manque ${n} élément(s) : ${manque.map((x) => `${x.combien} dans ${x.table} (${x.raison})`).join(" ; ")}.` : "Rien ne manque."), remis, deja, effaces_expres: effacesExpres, manque };
}

Deno.serve(async (req) => {
  try {
    const b = await corpsDe(req), { data } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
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
