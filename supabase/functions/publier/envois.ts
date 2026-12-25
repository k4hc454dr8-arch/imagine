// Un site ne part pas en ligne si ses commandes n'arrivent nulle part. Même règle que « envoisManquants » dans outils.js.
// Un simple formulaire de contact est transmis par Imagine tout seul ; un panier ou un créneau choisi, non : le site doit appeler Imagine.envoyer.
export function envoisManquants(html: string): string | null {
  const coord = /type=\\?["']?(?:tel|email)\b/i.test(html), joint = /Imagine\s*(?:\?\.|\.)\s*envoyer\b/.test(html);
  if (/ceci est une d[ée]monstration|paiement simul[ée]|commande simul[ée]e|aucune commande r[ée]elle/i.test(html)) return "Ce site dit à vos clients que c'est une démonstration.";
  if (joint) return null;
  if (/(?:finaliser|confirmer|valider|passer) (?:la |ma |votre )?commande/i.test(html) || coord && /panier|cr[ée]neau/i.test(html)) return "Les commandes de ce site ne vous arriveraient pas en entier.";
  return coord && !/<form\b/i.test(html) ? "Les demandes de ce site ne vous arriveraient pas." : null;
}
