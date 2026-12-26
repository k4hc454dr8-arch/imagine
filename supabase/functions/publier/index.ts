import { createClient } from "npm:@supabase/supabase-js@2";
import { connexion, envoyer, pourClient, pourLimite, pourPatron, pourSignalement, pret, retrouver } from "./courriel.ts";
import { remplaceTexte } from "./texte.ts";
import { epuise, vieDe } from "./vie.ts";
import { empreinte, envoisManquants, refus } from "./envois.ts";
import { alerte, type Controle, controle } from "./prix.ts";
import { joignable, masque } from "./contact.ts";
import { type Creneau, ecritMoment, ici, lisCreneau, occupes, qui, zone } from "./agenda.ts";

// Mise en ligne des projets, comptes clients et signalements.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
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
async function client(req: Request) {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const { data } = await db.auth.getUser(t);
  return data.user ?? null;
}
const UUID = /^[0-9a-f-]{36}$/i;

const NOMS_TYPES: Record<string, string> = { contact: "Contact", reservation: "Réservation", commande: "Commande", devis: "Demande de devis", inscription: "Inscription" };
const MOI = "https://k4hc454dr8-arch.github.io/imagine/";
// Continue en arrière-plan : une panne d'e-mail ne bloque jamais une commande
// deno-lint-ignore no-explicit-any
const ensuite = (f: () => Promise<unknown>) => { const p = f().catch((e) => console.error("sonnette", (e as Error).message)); (globalThis as any).EdgeRuntime?.waitUntil?.(p); };
async function quota(cible: string, max: number) {
  const { count } = await db.from("envois").select("id", { count: "exact", head: true }).eq("cible", cible).gte("created_at", new Date(Date.now() - 86400000).toISOString());
  if ((count ?? 0) >= max) return false;
  await db.from("envois").insert({ ip_hash: "sonnette", cible }).throwOnError();
  return true;
}
// Déjà un message non lu, signalé il y a moins de 2 h ? Alors pas de nouvel e-mail.
async function dejaPrevenu(message: number, de: string, echange: number) {
  const { count } = await db.from("echanges").select("id", { count: "exact", head: true }).eq("message_id", message).eq("de", de).eq("lu", false).lt("id", echange).gte("created_at", new Date(Date.now() - 7200000).toISOString());
  return (count ?? 0) > 0;
}
async function adresseAdmin() {
  const { data } = await db.from("clients").select("user_id").eq("admin", true).order("created_at").limit(1);
  return data?.[0] ? (await db.auth.admin.getUserById(data[0].user_id)).data.user?.email : undefined;
}
// Chaque boutique a sa part d'e-mails (place_email, dans la base) : une boutique inondée ne prend jamais celle des autres
async function placeEmail(projet: string, ip: string | null = null) {
  const { data, error } = await db.rpc("place_email", { p_projet: projet, p_ip: ip }); if (error) throw error;
  if (data === "ok") return true;
  if (data === "plein") {
    const { data: l } = await db.from("reglages").select("valeur").eq("cle", "limites").maybeSingle(), a = await adresseAdmin();
    if (a && await quota("alertes_pleines", 1)) { const m = pourLimite(Number(l?.valeur?.notifs_par_jour) || 70); await envoyer(a, m.sujet, m.html, m.text); }
  }
  return false;
}
// Un site d'après son adresse, même ancienne : une page restée ouverte pendant un changement d'adresse continue de marcher
// deno-lint-ignore no-explicit-any
async function siteOuvert(adresse: unknown, colonnes: string): Promise<any> {
  const lis = (q: string, v: string) => db.from("projects").select("suspendu,publie_html,actif_jusqua," + colonnes).eq(q, v).maybeSingle();
  // deno-lint-ignore no-explicit-any
  let p = (await lis("slug", String(adresse || ""))).data as any;
  if (!p) { const { data: v } = await db.from("adresses_anciennes").select("projet").eq("slug", String(adresse || "")).maybeSingle(); if (v) p = (await lis("id", v.projet)).data; }
  return p?.publie_html && !p.suspendu && Date.parse(p.actif_jusqua) > Date.now() ? p : null;
}
const FERME = { erreur: "Ce site n'est plus en ligne." };
const ANNULEE = { erreur: "Ce rendez-vous ou cette commande a été annulé. On ne peut plus le confirmer.", annulee: true };
// Confirmer ou faire avancer : en une seule fois, et jamais une demande annulée entre-temps
async function avance(message: number, etape?: string | null) {
  const { data, error } = await db.from("messages").update({ confirme_le: new Date().toISOString(), ...(etape ? { etape } : {}) }).eq("id", message).is("annule_le", null).select("id");
  if (error?.code === "IM001") return false; if (error) throw error; return !!data?.length;
}
const nomDe = (c: Record<string, string>) => (Object.entries(c ?? {}).find(([k, v]) => /^(pr[ée]nom|nom)/i.test(k) && v)?.[1] ?? "").slice(0, 60);
async function sonnePatron(projet: string, type: string, champs: Record<string, string>, texte: string | null, ip: string | null = null) {
  if (!pret()) return;
  const { data: p } = await db.from("projects").select("owner,title,publie_titre").eq("id", projet).maybeSingle();
  if (!p?.owner) return;
  const { data: c } = await db.from("clients").select("avertir").eq("user_id", p.owner).maybeSingle();
  if (c?.avertir === false) return;
  const { data: u } = await db.auth.admin.getUserById(p.owner);
  if (!u.user?.email || !(await placeEmail(projet, ip))) return;
  const m = pourPatron(NOMS_TYPES[type] ?? "Message", p.publie_titre || p.title || "votre site", nomDe(champs), texte === null ? champs : null, texte, MOI + "#messages");
  await envoyer(u.user.email, m.sujet, m.html, m.text);
}
async function sonneClient(message: number, texte: string) {
  if (!pret()) return;
  const { data: m } = await db.from("messages").select("project_id,type,champs,suivi,projects(slug,title,publie_titre)").eq("id", message).maybeSingle();
  const email = Object.values((m?.champs ?? {}) as Record<string, string>).map((x) => String(x).trim()).find((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && x.length <= 200);
  if (!m || !email || !(await placeEmail(m.project_id))) return;
  // deno-lint-ignore no-explicit-any
  const p = m.projects as any, { data: d } = await db.from("domaines").select("domaine").eq("projet", m.project_id).eq("etat", "actif").maybeSingle();
  const site = p?.publie_titre || p?.title || "Le site", c = pourClient(NOMS_TYPES[m.type] ?? "Message", site, texte, (d ? `https://${d.domaine}/` : `${MOI}s/?${p?.slug}`) + "#suivi=" + m.suivi);
  await envoyer(email, c.sujet, c.html, c.text, site);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    // Un caractère nul (copié-collé abîmé) ferait échouer l'enregistrement : on l'enlève partout
    const b = JSON.parse((await req.text()).replace(/(?<!\\)((?:\\\\)*)\\u0000/g, "$1"));
    if (b.message !== undefined && !Number.isSafeInteger(Number(b.message))) b.message = 0;

    // E-mail de connexion en français, avec un code à écrire dans l'appli
    if (b.action === "lien_connexion") {
      if (!pret()) return json({ repli: true });
      const email = String(b.email ?? "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ erreur: "Écrivez une adresse e-mail valide." }, 400);
      const { data: place, error: ep } = await db.rpc("place_code", { p_email: email, p_ip: await ipHash(req) }); if (ep) throw ep;
      if (place === "attends") return json({ erreur: "Un e-mail vient déjà de partir. Attendez une minute." }, 429);
      if (place === "trop") return json({ erreur: "Trop de demandes. Réessayez dans une heure." }, 429);
      if (place === "repli") return json({ repli: true });
      const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: "https://k4hc454dr8-arch.github.io/imagine/" } });
      if (error) throw error;
      const m = connexion(data.properties.email_otp, data.properties.action_link);
      try { await envoyer(email, m.sujet, m.html, m.text); } catch (e) { console.error(e); return json({ repli: true }); }
      return json({ ok: true, code: true });
    }

    // Où en est une création laissée en route ?
    if (b.action === "avance") {
      if (!UUID.test(b.id ?? "")) return json({ erreur: "Projet introuvable." }, 404);
      const { data: p } = await db.from("projects").select("edit_token,partiel,travail,html").eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token) return json({ erreur: "Projet introuvable." }, 404);
      return json({ fait: p.partiel?.length ?? 0, pret: !p.travail && !!p.html });
    }

    // Un visiteur ouvre un site
    if (b.action === "site") {
      const { data } = await db.from("projects").select("id,kind,publie_html,publie_titre,suspendu,actif_jusqua,mentions").eq("slug", String(b.slug || "")).maybeSingle();
      if (!data) { // ancienne adresse : elle mène à la nouvelle
        const { data: v } = await db.from("adresses_anciennes").select("projects(slug)").eq("slug", String(b.slug || "")).maybeSingle(), n = (v?.projects as unknown as { slug?: string } | null)?.slug;
        if (n) return json({ ailleurs: n });
      }
      if (!data?.publie_html) return json({ erreur: "Ce site n'existe pas ou n'est plus en ligne." }, 404);
      if (data.suspendu) return json({ erreur: "Ce site a été suspendu." }, 403);
      if (!(Date.parse(data.actif_jusqua) > Date.now())) return json({ erreur: "Ce site est en pause." }, 403);
      return json({ html: data.publie_html, titre: data.publie_titre, appli: data.kind === "appli", mentions: data.mentions, vie: await vieDe(db, data.id) });
    }

    // Le site déjà ouvert vérifie de temps en temps s'il y a une annonce ou une rupture
    if (b.action === "vie") {
      const { data } = await db.from("projects").select("id").eq("slug", String(b.slug || "")).not("publie_html", "is", null).maybeSingle();
      return json(data ? await vieDe(db, data.id) : { annonces: [], ruptures: [] });
    }

    // Les moments déjà réservés, pour que chaque visiteur voie le même agenda
    if (b.action === "agenda") {
      const p = await siteOuvert(b.slug, "id,fuseau"); if (!p) return json(FERME, 404);
      return json({ occupes: await occupes(db, p.id, b.du, b.au, zone(p.fuseau)) });
    }

    // Quel site afficher pour ce nom de domaine ?
    if (b.action === "adresse") {
      let id: string | null = null;
      if (b.domaine) { const { data } = await db.from("domaines").select("projet").eq("domaine", String(b.domaine).toLowerCase().slice(0, 80)).in("etat", ["dns", "actif"]).maybeSingle(); id = data?.projet ?? null; if (!id) return json({ erreur: "Ce site n'est pas encore en ligne." }, 404); }
      const q = db.from("projects").select("slug,publie_titre,publie_html").not("publie_html", "is", null);
      const { data } = await (id ? q.eq("id", id) : q.eq("slug", String(b.slug || ""))).maybeSingle();
      const h = data?.publie_html ?? "", m = h.match(/<meta[^>]*name=["']description["'][^>]*>/i)?.[0].match(/content=(["'])(.*?)\1/i)?.[2] ?? "";
      const lisible = m.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_: string, x: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " }[x]!)), photo = h.match(/https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/photos\/(?!cartes)[\w\/.-]+\.jpg/i)?.[0];
      return data ? json({ slug: data.slug, titre: data.publie_titre, description: lisible.slice(0, 200), image: photo }) : json({ erreur: "Ce site n'est pas en ligne." }, 404);
    }

    if (b.action === "signaler") {
      const motif = String(b.motif || "").trim().slice(0, 1000), slug = String(b.slug || "").slice(0, 40);
      if (motif.length < 5) return json({ erreur: "Expliquez le problème en quelques mots." }, 400);
      const { data: p } = await db.from("projects").select("id,title,publie_titre").eq("slug", slug).maybeSingle();
      if (!p) return json({ erreur: "Site introuvable." }, 404);
      const h = await ipHash(req);
      const { count } = await db.from("signalements").select("id", { count: "exact", head: true }).eq("ip_hash", h).gte("created_at", new Date(Date.now() - 86400000).toISOString());
      if ((count ?? 0) >= 5) return json({ erreur: "Vous avez déjà envoyé plusieurs signalements aujourd'hui." }, 429);
      await db.from("signalements").insert({ slug, motif, ip_hash: h }).throwOnError();
      ensuite(async () => {
        const a = pret() ? await adresseAdmin() : undefined; if (!a || !(await quota("signalement:" + slug, 3)) || !(await quota("signalements", 15))) return;
        const m = pourSignalement(p.publie_titre || p.title || slug, motif, `${MOI}s/?${slug}`); await envoyer(a, m.sujet, m.html, m.text);
      });
      return json({ ok: true });
    }

    // Un visiteur envoie un message, une réservation ou une commande au propriétaire du site
    if (b.action === "message") {
      const p = await siteOuvert(b.slug, "id,fuseau"); if (!p) return json(FERME, 404);
      const champs: Record<string, string> = {};
      for (const [k, v] of Object.entries(b.champs && typeof b.champs === "object" ? b.champs : {}).slice(0, 30)) {
        const cle = String(k).trim().slice(0, 80);
        let val = (typeof v === "string" ? v : Array.isArray(v) ? v.map((x) => typeof x === "object" ? Object.values(x ?? {}).join(" · ") : String(x)).join("\n") : v && typeof v === "object" ? Object.values(v).join(" · ") : String(v ?? "")).trim().slice(0, 3000);
        // Jamais de mot de passe ni de carte bancaire
        if (/mot de passe|password|passwd|cvv|cvc|cryptogramme|num[ée]ro de carte|card.?number|iban/i.test(cle)) continue;
        val = masque(val);
        if (cle && val) champs[cle] = val;
      }
      if (!Object.keys(champs).length) return json({ erreur: "Le message est vide." }, 400);
      if (JSON.stringify(champs).length > 12000) return json({ erreur: "Votre message est trop long. Raccourcissez-le." }, 400);
      // Même envoi répété après une coupure : la demande est déjà là, on rend sa clé sans en créer une deuxième
      const cle = UUID.test(b.cle ?? "") ? b.cle as string : null;
      const dejaLa = async () => cle ? (await db.from("messages").select("suivi").eq("project_id", p.id).eq("cle", cle).maybeSingle()).data?.suivi as string | undefined : undefined;
      const deja = await dejaLa(); if (deja) return json({ ok: true, suivi: deja });
      if (b.type === "commande" || b.type === "reservation") {
        const nom = epuise(champs, (await vieDe(db, p.id)).ruptures);
        if (nom) return json({ erreur: `« ${nom} » n'est plus disponible pour le moment. Choisissez autre chose.`, epuise: nom }, 409);
      }
      const h = await ipHash(req), depuis = new Date(Date.now() - 86400000).toISOString();
      let type = ["contact", "reservation", "commande", "devis", "inscription"].includes(b.type) ? b.type : "message";

      // Le client annule : c'est SA demande qui change d'état. Il le prouve avec la clé gardée sur son téléphone.
      if (type === "reservation" && b.libere) {
        const cles = (Array.isArray(b.jetons) ? b.jetons : []).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 50), debut = String(b.libere.debut ?? "").slice(0, 16);
        const { data: m } = cles.length && /^[\dT:-]{16}$/.test(debut) ? await db.from("messages").select("id,suivi,champs,etat,creneaux!inner(avec,debut)").eq("project_id", p.id).in("suivi", cles).eq("creneaux.debut", debut).eq("creneaux.avec", qui(b.libere.avec)).order("id", { ascending: false }).limit(20) : { data: [] };
        const mien = m?.find((x) => x.etat !== "annulee") ?? m?.[0];
        if (mien?.etat === "terminee") return json({ erreur: "Ce rendez-vous est déjà terminé." }, 409);
        if (mien) {
          const { data: fait } = await db.from("messages").update({ annule_le: new Date().toISOString(), annule_par: "client", supprime_le: null, lu: false }).eq("id", mien.id).neq("etat", "terminee").is("annule_le", null).select("id").throwOnError();
          if (fait?.length) ensuite(() => sonnePatron(p.id, type, { "❌ Annulé par le client": "Son heure est de nouveau libre.", ...mien.champs }, null, h));
          return json({ ok: true, suivi: mien.suivi });
        }
        // Clé perdue : on ne peut pas prouver que c'est lui. Le commerçant reçoit une demande à vérifier, rien ne bouge dans l'agenda.
        type = "contact"; champs["À vérifier"] = "Demande d'annulation" + (debut ? " pour le " + debut.replace("T", " à ") : "") + ", envoyée depuis un autre téléphone";
      }
      // Sans téléphone ni e-mail, personne ne pourrait prévenir ce client
      if (["commande", "reservation", "devis"].includes(type) && !joignable(champs)) return json({ erreur: "Indiquez un numéro de téléphone ou un e-mail, pour qu'on puisse vous répondre.", contact: true }, 400);

      // Limites propres à chaque boutique. Au-delà, on accepte à part (« douteux ») plutôt que de refuser un vrai client.
      // deno-lint-ignore no-explicit-any
      const combien = async (f: (q: any) => any) => (await f(db.from("messages").select("id", { count: "exact", head: true }).gte("created_at", depuis))).count ?? 0;
      // deno-lint-ignore no-explicit-any
      const [ici1, partout, tot] = await Promise.all([combien((q: any) => q.eq("ip_hash", h).eq("project_id", p.id)), combien((q: any) => q.eq("ip_hash", h)), combien((q: any) => q.eq("project_id", p.id))]);
      if (ici1 >= 60 || partout >= 200 || tot >= 1000 || (tot >= 300 && ici1 >= 3)) return json({ erreur: "Trop d'envois aujourd'hui. Réessayez demain." }, 429);
      const douteux = ici1 >= 20 || tot >= 300;
      let c: Controle | null = controle(type, champs, p.publie_html);
      let suivi: string;
      if (b.creneau && type === "reservation") {
        const r: Creneau | string = lisCreneau(b.creneau, zone(p.fuseau)); if (typeof r === "string") return json({ erreur: r }, 400);
        ecritMoment(champs, r);
        // Une même connexion ne peut pas remplir l'agenda à elle seule
        const { count: pris } = await db.from("messages").select("id,creneaux!inner(id)", { count: "exact", head: true }).eq("project_id", p.id).eq("ip_hash", h).is("annule_le", null).gte("created_at", depuis);
        if ((pris ?? 0) >= 6) return json({ erreur: "Vous avez déjà réservé plusieurs moments aujourd'hui. Contactez directement le propriétaire." }, 429);
        // Un nom que le site ne connaît pas : la demande passe, mais le commerçant est prévenu
        if (r.avec && !p.publie_html.normalize("NFC").toLowerCase().includes(r.avec)) c = { etat: "suspect", recu: 0, note: "Cette réservation est pour un nom absent de votre site. Vérifiez avant de confirmer." };
        const { data, error } = await db.rpc("reserver", { p_projet: p.id, p_type: type, p_champs: champs, p_ip: h, p_controle: c, p_avec: r.avec, p_debut: r.debut, p_duree: r.duree });
        if (error) throw error;
        if (!data) {
          // Le premier envoi a pu passer pendant qu'on attendait : c'est peut-être sa propre réservation
          const { data: l } = await db.from("messages").select("suivi,champs").eq("project_id", p.id).eq("ip_hash", h).eq("type", type).is("supprime_le", null).gte("created_at", new Date(Date.now() - 600000).toISOString()).limit(20), mien = cle && l?.find((x) => JSON.stringify(x.champs) === JSON.stringify(champs));
          if (mien) return json({ ok: true, suivi: mien.suivi });
          return json({ erreur: r.avec ? "Ce créneau vient d'être réservé par quelqu'un d'autre. Choisissez-en un autre." : "Ce créneau n'est plus libre sans préférence. Choisissez avec qui, si le site le propose, ou une autre heure.", pris: true }, 409);
        }
        if (cle || douteux) await db.from("messages").update({ ...(cle ? { cle } : {}), douteux }).eq("suivi", data);
        suivi = data;
      } else {
        // Le site a un agenda, mais cette demande n'y est pas passée : l'heure n'est pas bloquée
        if (type === "reservation" && !c && /\bcreneau\b/.test(p.publie_html)) c = { etat: "suspect", recu: 0, note: "Cette demande n'a pas bloqué d'heure dans l'agenda. Vérifiez que le moment est libre." };
        const { data: neuf, error } = await db.from("messages").insert({ project_id: p.id, type, champs, ip_hash: h, controle: c, cle, douteux }).select("suivi").single();
        if (error?.code === "23505") { const s = await dejaLa(); if (s) return json({ ok: true, suivi: s }); }
        if (error) throw error;
        suivi = neuf.suivi;
      }
      const mot = alerte(c);
      // Rafale : une seule alerte toutes les deux heures au lieu d'un e-mail par envoi
      ensuite(async () => { if (douteux) { const { count } = await db.from("envois").select("id", { count: "exact", head: true }).eq("cible", "rafale:" + p.id).gte("created_at", new Date(Date.now() - 7200000).toISOString()); if (count) return; await db.from("envois").insert({ ip_hash: "sonnette", cible: "rafale:" + p.id }); }
        await sonnePatron(p.id, type, { ...(douteux ? { "⚠️ Beaucoup d'envois": "Votre site reçoit une rafale de messages. Regardez-les dans Imagine, à part." } : {}), ...(mot ? { "⚠️ Attention": mot } : {}), ...champs }, null, h); });
      return json({ ok: true, suivi }); // clé secrète du client pour retrouver sa discussion
    }

    // Le client a changé de téléphone ou vidé son navigateur : on lui renvoie ses liens privés par e-mail.
    // Même réponse que l'adresse soit connue ou non, pour ne rien révéler.
    if (b.action === "suivi_retrouver") {
      const email = String(b.email ?? "").trim().toLowerCase(), h = await ipHash(req), heure = new Date(Date.now() - 3600000).toISOString();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ erreur: "Écrivez une adresse e-mail valide." }, 400);
      const p = await siteOuvert(b.slug, "id,slug,title,publie_titre,fuseau"); if (!p) return json(FERME, 404);
      if (!pret()) return json({ erreur: "Ce service n'est pas disponible pour le moment." }, 503);
      const { count: a } = await db.from("envois").select("id", { count: "exact", head: true }).eq("cible", "suivi:" + email).gte("created_at", heure);
      const { count: c } = await db.from("envois").select("id", { count: "exact", head: true }).eq("ip_hash", h).gte("created_at", heure);
      if ((a ?? 0) >= 3 || (c ?? 0) >= 15) return json({ erreur: "Trop de demandes. Réessayez dans une heure." }, 429);
      await db.from("envois").insert({ ip_hash: h, cible: "suivi:" + email }).throwOnError();
      const { data: l } = await db.from("messages").select("suivi,type,champs,created_at").eq("project_id", p.id).order("id", { ascending: false }).limit(1000);
      const miens = (l ?? []).filter((m) => Object.values(m.champs ?? {}).some((x) => typeof x === "string" && x.trim().toLowerCase() === email)).slice(0, 5);
      if (miens.length) {
        const { data: d } = await db.from("domaines").select("domaine").eq("projet", p.id).eq("etat", "actif").maybeSingle();
        const base = d ? `https://${d.domaine}/` : `https://k4hc454dr8-arch.github.io/imagine/s/?${p.slug}`;
        const NOMS: Record<string, string> = { contact: "Contact", reservation: "Réservation", commande: "Commande", devis: "Devis", inscription: "Inscription" };
        const m = retrouver(p.publie_titre || p.title || "ce site", miens.map((x) => ({ quoi: NOMS[x.type] ?? "Message", quand: new Date(x.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: zone(p.fuseau) }), lien: `${base}#suivi=${x.suivi}` })));
        await envoyer(email, m.sujet, m.html, m.text);
      }
      return json({ ok: true });
    }

    // Le client suit sa demande et discute avec le propriétaire, grâce à sa clé secrète
    if (b.action === "suivi" || b.action === "suivi_ecrire") {
      const cles = (Array.isArray(b.jetons) ? b.jetons : [b.jeton]).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 20);
      const p = await siteOuvert(b.slug, "id"); if (!p) return json(FERME, 404);
      if (!cles.length) return json({ demandes: [] });
      const { data: l } = await db.from("messages").select("id,suivi,type,champs,created_at,confirme_le,etape,etat,annule_le,annule_par").eq("project_id", p.id).in("suivi", cles).order("id", { ascending: false });
      if (!l?.length) return b.action === "suivi" ? json({ demandes: [] }) : json({ erreur: "Cette discussion n'existe plus." }, 404);
      if (b.action === "suivi_ecrire") {
        const texte = String(b.texte ?? "").trim().slice(0, 1000); if (!texte) return json({ erreur: "Écrivez un message." }, 400);
        const { count } = await db.from("echanges").select("id", { count: "exact", head: true }).eq("message_id", l[0].id).eq("de", "client").gte("created_at", new Date(Date.now() - 86400000).toISOString());
        if ((count ?? 0) >= 40) return json({ erreur: "Trop de messages aujourd'hui. Réessayez demain." }, 429);
        const { data: e } = await db.from("echanges").insert({ message_id: l[0].id, de: "client", texte }).select("id").single().throwOnError();
        ensuite(async () => { if (!(await dejaPrevenu(l[0].id, "client", e!.id))) await sonnePatron(p.id, l[0].type, l[0].champs, texte, await ipHash(req)); });
        // Demande mise à la corbeille : la réponse du client la fait revenir, dans le même état (annulée reste annulée)
        await db.from("messages").update({ supprime_le: null, lu: false }).eq("id", l[0].id).not("supprime_le", "is", null).throwOnError();
        return json({ ok: true });
      }
      const { data: e } = await db.from("echanges").select("id,message_id,de,texte,lu,auto,created_at").in("message_id", l.map((m) => m.id)).order("id").limit(1000);
      if (b.vu) await db.from("echanges").update({ lu: true }).in("message_id", l.map((m) => m.id)).eq("de", "patron").eq("lu", false);
      return json({ demandes: l.map(({ id, ...m }) => ({ ...m, echanges: (e ?? []).filter((x) => x.message_id === id).map(({ message_id: _, ...x }) => x) })) });
    }

    // L'employé écrit au client, confirme ou fait avancer une demande (appel interne, avec une clé secrète)
    if (b.action === "employe") {
      const { data: r } = await db.from("reglages").select("valeur").eq("cle", "essai_domaine").maybeSingle();
      if (!r?.valeur?.jeton || r.valeur.jeton !== b.jeton) return json({ erreur: "Interdit." }, 403);
      const { data: m } = await db.from("messages").select("id").eq("id", Number(b.message) || 0).eq("project_id", b.projet).maybeSingle(), texte = String(b.texte ?? "").trim().slice(0, 1000);
      if (!m) return json({ erreur: "Demande introuvable." }, 404);
      // Seul, l'employé ne confirme jamais une commande dont le compte n'est pas juste, même si l'IA le lui dit
      if (b.confirme && b.auto === true) { const { data: x } = await db.from("messages").select("type,controle,douteux").eq("id", m.id).single(); if (x?.douteux || (x?.controle ? x.controle.etat !== "ok" : x?.type === "commande")) return json({ erreur: "Le total de cette commande est à vérifier." }, 409); }
      if ((b.confirme || b.etape) && !(await avance(m.id, b.etape))) return json(ANNULEE, 409);
      if (texte) {
        const { data: e } = await db.from("echanges").insert({ message_id: m.id, de: "patron", texte, auto: b.auto === true }).select("id").single().throwOnError();
        ensuite(async () => { if (b.confirme || b.etape || !(await dejaPrevenu(m.id, "patron", e!.id))) await sonneClient(m.id, texte); });
      }
      return json({ ok: true });
    }

    const user = await client(req);

    // Code pour connecter l'appli de l'écran d'accueil : donné seulement à une personne déjà connectée, pour son propre compte
    if (b.action === "code_appli") {
      if (!user?.email) return json({ erreur: "Reconnectez-vous.", connexion: true }, 401);
      const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email: user.email });
      if (error) throw error;
      return json({ code: data.properties.email_otp });
    }

    // La cloche : recevoir ou non un e-mail à chaque demande
    if (b.action === "cloche") {
      if (!user) return json({ erreur: "Reconnectez-vous.", connexion: true }, 401);
      if (typeof b.oui === "boolean") await db.from("clients").upsert({ user_id: user.id, avertir: b.oui }, { onConflict: "user_id" }).throwOnError();
      const { data: c } = await db.from("clients").select("avertir").eq("user_id", user.id).maybeSingle();
      return json({ oui: c?.avertir !== false, email: user.email });
    }

    // Le propriétaire lit, marque comme lus ou supprime ses messages
    if (b.action === "messages" || b.action === "lus" || ["supprimer_message", "restaurer_message", "confirmer_message", "repondre_message", "etape_message"].includes(b.action)) {
      const l = (Array.isArray(b.projets) ? b.projets : []).filter((x: { id?: string; token?: string }) => UUID.test(x?.id ?? "") && x?.token).slice(0, 50);
      const titres = new Map<string, string>();
      if (l.length) {
        const { data } = await db.from("projects").select("id,title,edit_token,owner").in("id", l.map((x: { id: string }) => x.id));
        for (const p of data ?? []) if (!p.owner && l.some((x: { id: string; token: string }) => x.id === p.id && x.token === p.edit_token)) titres.set(p.id, p.title ?? "Mon projet");
      }
      if (user) {
        const { data } = await db.from("projects").select("id,title").eq("owner", user.id).limit(100);
        for (const p of data ?? []) titres.set(p.id, p.title ?? "Mon projet");
      }
      const ids = [...titres.keys()];
      if (!ids.length) return json({ messages: [], non_lus: 0 });
      if (b.action === "supprimer_message") {
        // Trois raisons : « annuler » (le client est prévenu), « fait » (c'est terminé, on range), « faux » (fausse demande, sans e-mail)
        const { data: m } = await db.from("messages").select("id,type,etat,suivi,champs,projects(publie_titre,title,fuseau),creneaux(fin,libre)").eq("id", Number(b.message) || 0).in("project_id", ids).maybeSingle();
        if (!m) return json({ erreur: "Message introuvable." }, 404);
        // deno-lint-ignore no-explicit-any
        const x = m as any, h = new Date().toISOString(), avenir = (x.creneaux ?? []).some((c: any) => !c.libre && c.fin.slice(0, 16) > ici(new Date(), zone(x.projects?.fuseau))), vive = (m.type === "commande" || m.type === "reservation") && !["annulee", "terminee"].includes(m.etat);
        // Un rendez-vous à venir n'est jamais juste « rangé » : il est annulé, et le client le voit
        const motif = vive ? (["annuler", "fait", "faux"].includes(b.motif) ? b.motif : avenir ? "annuler" : "") : "";
        const { data: fait } = await db.from("messages").update({ supprime_le: h, ...(motif === "annuler" || motif === "faux" ? { annule_le: h, annule_par: "patron" } : motif === "fait" ? { etape: "terminee" } : {}) }).eq("id", m.id).eq("etat", m.etat).select("id").throwOnError();
        if (!fait?.length) return json({ erreur: "Cette demande vient de changer. Rechargez la page." }, 409);
        if (motif === "annuler") {
          const nom = nomDe(m.champs as Record<string, string>), texte = String(b.texte ?? "").trim().slice(0, 1000) || `Bonjour${nom ? " " + nom : ""}, nous sommes désolés : votre ${m.type === "commande" ? "commande" : "réservation"} est annulée. Répondez-nous ici pour trouver une autre solution.`;
          await db.from("echanges").insert({ message_id: m.id, de: "patron", texte }).throwOnError();
          if (b.sans_mail !== true) ensuite(() => sonneClient(m.id, texte));
        }
        return json({ ok: true, annulee: motif === "annuler" || motif === "faux" });
      }
      if (b.action === "restaurer_message") {
        const { data: m } = await db.from("messages").update({ supprime_le: null }).eq("id", Number(b.message) || 0).in("project_id", ids).select("id,etat,annule_par").maybeSingle().throwOnError();
        if (!m) return json({ erreur: "Message introuvable." }, 404);
        if (m.etat !== "annulee") return json({ ok: true, pris: false, etat: m.etat });
        if (m.annule_par === "client") return json({ ok: true, pris: false, etat: "annulee", par: "client" });
        const { data: repris, error } = await db.rpc("reprendre_creneau", { p_message: m.id }); if (error) throw error;
        return json({ ok: true, pris: repris === false, etat: repris === false ? "annulee" : "demandee" });
      }
      if (b.action === "repondre_message") {
        const texte = String(b.texte ?? "").trim().slice(0, 1000); if (!texte) return json({ erreur: "Écrivez un message." }, 400);
        const { data: m } = await db.from("messages").select("id").eq("id", Number(b.message) || 0).in("project_id", ids).maybeSingle();
        if (!m) return json({ erreur: "Message introuvable." }, 404);
        const { count } = await db.from("echanges").select("id", { count: "exact", head: true }).eq("message_id", m.id).eq("de", "patron").gte("created_at", new Date(Date.now() - 86400000).toISOString());
        if ((count ?? 0) >= 100) return json({ erreur: "Trop de messages aujourd'hui dans cette discussion." }, 429);
        const { data: e } = await db.from("echanges").insert({ message_id: m.id, de: "patron", texte }).select("id,de,texte,lu,created_at").single().throwOnError();
        if (b.sans_mail !== true) ensuite(async () => { if (!(await dejaPrevenu(m.id, "patron", e!.id))) await sonneClient(m.id, texte); });
        return json({ ok: true, echange: e });
      }
      if (b.action === "confirmer_message") {
        const { data: m } = await db.from("messages").select("id").eq("id", Number(b.message) || 0).in("project_id", ids).maybeSingle();
        if (!m) return json({ erreur: "Message introuvable." }, 404);
        if (b.oui === false) { await db.from("messages").update({ confirme_le: null, etape: null }).eq("id", m.id).is("annule_le", null).throwOnError(); return json({ ok: true }); }
        // Double clic, ou deux téléphones : le client ne reçoit qu'une confirmation
        const { data: neuve } = await db.from("messages").update({ confirme_le: new Date().toISOString() }).eq("id", m.id).is("annule_le", null).is("confirme_le", null).select("id").throwOnError();
        if (!neuve?.length) { const { data: x } = await db.from("messages").select("etat").eq("id", m.id).maybeSingle(); return x?.etat === "annulee" ? json(ANNULEE, 409) : json({ ok: true, deja: true }); }
        // Le message au client part seulement une fois la confirmation notée
        const texte = String(b.texte ?? "").trim().slice(0, 1000); if (!texte) return json({ ok: true });
        const { data: e } = await db.from("echanges").insert({ message_id: m.id, de: "patron", texte }).select("id,de,texte,lu,created_at").single().throwOnError();
        if (b.sans_mail !== true) ensuite(() => sonneClient(m.id, texte));
        return json({ ok: true, echange: e });
      }
      if (b.action === "etape_message") {
        if (!["prete", "terminee", null].includes(b.etape)) return json({ erreur: "Étape inconnue." }, 400);
        const { data: m } = await db.from("messages").select("id").eq("id", Number(b.message) || 0).in("project_id", ids).maybeSingle();
        if (!m) return json({ erreur: "Message introuvable." }, 404);
        if (b.etape === null) { await db.from("messages").update({ etape: null }).eq("id", m.id).is("annule_le", null).throwOnError(); return json({ ok: true }); }
        return await avance(m.id, b.etape) ? json({ ok: true }) : json(ANNULEE, 409);
      }
      if (b.action === "lus") {
        await db.from("messages").update({ lu: true }).in("project_id", ids).eq("lu", false).lte("id", Number(b.jusqua) || 0);
        const { data: l } = await db.from("echanges").select("id,messages!inner(project_id)").in("messages.project_id", ids).eq("de", "client").eq("lu", false).lte("id", Number(b.echange) || 0).limit(200);
        if (l?.length) await db.from("echanges").update({ lu: true }).in("id", l.map((x) => x.id));
        return json({ ok: true });
      }
      const { count } = await db.from("messages").select("id", { count: "exact", head: true }).in("project_id", ids).eq("lu", false).is("supprime_le", null);
      const { count: rep } = await db.from("echanges").select("id,messages!inner(project_id,supprime_le)", { count: "exact", head: true }).in("messages.project_id", ids).is("messages.supprime_le", null).eq("de", "client").eq("lu", false);
      const nonLus = (count ?? 0) + (rep ?? 0);
      if (b.compte) return json({ non_lus: nonLus });
      // Par paquets de 100 : « avant » donne la suite, plus ancienne
      const avant = Number(b.avant) || 0, q = db.from("messages").select("id,project_id,type,champs,lu,created_at,confirme_le,etape,gere_decision,gere_note,supprime_le,suivi,controle,etat,annule_le,annule_par,douteux,projects(slug),creneaux(libre,fin)").in("project_id", ids);
      const { data } = await (avant ? q.lt("id", avant) : q).order("id", { ascending: false }).limit(100).throwOnError();
      const { data: e } = data?.length ? await db.from("echanges").select("id,message_id,de,texte,lu,auto,created_at").in("message_id", data.map((m) => m.id)).order("id", { ascending: false }).limit(1000) : { data: [] };
      // deno-lint-ignore no-explicit-any
      return json({ non_lus: nonLus, suite: data?.length === 100, messages: (data ?? []).map(({ projects, creneaux, ...m }: any) => ({ ...m, heure_libre: m.etat === "annulee" && !!creneaux?.length, slug: projects?.slug, site: titres.get(m.project_id), echanges: (e ?? []).filter((x) => x.message_id === m.id).reverse() })) });
    }

    // Ce que la personne peut encore faire (affiché dans l'appli)
    if (b.action === "droits") {
      if (!user) { const { data } = await db.from("reglages").select("valeur").eq("cle", "tarif").single(); return json({ connecte: false, tarif: data?.valeur }); }
      const { data, error } = await db.rpc("droits", { p_user: user.id, p_project: UUID.test(b.id ?? "") ? b.id : null });
      if (error) throw error;
      const { data: p } = UUID.test(b.id ?? "") ? await db.from("projects").select("sans_envoi,sans_envoi_motif,html").eq("id", b.id).eq("owner", user.id).maybeSingle() : { data: null };
      return json({ connecte: true, ...data, sans_envoi: !!p?.sans_envoi && refus(p) === null });
    }

    if (b.action === "mes_projets") {
      if (!user) return json({ erreur: "Reconnectez-vous.", deconnecte: true }, 401);
      // Rattache au compte les projets créés sur ce téléphone avant la connexion
      const l = Array.isArray(b.projets) ? b.projets.slice(0, 50) : [];
      for (const x of l) {
        if (UUID.test(x?.id) && x?.token) await db.from("projects").update({ owner: user.id }).eq("id", x.id).eq("edit_token", String(x.token)).is("owner", null);
      }
      const { data } = await db.from("projects").select("id,edit_token,title,kind,slug,updated_at").eq("owner", user.id).not("html", "is", null).order("updated_at", { ascending: false }).limit(50);
      const { data: c } = await db.from("projects").select("id,edit_token,prompt,partiel").eq("owner", user.id).is("html", null).not("travail", "is", null).order("created_at", { ascending: false }).limit(5);
      const cours = (c ?? []).map((p) => ({ id: p.id, token: p.edit_token, idee: String(p.prompt ?? "").slice(0, 600), fait: p.partiel?.length ?? 0 }));
      return json({ email: user.email, cours, projets: (data ?? []).map((p) => ({ id: p.id, token: p.edit_token, title: p.title, kind: p.kind, slug: p.slug, date: Date.parse(p.updated_at) })) });
    }

    // Le propriétaire remplit ses prix et ses infos : on change seulement les valeurs du bloc « fiche », sans IA
    if (b.action === "fiche") {
      if (!UUID.test(b.id ?? "")) return json({ erreur: "Projet introuvable." }, 404);
      if (!user) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);
      const { data: p } = await db.from("projects").select("id,owner,html,publie_html,suspendu,travail,updated_at").eq("id", b.id).maybeSingle();
      if (!p?.html || p.owner !== user.id) return json({ erreur: "Projet introuvable." }, 404);
      if (p.suspendu) return json({ erreur: "Ce site a été suspendu." }, 403);
      if (p.travail) return json({ erreur: "Un changement est en cours. Attendez qu'il soit fini." }, 409);
      const bloc = p.html.match(/(<script[^>]*\bid=["']fiche["'][^>]*>)([\s\S]*?)(<\/script>)/i);
      // deno-lint-ignore no-explicit-any
      let f: any; try { f = JSON.parse(bloc![2]); } catch { return json({ erreur: "Ce site n'a pas de fiche à remplir." }, 409); }
      const v = b.valeurs && typeof b.valeurs === "object" ? b.valeurs as Record<string, unknown> : {};
      for (const s of f.sections ?? []) for (const c of s.champs ?? []) {
        if (!Object.hasOwn(v, c.cle)) continue;
        let t = String(v[c.cle] ?? "").replace(/\r/g, "").trim().slice(0, c.type === "long" ? 600 : 200);
        if (c.type !== "long") t = t.replace(/\s+/g, " ");
        if (c.type === "prix" && t) {
          t = t.replace(/\s|€|euros?/gi, "").replace(".", ",");
          if (!/^\d{1,6}(,\d{1,2})?$/.test(t)) return json({ erreur: `Le prix de « ${c.label} » n'est pas bon. Écrivez par exemple 25 ou 25,50.`, champ: c.cle }, 400);
        }
        if (c.type === "email" && t && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return json({ erreur: "Vérifiez l'adresse e-mail.", champ: c.cle }, 400);
        if (c.type === "tel" && t && !/^\+?[\d .()-]{8,20}$/.test(t)) return json({ erreur: "Vérifiez le numéro de téléphone.", champ: c.cle }, 400);
        c.valeur = t;
      }
      const html = p.html.replace(bloc![0], () => bloc![1] + JSON.stringify(f).replace(/</g, "\\u003c") + bloc![3]);
      // Un site en ligne et à jour reste à jour ; s'il avait d'autres changements en attente, on ne les publie pas
      const enLigne = !!p.publie_html && p.publie_html === p.html, h = new Date().toISOString();
      if (html !== p.html) {
        const { data: fait } = await db.from("projects").update({ html, updated_at: h, ...(enLigne ? { publie_html: html, publie_le: h } : {}) }).eq("id", p.id).eq("updated_at", p.updated_at).is("travail", null).select("id").maybeSingle();
        if (!fait) return json({ erreur: "Le site a changé entre-temps. Rechargez la page." }, 409);
      }
      return json({ ok: true, en_ligne: enLigne, attente: !!p.publie_html && !enLigne });
    }

    // Changer un texte touché dans l'aperçu, mot pour mot et sans IA
    if (b.action === "texte") {
      if (!UUID.test(b.id ?? "")) return json({ erreur: "Projet introuvable." }, 404);
      if (!user) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);
      const avant = String(b.avant ?? "").replace(/\s+/g, " ").trim(), apres = String(b.apres ?? "").replace(/\s+/g, " ").trim().slice(0, 1500);
      if (!avant || avant.length > 1500 || !apres) return json({ erreur: "Écrivez le nouveau texte." }, 400);
      const { data: p } = await db.from("projects").select("id,owner,html,publie_html,suspendu,travail,updated_at").eq("id", b.id).maybeSingle();
      if (!p?.html || p.owner !== user.id || p.suspendu) return json({ erreur: "Projet introuvable." }, 404);
      if (p.travail) return json({ erreur: "Un changement est en cours. Attendez qu'il soit fini." }, 409);
      const r = remplaceTexte(p.html, avant, apres);
      if (r.fiche) return json({ fiche: r.fiche });
      if (!r.fois) return json({ ia: true });
      const enLigne = !!p.publie_html && p.publie_html === p.html, h = new Date().toISOString();
      const { data: fait } = await db.from("projects").update({ html: r.html, updated_at: h, ...(enLigne ? { publie_html: r.html, publie_le: h } : {}) }).eq("id", p.id).eq("updated_at", p.updated_at).is("travail", null).select("id").maybeSingle();
      if (!fait) return json({ erreur: "Le site a changé entre-temps. Rechargez la page." }, 409);
      return json({ ok: true, fois: r.fois, en_ligne: enLigne, attente: !!p.publie_html && !enLigne });
    }

    // Qui édite le site : affiché aux visiteurs dans « Infos »
    if (b.action === "mentions") {
      if (!UUID.test(b.id ?? "")) return json({ erreur: "Projet introuvable." }, 404);
      if (!user) return json({ erreur: "Connectez-vous pour continuer.", connexion: true }, 401);
      const { data: p } = await db.from("projects").select("mentions").eq("id", b.id).eq("owner", user.id).maybeSingle();
      if (!p) return json({ erreur: "Projet introuvable." }, 404);
      if (!b.valeurs) return json({ mentions: p.mentions });
      if (b.valeurs.particulier === true) { const m = { particulier: true }; await db.from("projects").update({ mentions: m }).eq("id", b.id).throwOnError(); return json({ mentions: m }); }
      const v = (k: string) => String(b.valeurs?.[k] ?? "").replace(/[<>\p{Cc}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 200), m = { nom: v("nom"), adresse: v("adresse"), contact: v("contact"), siret: v("siret").replace(/\s/g, "") };
      if (!m.nom || !m.adresse || !m.contact) return json({ erreur: "Indiquez votre nom, votre adresse et un moyen de vous joindre." }, 400);
      if (m.siret && !/^\d{14}$/.test(m.siret)) return json({ erreur: "Le SIRET doit avoir 14 chiffres." }, 400);
      await db.from("projects").update({ mentions: m }).eq("id", b.id).throwOnError();
      return json({ mentions: m });
    }

    if (b.action === "publier" || b.action === "retirer") {
      if (!UUID.test(b.id)) return json({ erreur: "Projet introuvable." }, 404);
      const { data: p } = await db.from("projects").select("id,edit_token,html,title,status,slug,suspendu,owner,travail,actif_jusqua,fuseau,sans_envoi,sans_envoi_motif,updated_at,publie_html,mentions").eq("id", b.id).maybeSingle();
      if (!p || p.edit_token !== b.token) return json({ erreur: "Projet introuvable." }, 404);
      if (b.action === "retirer") {
        if (p.owner && p.owner !== user?.id) return json({ erreur: "Reconnectez-vous.", connexion: true }, 401);
        await db.from("projects").update({ publie_html: null, publie_le: null }).eq("id", p.id);
        return json({ ok: true });
      }
      if (!user) return json({ erreur: "Connectez-vous pour mettre votre projet en ligne.", connexion: true }, 401);
      if (p.owner && p.owner !== user.id) return json({ erreur: "Projet introuvable." }, 404);
      if (p.suspendu) return json({ erreur: "Ce site a été suspendu suite à un signalement." }, 403);
      if (!p.html || !/<\/html>/i.test(p.html)) return json({ erreur: "Ce projet n'est pas terminé." }, 409);
      if (p.travail) return json({ erreur: "Un changement est en cours. Attendez qu'il soit fini." }, 409);
      const slug = String(b.slug || p.slug || "").toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug)) return json({ erreur: "L'adresse doit faire 3 à 40 caractères : lettres sans accent, chiffres et tirets." }, 400);
      // Avant de payer ou de mettre en ligne : les commandes doivent arriver au commerçant
      // Le téléphone a passé une commande d'essai sur une version précise : c'est celle-là, et pas une autre, qui part en ligne
      if (b.vu && Date.parse(b.vu) !== Date.parse(p.updated_at)) return json({ erreur: "Votre site a changé pendant la vérification. Touchez de nouveau le bouton.", change: true }, 409);
      if (b.sans_envoi === true && user.id === p.owner) { const motif = envoisManquants(p.html) ?? ""; await db.from("projects").update({ sans_envoi: true, sans_envoi_motif: motif }).eq("id", p.id).throwOnError(); }
      else { const m = refus(p); if (m) return json({ erreur: m, reparer: true }, 409); }
      // Un site professionnel doit dire qui l'édite : demandé avant la première mise en ligne, jamais à un site déjà ouvert
      if (!p.publie_html && !p.mentions) return json({ erreur: "Dites d'abord qui édite ce site, dans « Vos mentions légales ».", mentions: true }, 409);
      const verifie = await empreinte(p.html);
      // L'heure du commerce est celle du téléphone du propriétaire, notée une seule fois
      if (!p.fuseau && b.fuseau) await db.from("projects").update({ fuseau: zone(b.fuseau) }).eq("id", p.id);
      // Mise en ligne réservée aux projets payés (l'administrateur publie gratuitement)
      let actif = p.actif_jusqua;
      if (!(Date.parse(actif) > Date.now())) {
        const { data: d } = await db.rpc("droits", { p_user: user.id, p_project: null });
        if (!d?.admin) {
          const { error } = await db.from("projects").update({ slug, owner: user.id, verifie }).eq("id", p.id);
          if (error?.code === "23505") return json({ erreur: "Cette adresse est déjà prise. Choisissez-en une autre." }, 409);
          return json({ erreur: "Votre adresse est réservée. Il reste à régler la mise en ligne.", payer: true }, 402);
        }
        actif = "2999-01-01T00:00:00Z";
      }
      const le = new Date().toISOString();
      const { error } = await db.from("projects").update({ slug, publie_html: p.html, publie_titre: p.title, publie_le: le, actif_jusqua: actif, owner: user.id, verifie }).eq("id", p.id);
      if (error?.code === "23505") return json({ erreur: "Cette adresse est déjà prise. Choisissez-en une autre." }, 409);
      if (error) throw error;
      return json({ ok: true, slug, publie_le: le });
    }
    return json({ erreur: "Action inconnue." }, 400);
  } catch (e) {
    console.error(e);
    return json({ erreur: "Erreur serveur, réessayez." }, 500);
  }
});
