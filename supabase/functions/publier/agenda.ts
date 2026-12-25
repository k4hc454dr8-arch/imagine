// Agenda commun à tous les visiteurs d'un site. Les heures sont celles du site, sans fuseau : « 2027-01-15T14:30 ».
const HEURE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/;
export const qui = (t: unknown) => String(t ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 60);
const vraie = (t: string) => HEURE.test(t) && new Date(t + "Z").toISOString().slice(0, 16) === t;
export const zone = (t: unknown) => { try { return new Intl.DateTimeFormat("fr", { timeZone: String(t || "Europe/Paris") }).resolvedOptions().timeZone; } catch { return "Europe/Paris"; } };
export const ici = (d = new Date(), fuseau = "Europe/Paris") => new Intl.DateTimeFormat("sv-SE", { timeZone: fuseau, dateStyle: "short", timeStyle: "short" }).format(d).replace(" ", "T");
export type Creneau = { avec: string; debut: string; duree: number };
export function lisCreneau(c: { avec?: unknown; debut?: unknown; duree?: unknown }, fuseau?: string): Creneau | string {
  const debut = String(c?.debut ?? "").slice(0, 16), duree = Math.round(Number(c?.duree));
  if (!vraie(debut) || !(duree >= 5 && duree <= 720)) return "La date ou l'heure n'est pas valable.";
  if (debut.slice(11) < "05:00") return "Cette heure n'est pas possible. Choisissez-en une autre.";
  if (debut < ici(new Date(), fuseau)) return "Ce créneau est déjà passé. Choisissez-en un autre.";
  if (debut > ici(new Date(Date.now() + 400 * 86400000), fuseau)) return "Cette date est trop lointaine.";
  return { avec: qui(c.avec), debut, duree };
}
// Seulement les moments pris : jamais le nom ni le téléphone des clients
// deno-lint-ignore no-explicit-any
export async function occupes(db: any, projet: string, du: unknown, au: unknown, fuseau?: string) {
  const jour = (t: unknown, d: string) => vraie(String(t ?? "").slice(0, 10) + "T00:00") ? String(t).slice(0, 10) : d, a = jour(du, ici(new Date(), fuseau).slice(0, 10));
  const max = new Date(Date.parse(a + "T00:00Z") + 100 * 86400000).toISOString().slice(0, 10), z = jour(au, max), b = z < max ? z : max;
  const { data, error } = await db.from("creneaux").select("avec,debut,fin").eq("projet", projet).eq("libre", false).gt("fin", a + "T00:00").lt("debut", b + "T23:59:59").order("debut").limit(1000);
  if (error) throw error;
  return (data as { avec: string; debut: string; fin: string }[]).map((x) => ({ avec: x.avec, debut: x.debut.slice(0, 16), fin: x.fin.slice(0, 16) }));
}
