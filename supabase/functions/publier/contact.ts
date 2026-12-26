// Peut-on répondre à ce client ? Un e-mail n'importe où, ou un vrai numéro de téléphone.
const MAIL = /[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]{2,}/;
const TEL = /t[ée]l|portable|mobile|num[ée]ro|whats ?app|contact|joindre|phone/i;
export function joignable(champs: Record<string, string>): boolean {
  return Object.entries(champs).some(([k, v]) => MAIL.test(v) || (TEL.test(k) || /^\s*(?:\+|00|0[1-9])[\d .()-]{8,18}\s*$/.test(v)) && v.replace(/\D/g, "").length >= 8);
}
// Une carte bancaire oubliée dans un message est cachée. Les vraies cartes passent un calcul de contrôle, pas les numéros de téléphone.
const carte = (t: string) => { const c = [...t.replace(/\D/g, "")].reverse().map(Number); return c.reduce((s, n, i) => s + (i % 2 ? (n * 2 > 9 ? n * 2 - 9 : n * 2) : n), 0) % 10 === 0; };
export const masque = (v: string) => v.replace(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g, (t) => /^0[1-9]/.test(t) || !carte(t) ? t : "[numéro masqué]");
