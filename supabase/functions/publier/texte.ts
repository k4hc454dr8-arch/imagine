// Remplace un texte affiché par un autre dans le fichier du site, en respectant l'endroit où il est écrit
// (dans la page, dans un attribut ou dans le code), pour ne jamais casser le site ni y glisser du code.
const page = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attribut = (t: string) => page(t).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const code = (t: string) => t.replace(/'/g, "’").replace(/"([^"]*)"/g, "« $1 »").replace(/["`\\<>]/g, "").replace(/\$\{/g, "{").replace(/[\u2028\u2029]/g, " ");
const LETTRES: Record<string, string> = { "&": "(?:&amp;|&)", "<": "(?:&lt;|<)", ">": "(?:&gt;|>)", "'": "(?:'|&#39;|&apos;|\\\\')", '"': '(?:"|&quot;|\\\\")', " ": "(?:\\s|&nbsp;)+" };
const motif = (t: string) => new RegExp([...t.replace(/\u00a0/g, " ").replace(/\s+/g, " ")].map((c) => LETTRES[c] ?? c.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")).join(""), "g");

export function remplaceTexte(html: string, avant: string, apres: string): { html: string; fois: number; fiche?: string } {
  const bloc = html.match(/<script[^>]*\bid=["']fiche["'][^>]*>([\s\S]*?)<\/script>/i);
  if (bloc) {
    // Texte de remplacement partagé par plusieurs prix ou infos vides : le changer ici les changerait tous
    if (/^(prix )?sur (demande|devis)$|à confirmer|^(dès |à partir de |sur devis, dès )?\d+([.,]\d{1,2})? ?€$/i.test(avant)) return { html, fois: 0, fiche: avant };
    try { for (const s of JSON.parse(bloc[1]).sections ?? []) for (const c of s.champs ?? []) if (c.valeur && (c.valeur === avant || c.valeur + " €" === avant)) return { html, fois: 0, fiche: String(c.label ?? c.cle) }; } catch { /* fiche illisible : on continue */ }
  }
  // Découpe en zones : code, styles et fiche (intouchables), page
  const zones = html.split(/(<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<title\b[^>]*>[\s\S]*?<\/title>)/i);
  let fois = 0;
  const neuf = zones.map((z) => {
    if (/^<(style|title)\b/i.test(z) || /^<script[^>]*\b(id=["']fiche["']|type=["']application\/)/i.test(z)) return z;
    const js = /^<script\b/i.test(z);
    return z.replace(motif(avant), (m, ...r) => {
      const i = r.find((x) => typeof x === "number") as number, g = z.slice(Math.max(0, i - 60), i), d = z.slice(i + m.length, i + m.length + 60);
      if (/(?:^|>)\s*$/.test(g) && /^\s*(?:<|$)/.test(d) && !js) { fois++; return page(apres); }
      if (!js) return /\s(?:data-[\w-]+|value|alt|title|aria-label|placeholder)=["']$/i.test(g) && /^["']/.test(d) ? attribut(apres) : m;
      if (/(?:["'`>])\s*$/.test(g) && /^\s*(?:["'`<])/.test(d)) { fois++; return code(apres); }
      return m;
    });
  }).join("");
  return fois ? { html: neuf, fois } : { html, fois: 0 };
}
