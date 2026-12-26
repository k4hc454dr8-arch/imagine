// Une seule règle pour mettre un site en ligne, au bouton comme au paiement. Fichier identique dans « publier » et « paiement », et même règle que « envoisManquants » dans outils.js (un test le vérifie).
// Rien n'est transmis au propriétaire sans Imagine.formulaire ou Imagine.envoyer.
export function envoisManquants(html: string): string | null {
  const code = html.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, " "), bouton = (mots: string) => new RegExp("<button\\b[^>]*>(?:<(?!/button)[^>]*>|[^<]){0,80}?(?:" + mots + ")", "i").test(code);
  if (/ceci est une d[ée]monstration|paiement simul[ée]|commande simul[ée]e|aucune commande r[ée]elle/i.test(code)) return "Ce site dit à vos clients que c'est une démonstration.";
  if (/Imagine\s*(?:\?\.|\.)\s*(?:envoyer|formulaire)\b/.test(code)) return null;
  if (bouton("(?:finaliser|confirmer|valider|passer) (?:la |ma |votre )?commande|commander|panier")) return "Les commandes de ce site ne vous arriveraient pas.";
  return /type=\\?["']?(?:tel|email)\b/i.test(code) && bouton("envoyer|r[ée]server|contacter|demander|devis|inscri|[ée]crire") ? "Les demandes de ce site ne vous arriveraient pas." : null;
}
// Le propriétaire a dit « mon site n'en a pas besoin » : ça vaut pour ce motif-là. Si le site devient une boutique, on repose la question.
export const refus = (p: { html: string; sans_envoi?: boolean; sans_envoi_motif?: string | null }) => { const m = envoisManquants(p.html); return m && !(p.sans_envoi && (p.sans_envoi_motif ?? m) === m) ? m : null; };
// Un prix rempli ou une photo posée après la vérification ne change rien à l'arrivée des commandes : on ne les compte pas
const utile = (h: string) => h.replace(/<script[^>]*\bid=["']fiche["'][\s\S]*?<\/script>/i, "").replace(/(?:banque|creation|photo):\/\/[\w%+.\/-]+|https:\/\/[a-z0-9]+\.supabase\.co\/storage\/[\w%.\/-]+|data:image\/svg\+xml,[^"'\s)]*/gi, "IMG");
export const empreinte = async (html: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(utile(html))))].map((x) => x.toString(16).padStart(2, "0")).join("");
