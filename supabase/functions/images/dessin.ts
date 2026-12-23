import { encodeHex } from "jsr:@std/encoding@1/hex";
// Images créées par l'IA : un petit programme chez Cloudflare (Workers AI, part gratuite de chaque jour) que seul Imagine peut appeler.
const SCRIPT = `
export default {
  async fetch(req, env) {
    if (req.method !== "POST" || req.headers.get("x-cle") !== env.CLE) return new Response(null, { status: 404 });
    try {
      const { prompt } = await req.json();
      const r = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt: String(prompt).slice(0, 1500), steps: 6 });
      return new Response(Uint8Array.from(atob(r.image), (c) => c.charCodeAt(0)), { headers: { "content-type": "image/jpeg" } });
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
export async function installer() {
  const base = `/accounts/${(await cf("GET", "/accounts"))[0].id}/workers`, cle = crypto.randomUUID() + crypto.randomUUID(), sous = (await cf("GET", base + "/subdomain")).subdomain;
  const f = new FormData();
  f.append("metadata", new Blob([JSON.stringify({ main_module: "index.js", compatibility_date: "2026-10-01", bindings: [{ type: "ai", name: "AI" }, { type: "secret_text", name: "CLE", text: cle }] })], { type: "application/json" }));
  f.append("index.js", new Blob([SCRIPT], { type: "application/javascript+module" }), "index.js");
  await cf("PUT", base + "/scripts/imagine-dessins", f);
  await cf("POST", base + "/scripts/imagine-dessins/subdomain", { enabled: true });
  return { adresse: `https://imagine-dessins.${sous}.workers.dev/`, cle };
}
export async function dessiner(r: { adresse: string; cle: string }, mots: string) {
  const prompt = `${mots}. High quality, clean composition, centered subject, no text, no letters, no logo of a real brand, no watermark.`;
  const x = await fetch(r.adresse, { method: "POST", headers: { "x-cle": r.cle, "content-type": "application/json" }, body: JSON.stringify({ prompt }), signal: AbortSignal.timeout(40000) });
  if (!x.ok || !(x.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("Dessin " + x.status + " " + (await x.text()).slice(0, 250));
  return await x.arrayBuffer();
}
export const empreinte = async (t: string) => encodeHex(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(t))).slice(0, 24);
