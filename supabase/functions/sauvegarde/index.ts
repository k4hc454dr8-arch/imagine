import { createClient } from "npm:@supabase/supabase-js@2";
import { courriel } from "./courriel.ts";

// Copie de secours d'Imagine, de Mélodie et de Mini Malin, chaque nuit, dans un dossier privé. L'offre gratuite de Supabase n'en fait aucune.
// Les deux autres applis partagent la base : elles sont lues ici, et remises seulement si on le demande par leur nom. Les clés secrètes ne sont jamais copiées.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const DOSSIER = "sauvegardes", JOURS = 7;
// Dans l'ordre où il faut les remettre : un message a besoin de son projet
const TABLES: [string, string[]][] = [["clients", ["user_id"]], ["projects", ["id"]], ["versions_site", ["id"]], ["messages", ["id"]], ["echanges", ["id"]], ["creneaux", ["id"]], ["vie", ["id"]], ["employes", ["projet"]], ["photos", ["id"]], ["dessins", ["chemin"]], ["domaines", ["id"]], ["visiteurs", ["id"]], ["elements", ["id"]], ["reactions", ["element_id", "visiteur_id", "type"]], ["groupes", ["id"]], ["groupe_membres", ["jeton_hash"]], ["adresses_anciennes", ["slug"]], ["signalements", ["id"]], ["journal", ["id"]], ["usage_ia", ["id"]], ["consignes", ["cle"]]];
const VOISINES: Record<string, [string, string[]][]> = { melodie: [["melodie_comptes", ["user_id"]], ["melodie_mouvements", ["id"]], ["melodie_commandes", ["id"]], ["melodie_taches", ["id"]], ["melodie_essais", ["cle"]]], minimalin: [["minimalin.familles", ["id"]]] };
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
const liste = async () => { const { data, error } = await db.storage.from(DOSSIER).list("", { limit: 100 }); if (error) throw error; return (data ?? []).map((x) => x.name).filter((n) => /^\d{4}-\d\d-\d\d\.json\.gz$/.test(n)).sort(); };

async function copie() {
  const o: Record<string, unknown> = { le: new Date().toISOString() }, n: Record<string, number> = {};
  for (const [t, c] of TABLES) { const l = await lis(t, c); o[t] = l; n[t] = l.length; }
  // Une voisine en panne ou en travaux n'empêche pas de copier le reste, mais on prévient
  const rates: string[] = []; for (const [appli, tables] of Object.entries(VOISINES)) for (const [t, c] of tables) try { const l = await lis(t, c); o[t] = l; n[t] = l.length; } catch (e) { console.error(appli, t, e); rates.push(t); }
  const { data: r } = await db.from("reglages").select("cle,valeur").in("cle", ["limites", "tarif", "achat_domaines"]).throwOnError(); o.reglages = r;
  const nom = new Date().toISOString().slice(0, 10) + ".json.gz", corps = await presse(JSON.stringify(o)), { error } = await db.storage.from(DOSSIER).upload(nom, corps, { contentType: "application/gzip", upsert: true });
  if (error) throw error;
  // Relue tout de suite : une copie illisible ne vaut rien
  const { data: b, error: e2 } = await db.storage.from(DOSSIER).download(nom); if (e2) throw e2; const vu = await ouvre(b!);
  for (const t of Object.keys(n)) if (vu[t]?.length !== n[t]) throw new Error("copie incomplète : " + t);
  const vieux = (await liste()).slice(0, -JOURS); if (vieux.length) await db.storage.from(DOSSIER).remove(vieux);
  if (rates.length) throw new Error(`Imagine est copiée, mais il manque : ${rates.join(", ")}`);
  return { nom, octets: corps.length, lignes: n };
}
// Remet ce qui manque, pour tout ou pour un seul projet. Rien d'existant n'est changé.
async function remet(nom: string, projet?: string, appli?: string) {
  const tables = appli ? VOISINES[appli] : TABLES; if (!tables) throw new Error("appli inconnue");
  const { data: b, error } = await db.storage.from(DOSSIER).download(nom); if (error) throw error; const o = await ouvre(b!), n: Record<string, number> = {};
  // deno-lint-ignore no-explicit-any
  const m = new Set<number>(), garde = (t: string, x: any) => !projet || (t === "projects" ? x.id === projet : t === "messages" ? x.project_id === projet && !!m.add(x.id) : t === "echanges" ? m.has(x.message_id) : x.projet === projet || x.project_id === projet);
  for (const [t] of tables) {
    // deno-lint-ignore no-explicit-any
    const l = ((o[t] ?? []) as any[]).filter((x) => garde(t, x)); n[t] = 0;
    for (let i = 0; i < l.length; i += PAQUET) { const { data, error } = await db.rpc("remettre_lignes", { p_table: t, p_lignes: l.slice(i, i + PAQUET) }); if (error) throw error; n[t] += data as number; }
  }
  return { remis: n };
}

Deno.serve(async (req) => {
  try {
    const b = await req.json().catch(() => ({})), { data } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
    if (!data?.valeur?.jeton || data.valeur.jeton !== b.jeton) return json({ erreur: "Interdit." }, 403);
    if (b.action === "liste") return json({ copies: await liste() });
    if (b.action === "remettre") return json(await remet(String(b.nom), b.projet, b.appli));
    if (b.action !== "copier") return json({ erreur: "Action inconnue." }, 400);
    try { return json({ ok: true, ...(await copie()) }); }
    catch (e) {
      const { data: a } = await db.from("clients").select("user_id").eq("admin", true).order("created_at").limit(1), m = a?.[0] ? (await db.auth.admin.getUserById(a[0].user_id)).data.user?.email : null;
      if (m) await courriel(m, "Imagine : la copie de secours a échoué", `La copie de cette nuit n'est pas complète.\nRaison : ${(e as Error).message}\n\nLes copies des jours d'avant sont toujours là.`).catch(() => {});
      throw e;
    }
  } catch (e) { console.error(e); return json({ erreur: "La copie n'a pas marché." }, 500); }
});
