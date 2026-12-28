import { createClient } from "npm:@supabase/supabase-js@2";
import { corpsDe, limite } from "./commun.ts";
import { regarder } from "./regard.ts";
import { dessiner, empreinte, installer } from "./dessin.ts";

// Banque d'images : remplace les adresses banque://mots-cles écrites par l'IA par de vraies photos Pixabay,
// copiées dans notre stockage (Pixabay interdit d'afficher ses images directement depuis son site).
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, global: { fetch: limite() } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f-]{36}$/i, DESSIN = /creation:\/\/([a-z0-9][a-z0-9_%+-]*)(?:\/(?:paysage|portrait))?/gi, DESSINS_MAX = 5, MOTIF = /banque:\/\/([a-z0-9][a-z0-9_%+-]*)(?:\/(paysage|portrait))?/gi, MAX = 16;
const VIDE = "data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 40 30%27%3E%3Crect width=%2740%27 height=%2730%27 fill=%27%23d9cfc4%27/%3E%3C/svg%3E";
// Tolère un texte copié en trop autour de la clé (« Votre clé API : … »)
const CLE = () => { const t = Deno.env.get("PIXABAY_KEY") ?? ""; return t.match(/\d+-[0-9a-f]{25}/i)?.[0] ?? t.trim(); };
type Photo = { id: number; url: string; grande: string; petite?: string };

