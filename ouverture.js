/* Page d'ouverture d'Imagine : 3 à 4 secondes, un pourcentage, une petite musique jouée par le téléphone (aucun fichier à télécharger).
   L'appli se prépare derrière pendant ce temps. */
(() => {
  const lis = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const calme = matchMedia("(prefers-reduced-motion: reduce)").matches, theme = lis("imagine_theme", "chaleureux"), DUREE = calme ? 1600 : 3200;
  /* ---- La musique : nappe douce, notes de cloche qui montent, accord final ---- */
  function musique(c, sortie, t0, reste) {
    const note = (f, t, d, v, type = "sine", att = .01) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + att); g.gain.exponentialRampToValueAtTime(.0001, t + d); o.connect(g).connect(sortie); o.start(t); o.stop(t + d + .05); };
    const cloche = (f, t, v) => { note(f, t, 1.6, v); note(f * 2, t, .7, v * .35); note(f * 3.01, t, .3, v * .14); };
    for (const f of [130.81, 196, 246.94, 293.66]) note(f, t0, reste + 1.4, .05, "triangle", .6);
    const fin = t0 + reste, pas = .215, N = [523.25, 587.33, 783.99, 987.77, 880, 783.99, 1174.66, 987.77, 880, 1174.66, 1318.51, 1567.98, 1174.66, 1318.51, 1567.98];
    N.slice(Math.max(0, N.length - Math.floor((reste - .1) / pas))).forEach((f, i) => cloche(f, t0 + .08 + i * pas, .085 + i * .003));
    for (const [f, v] of [[261.63, .1], [392, .08], [493.88, .07], [587.33, .07], [1046.5, .08], [1567.98, .06]]) { cloche(f, fin, v); }
  }
  window.ouverture = { musique };
  // Jamais au retour d'un paiement, d'un e-mail, d'une mise à jour, ni pendant une création : on irait contre la personne
  let vue = false; try { vue = !!sessionStorage.getItem("imagine_ouvert"); sessionStorage.setItem("imagine_ouvert", "1"); } catch {}
  if (vue || location.search || location.hash.length > 1 || lis("imagine_encours", null) || lis("imagine_attente", null)) return;
  document.documentElement.dataset.theme = theme;
  const e = document.createElement("div"); e.id = "ouverture"; e.setAttribute("role", "status"); e.setAttribute("aria-label", "Ouverture d'Imagine");
  e.innerHTML = `<div class="ob"><svg class="oa" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="92"/><circle class="op" cx="100" cy="100" r="92" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 100 100)"/></svg><i class="o1"></i><i class="o2"></i><i class="o3"></i></div><b class="on">imagine<span>.</span></b><b class="oc" aria-hidden="true">0 %</b><p class="om" aria-hidden="true">On réveille l'IA…</p><div class="ou"><button type="button" class="os" hidden>🔊 Touchez pour la musique</button><button type="button" class="ox">Passer</button></div>`;
  document.body.prepend(e);
  const q = (s) => e.querySelector(s), MOTS = [[0, "On réveille l'IA…"], [28, "On prépare vos idées…"], [58, "On mélange les couleurs…"], [86, "C'est prêt !"]];
  let c = null, g = null, joue = false, fini = false; const t0 = performance.now(), veut = lis("imagine_musique", true);
  const demarre = () => { const reste = (DUREE - (performance.now() - t0)) / 1000; if (joue || fini || !c || c.state !== "running" || reste < .5) return; joue = true; q(".os").hidden = true; musique(c, g, c.currentTime + .03, reste); };
  if (veut) try {
    c = new (window.AudioContext || window.webkitAudioContext)(); g = c.createGain(); g.gain.value = 1.3; const k = c.createDynamicsCompressor(); g.connect(k).connect(c.destination);
    demarre(); c.onstatechange = demarre; setTimeout(() => { if (!joue && !fini) q(".os").hidden = false; }, 250);
  } catch { c = null; }
  const touche = () => c?.resume?.().then(demarre).catch(() => {});
  // L'iPhone ne libère le son qu'à la fin du toucher
  for (const n of ["touchend", "click"]) e.addEventListener(n, (x) => { if (!x.target.closest(".ox")) touche(); });
  const ferme = (vite) => {
    if (fini) return; fini = true; cancelAnimationFrame(boucle); e.classList.add("part"); setTimeout(() => e.remove(), 520);
    if (c) { const n = c.currentTime; g.gain.setValueAtTime(g.gain.value, n); g.gain.linearRampToValueAtTime(0, n + (vite || !joue ? .25 : 1.7)); setTimeout(() => c.close().catch(() => {}), 1900); }
  };
  q(".ox").onclick = () => ferme(true);
  let boucle = 0, pret = false; addEventListener("load", () => (pret = true)); setTimeout(() => (pret = true), DUREE + 1500); // réseau lent : on n'attend pas plus
  const image = () => {
    const x = Math.min(1, (performance.now() - t0) / DUREE), d = x < .5 ? 2 * x * x * .9 + x * .1 : 1 - (1 - x) * (1 - x) * 2 * .9 - (1 - x) * .1, n = Math.min(pret ? 100 : 99, Math.round(d * 100));
    q(".oc").textContent = n + " %"; q(".op").setAttribute("stroke-dasharray", n + " 100"); const m = MOTS.findLast ? MOTS.findLast((y) => n >= y[0])[1] : "On prépare vos idées…"; if (q(".om").textContent !== m) q(".om").textContent = m;
    if (n >= 100) return setTimeout(ferme, 260); boucle = requestAnimationFrame(image);
  };
  image(); // si l'écran est caché, l'horloge continue : on ne rejoue rien au retour
})();
