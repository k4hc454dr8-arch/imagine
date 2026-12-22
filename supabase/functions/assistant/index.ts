import { createClient } from "npm:@supabase/supabase-js@2";

// Aide autour de la création : baguette magique, questions avant de commencer, correction automatique après le contrôle.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const MODEL = "claude-sonnet-5-6";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function ipHash(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "inconnu";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("imagine:" + ip));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function consigne(cle: string) {
  const { data } = await db.from("consignes").select("texte").eq("cle", cle).maybeSingle();
  if (!data?.texte) throw new Error("consigne absente : " + cle);
  return data.texte as string;
}
async function claude(system: string, content: string, max_tokens: number, delai: number, project_id: string | null) {
  const t0 = Date.now();
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal: AbortSignal.timeout(delai),
    headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") ?? "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens, system, output_config: { effort: "low" }, messages: [{ role: "user", content }] }),
  });
  if (!r.ok) throw new Error("anthropic " + r.status + " " + (await r.text()).slice(0, 300));
  const j = await r.json();
  await db.from("usage_ia").insert({ project_id, modele: MODEL, entree: j.usage?.input_tokens, sortie: j.usage?.output_tokens, arret: j.stop_reason, secondes: Math.round((Date.now() - t0) / 1000) });
  const texte = (j.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
  return { texte, arret: j.stop_reason as string };
}
function objetJson(texte: string) {
  const m = texte.match(/\{[\s\S]*\}/);
  return m ? JSON.parse(m[0]) : {};
}
const liste = (l: unknown, n: number) => (Array.isArray(l) ? l : []).slice(0, n).map((c) => String(c).slice(0, 90)).filter(Boolean);
function retouche(html: string, reponse: string) {
  const blocs = [...reponse.replace(/\r/g, "").matchAll(/<<<<<<< CHERCHE\n([\s\S]*?)\n=======\n([\s\S]*?)\n?>>>>>>> REMPLACE/g)];
  if (!blocs.length || blocs.length !== reponse.split("<<<<<<< CHERCHE").length - 1) return null;
  let s = html;
  for (const [, a, n] of blocs) {
    if (!a.trim() || s.split(a).length !== 2) return null;
    s = s.replace(a, () => n);
  }
  return /<html[\s>]/i.test(s) && /<\/html>/i.test(s) ? s : null;
}
const depuis = () => new Date(Date.now() - 86400000).toISOString();
async function limite(action: string, h: string, parPersonne: number, total: number) {
  const base = () => db.from("journal").select("id", { count: "exact", head: true }).eq("action", action).gte("created_at", depuis());
  const { count: moi } = await base().eq("ip_hash", h);
  const { count: tous } = await base();
  if ((moi ?? 0) >= parPersonne || (tous ?? 0) >= total) return true;
  await db.from("journal").insert({ ip_hash: h, action });
  return false;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    const h = await ipHash(req);

    // Baguette magique : une question à la fois, puis la description du projet
    if (b.action === "baguette") {
      const fil = (Array.isArray(b.fil) ? b.fil : []).slice(0, 10).map((x: { question?: string; reponse?: string }) => ({ q: String(x?.question ?? "").slice(0, 300), r: String(x?.reponse ?? "").slice(0, 500) })).filter((x: { r: string }) => x.r);
      if (!fil.length) return json({ erreur: "Choisissez au moins une réponse." }, 400);
      if (await limite("baguette", h, 60, 300)) return json({ erreur: "La baguette magique a beaucoup servi aujourd'hui. Réessayez demain, ou décrivez votre projet vous-même." }, 429);
      const finir = b.finir === true || fil.length >= 8;
      const { texte } = await claude(await consigne("baguette"), `La discussion jusqu'ici :\n${fil.map((x: { q: string; r: string }) => `Question : ${x.q}\nRéponse : ${x.r}`).join("\n\n")}\n\n${finir ? "La personne veut terminer maintenant : donne la fin, avec ce que tu sais." : `C'était la question ${fil.length}. Continue.`}`, 4000, 40000, null);
      const j = objetJson(texte);
      if (j.fini && j.projet) return json({ fini: true, titre: String(j.titre ?? "").slice(0, 80), type: j.type === "appli" ? "appli" : "site", projet: String(j.projet).slice(0, 3500) });
      if (!j.question) throw new Error("réponse illisible : " + texte.slice(0, 200));
      return json({ mot: String(j.mot ?? "").slice(0, 300), question: String(j.question).slice(0, 250), choix: liste(j.choix, 6), plusieurs: j.plusieurs !== false });
    }

    if (b.action === "questions") {
      const idee = String(b.idee || "").trim().slice(0, 4000);
      if (idee.length < 10 || await limite("questions", h, 15, 60)) return json({ questions: [], limite: "" });
      const { texte } = await claude(await consigne("questions"), `Type choisi : ${b.kind === "appli" ? "appli" : "site"}\n\nDemande du client :\n${idee}`, 3000, 25000, null);
      const j = objetJson(texte);
      const questions = (Array.isArray(j.questions) ? j.questions : []).slice(0, 3)
        .map((q: { question?: string; choix?: string[] }) => ({ question: String(q.question ?? "").slice(0, 200), choix: liste(q.choix, 5) }))
        .filter((q: { question: string }) => q.question);
      return json({ questions, limite: String(j.limite ?? "").slice(0, 400) });
    }

    if (b.action === "corriger") {
      const { data: p } = await db.from("projects").select("id,edit_token,html,versions,travail").eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token || !p.html) return json({ erreur: "Projet introuvable." }, 404);
      if (p.travail) return json({ erreur: "Un changement est en cours." }, 409);
      const erreurs = (Array.isArray(b.erreurs) ? b.erreurs : []).slice(0, 12).map((e: unknown) => String(e).slice(0, 300));
      if (!erreurs.length) return json({ ok: true });
      const { count } = await db.from("journal").select("id", { count: "exact", head: true }).eq("action", "corriger").eq("project_id", p.id).gte("created_at", depuis());
      if ((count ?? 0) >= 6) return json({ erreur: "Limite de corrections atteinte." }, 429);
      await db.from("journal").insert({ ip_hash: h, action: "corriger", project_id: p.id });
      const { texte, arret } = await claude(await consigne("retouche"), `Fichier HTML actuel :\n\n${p.html}\n\nUn contrôle automatique sur téléphone a trouvé ces problèmes. Corrige leur cause sans rien changer d'autre. Pour une image introuvable, remplace-la par un fond en CSS ou un dessin SVG simple, pas par une autre adresse d'image.\n- ${erreurs.join("\n- ")}`, 16000, 120000, p.id);
      const html = arret === "end_turn" ? retouche(p.html, texte) : null;
      if (!html) return json({ erreur: "Correction impossible." }, 422);
      const { data: fait } = await db.from("projects").update({ html, versions: (p.versions ?? 1) + 1, updated_at: new Date().toISOString() }).eq("id", p.id).eq("versions", p.versions).is("travail", null).select("id");
      return fait?.length ? json({ ok: true }) : json({ erreur: "Le projet a changé entre-temps." }, 409);
    }
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "L'IA ne répond pas, réessayez." }, 500);
  }
});
