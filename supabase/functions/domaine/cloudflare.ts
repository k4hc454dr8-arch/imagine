// Cloudflare affiche les sites sous leur vrai nom. La clé reste dans les secrets Supabase.
// deno-lint-ignore no-explicit-any
export async function cf(methode: string, chemin: string, corps?: unknown): Promise<any> {
  const forme = corps instanceof FormData;
  const r = await fetch("https://api.cloudflare.com/client/v4" + chemin, { method: methode, signal: AbortSignal.timeout(25000), headers: { Authorization: "Bearer " + (Deno.env.get("CLOUDFLARE_TOKEN") ?? "").trim(), ...(forme || corps === undefined ? {} : { "Content-Type": "application/json" }) }, body: corps === undefined ? undefined : forme ? corps as FormData : JSON.stringify(corps) });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.success) throw new Error(`Cloudflare ${r.status} ${(d?.errors ?? []).map((e: { code: number; message: string }) => e.code + " " + e.message).join(" ; ")}`.slice(0, 300));
  return d.result;
}
