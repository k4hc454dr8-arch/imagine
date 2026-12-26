// Remet dans un ancien site les prix et coordonnées d'aujourd'hui (même clé = même information)
const BLOC = /(<script[^>]*\bid=["']fiche["'][^>]*>)([\s\S]*?)(<\/script>)/i;
type Champ = { cle: string; valeur: string }; type Fiche = { sections?: { champs?: Champ[] }[] };
const lis = (html: string): Fiche | null => { try { return JSON.parse(html.match(BLOC)![2]); } catch { return null; } };
const champs = (f: Fiche | null) => (f?.sections ?? []).flatMap((s) => s.champs ?? []);
export function gardeFiche(ancien: string, actuel: string): { html: string; gardes: number } {
  const f = lis(ancien), v = new Map(champs(lis(actuel)).map((c) => [c.cle, c.valeur])); let gardes = 0;
  if (!f) return { html: ancien, gardes };
  for (const c of champs(f)) if (v.has(c.cle) && v.get(c.cle) !== c.valeur) { c.valeur = v.get(c.cle)!; gardes++; }
  return { html: gardes ? ancien.replace(BLOC, (_t, a, _b, z) => a + JSON.stringify(f).replace(/</g, "\\u003c") + z) : ancien, gardes };
}
