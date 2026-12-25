// E-mails envoyés par Imagine, en français. La clé Resend reste dans les secrets Supabase.
const cle = () => (Deno.env.get("RESEND_KEY") ?? "").trim();
export const pret = () => !!cle();
export const net = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const nomSur = (t: string) => t.replace(/[^\p{L}\p{N} .'’&-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 50);
export async function envoyer(a: string, sujet: string, html: string, text: string, nom = "Imagine") {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(15000), headers: { Authorization: "Bearer " + cle(), "Content-Type": "application/json" }, body: JSON.stringify({ from: `"${nomSur(nom) || "Imagine"}" <imagine@confia-service.fr>`, to: [a], subject: sujet.replace(/\s+/g, " ").slice(0, 150), html, text }) });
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
const bouton = (lien: string, t: string) => `<p style="text-align:center;margin:22px 0"><a href="${net(lien)}" style="display:inline-block;background:#b5451b;color:#ffffff;padding:14px 26px;border-radius:12px;text-decoration:none;font-weight:bold">${net(t)}</a></p>`;
const bulle = (t: string) => `<p style="margin:16px 0;padding:14px 16px;background:#e3f3ff;border-radius:18px 18px 18px 5px;color:#12374f;white-space:pre-line">${net(t)}</p>`;
// Au propriétaire : nouvelle demande, ou réponse d'un client
export function pourPatron(quoi: string, site: string, client: string, champs: Record<string, string> | null, texte: string | null, lien: string) {
  const titre = champs ? `Nouvelle demande : ${quoi.toLowerCase()}` : `Réponse de ${client || "votre client"}`;
  return {
    sujet: champs ? `${quoi}${client ? " de " + client : ""} sur ${site}` : `${client || "Votre client"} vous a répondu (${site})`,
    html: cadre(net(titre), `<p>Sur votre site <b>${net(site)}</b> :</p>${champs ? `<table style="width:100%;border-collapse:collapse">${Object.entries(champs).map(([k, v]) => `<tr><td style="padding:7px 10px 7px 0;color:#6b5847;font-size:14px;vertical-align:top">${net(k)}</td><td style="padding:7px 0;white-space:pre-line">${net(v)}</td></tr>`).join("")}</table>` : ""}${texte ? bulle(texte) : ""}${bouton(lien, "Répondre dans Imagine")}<p style="font-size:13px;color:#6b5847">Ne répondez pas à cet e-mail, votre client ne le verrait pas. Pour ne plus recevoir ces alertes, touchez la cloche dans « Messages ».</p>`),
    text: `${titre} (${site})\n\n${champs ? Object.entries(champs).map(([k, v]) => `${k} : ${v}`).join("\n") : texte}\n\nRépondre : ${lien}`,
  };
}
// Au client : le propriétaire lui a répondu
export function pourClient(quoi: string, site: string, texte: string, lien: string) {
  return {
    sujet: `${site} vous a répondu`,
    html: cadre(`${net(site)} vous a répondu`, `<p>Au sujet de votre demande (${net(quoi.toLowerCase())}) :</p>${bulle(texte)}${bouton(lien, "Voir et répondre")}<p style="font-size:13px;color:#6b5847">Ce lien est privé, il ouvre votre discussion. Ne répondez pas à cet e-mail. Si vous n'avez rien demandé à ce site, ignorez ce message.</p>`),
    text: `${site} vous a répondu :\n\n${texte}\n\nVoir et répondre : ${lien}`,
  };
}
// À l'administration : un visiteur a signalé un site
export function pourSignalement(site: string, motif: string, lien: string) {
  return {
    sujet: `Signalement : ${site}`,
    html: cadre("Un site a été signalé", `<p>Le site <b>${net(site)}</b> vient d'être signalé par un visiteur :</p>${bulle(motif)}${bouton(lien, "Voir le site")}<p style="font-size:13px;color:#6b5847">Regardez-le vite : un contenu illégal signalé doit être retiré rapidement.</p>`),
    text: `Site signalé : ${site}\n\n${motif}\n\n${lien}`,
  };
}
export function pourLimite(max: number) {
  return {
    sujet: "Imagine : limite d'e-mails atteinte aujourd'hui",
    html: cadre("Limite d'e-mails atteinte", `<p>Imagine a déjà envoyé ${max} alertes aujourd'hui. Les suivantes ne partent plus jusqu'à demain, pour garder de la place aux codes de connexion.</p><p>Les demandes arrivent toujours dans « Messages ». Il est temps de prendre une offre d'e-mails plus grande.</p>`),
    text: `Imagine a déjà envoyé ${max} alertes aujourd'hui. Les suivantes attendront demain. Les demandes arrivent toujours dans « Messages ».`,
  };
}
