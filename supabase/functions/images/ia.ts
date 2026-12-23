// Appel à l'IA (Claude, Anthropic). La clé est un secret du projet Supabase, jamais dans le code.
const cle = () => Deno.env.get("ANTHROPIC_API_KEY") ?? "";
export const clePresente = () => !!cle();
export const appelClaude = (corps: unknown, signal: AbortSignal) =>
  fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal,
    headers: { "x-api-key": cle(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify(corps),
  });
