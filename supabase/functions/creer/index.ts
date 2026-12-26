import { createClient } from "npm:@supabase/supabase-js@2";
import { appelClaude, clePresente } from "./ia.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const MODEL = "claude-sonnet-5-6";

// Le serveur coupe une fonction après 150 s : on travaille donc par étapes.
// Chaque étape s'arrête d'elle-même avant, enregistre ce qui est fait, et la suivante reprend.
const DUREE_ETAPE = 105_000;
const VERROU = 150_000;
const ETAPES_MAX = 6;
const TOKENS_ETAPE = 32000;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const fluxHeaders = { ...cors, "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" };

// Les consignes données à l'IA sont dans la table "consignes" (clés : creer, retouche).
async function consigne(cle: string) {
  const { data } = await db.from("consignes").select("texte").eq("cle", cle).maybeSingle();
  if (!data?.texte) throw new Error("consigne absente : " + cle);
  return data.texte as string;
}

const CONTINUE = `Ta réponse a été coupée avant la fin. Reprends le fichier exactement à la ligne qui suit la dernière ligne ci-dessus et termine-le jusqu'à </html>. Ne répète rien de ce qui est déjà écrit, n'ajoute aucun commentaire ni bloc de code markdown : ta réponse sera collée directement à la suite.`;

async function ipHash(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "inconnu";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("imagine:" + ip));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// La personne connectée (jeton envoyé par l'appli)
async function client(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await db.auth.getUser(t);
  return data.user ?? null;
}
const CONNEXION = { erreur: "Connectez-vous pour continuer.", connexion: true };
// Vérifie et consomme un droit (création, changement…) ; rend rembourse() possible si l'IA échoue
async function autorise(user: string, action: string, projet: string | null, ip: string) {
  const { data, error } = await db.rpc("autorise", { p_user: user, p_action: action, p_project: projet, p_ip: ip });
  if (error) throw error;
  return data as { ok?: boolean; journal?: number; erreur?: string; payer?: boolean };
}
const rembourse = (j?: number) => j ? db.from("journal").delete().eq("id", j) : null;
// L'IA a travaillé pour rien : l'essai est rendu à la personne, mais il reste compté contre les abus
async function rate(p: { travail: { type: string; j?: number } | null }) { if (p.travail?.j) await db.from("journal").update({ action: p.travail.type + "_rate" }).eq("id", p.travail.j); }

const complet = (s: string) => /<html[\s>]/i.test(s) && /<\/html>/i.test(s);

function nettoie(t: string) {
  let s = t.trim().replace(/^```[a-zA-Z]*\s*/, "").replace(/```\s*$/, "").trim();
  const i = s.toLowerCase().indexOf("<!doctype");
  if (i > 0) s = s.slice(i);
  const j = s.toLowerCase().lastIndexOf("</html>");
  if (j > 0) s = s.slice(0, j + 7);
  return s;
}

// Enlève la dernière ligne si elle est coupée en plein milieu, pour reprendre proprement.
function jusquaLigne(s: string) {
  const k = s.lastIndexOf("\n");
  return k > 0 && s.length - k < 3000 ? s.slice(0, k + 1) : s;
}

