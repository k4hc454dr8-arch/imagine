// Fait tourner les VRAIS programmes du serveur sur une base d'essai, avec de faux Stripe, OVH, e-mails et IA.
// Rien ne sort de la machine : toute adresse inconnue fait échouer le test.
const env = Deno.env, REST = env.get("TEST_REST")!, SECRET = env.get("TEST_SECRET")!;
export const SOURCE = env.get("SOURCE") ?? new URL("..", import.meta.url).pathname;
import postgres from "npm:postgres@3";
export const sql = postgres(env.get("TEST_DB")!, { onnotice: () => {}, max: 3 });
// Fait quelque chose en base comme une appli (authenticator) ou comme le service des comptes (supabase_auth_admin), pas comme quelqu'un à la main
export const parLaPorte = async (role: string, q: string) => { const c = postgres(env.get("TEST_DB")!.replace("postgres@", role + "@"), { onnotice: () => {}, max: 1 }); try { if (role === "authenticator") await c.unsafe("set role service_role"); return await c.unsafe(q); } finally { await c.end(); } };
const b64 = (x: Uint8Array | string) => btoa(typeof x === "string" ? x : String.fromCharCode(...x)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const tete = b64('{"alg":"HS256","typ":"JWT"}') + "." + b64('{"role":"service_role"}'), k = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const CLE = tete + "." + b64(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(tete))));
const BASE = "http://faux.supabase.co";
for (const [n, v] of Object.entries({ SUPABASE_URL: BASE, SUPABASE_SERVICE_ROLE_KEY: CLE, STRIPE_SECRET_KEY: "sk_test_x", RESEND_KEY: "re", ANTHROPIC_API_KEY: "ia", OVH_APP_KEY: "a", OVH_APP_SECRET: "b", OVH_CONSUMER_KEY: "c", CLOUDFLARE_TOKEN: "d" })) env.set(n, v);

type Faux = { mails: { to: string[]; subject: string; text: string }[]; ia: (corps: { system: string; messages: { content: string }[]; stream?: boolean }) => string; iaRecu: string[]; stripe: (methode: string, chemin: string, corps: URLSearchParams) => unknown; ovh: (methode: string, chemin: string) => unknown; page: string; effaces: string[]; panneSeau: (methode: string, nom: string) => boolean };
export const faux: Faux = { mails: [], ia: () => "{}", iaRecu: [], stripe: () => ({}), ovh: () => ({}), page: "", effaces: [], panneSeau: () => false };
export const fichiers = new Map<string, Uint8Array>(); // le faux stockage privé
const vrai = globalThis.fetch, rep = (x: unknown, s = 200) => new Response(JSON.stringify(x), { status: s, headers: { "content-type": "application/json" } });
const programmes: Record<string, (r: Request) => Promise<Response>> = {};
globalThis.fetch = (async (a: string | URL | Request, o?: RequestInit) => {
  const r = new Request(a, o), u = new URL(r.url);
  if (r.url.startsWith(BASE + "/rest/v1")) return vrai(new Request(REST + u.pathname.slice(8) + u.search, { method: r.method, headers: r.headers, body: r.method === "GET" || r.method === "HEAD" ? undefined : await r.arrayBuffer() }));
  if (r.url.startsWith(BASE + "/functions/v1/")) return programmes[u.pathname.split("/").pop()!](r);
  if (u.pathname.startsWith("/auth/v1/")) {
    const c = u.pathname.slice(9), personne = async (id: string) => /^[0-9a-f-]{36}$/.test(id) ? (await sql`select id, email from auth.users where id = ${id}`)[0] : null;
    if (c === "user") { const p = await personne((r.headers.get("authorization") ?? "").slice(7)); return p ? rep(p) : rep({ msg: "non" }, 401); }
    if (c === "admin/generate_link") return rep({ id: crypto.randomUUID(), email: "x@y.fr", email_otp: "123456", action_link: "https://x.fr", hashed_token: "h", redirect_to: "", verification_type: "magiclink" });
    if (c.startsWith("admin/users/") && r.method === "DELETE") { await parLaPorte("supabase_auth_admin", `delete from auth.users where id = '${c.slice(12)}'`); return rep({}); }
    if (c.startsWith("admin/users/")) { const p = await personne(c.slice(12)); return p ? rep(p) : rep({ msg: "non" }, 404); }
  }
  if (u.pathname === "/storage/v1/object/move") { const { sourceKey: a, destinationKey: b } = await r.json(); if (faux.panneSeau("MOVE", b) || !fichiers.has(a) || fichiers.has(b)) return rep({ message: "refus" }, 400); fichiers.set(b, fichiers.get(a)!); fichiers.delete(a); return rep({ message: "ok" }); }
  if (/^\/storage\/v1\/object\/(list\/)?sauvegardes/.test(u.pathname)) {
    const nom = u.pathname.split("sauvegardes/")[1];
    if (r.method === "DELETE") { for (const x of (await r.json()).prefixes ?? []) if (!faux.panneSeau("DELETE", x)) fichiers.delete(x); return rep([]); }
    if (u.pathname.includes("/list/")) return rep([...fichiers.keys()].map((name) => ({ name })));
    if (r.method === "GET") return fichiers.has(nom) ? new Response(fichiers.get(nom) as BodyInit) : rep({ message: "absent" }, 404);
    const f = (r.headers.get("content-type") ?? "").includes("multipart") ? await ([...(await r.formData()).values()].find((x) => typeof x !== "string") as File).arrayBuffer() : await r.arrayBuffer(); fichiers.set(nom, new Uint8Array(f).slice(0, faux.panneSeau("COUPE", nom) ? 40 : undefined)); return rep({ Key: nom, Id: "1" });
  }
  if (u.pathname.startsWith("/storage/v1/")) { if (r.method === "DELETE") faux.effaces.push(...((await r.json()).prefixes ?? [])); return rep([]); }
  if (u.hostname === "api.resend.com") { faux.mails.push(await r.json()); return rep({ id: "1" }); }
  if (u.hostname === "api.stripe.com") { const x = faux.stripe(r.method, u.pathname.slice(4) + u.search, new URLSearchParams(await r.text())); return x === 404 ? rep({ error: { code: "resource_missing", message: "No such object" } }, 404) : rep(x); }
  if (u.hostname === "eu.api.ovh.com") { if (u.pathname.endsWith("/auth/time")) return new Response("1"); const x = faux.ovh(r.method, u.pathname.slice(4)); return x instanceof Error ? rep({ message: x.message }, 500) : rep(x); }
  if (u.hostname === "api.anthropic.com") {
    const c = await r.json(), t = faux.ia(c); faux.iaRecu.push(JSON.stringify(c.messages));
    if (!c.stream) return rep({ content: [{ type: "text", text: t }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: "end_turn" });
    return new Response([{ type: "message_start", message: { usage: { input_tokens: 10 } } }, { type: "content_block_delta", delta: { type: "text_delta", text: t } }, { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 10 } }].map((e) => "data: " + JSON.stringify(e) + "\n\n").join(""));
  }
  if (u.href.startsWith("https://k4hc454dr8-arch.github.io/imagine/s/")) return new Response(faux.page);
  if (u.hostname === "data.geopf.fr") return rep({ features: [] });
  throw new Error("Adresse non prévue dans les tests : " + r.url);
}) as typeof fetch;
const enFond: Promise<unknown>[] = [];
// deno-lint-ignore no-explicit-any
(globalThis as any).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => enFond.push(p) };
const servir = Deno.serve;
for (const n of ["publier", "employe", "compte", "creer", "assistant", "paiement", "domaine", "donnees", "partage", "sauvegarde", "carte", "clips", "images", "voix"]) {
  // deno-lint-ignore no-explicit-any
  (Deno as any).serve = (f: any) => { programmes[n] = f; };
  await import(`file://${SOURCE}/supabase/functions/${n}/index.ts`);
}
Deno.serve = servir;

