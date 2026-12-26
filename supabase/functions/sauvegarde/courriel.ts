// E-mails envoyés par Imagine. La clé Resend reste dans les secrets Supabase.
const net = (t: unknown) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
export async function courriel(a: string, sujet: string, texte: string) {
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:24px 12px;background:#fdf1e0"><div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;max-width:460px;margin:auto;padding:24px;background:#ffffff;border-radius:18px;color:#2a1f17"><h1 style="margin:0 0 12px;font-size:22px;color:#b5451b">${net(sujet)}</h1><p style="white-space:pre-line">${net(texte)}</p></div></body></html>`;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(15000), headers: { Authorization: "Bearer " + (Deno.env.get("RESEND_KEY") ?? "").trim(), "Content-Type": "application/json" }, body: JSON.stringify({ from: '"Imagine" <imagine@confia-service.fr>', to: [a], subject: sujet, html, text: texte }) });
  if (!r.ok) throw new Error("Resend " + r.status + " " + (await r.text()).slice(0, 200));
}
