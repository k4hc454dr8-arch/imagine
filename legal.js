/* Mentions légales, conditions et confidentialité.
   À REMPLIR avant l'ouverture : tout ce qui est vide ci-dessous s'affiche « à compléter » sur les pages. */
const SOCIETE = {
  nom: "",          // société : dénomination ; entreprise individuelle : prénom, nom + « EI »
  forme: "",        // « Entreprise individuelle », « SASU au capital de 1 000 € »…
  adresse: "",      // siège social ou adresse de domiciliation
  siret: "",
  registre: "",     // « RCS Lyon 123 456 789 » et/ou « RNE »
  tva: "",          // numéro de TVA, ou « TVA non applicable, article 293 B du CGI »
  email: "",
  telephone: "",
  responsable: "",  // directeur de la publication
  mediateur: "",    // médiateur de la consommation : nom, adresse, site
  tribunal: "",     // ville du tribunal entre professionnels
  donnees: "France (Paris)", // pays où sont rangées les données (Supabase)
  date: "",         // date d'entrée en vigueur
};
const LEGAL = (() => {
  const e = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const v = (cle, mot) => SOCIETE[cle] ? e(SOCIETE[cle]) : `<mark>[à compléter : ${mot}]</mark>`;
  const l = (...x) => `<ul>${x.map((t) => `<li>${t}</li>`).join("")}</ul>`;
  const s = (titre, ...x) => `<h2>${titre}</h2>${x.map((t) => t.startsWith("<ul") ? t : `<p>${t}</p>`).join("")}`;
  const nom = () => v("nom", "nom ou société"), mail = () => v("email", "e-mail");
  return {
    complet: () => Object.values(SOCIETE).every(Boolean),
    pages: {
      mentions: { titre: "Mentions légales", texte: () =>
        s("Qui édite Imagine", l(`Nom : ${nom()}`, `Forme : ${v("forme", "forme juridique et capital")}`, `Adresse : ${v("adresse", "adresse")}`, `SIRET : ${v("siret", "numéro SIRET")}`, `Registre : ${v("registre", "RCS et/ou RNE")}`, `TVA : ${v("tva", "numéro de TVA ou exonération")}`, `E-mail : ${mail()}`, `Téléphone : ${v("telephone", "téléphone")}`, `Directeur de la publication : ${v("responsable", "prénom et nom")}`))
        + s("Qui héberge Imagine", "Pages du site : GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, États-Unis. Téléphone : +1 877 448 4820.", `Données et comptes : Supabase, serveurs situés dans ce pays : ${v("donnees", "pays de rangement des données")}.`)
        + s("À qui appartient le contenu", "Le nom, le logo et l'interface d'Imagine appartiennent à son éditeur. Les sites créés par les utilisateurs, avec leurs textes et leurs photos, sont publiés sous la responsabilité de ces utilisateurs.")
        + s("Signaler un contenu", `Chaque site public créé avec Imagine a un bouton « Infos », où l'on peut signaler un contenu. Vous pouvez aussi écrire à ${mail()}.`) },
      conditions: { titre: "Conditions d'utilisation et de vente", texte: () =>
        `<p>En vigueur le ${v("date", "date")}.</p>`
        + s("1. Ce qu'est Imagine", `Imagine, édité par ${nom()}, crée des sites et des applis web avec une intelligence artificielle, à partir de ce que vous décrivez. Il permet ensuite de les modifier, de les mettre en ligne et de recevoir les demandes de vos visiteurs. Les coordonnées complètes de l'éditeur sont dans les mentions légales.`)
        + s("2. Votre compte", "Il faut un compte pour créer un projet. Vous donnez une adresse e-mail valide et vous gardez vos codes de connexion pour vous. Vous devez être majeur, ou avoir l'accord d'un parent.")
        + s("3. Les prix", l(`Créer un premier projet, voir son aperçu et le modifier : gratuit, dans la limite de l'essai offert.`, `Mettre un projet en ligne : ${euros(TARIF.mise_en_ligne)}, avec ${TARIF.jours_inclus} jours inclus.`, `Ensuite : ${euros(TARIF.mois)} par mois et par projet, prélevés automatiquement jusqu'à la résiliation.`, "L'abonnement comprend une cinquantaine de changements par l'IA sur 30 jours et par projet, plus le premier mois. Le nombre exact dépend de leur taille. Ensuite, l'IA reprend dès que les anciens changements ont plus de 30 jours. Vos textes, vos prix et vos photos restent modifiables sans limite."), "Les prix sont en euros, toutes taxes comprises. Le paiement se fait par carte chez Stripe : Imagine ne voit jamais votre numéro de carte. Si un prix change, vous êtes prévenu par e-mail au moins 30 jours avant, et vous pouvez arrêter avant le changement.", "Si vous arrêtez puis revenez sur le même projet, la mise en ligne n'est pas refacturée.")
        + s("4. La mise en ligne et le nom en .fr", "Le site est accessible dès que le paiement est accepté. Le nom en .fr, quand vous en choisissez un et qu'il est disponible, est ajouté ensuite et renouvelé tant que vous êtes abonné.")
        + s("5. Arrêter l'abonnement", "Sans engagement ni frais. Vous arrêtez quand vous voulez dans Compte, « Abonnements et factures », « Résilier mon abonnement ». L'arrêt prend effet à la fin du mois déjà payé. Votre site n'est alors plus visible, mais votre projet reste dans votre compte.")
        + s("6. Changer d'avis : 14 jours", "Si vous êtes un consommateur, vous avez 14 jours après l'achat pour vous rétracter, sans donner de raison. C'est aussi possible pour certains petits professionnels, dans les cas prévus par l'article L221-3 du Code de la consommation.", "Touchez « Me rétracter » dans Compte, « Abonnements et factures », ou envoyez ce modèle :", `<i>À l'attention de ${nom()}, ${v("adresse", "adresse")}, ${mail()} : je vous notifie ma rétractation du contrat Imagine conclu le (date), pour le projet (nom). Nom, adresse, e-mail, date.</i>`, "Vous êtes remboursé de tout ce que vous avez payé, sur la même carte, au plus tard 14 jours après votre demande. Votre site est retiré.")
        + s("7. Ce que vous pouvez faire, ou pas", "Vos textes, vos photos et vos projets restent à vous. Vous nous autorisez seulement à les afficher et à les traiter pour faire marcher le service.", "Il est interdit de créer un site trompeur ou illégal, d'imiter une marque, une banque ou une administration, de vendre des produits interdits, ou d'utiliser des photos sans en avoir le droit. Un site qui ne respecte pas ces règles peut être suspendu. Vous en êtes informé et vous pouvez répondre.")
        + s("8. L'intelligence artificielle", "L'IA peut se tromper. Relisez votre site avant de le mettre en ligne, surtout les prix, les horaires, les allergènes et les textes juridiques.", "« L'employé » est une option. Il s'occupe seul des commandes uniquement si vous l'activez. Il suit vos règles, et ses messages automatiques sont signalés à vos clients. Vous pouvez reprendre la main à tout moment.")
        + s("9. Votre site et vos clients", "Vous êtes responsable de votre activité : vos prix, vos produits, vos commandes, vos propres mentions légales et les données de vos clients. Imagine n'est pas partie aux ventes entre vous et eux.")
        + s("10. Si quelque chose ne marche pas", "Nous faisons le nécessaire pour que le service fonctionne en continu, sans pouvoir garantir l'absence de toute panne. Prévenez-nous avec « Nous écrire » : nous corrigeons au plus vite.", "Les consommateurs bénéficient de la garantie légale de conformité des services numériques (articles L224-25-12 et suivants du Code de la consommation). Elle permet de demander la remise en conformité, puis, si elle n'est pas faite, une baisse du prix ou la fin du contrat. Rien dans ces conditions ne réduit les droits que la loi vous donne.")
        + s("11. En cas de désaccord", `Écrivez-nous d'abord : ${mail()}. Si aucune solution n'est trouvée, un consommateur peut saisir gratuitement le médiateur : ${v("mediateur", "nom, adresse et site du médiateur")}.`, `Le droit français s'applique. Entre professionnels, le tribunal compétent est celui de ${v("tribunal", "ville")}. Un consommateur garde le choix du tribunal que la loi lui donne.`)
        + s("12. Changement de ces conditions", "Si ces conditions changent de façon importante, vous êtes prévenu par e-mail avant. Vous pouvez arrêter si vous n'êtes pas d'accord.") },
      confidentialite: { titre: "Confidentialité", texte: () =>
        `<p>En vigueur le ${v("date", "date")}.</p>`
        + s("Qui est responsable", `${nom()}, ${v("adresse", "adresse")}, ${mail()}. Pour les commandes et messages reçus par le site d'un commerçant, c'est ce commerçant qui est responsable ; Imagine les range pour lui.`)
        + s("Ce que nous gardons, et pourquoi", l("Votre e-mail et vos codes de connexion : ouvrir votre compte (contrat).", "Votre nom, votre photo et votre téléphone, s'ils sont remplis : votre profil et l'aide. C'est facultatif.", "Vos projets, vos photos et ce que vous demandez à l'IA : créer et modifier vos sites (contrat).", "Les demandes de vos visiteurs et vos réponses : vous les transmettre (contrat).", "Vos paiements : abonnement et factures (contrat et obligation légale).", "Une empreinte chiffrée de l'adresse internet et un journal d'utilisation : bloquer les abus (intérêt légitime)."), "Votre voix, quand vous dictez, est transformée en texte puis oubliée. Aucune donnée n'est vendue, et il n'y a pas de publicité.")
        + s("Qui les reçoit", l("Supabase : range les comptes et les données.", "Anthropic (Claude) : crée les sites et répond.", "Cloudflare : dictée, images et adresses des sites.", "Resend : envoie les e-mails.", "Stripe : paiements.", "OVH : noms en .fr, si vous en prenez un.", "GitHub : affiche les pages d'Imagine."), "Chacun reçoit seulement ce qu'il lui faut. Plusieurs sont aux États-Unis. <mark>[à vérifier avant l'ouverture : la garantie de transfert de chaque prestataire]</mark>")
        + s("Combien de temps", l("Compte et projets : jusqu'à ce que vous les supprimiez.", "Message mis à la corbeille : 7 jours.", "Copie de secours : 7 jours. Ce que vous effacez en disparaît donc une semaine après.", "Traces techniques sans compte : 90 jours.", "Factures : 10 ans, comme la loi le demande."))
        + s("Sur votre téléphone", "Imagine garde votre connexion, votre thème et vos brouillons sur votre appareil. C'est nécessaire pour que l'appli marche. Il n'y a aucun traceur publicitaire ni de mesure d'audience.")
        + s("Vos droits", `Vous pouvez voir, corriger, récupérer ou effacer vos données, limiter leur usage ou vous y opposer. Le plus simple : Compte, « Mes données ». Vous pouvez aussi écrire à ${mail()}. Réponse sous un mois. Si la réponse ne vous convient pas, vous pouvez vous adresser à la CNIL : cnil.fr.`)
        + s("Les décisions automatiques", "Si un commerçant active son « employé », une IA peut répondre à une commande simple. Le message est signalé « réponse automatique », et vous pouvez toujours parler au commerçant dans la même discussion.") },
    },
  };
})();
