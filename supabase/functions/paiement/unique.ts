// Un site = un seul abonnement, même si la personne ouvre la page de paiement dans deux onglets.
// deno-lint-ignore no-explicit-any
type Stripe = (chemin: string, corps?: unknown) => Promise<any>;
// deno-lint-ignore no-explicit-any
type Objet = any;
export const vivant = (a: Objet) => ["active", "trialing", "past_due"].includes(a?.status);
const duProjet = (l: Objet, projet: string): Objet[] => (l.data ?? []).filter((x: Objet) => x.metadata?.projet === projet);

export async function dejaAbonne(stripe: Stripe, client: string, projet: string) {
  return duProjet(await stripe(`subscriptions?customer=${client}&status=all&limit=100`), projet).filter(vivant).sort((a, b) => a.created - b.created)[0] ?? null;
}
// Ferme les pages de paiement encore ouvertes pour ce site, sauf la plus récente si on le demande.
export async function fermePages(stripe: Stripe, client: string, projet: string, garde: boolean): Promise<string | null> {
  const l = duProjet(await stripe(`checkout/sessions?customer=${client}&status=open&limit=100`), projet).sort((a, b) => b.created - a.created || (a.id < b.id ? 1 : -1));
  const reste = garde ? l.shift() : null;
  // Une page qui refuse de se fermer vient d'être payée : l'appelant revérifie l'abonnement juste après
  for (const s of l) await stripe(`checkout/sessions/${s.id}/expire`, {}).catch((e) => console.log("page non fermée", (e as Error).message));
  return reste?.id ?? null;
}
// Renvoie l'abonnement déjà en cours, ou une page de paiement neuve qui est la seule ouverte
export async function pageUnique(stripe: Stripe, client: string, projet: string, corps: unknown): Promise<{ abo?: Objet; url?: string }> {
  await fermePages(stripe, client, projet, false);
  let abo = await dejaAbonne(stripe, client, projet); if (abo) return { abo };
  const s = await stripe("checkout/sessions", corps);
  // Deux onglets au même instant : les deux ont créé leur page, une seule reste ouverte
  const garde = await fermePages(stripe, client, projet, true);
  abo = await dejaAbonne(stripe, client, projet);
  if (abo) { await fermePages(stripe, client, projet, false); return { abo }; }
  return { url: garde && garde !== s.id ? (await stripe("checkout/sessions/" + garde)).url : s.url };
}