// Colle la suite au début, en retirant ce que l'IA aurait répété.
function colle(debut: string, suite: string) {
  if (!debut) return suite;
  const s = suite.replace(/^\s*```[a-zA-Z]*\n?/, "");
  if (/^\s*<!doctype/i.test(s)) return complet(s) || s.length > debut.length ? s : debut;
  const max = Math.min(debut.length, s.length, 4000);
  for (let n = max; n >= 15; n--) if (debut.endsWith(s.slice(0, n))) return debut + s.slice(n);
  return debut + s;
}

// Applique les retouches ; renvoie null si une seule ne tombe pas juste (on refera alors le fichier entier).
function retouche(html: string, reponse: string) {
  const blocs = [...reponse.replace(/\r/g, "").matchAll(/<<<<<<< CHERCHE\n([\s\S]*?)\n=======\n([\s\S]*?)\n?>>>>>>> REMPLACE/g)];
  if (!blocs.length || blocs.length !== reponse.split("<<<<<<< CHERCHE").length - 1) return null;
  let s = html;
  for (const [, a, n] of blocs) {
    if (!a.trim() || s.split(a).length !== 2) return null;
    s = s.replace(a, () => n);
  }
  return complet(s) ? s : null;
}

function titreDe(html: string) {
  const m = html.match(/<title>([^<]{1,120})<\/title>/i);
  return m ? m[1].trim() : null;
}

type Projet = { id: string; edit_token: string; kind: string; prompt: string; html: string | null; partiel: string | null; versions: number; travail: { type: string; mode?: string; demande?: string; etape: number; debut: number; j?: number } | null };

function demandeDe(p: Projet) {
  if (p.travail?.mode === "retouche") return `Fichier HTML actuel :\n\n${p.html}\n\nChangement demandé par la personne :\n${p.travail.demande}`;
  if (p.travail?.type === "modifier") {
    return `Voici le fichier HTML actuel du projet :\n\n${p.html}\n\nLa personne demande ce changement :\n${p.travail.demande}\n\nRenvoie le fichier HTML complet mis à jour, en gardant tout le reste identique.`;
  }
  return `Type de projet : ${p.kind === "appli" ? "une appli web (fonctionne comme une appli sur téléphone)" : "un site web"}.\n\nDescription de la personne :\n${p.prompt}`;
}

// Une étape de travail. Messages envoyés au téléphone :
// {debut} identifiants, {t} texte, {suite} il faut une autre étape, {fin} terminé, {erreur}
function etape(p: Projet) {
  const enc = new TextEncoder();
  return new ReadableStream({
    async start(ctrl) {
      // Si le téléphone se déconnecte, on continue et on enregistre quand même.
      const envoie = (o: unknown) => { try { ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { /* téléphone parti */ } };
      const t0 = Date.now();
      const court = p.travail?.mode === "retouche";
      const debut = court ? "" : jusquaLigne(p.partiel ?? "");
      const stop = new AbortController();
      const minuteur = setTimeout(() => stop.abort(), DUREE_ETAPE);
      let tout = "", arret = "", entree = 0, sortie = 0, sauve = Date.now();
      const libere = (extra: Record<string, unknown> = {}) =>
        db.from("projects").update({ travail: { ...p.travail, debut: 0 }, ...extra }).eq("id", p.id);
      envoie({ debut: { id: p.id, token: p.edit_token } });
      try {
        const system = await consigne(court ? "retouche" : "creer");
        const messages: unknown[] = [{ role: "user", content: demandeDe(p) }];
        if (debut.trim()) messages.push({ role: "assistant", content: debut.trimEnd() }, { role: "user", content: CONTINUE });
        const r = await appelClaude({ model: MODEL, max_tokens: TOKENS_ETAPE, stream: true, system, output_config: { effort: debut ? "low" : "medium" }, messages }, stop.signal);
        if (!r.ok || !r.body) {
          const t = await r.text();
          console.error("anthropic", r.status, t.slice(0, 500));
          await db.from("projects").update({ travail: null, partiel: null, status: p.html ? "ready" : "echec" }).eq("id", p.id);
          await rembourse(p.travail?.j);
          envoie({ erreur: r.status === 401 ? "Clé de l'IA invalide." : r.status === 400 && t.includes("credit") ? "Crédit de l'IA épuisé." : "L'IA ne répond pas, réessayez." });
        } else {
          const rd = r.body.getReader();
          const dec = new TextDecoder();
          let buf = "";
          try {
            while (true) {
              const { done, value } = await rd.read();
              if (done) break;
              buf += dec.decode(value, { stream: true });
              let k;
              while ((k = buf.indexOf("\n")) >= 0) {
                const ligne = buf.slice(0, k).trim();
                buf = buf.slice(k + 1);
                if (!ligne.startsWith("data:")) continue;
                let ev;
                try { ev = JSON.parse(ligne.slice(5)); } catch { continue; }
                if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
                  tout += ev.delta.text;
                  envoie({ t: ev.delta.text });
                } else if (ev.type === "message_start") entree = ev.message?.usage?.input_tokens ?? 0;
                else if (ev.type === "message_delta") { arret = ev.delta?.stop_reason ?? arret; sortie = ev.usage?.output_tokens ?? sortie; }
                else if (ev.type === "ping") envoie({ p: 1 });
                else if (ev.type === "error") { arret = "erreur"; console.error("flux", JSON.stringify(ev).slice(0, 300)); }
              }
              if (!court && tout && Date.now() - sauve > 15000) {
                sauve = Date.now();
                await db.from("projects").update({ partiel: colle(debut, tout) }).eq("id", p.id);
              }
            }
          } catch (e) {
            if (!stop.signal.aborted) console.error("coupure", e);
            arret = stop.signal.aborted ? "temps" : "coupure";
          }
          await db.from("usage_ia").insert({ project_id: p.id, modele: MODEL, entree, sortie: Math.max(sortie, Math.round(tout.length / 3)) /* coupé avant le compte : estimation */, arret, secondes: Math.round((Date.now() - t0) / 1000) });
          const neuf = court && arret === "end_turn" ? retouche(p.html!, tout) : null;
          const texte = court ? neuf ?? "" : colle(debut, tout);
          if (arret === "refusal" || /^\s*REFUS\b/.test(tout)) {
            await db.from("projects").update({ travail: null, partiel: null, status: p.html ? "ready" : "refuse" }).eq("id", p.id);
            await rate(p);
            envoie({ erreur: "Imagine ne peut pas réaliser cette demande. Décrivez-la autrement." });
          } else if (complet(texte)) {
            const html = nettoie(texte);
            const { error } = await db.from("projects").update({ html, title: titreDe(html), status: "ready", versions: (p.versions ?? 0) + 1, partiel: null, travail: null, updated_at: new Date().toISOString() }).eq("id", p.id);
            if (error) throw error;
            envoie({ fin: { id: p.id, token: p.edit_token } });
          } else if (court) {
            // La retouche n'est pas applicable telle quelle : on réécrit le fichier entier à l'étape suivante
            console.log("retouche impossible", arret, tout.slice(0, 200));
            await db.from("projects").update({ travail: { ...p.travail, mode: "complet", debut: 0 }, partiel: null }).eq("id", p.id);
            envoie({ suite: true });
          } else if ((p.travail?.etape ?? 1) >= ETAPES_MAX) {
            await db.from("projects").update({ travail: null, partiel: null, status: p.html ? "ready" : "echec" }).eq("id", p.id);
            await rate(p);
            envoie({ erreur: "Ce projet est trop gros pour être créé en une fois. Décrivez une version plus simple, puis ajoutez le reste ensuite." });
          } else {
            await libere({ partiel: texte });
            envoie({ suite: true });
          }
        }
      } catch (e) {
        console.error(e);
        await libere(tout && !court ? { partiel: colle(debut, tout) } : {});
        envoie(stop.signal.aborted ? { suite: true } : { erreur: "Erreur pendant la création, réessayez." });
      }
      clearTimeout(minuteur);
      try { ctrl.close(); } catch { /* déjà fermé */ }
    },
  });
}

const COLS = "id,owner,edit_token,kind,prompt,html,partiel,versions,travail";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    const action = b.action;

    if (action === "voir") {
      const { data } = await db.from("projects").select("id,edit_token,owner,title,html,kind,status,updated_at,slug,publie_le").eq("id", b.id).maybeSingle();
      const permis = data && (data.edit_token === b.token || (data.owner && data.owner === (await client(req))?.id));
      if (!permis) return json({ erreur: "Projet introuvable." }, 404);
      if (!data.html) return json({ erreur: "Ce projet n'est pas terminé." }, 409);
      const { edit_token: _t, owner: _o, ...vu } = data;
      return json(vu);
    }

    if (action === "etat") return json({ ok: true, cle: clePresente(), modele: MODEL });

    if (action === "continuer") {
      const { data: p } = await db.from("projects").select(COLS).eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token) return json({ erreur: "Projet introuvable." }, 404);
      if (!p.travail) return p.html ? json({ fin: { id: p.id, token: p.edit_token } }) : json({ erreur: "La création n'a pas abouti, réessayez." }, 409);
      if (p.travail.debut && Date.now() - p.travail.debut < VERROU) return json({ attente: true });
      if (p.travail.etape >= ETAPES_MAX) {
        await db.from("projects").update({ travail: null, partiel: null, status: p.html ? "ready" : "echec" }).eq("id", p.id);
        await rate(p as Projet);
        return json({ erreur: "La création n'a pas abouti, réessayez." }, 409);
      }
      // Prend la main, une seule étape à la fois
      const travail = { ...p.travail, etape: p.travail.etape + 1, debut: Date.now() };
      const { data: pris } = await db.from("projects").update({ travail }).eq("id", p.id).eq("travail->>etape", String(p.travail.etape)).select("id");
      if (!pris?.length) return json({ attente: true });
      return new Response(etape({ ...p, travail } as Projet), { headers: fluxHeaders });
    }

    const h = await ipHash(req);
    const user = await client(req);

    if (action === "creer") {
      const idee = String(b.idee || "").trim();
      const kind = b.kind === "appli" ? "appli" : "site";
      if (idee.length < 10) return json({ erreur: "Décrivez votre projet en une ou deux phrases." }, 400);
      if (idee.length > 12000) return json({ erreur: "Description trop longue (12 000 caractères max)." }, 400);
      if (!user) return json(CONNEXION, 401);
      const a = await autorise(user.id, "creer", null, h);
      if (!a.ok) return json({ erreur: a.erreur, payer: a.payer }, 402);
      const travail = { type: "creer", etape: 1, debut: Date.now(), j: a.journal };
      const { data: p, error } = await db.from("projects").insert({ edit_token: crypto.randomUUID(), kind, prompt: idee, travail, owner: user.id }).select(COLS).single();
      if (error) { await rembourse(a.journal); throw error; }
      return new Response(etape(p as Projet), { headers: fluxHeaders });
    }

    if (action === "modifier") {
      const demande = String(b.demande || "").trim();
      if (demande.length < 3) return json({ erreur: "Dites ce que vous voulez changer." }, 400);
      if (demande.length > 3000) return json({ erreur: "Demande trop longue." }, 400);
      const { data: p } = await db.from("projects").select(COLS).eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token || !p.html) return json({ erreur: "Projet introuvable." }, 404);
      if (p.travail?.debut && Date.now() - p.travail.debut < VERROU) return json({ erreur: "Un changement est déjà en cours sur ce projet. Patientez un instant." }, 409);
      if (!user) return json(CONNEXION, 401);
      if (!p.owner) await db.from("projects").update({ owner: user.id }).eq("id", p.id).is("owner", null);
      const a = await autorise(user.id, "modifier", p.id, h);
      if (!a.ok) return json({ erreur: a.erreur, payer: a.payer }, 402);
      const travail = { type: "modifier", mode: "retouche", demande, etape: 1, debut: Date.now(), j: a.journal };
      // Prend la main d'un seul coup, puis relit le site : un prix enregistré à l'instant n'est jamais écrasé, et deux demandes ne travaillent jamais ensemble
      const q = db.from("projects").update({ travail, partiel: null }).eq("id", p.id), { data: pris, error } = await (p.travail ? q.eq("travail->>debut", String(p.travail.debut ?? 0)) : q.is("travail", null)).select(COLS).maybeSingle();
      if (error) throw error;
      if (!pris) { await rembourse(a.journal); return json({ erreur: "Un changement est déjà en cours sur ce projet. Patientez un instant." }, 409); }
      return new Response(etape(pris as Projet), { headers: fluxHeaders });
    }

    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "Erreur serveur." }, 500);
  }
});
