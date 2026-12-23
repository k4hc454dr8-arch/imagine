import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeHex } from "jsr:@std/encoding@1/hex";

// Carte d'une adresse en France : adresses et plan de l'IGN (service public, gratuit, sans clé), image gardée dans notre stockage.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const sha = async (t: string) => encodeHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
const simple = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
async function sousQuota(cible: string, max: number) {
  const { count } = await db.from("envois").select("id", { count: "exact", head: true }).eq("cible", cible).gte("created_at", new Date(Date.now() - 86400000).toISOString());
  return (count ?? 0) < max;
}
const L = 560, H = 350, ZOOM = 1.25; // pixels de l'image, mètres au sol par pixel (vers la latitude de la France)

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json(), adresse = String(b.adresse ?? "").replace(/\s+/g, " ").trim().slice(0, 200), cle = simple(adresse), rang = "2 " + cle;
    if (cle.length < 5) return json({ r: null });
    const { data: connue } = await db.from("cartes").select("resultat").eq("adresse", rang).maybeSingle();
    if (connue) return json({ r: connue.resultat });
    const ip = "carte:" + (await sha("imagine:" + ((req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "inconnu"))).slice(0, 32);
    if (!(await sousQuota(ip, 40)) || !(await sousQuota("cartes", 1500))) return json({ r: null });
    await db.from("envois").insert([{ ip_hash: "carte", cible: ip }, { ip_hash: "carte", cible: "cartes" }]);
    const g = await fetch("https://data.geopf.fr/geocodage/search?" + new URLSearchParams({ q: adresse, limit: "1" }), { signal: AbortSignal.timeout(8000) });
    if (!g.ok) throw new Error("adresse " + g.status);
    const f = (await g.json()).features?.[0], p = f?.properties;
    const garde = async (resultat: unknown) => { await db.from("cartes").upsert({ adresse: rang, resultat }); return json({ r: resultat }); };
    if (!p || p.score < .5) return await garde({ trouve: false });
    // Sans ville ni code postal, la même rue existe dans des dizaines de communes : on ne devine pas
    const ville = simple(p.city ?? "").replace(/ \d+e? arrondissement$/, "");
    if (!(p.postcode && cle.includes(p.postcode)) && !(ville && ` ${cle} `.includes(` ${ville} `))) return await garde({ trouve: false, ville: true });
    if (p.type === "municipality") return await garde({ trouve: false });
    const [lon, lat] = f.geometry.coordinates, R = 6378137, x = lon * Math.PI / 180 * R, y = Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * R, dx = L * ZOOM / 2, dy = H * ZOOM / 2;
    const m = await fetch("https://data.geopf.fr/wms-r/wms?" + new URLSearchParams({ SERVICE: "WMS", VERSION: "1.3.0", REQUEST: "GetMap", LAYERS: "GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", STYLES: "", CRS: "EPSG:3857", BBOX: [x - dx, y - dy, x + dx, y + dy].join(","), WIDTH: String(L), HEIGHT: String(H), FORMAT: "image/jpeg" }), { signal: AbortSignal.timeout(20000) });
    if (!m.ok || !(m.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("plan " + m.status + " " + (await m.text()).slice(0, 200));
    const chemin = `cartes/${(await sha(rang)).slice(0, 24)}.jpg`, { error } = await db.storage.from("photos").upload(chemin, await m.arrayBuffer(), { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" });
    if (error) throw error;
    return await garde({ trouve: true, image: db.storage.from("photos").getPublicUrl(chemin).data.publicUrl, adresse: p.label, lat, lon });
  } catch (e) {
    console.error((e as Error).message);
    return json({ r: null });
  }
});
