// Ce que l'employé a posé sur le site : annonces en haut de page et produits épuisés.
// deno-lint-ignore no-explicit-any
export async function vieDe(db: any, projet: string): Promise<{ annonces: string[]; ruptures: string[] }> {
  const h = new Date().toISOString();
  const { data } = await db.from("vie").select("type,texte").eq("projet", projet).is("retire_le", null).lte("debut", h).or("fin.is.null,fin.gt." + h).order("id").limit(80);
  const l = (data ?? []) as { type: string; texte: string }[];
  return { annonces: l.filter((x) => x.type === "annonce").map((x) => x.texte), ruptures: l.filter((x) => x.type === "rupture").map((x) => x.texte) };
}
const simple = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
// Un produit épuisé est-il dans la commande ? « Tarte » ne bloque pas « Tarte aux pommes ».
export function epuise(champs: Record<string, string>, ruptures: string[]): string | null {
  const lignes = Object.values(champs).flatMap((v) => v.split(/\n|, (?=\d+ ?[x×])| · | \+ |;/)).map((l) => simple(l).replace(/^\W*\d*\s*[x×*]?\s*/, ""));
  for (const r of ruptures) { const n = simple(r).replace(/^\W*\d*\s*[x×*]?\s*/, ""); if (n && lignes.some((l) => l === n || (l.startsWith(n) && !/^\s*[a-z]/.test(l.slice(n.length).replace(/^\s+(x ?\d+|par\b|pour\b)/, "("))))) return r; }
  return null;
}
