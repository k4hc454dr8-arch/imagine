// Le total d'une commande est calculé sur le téléphone du client : on le refait ici avec les prix de la fiche du site.
export type Controle = { etat: "ok" | "bas" | "haut" | "inconnu" | "absent" | "suspect"; recu: number; attendu?: number; note?: string };
const simple = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
const NOMBRE = "(\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+|\\d+)(?:[.,](\\d{1,2}))?";
const nombre = (m: RegExpMatchArray | null) => m ? Number(m[1].replace(/\D/g, "") + "." + (m[2] ?? "0")) : null;
export const montant = (t: string) => nombre(t.match(new RegExp(NOMBRE + "\\s*(?:€|eur)", "i"))) ?? nombre(t.trim().match(new RegExp("^" + NOMBRE + "$")));
const rond = (n: number) => Math.round(n * 100) / 100;

export function tarifs(html: string): { nom: string; prix: number }[] {
  const bloc = html.match(/<script[^>]*\bid=["']fiche["'][^>]*>([\s\S]*?)<\/script>/i); if (!bloc) return [];
  try {
    return (JSON.parse(bloc[1]).sections ?? []).flatMap((s: { champs?: { label?: string; type?: string; valeur?: string }[] }) => s.champs ?? [])
      // « prix de départ » n'est pas un prix ferme : on ne peut pas refaire le compte avec
      .filter((c: { label?: string; type?: string; valeur?: string }) => c.type === "prix" && c.valeur && c.label && !/d[ée]part|à partir|dès /i.test(c.label))
      .map((c: { label: string; valeur: string }) => ({ nom: simple(c.label).replace(/^(prix|tarif)\s*(:|de la |de l'|des |du |de |d')?\s*/, ""), prix: montant(c.valeur) }))
      .filter((c: { nom: string; prix: number | null }) => c.nom && c.prix !== null).sort((a: { nom: string }, b: { nom: string }) => b.nom.length - a.nom.length);
  } catch { return []; }
}

export function controle(type: string, champs: Record<string, string>, html: string): Controle | null {
  if (type !== "commande" && type !== "reservation") return null;
  const l = Object.entries(champs), sommes = (r: RegExp) => l.filter(([k]) => r.test(simple(k))).map(([, v]) => montant(v)).filter((x) => x !== null) as number[];
  let t = sommes(/^(total|montant|prix total|somme)/); if (!t.length) t = sommes(/^(prix|tarif)/);
  const liste = tarifs(html);
  if (!t.length && (type !== "commande" || !liste.length)) return null; // « à confirmer » : c'est le commerçant qui donne le prix
  const recu = t.length ? Math.min(...t) : 0;
  const lignes = l.filter(([k]) => /^(articles?|produits?|commande|panier|prestations?|services?|choix)/.test(simple(k))).flatMap(([, v]) => v.split(/\n|;|, (?=\d+ ?[x×])/)).map((x) => x.trim()).filter(Boolean);
  let somme = 0, connues = 0;
  for (const x of lignes) {
    const s = simple(x), q = s.match(/^\W*(\d+)\s*(?:[x×*]\s*|(?=[a-z]))/), nom = (q ? s.slice(q[0].length) : s).replace(/^\W+/, ""), fin = q ? null : nom.match(/[x×]\s*(\d+)\b/);
    const p = liste.find((a) => nom === a.nom || (nom.startsWith(a.nom) && !/^\s*[a-z0-9]/.test(nom.slice(a.nom.length).replace(/^\s+x\s?\d+/, "("))));
    if (p) { somme += p.prix * Number((q ?? fin)?.[1] ?? 1); connues++; }
  }
  somme = rond(somme);
  // Une commande sans total alors que le site a des prix : le commerçant est prévenu
  if (!t.length) return { etat: "absent", recu, ...(connues && connues === lignes.length ? { attendu: somme } : {}) };
  if (connues && recu < somme - 0.005) return { etat: "bas", recu, attendu: somme };
  if (!connues || connues < lignes.length) return { etat: "inconnu", recu };
  // Des articles glissés dans une autre case (« Détail : 50 × Tarte ») : le compte ne les voit pas, donc on ne le déclare pas juste
  const ailleurs = l.filter(([k]) => !/^(articles?|produits?|commande|panier|prestations?|services?|choix|total|montant|prix|tarif|somme|nom|pr[ée]nom|t[ée]l|e-?mail|date|heure|jour|moment)/.test(simple(k))).some(([, v]) => { const x = simple(v); return /\b\d+\s*[x×]\s*\p{L}/u.test(x) || liste.some((a) => a.nom.length > 3 && !/livraison|frais|retrait/.test(a.nom) && x.includes(a.nom) && !lignes.some((y) => simple(y).includes(a.nom))); });
  if (ailleurs) return { etat: "inconnu", recu, note: "Le client cite des articles en dehors de sa commande. Vérifiez avec lui." };
  return { etat: recu > somme + 0.005 ? "haut" : "ok", recu, attendu: somme };
}
const eur = (n: number) => n.toFixed(2).replace(".", ",") + " €";
export const alerte = (c: Controle | null) => c?.etat === "bas" ? `Total trop bas : le client a envoyé ${eur(c.recu)}, vos prix donnent ${eur(c.attendu!)}. Vérifiez avant de confirmer.` : c?.etat === "absent" ? `Commande reçue sans total.${c.attendu ? ` Vos prix donnent ${eur(c.attendu)}.` : ""} Vérifiez avant de confirmer.` : c?.note ?? "";
