import { createClient } from "npm:@supabase/supabase-js@2";
import { dessiner, empreinte, installer } from "./dessin.ts";

// Banque d'images : remplace les adresses banque://mots-cles écrites par l'IA par de vraies photos Pixabay,
// copiées dans notre stockage (Pixabay interdit d'afficher ses images directement depuis son site).
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f-]{36}$/i, DESSIN = /creation:\/\/([a-z0-9][a-z0-9_%+-]*)(?:\/(?:paysage|portrait))?/gi, DESSINS_MAX = 5, MOTIF = /banque:\/\/([a-z0-9][a-z0-9_%+-]*)(?:\/(paysage|portrait))?/gi, MAX = 16;
const VIDE = "data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 40 30%27%3E%3Crect width=%2740%27 height=%2730%27 fill=%27%23d9cfc4%27/%3E%3C/svg%3E";
// Tolère un texte copié en trop autour de la clé (« Votre clé API : … »)
const CLE = () => { const t = Deno.env.get("PIXABAY_KEY") ?? ""; return t.match(/\d+-[0-9a-f]{25}/i)?.[0] ?? t.trim(); };
type Photo = { id: number; url: string; grande: string };

async function chercher(q: string, sens: string): Promise<Photo[]> {
  const cle = `${q}|${sens}`;
  const { data } = await db.from("banque").select("resultats").eq("requete", cle).gte("created_at", new Date(Date.now() - 20 * 3600000).toISOString()).maybeSingle();
  if (data) return data.resultats;
  const p = new URLSearchParams({ key: CLE(), q: q.slice(0, 100), lang: "en", image_type: "photo", safesearch: "true", min_width: "900", per_page: "20", ...(sens ? { orientation: sens === "portrait" ? "vertical" : "horizontal" } : {}) });
  const r = await fetch("https://pixabay.com/api/?" + p, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("Pixabay " + r.status + " " + (await r.text()).slice(0, 150));
  const l: Photo[] = ((await r.json()).hits ?? []).map((h: { id: number; webformatURL: string; largeImageURL: string }) => ({ id: h.id, url: h.webformatURL, grande: h.largeImageURL }));
  await db.from("banque").upsert({ requete: cle, resultats: l, created_at: new Date().toISOString() });
  return l;
}
// Moins de mots si rien ne correspond
async function trouver(q: string, sens: string) {
  const mots = q.split(" ");
  for (let n = mots.length; n > 0; n = n > 2 ? 2 : n - 1) { const l = await chercher(mots.slice(0, n).join(" "), sens); if (l.length) return l; }
  return [];
}
// Grande taille (1280) pour les bandeaux en paysage, légère (640) pour le reste
async function copier(p: Photo, large: boolean) {
  const chemin = `banque/${p.id}${large ? "-g" : ""}.jpg`, adresse = db.storage.from("photos").getPublicUrl(chemin).data.publicUrl;
  const t = await fetch(adresse, { method: "HEAD" }); if (t.ok) return adresse;
  const r = await fetch(large ? p.grande : p.url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok || !(r.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("Image " + r.status);
  const { error } = await db.storage.from("photos").upload(chemin, await r.arrayBuffer(), { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" });
  if (error) throw error;
  return adresse;
}
const lisible = (t: string) => decodeURIComponent(t.replace(/%(?![0-9a-f]{2})/gi, "")).toLowerCase().replace(/[-_+\s]+/g, " ").trim();
async function permis(cible: string, max: number) {
  const { count } = await db.from("envois").select("id", { count: "exact", head: true }).eq("cible", cible).gte("created_at", new Date(Date.now() - 86400000).toISOString());
  return (count ?? 0) < max;
}
// creation://mots : image créée par l'IA, gardée dans notre stockage
async function creer(html: string, projet: string) {
  const liste = [...new Map([...html.matchAll(DESSIN)].map((m) => [m[0], m[1]])).entries()];
  if (!liste.length) return { html, faits: 0 };
  const { data: r } = await db.from("reglages").select("valeur").eq("cle", "dessins").maybeSingle();
  const table = new Map<string, string>(); let faits = 0;
  await Promise.all(liste.map(async ([brut, m], i) => {
    const mots = lisible(m), chemin = `creation/${await empreinte(projet + "|" + mots)}.jpg`, adresse = db.storage.from("photos").getPublicUrl(chemin).data.publicUrl;
    if ((await fetch(adresse, { method: "HEAD" })).ok) { table.set(brut, adresse); return; }
    if (i >= DESSINS_MAX || !r || !(await permis("dessin:" + projet, 15)) || !(await permis("dessins", 110))) { table.set(brut, VIDE); return; }
    try {
      const im = await dessiner(r.valeur, mots);
      const { error } = await db.storage.from("photos").upload(chemin, im, { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" }); if (error) throw error;
      await db.from("envois").insert([{ ip_hash: "dessin", cible: "dessin:" + projet }, { ip_hash: "dessin", cible: "dessins" }]);
      table.set(brut, adresse); faits++;
    } catch (e) { console.error(mots, (e as Error).message); if (/NSFW|4006|limit|neurons|flagged/i.test((e as Error).message)) table.set(brut, VIDE); }
  }));
  return { html: html.replace(DESSIN, (m) => table.get(m) ?? m), faits };
}
async function remplir(html: string) {
  const liste = [...new Map([...html.matchAll(MOTIF)].map((m) => [m[0], { brut: m[0], q: decodeURIComponent(m[1].replace(/%(?![0-9a-f]{2})/gi, "")).toLowerCase().replace(/[-_+\s]+/g, " ").trim(), sens: (m[2] ?? "").toLowerCase() }])).values()];
  const pris = new Set<number>(), poses: { brut: string; adresse: string }[] = [];
  const trouves = await Promise.all(liste.slice(0, MAX).map(async (x) => ({ x, l: await trouver(x.q, x.sens).catch((e) => { console.error(x.q, e.message); return null; }) })));
  const choix = trouves.map(({ x, l }) => { const p = l?.find((h) => !pris.has(h.id)) ?? l?.[0]; if (p) pris.add(p.id); return { x, l, p }; });
  await Promise.all(choix.map(async ({ x, l, p }) => {
    if (l === null) return; // panne passagère : on réessaiera à la prochaine ouverture
    try { poses.push({ brut: x.brut, adresse: p ? await copier(p, x.sens === "paysage") : VIDE }); } catch (e) { console.error(x.q, (e as Error).message); }
  }));
  for (const x of liste.slice(MAX)) poses.push({ brut: x.brut, adresse: VIDE });
  const table = new Map(poses.map((p) => [p.brut, p.adresse]));
  return { html: html.replace(MOTIF, (m) => table.get(m) ?? m), total: liste.length, posees: poses.filter((p) => p.adresse !== VIDE).length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    if (b.action === "essai") {
      const { data } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
      if (!data?.valeur?.jeton || data.valeur.jeton !== b.jeton) return json({ erreur: "Interdit." }, 403);
      if (b.quoi === "installer") { const v = await installer(); await db.from("reglages").upsert({ cle: "dessins", valeur: v }).throwOnError(); return json({ ok: true, adresse: v.adresse }); }
      if (b.quoi === "dessin") { const { data: r } = await db.from("reglages").select("valeur").eq("cle", "dessins").single(); try { const im = await dessiner(r!.valeur, String(b.mots)); return new Response(im, { headers: { ...cors, "Content-Type": "image/jpeg" } }); } catch (e) { return json({ erreur: (e as Error).message }, 502); } }
      const probleme = await chercher("flower", "").then(() => null, (e) => e.message.replaceAll(CLE() || "~", "***"));
      return json({ probleme, ...(await remplir(String(b.html ?? "").slice(0, 5000))) });
    }
    if (b.action !== "poser" || !UUID.test(b.id ?? "")) return json({ erreur: "Action inconnue." }, 400);
    const { data: p } = await db.from("projects").select("id,edit_token,owner,html,updated_at").eq("id", b.id).maybeSingle();
    let permis = !!p && p.edit_token === b.token;
    if (p?.owner && !permis) { const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")); permis = u.user?.id === p.owner; }
    if (!p || !permis) return json({ erreur: "Projet introuvable." }, 404);
    if (!p.html || !/(banque|creation):\/\//.test(p.html)) return json({ ok: true, change: false });
    const c = await creer(p.html, p.id), r = await remplir(c.html);
    if (r.html === p.html) return json({ ok: true, change: false });
    // Ne touche à rien si le site a changé entre-temps
    const { data: fait } = await db.from("projects").update({ html: r.html }).eq("id", p.id).eq("updated_at", p.updated_at).select("id").maybeSingle();
    return json({ ok: true, change: !!fait, total: r.total, posees: r.posees, dessins: c.faits });
  } catch (e) {
    console.error(e);
    return json({ erreur: "Les photos ne répondent pas pour le moment." }, 500);
  }
});