// deno-lint-ignore no-explicit-any
export async function appel(programme: string, corps: unknown, qui?: string, ip = "1.1.1.1"): Promise<any> {
  const r = await programmes[programme](new Request(BASE + "/functions/v1/" + programme, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip, ...(qui ? { authorization: "Bearer " + qui } : {}) }, body: typeof corps === "string" ? corps : JSON.stringify(corps) }));
  const t = await r.text(); while (enFond.length) await enFond.shift();
  const l = t.trim().split("\n").filter(Boolean).map((x) => { try { return JSON.parse(x); } catch { return { texte: x }; } }); return { ...l.at(-1), statut: r.status };
}
export const HTML = (prix = "10", plus = "") => `<!doctype html><html><head><title>Tartes de Jo</title><meta name="description" content="Tartes &amp; gâteaux maison"><script type="application/json" id="fiche">{"sections":[{"titre":"Prix","champs":[{"cle":"prix_pommes","label":"Tarte aux pommes","type":"prix","valeur":"${prix}"}]}]}</script></head><body>Tarte aux pommes, avec Léa (lea)${plus}</body></html>`;
export async function personne(email = crypto.randomUUID().slice(0, 8) + "@test.fr", admin = false) {
  const [u] = await sql`insert into auth.users(email) values (${email}) returning id`; await sql`insert into clients(user_id, admin) values (${u.id}, ${admin})`; return u.id as string;
}
// deno-lint-ignore no-explicit-any
export async function projet(owner: string, plus: Record<string, any> = {}) {
  const h = HTML(), p = { edit_token: "t", prompt: "x", status: "ready", title: "Tartes de Jo", html: h, publie_html: h, publie_titre: "Tartes de Jo", mentions: { nom: "Jo", contact: "jo@ex.fr" }, publie_le: new Date(), slug: "s-" + crypto.randomUUID().slice(0, 8), actif_jusqua: new Date(Date.now() + 9 * 864e5), owner, ...plus };
  return (await sql`insert into projects ${sql(p)} returning *`)[0];
}
export async function neuf() {
  await sql`truncate auth.users, projects, journal, envois, signalements, usage_ia, net.appels, melodie_commandes, melodie_taches, melodie_essais, minimalin.familles restart identity cascade`; if ((await sql`select to_regclass('public.effaces') t`)[0].t) await sql`truncate public.effaces`; await sql`truncate storage.objects`; faux.panneSeau = () => false;
  Object.assign(faux, { mails: [], ia: () => "{}", iaRecu: [], stripe: () => ({}), ovh: () => ({}), effaces: [] }); enFond.length = 0;
}
export function vraiQue(x: unknown, dit: string, vu?: unknown): asserts x { if (!x) throw new Error(dit + (vu === undefined ? "" : " — reçu : " + JSON.stringify(vu))); }
