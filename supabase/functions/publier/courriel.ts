// E-mails envoyés par Imagine, en français. La clé Resend reste dans les secrets Supabase.
const cle = () => (Deno.env.get("RESEND_KEY") ?? "").trim();
export const pret = () => !!cle();
export const net = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
export async function envoyer(a: string, sujet: string, html: string, text: string) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(15000), headers: { Authorization: "Bearer " + cle(), "Content-Type": "application/json" }, body: JSON.stringify({ from: "Imagine <imagine@confia-service.fr>", to: [a], subject: sujet, html, text }) });
  if (!r.ok) throw new Error("Resend " + r.status + " " + (await r.text()).slice(0, 200));
}
const cadre = (titre: string, dedans: string) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:24px 12px;background:#fdf1e0"><div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;max-width:440px;margin:auto;padding:24px;background:#ffffff;border-radius:18px;color:#2a1f17"><h1 style="margin:0 0 12px;font-size:24px;color:#b5451b">${titre}</h1>${dedans}</div></body></html>`;
export function connexion(code: string, lien: string) {
  return {
    sujet: `${code} : votre code Imagine`,
    html: cadre("Bienvenue sur Imagine", `<p>Voici votre code de connexion :</p><p style="margin:16px 0;padding:16px;font-size:34px;font-weight:bold;letter-spacing:6px;text-align:center;background:#fdf1e0;border-radius:14px">${net(code)}</p><p>Écrivez-le dans l'appli. Ou touchez ce bouton pour vous connecter dans votre navigateur :</p><p style="text-align:center;margin:20px 0"><a href="${net(lien)}" style="display:inline-block;background:#b5451b;color:#ffffff;padding:14px 26px;border-radius:12px;text-decoration:none;font-weight:bold">Me connecter</a></p><p style="font-size:13px;color:#6b5847">Utilisable une seule fois. Ne donnez ce code à personne. Si vous n'avez rien demandé, ignorez cet e-mail.</p>`),
    text: `Votre code de connexion Imagine : ${code}\n\nOu ouvrez ce lien : ${lien}\n\nUtilisable une seule fois. Ne donnez ce code à personne.`,
  };
}
export function retrouver(site: string, l: { quoi: string; quand: string; lien: string }[]) {
  return {
    sujet: `Vos demandes chez ${site}`,
    html: cadre("Vos messages", `<p>Voici vos demandes envoyées à <b>${net(site)}</b>. Touchez celle que vous voulez ouvrir :</p>${l.map((x) => `<p style="margin:12px 0"><a href="${net(x.lien)}" style="display:block;background:#b5451b;color:#ffffff;padding:14px 18px;border-radius:12px;text-decoration:none;font-weight:bold">${net(x.quoi)} du ${net(x.quand)}</a></p>`).join("")}<p style="font-size:13px;color:#6b5847">Ces liens sont privés : ils ouvrent vos discussions. Si vous n'avez rien demandé, ignorez cet e-mail.</p>`),
    text: `Vos demandes chez ${site} :\n\n${l.map((x) => `${x.quoi} du ${x.quand} : ${x.lien}`).join("\n")}\n\nCes liens sont privés.`,
  };
}
