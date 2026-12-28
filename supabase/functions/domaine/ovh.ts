// Appels signés à l'API d'OVH. Les 3 clés restent dans les secrets Supabase.
const BASE = "https://eu.api.ovh.com/1.0";
const PROTEGES = ["confia-service.fr"]; // domaines personnels du compte : Imagine n'y touche jamais
const s = (n: string) => (Deno.env.get(n) ?? "").trim();
export const clesPresentes = () => ["OVH_APP_KEY", "OVH_APP_SECRET", "OVH_CONSUMER_KEY"].filter((n) => !s(n));
// deno-lint-ignore no-explicit-any
export async function ovh(methode: string, chemin: string, corps?: unknown): Promise<any> {
  if (methode !== "GET" && PROTEGES.some((d) => decodeURIComponent(chemin).toLowerCase().includes(d) || JSON.stringify(corps ?? "").toLowerCase().includes(d))) throw new Error("Domaine protégé");
  const url = BASE + chemin, b = corps === undefined ? "" : JSON.stringify(corps), t = await (await fetch(BASE + "/auth/time", { signal: AbortSignal.timeout(8000) })).text();
  const h = await crypto.subtle.digest("SHA-1", new TextEncoder().encode([s("OVH_APP_SECRET"), s("OVH_CONSUMER_KEY"), methode, url, b, t].join("+")));
  const r = await fetch(url, { method: methode, body: b || undefined, signal: AbortSignal.timeout(20000), headers: { "Content-Type": "application/json", "X-Ovh-Application": s("OVH_APP_KEY"), "X-Ovh-Consumer": s("OVH_CONSUMER_KEY"), "X-Ovh-Timestamp": t, "X-Ovh-Signature": "$1$" + [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("") } });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`OVH ${r.status} ${d?.class ?? ""} ${d?.message ?? ""}`.slice(0, 300));
  return d;
}
