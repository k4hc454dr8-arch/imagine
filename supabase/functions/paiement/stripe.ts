// Appels à Stripe. La clé est un secret du projet Supabase, jamais dans le code.
const cle = () => Deno.env.get("STRIPE_SECRET_KEY") ?? "";
export const modeCle = () => /^(sk|rk)_test_/.test(cle()) ? "test" : /^(sk|rk)_live_/.test(cle()) ? "live" : "absent";
function plat(o: unknown, prefixe = "", s = new URLSearchParams()) {
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    const n = prefixe ? `${prefixe}[${k}]` : k;
    if (v && typeof v === "object") plat(v, n, s); else if (v !== undefined && v !== null) s.append(n, String(v));
  }
  return s;
}
// deno-lint-ignore no-explicit-any
export async function stripe(chemin: string, corps?: unknown): Promise<any> {
  const r = await fetch("https://api.stripe.com/v1/" + chemin, {
    method: corps ? "POST" : "GET", signal: AbortSignal.timeout(20000),
    headers: { authorization: "Bearer " + cle(), "Stripe-Version": "2024-06-20", ...(corps ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: corps ? plat(corps) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error("stripe " + r.status + " " + (j.error?.message ?? ""));
  return j;
}
