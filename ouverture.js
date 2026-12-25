/* Page d'ouverture d'Imagine : 3 à 4 secondes, un pourcentage.
   L'appli se prépare derrière pendant ce temps. */
(() => {
  const lis = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const calme = matchMedia("(prefers-reduced-motion: reduce)").matches, theme = lis("imagine_theme", "chaleureux"), DUREE = calme ? 1600 : 3200;
  // Jamais au retour d'un paiement, d'un e-mail, d'une mise à jour, ni pendant une création : on irait contre la personne
  let vue = false; try { vue = !!sessionStorage.getItem("imagine_ouvert"); sessionStorage.setItem("imagine_ouvert", "1"); } catch {}
  if (vue || location.search || location.hash.length > 1 || lis("imagine_encours", null) || lis("imagine_attente", null)) return;
  document.documentElement.dataset.theme = theme;
  const e = document.createElement("div"); e.id = "ouverture"; e.setAttribute("role", "status"); e.setAttribute("aria-label", "Ouverture d'Imagine");
  e.innerHTML = `<div class="ob"><svg class="oa" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="92"/><circle class="op" cx="100" cy="100" r="92" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 100 100)"/></svg><i class="o1"></i><i class="o2"></i><i class="o3"></i></div><b class="on">imagine<span>.</span></b><b class="oc" aria-hidden="true">0 %</b><p class="om" aria-hidden="true">On réveille l'IA…</p><div class="ou"><button type="button" class="ox">Passer</button></div>`;
  document.body.prepend(e);
  const q = (s) => e.querySelector(s), MOTS = [[0, "On réveille l'IA…"], [28, "On prépare vos idées…"], [58, "On mélange les couleurs…"], [86, "C'est prêt !"]];
  let fini = false; const t0 = performance.now();
  const ferme = () => {
    if (fini) return; fini = true; cancelAnimationFrame(boucle); e.classList.add("part"); setTimeout(() => e.remove(), 520);
  };
  q(".ox").onclick = ferme;
  let boucle = 0, pret = false; addEventListener("load", () => (pret = true)); setTimeout(() => (pret = true), DUREE + 1500); // réseau lent : on n'attend pas plus
  const image = () => {
    const x = Math.min(1, (performance.now() - t0) / DUREE), d = x < .5 ? 2 * x * x * .9 + x * .1 : 1 - (1 - x) * (1 - x) * 2 * .9 - (1 - x) * .1, n = Math.min(pret ? 100 : 99, Math.round(d * 100));
    q(".oc").textContent = n + " %"; q(".op").setAttribute("stroke-dasharray", n + " 100"); const m = MOTS.findLast ? MOTS.findLast((y) => n >= y[0])[1] : "On prépare vos idées…"; if (q(".om").textContent !== m) q(".om").textContent = m;
    if (n >= 100) return setTimeout(ferme, 260); boucle = requestAnimationFrame(image);
  };
  image(); // si l'écran est caché, l'horloge continue : on ne rejoue rien au retour
})();
