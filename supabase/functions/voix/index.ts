import { createClient } from "npm:@supabase/supabase-js@2";
import { connexionDe, corpsDe, limite } from "./commun.ts";

// Dictée : le téléphone enregistre, un petit programme chez Cloudflare (Workers AI) écrit ce qui est dit. Le son n'est gardé nulle part.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, global: { fetch: limite() } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const SCRIPT = `
export default {
  async fetch(req, env) {
    if (req.method !== "POST" || req.headers.get("x-cle") !== env.CLE) return new Response(null, { status: 404 });
    try {
      const { son, langue } = await req.json();
      const r = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: son, vad_filter: true, ...(langue ? { language: langue } : {}) });
      return Response.json({ texte: r.text || "" });
    } catch (e) { return Response.json({ erreur: String(e && e.message || e).slice(0, 300) }, { status: 502 }); }
  },
};
`;
// deno-lint-ignore no-explicit-any
async function cf(methode: string, chemin: string, corps?: any): Promise<any> {
  const forme = corps instanceof FormData;
  const r = await fetch("https://api.cloudflare.com/client/v4" + chemin, { method: methode, signal: AbortSignal.timeout(25000), headers: { Authorization: "Bearer " + (Deno.env.get("CLOUDFLARE_TOKEN") ?? "").trim(), ...(forme || !corps ? {} : { "Content-Type": "application/json" }) }, body: !corps ? undefined : forme ? corps : JSON.stringify(corps) });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.success) throw new Error(`Cloudflare ${r.status} ${(d?.errors ?? []).map((e: { code: number; message: string }) => e.code + " " + e.message).join(" ; ")}`.slice(0, 300));
  return d.result;
}
async function installer() {
  const base = `/accounts/${(await cf("GET", "/accounts"))[0].id}/workers`, cle = crypto.randomUUID() + crypto.randomUUID(), sous = (await cf("GET", base + "/subdomain")).subdomain;
  const f = new FormData();
  f.append("metadata", new Blob([JSON.stringify({ main_module: "index.js", compatibility_date: "2026-10-01", bindings: [{ type: "ai", name: "AI" }, { type: "secret_text", name: "CLE", text: cle }] })], { type: "application/json" }));
  f.append("index.js", new Blob([SCRIPT], { type: "application/javascript+module" }), "index.js");
  await cf("PUT", base + "/scripts/imagine-voix", f);
  await cf("POST", base + "/scripts/imagine-voix/subdomain", { enabled: true });
  await db.from("reglages").upsert({ cle: "voix", valeur: { adresse: `https://imagine-voix.${sous}.workers.dev/`, cle } }, { onConflict: "cle" }).throwOnError();
}
// Prend une place AVANT d'agir : des demandes envoyées au même instant ne passent pas ensemble. Rien = plein.
async function place(h: string, action: string, regle: { par: string; max: number; secondes?: number }, user: string | null, projet: string | null) {
  const { data, error } = await db.rpc("place_journal", { p_ip: h, p_action: action, p_user: user, p_projet: projet, p_regles: [regle] }); if (error) throw error;
  return data as number | null;
}
async function ecrire(son: string, langue: string) {
  const { data } = await db.from("reglages").select("valeur").eq("cle", "voix").single();
  const r = await fetch(data!.valeur.adresse, { method: "POST", headers: { "x-cle": data!.valeur.cle, "content-type": "application/json" }, body: JSON.stringify({ son, langue }), signal: AbortSignal.timeout(40000) });
  const j = await r.json().catch(() => ({ erreur: "réponse " + r.status }));
  if (!r.ok || j.erreur) throw new Error("voix " + r.status + " " + j.erreur);
  const t = String(j.texte).replace(/\s+/g, " ").trim().slice(0, 4000);
  // Phrases que ce moteur invente quand il n'entend rien
  return /^(sous-titr\w*|merci d'avoir regardé|thanks for watching|abonnez-vous)/i.test(t) || /amara\.org/i.test(t) ? "" : t;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await corpsDe(req), langue = b.langue === "fr" ? "fr" : "" /* vide : la langue parlée est reconnue, jamais traduite */, son = String(b.son ?? "");
    if (b.jeton) {
      const { data } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
      if (!data?.valeur?.jeton || data.valeur.jeton !== b.jeton) return json({ erreur: "Interdit." }, 403);
      if (b.action === "installer") { await installer(); return json({ ok: true }); }
    }
    if (son.length < 2000 || son.length > 5_500_000 || !/^[A-Za-z0-9+/=]+$/.test(son.slice(0, 400) + son.slice(-400))) return json({ erreur: "Je n'ai pas reçu le son. Réessayez." }, 400);
    const { data: u } = await db.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") || "x");
    const h = await connexionDe(req);
    if (!(await place(h, "voix", u?.user ? { par: "user", max: 200, secondes: 86400 } : { par: "ip_seule", max: 20, secondes: 86400 }, u?.user?.id ?? null, null))) return json({ erreur: "Vous avez beaucoup dicté aujourd'hui. Écrivez votre message, ou réessayez demain." }, 429);
    return json({ texte: await ecrire(son, langue) });
  } catch (e) {
    console.error(e);
    return json({ erreur: "La dictée n'a pas marché. Réessayez." }, 500);
  }
});
