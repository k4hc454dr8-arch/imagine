// Vérifie auprès des registres officiels (.fr : Afnic, .com : Verisign) si un nom de domaine est libre.
const REGISTRES: Record<string, string> = { fr: "https://rdap.nic.fr/domain/", com: "https://rdap.verisign.com/com/v1/domain/" };
export const nettoie = (t: string) => t.toLowerCase().trim().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\.(fr|com)$/, "").replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").slice(0, 50).replace(/^-+|-+$/g, "");
// true = libre, false = pris, null = le registre n'a pas répondu (ne jamais dire « libre » dans ce cas)
export async function libre(domaine: string): Promise<boolean | null> {
  const base = REGISTRES[domaine.split(".").pop() ?? ""];
  if (!base) return null;
  try {
    const r = await fetch(base + domaine, { headers: { accept: "application/rdap+json" }, signal: AbortSignal.timeout(6000) });
    await r.body?.cancel();
    return r.status === 404 ? true : r.status === 200 ? false : null;
  } catch { return null; }
}
export async function chercher(texte: string) {
  const nom = nettoie(texte);
  if (nom.length < 3) return { erreur: "Écrivez un nom d'au moins 3 lettres." };
  const essai = async (d: string) => ({ domaine: d, libre: await libre(d) });
  const premiers = await Promise.all([essai(nom + ".fr"), essai(nom + ".com")]);
  if (premiers[0].libre !== false) return { nom, resultats: premiers, idees: [] };
  const idees = await Promise.all([nom.replace(/-/g, ""), "mon-" + nom, nom + "-officiel", "chez-" + nom].filter((x, i, l) => x !== nom && l.indexOf(x) === i).map((x) => essai(x + ".fr")));
  return { nom, resultats: premiers, idees: idees.filter((x) => x.libre) };
}
