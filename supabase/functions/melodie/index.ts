import { createClient } from "npm:@supabase/supabase-js@2";

// MelodyStudioAI : banque de photos Pixabay et images créées par l'IA (Cloudflare, gratuit).
// Réservé pour l'instant au compte administrateur d'Imagine.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const PIXA = () => { const t = Deno.env.get("PIXABAY_KEY") ?? ""; return t.match(/\d+-[0-9a-f]{25}/i)?.[0] ?? t.trim(); };
const hex = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
const pub = (chemin: string) => db.storage.from("photos").getPublicUrl(chemin).data.publicUrl;

async function permis(cible: string, max: number) {
  const { count } = await db.from("envois").select("id", { count: "exact", head: true }).eq("cible", cible).gte("created_at", new Date(Date.now() - 86400000).toISOString());
  return (count ?? 0) < max;
}

// Pixabay interdit d'afficher ses images depuis son site : on les copie dans notre stockage.
async function copier(id: number, src: string) {
  const chemin = `melodie/banque/${id}.jpg`, adresse = pub(chemin);
  if ((await fetch(adresse, { method: "HEAD" })).ok) return adresse;
  const r = await fetch(src, { signal: AbortSignal.timeout(15000) });
  if (!r.ok || !(r.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("Image " + r.status);
  const { error } = await db.storage.from("photos").upload(chemin, await r.arrayBuffer(), { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" });
  if (error) throw error;
  return adresse;
}

async function pixabay(q: string, sens: string, lang: string) {
  const p = new URLSearchParams({ key: PIXA(), q: q.slice(0, 100), lang, image_type: "photo", safesearch: "true", min_width: "900", per_page: "12", ...(sens ? { orientation: sens === "portrait" ? "vertical" : "horizontal" } : {}) });
  const r = await fetch("https://pixabay.com/api/?" + p, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("Pixabay " + r.status);
  return ((await r.json()).hits ?? []).map((h: { id: number; largeImageURL: string; webformatURL: string; user: string }) => ({ id: h.id, src: h.largeImageURL || h.webformatURL, auteur: h.user }));
}
// Cherche en français et en anglais, puis mélange (« rap » en français donne des râpes de cuisine…)
async function chercher(q: string, sens: string) {
  const cle = `melodie2|${q}|${sens}`;
  const { data } = await db.from("banque").select("resultats").eq("requete", cle).gte("created_at", new Date(Date.now() - 20 * 3600000).toISOString()).maybeSingle();
  if (data) return data.resultats as { id: number; src: string; auteur: string }[];
  const fr = q.replace(/\brap\b/gi, "rappeur").replace(/\brappeurs?\b/gi, "rappeur");
  const [a, b] = await Promise.all([pixabay(q, sens, "en").catch(() => []), pixabay(fr, sens, "fr").catch(() => [])]);
  const vus = new Set<number>(), l: { id: number; src: string; auteur: string }[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) for (const h of [a[i], b[i]]) if (h && !vus.has(h.id)) { vus.add(h.id); l.push(h); }
  await db.from("banque").upsert({ requete: cle, resultats: l, created_at: new Date().toISOString() });
  return l;
}

async function dessiner(prompt: string) {
  const { data: r } = await db.from("reglages").select("valeur").eq("cle", "dessins").maybeSingle();
  if (!r?.valeur?.adresse) throw new Error("Le dessin IA n'est pas installé.");
  const x = await fetch(r.valeur.adresse, { method: "POST", headers: { "x-cle": r.valeur.cle, "content-type": "application/json" }, body: JSON.stringify({ prompt }), signal: AbortSignal.timeout(45000) });
  if (!x.ok || !(x.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("Dessin " + x.status + " " + (await x.text()).slice(0, 200));
  return await x.arrayBuffer();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const jeton = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await db.auth.getUser(jeton);
    if (!u?.user) return json({ erreur: "Connectez-vous avec votre compte Imagine.", connexion: true }, 401);
    const { data: d } = await db.rpc("droits", { p_user: u.user.id, p_project: null });
    if (!d?.admin) return json({ erreur: "Les rendus IA sont réservés à l'administrateur pour le moment." }, 403);
    const b = await req.json();

    if (b.action === "moi") return json({ ok: true, email: u.user.email });

    if (b.action === "banque") {
      const q = String(b.q ?? "").trim().slice(0, 100), sens = b.sens === "paysage" || b.sens === "portrait" ? b.sens : "";
      if (q.length < 2) return json({ erreur: "Écrivez ce que vous cherchez (ex : ville la nuit)." }, 400);
      const l = (await chercher(q, sens)).slice(0, 9);
      const photos = (await Promise.all(l.map(async (h) => { try { return { id: h.id, url: await copier(h.id, h.src), auteur: h.auteur }; } catch (e) { console.error(e); return null; } }))).filter(Boolean);
      return json({ photos });
    }

    if (b.action === "dessin") {
      const idee = String(b.idee ?? "").trim().slice(0, 600), sens = b.sens === "paysage" ? "wide horizontal 16:9 framing" : b.sens === "carre" ? "square framing" : "tall vertical 9:16 framing, subject centered";
      if (idee.length < 3) return json({ erreur: "Décrivez l'image en quelques mots." }, 400);
      if (!(await permis("melodie:dessin", 60)) || !(await permis("dessins", 110))) return json({ erreur: "Limite d'images IA gratuites atteinte pour aujourd'hui. Réessayez demain." }, 429);
      const prompt = `Cinematic music video still: ${idee}. ${sens}, dramatic lighting, rich colors, high detail, no text, no letters, no watermark, no logo.`;
      const chemin = `melodie/creation/${await hex(prompt + "|" + (b.graine ?? ""))}.jpg`, adresse = pub(chemin);
      if (!(await fetch(adresse, { method: "HEAD" })).ok) {
        const im = await dessiner(prompt);
        const { error } = await db.storage.from("photos").upload(chemin, im, { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" });
        if (error) throw error;
        await db.from("envois").insert([{ ip_hash: "melodie", cible: "melodie:dessin" }, { ip_hash: "melodie", cible: "dessins" }]);
      }
      return json({ url: adresse });
    }

    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "Le service d'images ne répond pas, réessayez." }, 500);
  }
});