async function chercher(q: string, sens: string, langue = "en"): Promise<Photo[]> {
  const cle = `${q}|${sens}${langue === "en" ? "" : "|" + langue}`;
  const { data } = await db.from("banque").select("resultats").eq("requete", cle).gte("created_at", new Date(Date.now() - 20 * 3600000).toISOString()).maybeSingle();
  if (data) return data.resultats;
  const p = new URLSearchParams({ key: CLE(), q: q.slice(0, 100), lang: langue, image_type: "photo", safesearch: "true", min_width: "900", per_page: "30", ...(sens ? { orientation: sens === "portrait" ? "vertical" : "horizontal" } : {}) });
  const r = await fetch("https://pixabay.com/api/?" + p, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("Pixabay " + r.status + " " + (await r.text()).slice(0, 150));
  const l: Photo[] = ((await r.json()).hits ?? []).map((h: { id: number; webformatURL: string; largeImageURL: string }) => ({ id: h.id, petite: h.webformatURL, url: h.webformatURL, grande: h.largeImageURL }));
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
  const t = await fetch(adresse, { method: "HEAD", signal: AbortSignal.timeout(8000) }); if (t.ok) return adresse;
  const r = await fetch(large ? p.grande : p.url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok || !(r.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("Image " + r.status);
  const { error } = await db.storage.from("photos").upload(chemin, await r.arrayBuffer(), { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" });
  if (error) throw error;
  return adresse;
}
const lisible = (t: string) => decodeURIComponent(t.replace(/%(?![0-9a-f]{2})/gi, "")).toLowerCase().replace(/[-_+\s]+/g, " ").trim();
// Prend une place AVANT d'agir : des demandes envoyées au même instant ne passent pas ensemble. Rien = plein.
async function place(cibles: [string, number][], de: string) {
  const { data, error } = await db.rpc("place_envois", { p_ip: de, p_cibles: cibles.map(([cible, max]) => ({ cible, max })) }); if (error) throw error;
  return data as number[] | null;
}
const rends = (ids: number[]) => db.from("envois").delete().in("id", ids).then(() => {}, () => {}); // dessin raté : il ne compte pas
// creation://mots : image créée par l'IA, gardée dans notre stockage
async function creer(html: string, projet: string) {
  const liste = [...new Map([...html.matchAll(DESSIN)].map((m) => [m[0], m[1]])).entries()];
  if (!liste.length) return { html, faits: 0 };
  const { data: r } = await db.from("reglages").select("valeur").eq("cle", "dessins").maybeSingle();
  const table = new Map<string, string>(); let faits = 0;
  await Promise.all(liste.map(async ([brut, m], i) => {
    const mots = lisible(m), chemin = `creation/${await empreinte(projet + "|" + mots)}.jpg`, adresse = db.storage.from("photos").getPublicUrl(chemin).data.publicUrl;
    if ((await fetch(adresse, { method: "HEAD", signal: AbortSignal.timeout(8000) })).ok) { table.set(brut, adresse); return; }
    const du = i < DESSINS_MAX && r ? await place([["dessin:" + projet, 15], ["dessins", 110]], "dessin") : null; if (!du) { table.set(brut, VIDE); return; }
    try {
      const im = await dessiner(r!.valeur, mots);
      const { error } = await db.storage.from("photos").upload(chemin, im, { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" }); if (error) throw error;
      await db.from("dessins").upsert({ chemin, projet: projet, mots });
      table.set(brut, adresse); faits++;
    } catch (e) { await rends(du); console.error(mots, (e as Error).message); if (/NSFW|4006|limit|neurons|flagged/i.test((e as Error).message)) table.set(brut, VIDE); }
  }));
  return { html: html.replace(DESSIN, (m) => table.get(m) ?? m), faits };
}
// Ce que la photo doit montrer d'après la page : le texte alt, sinon les mots autour de l'adresse
function autour(html: string, i: number, n: number) {
  const a = html.lastIndexOf("<img", i), fin = html.indexOf(">", i);
  if (a >= 0 && html.indexOf(">", a) >= i && fin > 0) { const m = html.slice(a, fin).match(/alt=(["'])(.*?)\1/i); if (m?.[2] && !m[2].includes("${")) return m[2].slice(0, 140); }
  return (html.slice(Math.max(0, i - 120), i) + " … " + html.slice(i + n, i + n + 120)).replace(/<[^>]*>|https?:\S+/g, " ").replace(/\s+/g, " ").trim().slice(0, 220);
}
async function remplir(html: string, projet: string | null = null) {
  const liste = [...new Map([...html.matchAll(MOTIF)].reverse().map((m) => [m[0], { brut: m[0], q: lisible(m[1]), sens: (m[2] ?? "").toLowerCase(), but: autour(html, m.index!, m[0].length) }])).values()].reverse();
  const pris = new Set<number>(), poses: { brut: string; adresse: string }[] = [];
  type Place = { x: typeof liste[0]; l: Photo[] | null; p?: Photo; defaut?: Photo; sinon?: string; essais: string[]; vues: Set<number> };
  const cherche = (x: typeof liste[0], q = x.q, sens = x.sens) => trouver(q, sens).catch((e) => { console.error(q, e.message); return null; });
  const places: Place[] = await Promise.all(liste.slice(0, MAX).map(async (x) => ({ x, l: await cherche(x), essais: [x.q], vues: new Set<number>() })));
  // L'IA regarde les premières photos trouvées et choisit la bonne ; si aucune ne va, on cherche avec d'autres mots, une seule fois
  const juge = async (ps: Place[]) => {
    const lots = ps.map((k) => { const c = (k.l ?? []).filter((h) => !pris.has(h.id) && !k.vues.has(h.id)).slice(0, 6); c.forEach((h) => k.vues.add(h.id)); return c; });
    const avis = await regarder(ps.map((k, i) => ({ cherche: k.essais.at(-1)!, but: k.x.but || k.x.q, essais: k.essais.slice(0, -1), photos: lots[i].map((h) => h.petite ?? h.url) })), async (u) => { await db.from("usage_ia").insert({ project_id: projet, ...u }); }).catch((e) => { console.error("regard", e.message); return null; });
    ps.forEach((k, i) => {
      const v = avis?.[i], bonne = v ? lots[i][v.choix - 1] : lots[i][0]; k.sinon = "";
      if (v?.defaut && !k.defaut) k.defaut = lots[i][v.defaut - 1];
      if (bonne && !pris.has(bonne.id)) { k.p = bonne; pris.add(bonne.id); }
      else if (bonne) k.sinon = k.essais.at(-1)!; // déjà prise ailleurs : on regarde les suivantes
      else if (v) k.sinon = v.sinon;
    });
  };
  const utiles = places.filter((k) => k.l?.length); let revues = 0; if (utiles.length) await juge(utiles);
  for (let tour = 0; tour < 2; tour++) {
    const encore = utiles.filter((k) => !k.p && k.sinon); if (!encore.length) break; revues += encore.length;
    await Promise.all(encore.map(async (k) => { const l = await cherche(k.x, k.sinon!, ""); k.essais.push(k.sinon!); if (l?.length) k.l = l; }));
    await juge(encore);
  }
  for (const k of utiles) if (!k.p && k.defaut && !pris.has(k.defaut.id)) { k.p = k.defaut; pris.add(k.p.id); }
  for (const k of utiles) if (!k.p) { k.p = k.l!.find((h) => !pris.has(h.id)) ?? k.l![0]; pris.add(k.p.id); }
  await Promise.all(places.map(async ({ x, l, p }) => {
    if (l === null) return; // panne passagère : on réessaiera à la prochaine ouverture
    try { poses.push({ brut: x.brut, adresse: p ? await copier(p, x.sens === "paysage") : VIDE }); } catch (e) { console.error(x.q, (e as Error).message); }
  }));
  for (const x of liste.slice(MAX)) poses.push({ brut: x.brut, adresse: VIDE });
  const table = new Map(poses.map((p) => [p.brut, p.adresse]));
  return { html: html.replace(MOTIF, (m) => table.get(m) ?? m), total: liste.length, posees: poses.filter((p) => p.adresse !== VIDE).length, revues };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await corpsDe(req);
    if (b.action === "essai") {
      const { data } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
      if (!data?.valeur?.jeton || data.valeur.jeton !== b.jeton) return json({ erreur: "Interdit." }, 403);
      if (b.quoi === "installer") { const v = await installer(); await db.from("reglages").upsert({ cle: "dessins", valeur: v }).throwOnError(); return json({ ok: true, adresse: v.adresse }); }
      if (b.quoi === "dessin") { const { data: r } = await db.from("reglages").select("valeur").eq("cle", "dessins").single(); try { const im = await dessiner(r!.valeur, String(b.mots)); return new Response(im, { headers: { ...cors, "Content-Type": "image/jpeg" } }); } catch (e) { return json({ erreur: (e as Error).message }, 502); } }
      const probleme = await chercher("flower", "").then(() => null, (e) => e.message.replaceAll(CLE() || "~", "***"));
      return json({ probleme, ...(await remplir(String(b.html ?? "").slice(0, 5000))) });
    }
    // Photos d'ambiance pour comparer les styles avant la création
    if (b.action === "vignettes") {
      const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
      if (!u.user) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);
      if (!(await place([["vign:" + u.user.id, 30]], "photos"))) return json({ photos: [] });
      const mots = (Array.isArray(b.mots) ? b.mots : []).slice(0, 3).map((m: unknown) => String(m).toLowerCase().replace(/[^a-z ]/g, " ").trim().slice(0, 60)), pris = new Set<number>(), photos: string[] = [];
      for (const m of mots) { const l = m ? await trouver(m, "").catch(() => []) : [], p = l.find((h) => !pris.has(h.id)); if (p) pris.add(p.id); photos.push(p ? p.petite ?? p.url : ""); }
      return json({ photos });
    }
    // « Changer une image » : le propriétaire choisit une autre photo ou un autre dessin, sans IA de texte
    if (["chercher", "proposer", "changer"].includes(b.action)) {
      // La clé interne sert seulement aux essais de l'administration
      const { data: j } = b.jeton ? await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle() : { data: null }, interne = !!j?.valeur?.jeton && j.valeur.jeton === b.jeton;
      const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
      if (!u.user && !interne) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);
      const { data: p } = UUID.test(b.id ?? "") ? await db.from("projects").select("id,owner,html,publie_html,suspendu,travail,updated_at").eq("id", b.id).maybeSingle() : { data: null };
      if (!p?.html || (!interne && p.owner !== u.user?.id) || p.suspendu) return json({ erreur: "Projet introuvable." }, 404);
      const RACINE = db.storage.from("photos").getPublicUrl("").data.publicUrl.replace(/\/$/, "") + "/";
      if (b.action === "chercher") {
        const q = String(b.q ?? "").toLowerCase().replace(/[^\p{L}\p{N} '-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
        if (q.length < 2) return json({ erreur: "Écrivez ce que vous cherchez." }, 400);
        if (!(await place([["photos:" + p.id, 150]], "photos"))) return json({ erreur: "Beaucoup de recherches aujourd'hui. Réessayez demain." }, 429);
        return json({ q, photos: (await chercher(q, "", "fr")).slice(0, 18).map((x) => ({ id: x.id, petite: x.petite })) });
      }
      const actuelle = String(b.adresse ?? "");
      if (!actuelle.startsWith(RACINE) || !/^(banque|creation)\/[\w-]+\.jpg$/.test(actuelle.slice(RACINE.length)) || !p.html.includes(actuelle)) return json({ erreur: "Cette image n'est plus sur le site. Rechargez la page." }, 404);
      if (b.action === "proposer") {
        const { data: d } = await db.from("dessins").select("mots").eq("chemin", actuelle.slice(RACINE.length)).eq("projet", p.id).maybeSingle(), { data: r } = await db.from("reglages").select("valeur").eq("cle", "dessins").maybeSingle();
        if (!d || !r) return json({ erreur: "Ce dessin ne peut pas être refait. Demandez-en un autre dans la discussion." }, 409);
        const du = (await Promise.all([0, 1, 2].map(() => place([["dessin:" + p.id, 15], ["dessins", 110]], "dessin")))).filter((x) => x !== null); if (!du.length) return json({ erreur: "Plus de nouveaux dessins pour aujourd'hui. Réessayez demain." }, 429);
        const l = await Promise.all(du.map(async (mien) => {
          try {
            const chemin = `creation/${(await empreinte(crypto.randomUUID()))}.jpg`, { error } = await db.storage.from("photos").upload(chemin, await dessiner(r.valeur, d.mots), { contentType: "image/jpeg", cacheControl: "31536000" });
            if (error) throw error;
            await db.from("dessins").insert({ chemin, projet: p.id, mots: d.mots }).throwOnError();
            return RACINE + chemin;
          } catch (e) { await rends(mien); console.error("proposer", (e as Error).message); return null; }
        }));
        const ok = l.filter(Boolean);
        return ok.length ? json({ dessins: ok }) : json({ erreur: "Le dessinateur ne répond pas, réessayez dans un instant." }, 502);
      }
      if (p.travail) return json({ erreur: "Un changement est en cours. Attendez qu'il soit fini." }, 409);
      let nouvelle = "";
      if (b.dessin) {
        const { data: d } = await db.from("dessins").select("chemin").eq("chemin", String(b.dessin).slice(RACINE.length)).eq("projet", p.id).maybeSingle();
        if (d) nouvelle = RACINE + d.chemin;
      } else if (b.photo) {
        const x = (await chercher(String(b.q ?? "").slice(0, 80), "", "fr")).find((h) => h.id === Number(b.photo));
        if (x) nouvelle = await copier(x, /-g\.jpg$/.test(actuelle));
      }
      if (!nouvelle) return json({ erreur: "Cette image n'est plus disponible. Choisissez-en une autre." }, 409);
      const html = p.html.replaceAll(actuelle, nouvelle), enLigne = !!p.publie_html && p.publie_html === p.html, h = new Date().toISOString();
      if (html !== p.html) {
        const { data: fait } = await db.from("projects").update({ html, updated_at: h, ...(enLigne ? { publie_html: html, publie_le: h } : {}) }).eq("id", p.id).eq("updated_at", p.updated_at).is("travail", null).select("id").maybeSingle();
        if (!fait) return json({ erreur: "Le site a changé entre-temps. Rechargez la page." }, 409);
      }
      return json({ ok: true, en_ligne: enLigne, attente: !!p.publie_html && !enLigne });
    }

    if (b.action !== "poser" || !UUID.test(b.id ?? "")) return json({ erreur: "Action inconnue." }, 400);
    const { data: p } = await db.from("projects").select("id,edit_token,owner,html,updated_at").eq("id", b.id).maybeSingle();
    let permis = !!p && p.edit_token === b.token;
    if (p?.owner && !permis) { const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")); permis = u.user?.id === p.owner; }
    if (!p || !permis) return json({ erreur: "Projet introuvable." }, 404);
    if (!p.html || !/(banque|creation):\/\//.test(p.html)) return json({ ok: true, change: false });
    // Une seule pose à la fois : si la page est rechargée pendant ce temps, on attend le résultat au lieu de tout refaire
    const verrou = "pose:" + p.id, { data: occupe } = await db.from("envois").select("id").eq("cible", verrou).gte("created_at", new Date(Date.now() - 100000).toISOString()).limit(1);
    if (occupe?.length) {
      for (const fin = Date.now() + 95000; Date.now() < fin;) {
        await new Promise((ok) => setTimeout(ok, 3000));
        const { data: x } = await db.from("projects").select("html,updated_at").eq("id", p.id).single();
        if (x?.updated_at !== p.updated_at || x?.html !== p.html) return json({ ok: true, change: true });
        const { data: v } = await db.from("envois").select("id").eq("cible", verrou).limit(1); if (!v?.length) return json({ ok: true, change: true });
      }
      return json({ ok: true, change: false });
    }
    const { data: pose } = await db.from("envois").insert({ ip_hash: "photos", cible: verrou }).select("id").single();
    const libere = () => db.from("envois").delete().eq("id", pose?.id ?? 0).then(() => {}, () => {});
    let c, r; try { c = await creer(p.html, p.id); r = await remplir(c.html, p.id); } catch (e) { await libere(); throw e; }
    if (r.html === p.html) { await libere(); return json({ ok: true, change: false }); }
    // Ne touche à rien si le site a changé entre-temps
    const { data: fait } = await db.from("projects").update({ html: r.html }).eq("id", p.id).eq("updated_at", p.updated_at).select("id").maybeSingle();
    await libere();
    return json({ ok: true, change: !!fait, total: r.total, posees: r.posees, dessins: c.faits });
  } catch (e) {
    console.error(e);
    return json({ erreur: "Les photos ne répondent pas pour le moment." }, 500);
  }
});
