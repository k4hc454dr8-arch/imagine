// Outils communs à tous les programmes. Le même fichier est copié dans chaque dossier (un essai vérifie que les copies sont identiques).
// Aucun appel ne peut attendre sans fin : au bout de ce délai, on abandonne et on répond.
export const limite = (ms = 30000) => (u: string | URL | Request, o?: RequestInit) => fetch(u, { ...o, signal: o?.signal ?? AbortSignal.timeout(ms) });

// Lit la demande sans jamais tomber : un caractère nul (copié-collé abîmé) ou une moitié d'émoji ferait échouer l'enregistrement.
const propre = (x: string) => (x.includes("\0") ? x.replaceAll("\0", "") : x).toWellFormed();
// deno-lint-ignore no-explicit-any
function nettoie(x: any): any {
  if (typeof x === "string") return propre(x);
  if (Array.isArray(x)) return x.map(nettoie);
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [propre(k), nettoie(v)]));
  return x;
}
// deno-lint-ignore no-explicit-any
export async function corpsDe(req: Request): Promise<any> {
  try { const x = nettoie(JSON.parse(await req.text())); return x && typeof x === "object" && !Array.isArray(x) ? x : {}; } catch { return {}; }
}

// Une box en IPv6 a des milliards d'adresses : on garde le début, commun à toute la box (/56).
export function box(ip: string) {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); if (v4) return v4[1];
  if (!ip.includes(":")) return ip;
  const [a, b] = ip.toLowerCase().split("%")[0].split("::"), x = a ? a.split(":") : [], y = b ? b.split(":") : [];
  const g = (b === undefined ? x : [...x, ...Array(Math.max(0, 8 - x.length - y.length)).fill("0"), ...y]).slice(0, 4).map((n) => n.padStart(4, "0"));
  return g.join(":").slice(0, 17) + "::/56";
}
// Empreinte de la connexion : l'adresse elle-même n'est jamais gardée. Cloudflare donne la vraie ; l'autre en-tête peut être écrit par le visiteur.
export async function connexionDe(req: Request) {
  const ip = req.headers.get("cf-connecting-ip")?.trim() || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "inconnu";
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("imagine:" + box(ip))))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
