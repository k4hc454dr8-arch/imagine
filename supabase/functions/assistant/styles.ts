// Trois styles proposés avant la création : l'IA donne des choix, on vérifie ici qu'ils sont lisibles et affichables.
export const POLICES = ["Inter", "Manrope", "Outfit", "Sora", "Plus Jakarta Sans", "DM Sans", "Work Sans", "Nunito", "Karla", "Figtree", "Space Grotesk", "Syne", "Archivo", "Archivo Black", "Anton", "Bebas Neue", "Oswald", "Barlow Condensed", "Unbounded", "Bricolage Grotesque", "Fraunces", "Playfair Display", "Cormorant Garamond", "Lora", "Libre Baskerville", "Instrument Serif", "DM Serif Display", "Young Serif", "Bitter", "Zilla Slab", "Abril Fatface", "Baloo 2", "Fredoka", "Quicksand", "Chewy", "Caveat", "Pacifico", "Righteous", "Space Mono", "JetBrains Mono"];
const SITE = ["plein", "arche", "magazine", "cartes", "epure", "affiche"], APPLI = ["liste", "tuiles", "epure_appli", "carnet"];
const hexa = (c: unknown, d: string) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? String(c).toLowerCase() : d);
const lum = (c: string) => { const [r, v, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)); return .2126 * r + .7152 * v + .0722 * b; };
export const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
const melange = (a: string, b: string, k: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");
const lisible = (fond: string) => (contraste("#ffffff", fond) >= contraste("#141414", fond) ? "#ffffff" : "#141414");
// Rapproche une couleur du noir ou du blanc jusqu'à ce qu'elle se lise bien
function corrige(c: string, fonds: string[], min: number) {
  const but = lisible(fonds[0]);
  for (let k = 0; k <= 1; k += .1) { const x = melange(c, but, k); if (fonds.every((f) => contraste(x, f) >= min)) return x; }
  return but;
}
const court = (t: unknown, n: number) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, n);
// deno-lint-ignore no-explicit-any
export function verifie(l: any, appli: boolean) {
  const choix = appli ? APPLI : SITE, pris = new Set<string>();
  // deno-lint-ignore no-explicit-any
  return (Array.isArray(l) ? l : []).slice(0, 3).map((s: any, i: number) => {
    let disposition = choix.includes(s?.disposition) ? s.disposition : choix[i];
    if (pris.has(disposition)) disposition = choix.find((x) => !pris.has(x))!;
    pris.add(disposition);
    const fond = hexa(s?.fond, "#ffffff"), surface = hexa(s?.surface, "#f4f4f4"), principal = hexa(s?.principal, "#222222");
    const police = (p: unknown, d: string) => POLICES.find((x) => x.toLowerCase() === String(p ?? "").toLowerCase()) ?? d;
    return {
      nom: court(s?.nom, 40) || "Style " + (i + 1), phrase: court(s?.phrase, 140), disposition, fond, surface, principal,
      texte: corrige(hexa(s?.texte, "#1a1a1a"), [fond, surface], 7), doux: corrige(hexa(s?.doux, "#666666"), [fond, surface], 4.5),
      sur: lisible(principal), second: hexa(s?.second, principal),
      titre: police(s?.titre, "Fraunces"), corps: police(s?.corps, "Inter"), arrondi: ["droit", "doux", "rond"].includes(s?.arrondi) ? s.arrondi : "doux",
      details: court(s?.details, 400), surtitre: court(s?.surtitre, 40), accroche: court(s?.accroche, 60), sous: court(s?.sous, 120), bouton: court(s?.bouton, 28) || "Découvrir",
      // deno-lint-ignore no-explicit-any
      blocs: (Array.isArray(s?.blocs) ? s.blocs : []).slice(0, 4).map((b: any) => ({ t: court(b?.t, 32), d: court(b?.d, 48), i: [...court(b?.i, 8)].slice(0, 2).join("") })).filter((b: { t: string }) => b.t),
      onglets: (Array.isArray(s?.onglets) ? s.onglets : []).slice(0, 4).map((x: unknown) => court(x, 12)).filter(Boolean),
      photo: court(s?.photo, 60).toLowerCase().replace(/[^a-z ]/g, " ").trim(),
    };
  });
}
