/* Petits flocons bleus qui tombent sur toutes les pages d'Imagine (jamais sur les sites des clients).
   Décor seulement : ne gêne aucun toucher, s'arrête quand l'appli est cachée ou si le téléphone demande moins d'animations. */
(() => {
  const c = document.createElement("canvas"), x = c.getContext("2d"), calme = matchMedia("(prefers-reduced-motion: reduce)");
  c.id = "neige"; c.setAttribute("aria-hidden", "true"); c.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:19;pointer-events:none"; document.body.append(c);
  // Contours relevés sur le modèle : galet, haricot, goutte, virgule
  const FORMES = [[1, .75, .95, .8, 1, .8, .9, .75], [1, .8, .8, .45, .95, .8, .75, .8], [1.05, .75, .6, .8, 1, .7, .7, .85], [.95, .9, .5, .75, 1.05, .85, .8, .7], [1, .7, .7, .7, 1, .7, .7, .7]].map((r) => {
    const p = new Path2D(), n = r.length, q = r.map((d, i) => [Math.cos(i / n * 6.283) * d, Math.sin(i / n * 6.283) * d * .82]), m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    p.moveTo(...m(q[n - 1], q[0])); q.forEach((a, i) => p.quadraticCurveTo(...a, ...m(a, q[(i + 1) % n]))); p.closePath(); return p;
  });
  const h = (a, b) => a + Math.random() * (b - a); let L = 0, H = 0, D = 1, l = [], boucle = 0, avant = 0;
  const flocon = (y) => { const t = h(1.6, 2.9); return { x: h(0, L), y, t, v: 9 + t * 9 + h(0, 8), a: h(0, 6.3), r: h(-.5, .5), o: h(0, 6.3), b: h(3, 9), f: FORMES[Math.floor(Math.random() * FORMES.length)] }; };
  const taille = () => { L = innerWidth; H = innerHeight; D = Math.min(2, devicePixelRatio || 1); c.width = L * D; c.height = H * D; const n = Math.min(150, Math.round(L * H / 5300)); while (l.length < n) l.push(flocon(h(0, H))); l.length = n; };
  const image = (t) => {
    boucle = requestAnimationFrame(image); const s = Math.min(.05, (t - avant) / 1000); if (s < .015) return; avant = t; // 60 images par seconde au plus
    x.setTransform(D, 0, 0, D, 0, 0); x.clearRect(0, 0, L, H); x.fillStyle = "#afc5e3";
    l.forEach((f, i) => {
      f.y += f.v * s; f.a += f.r * s; f.o += s * .7; if (f.y > H + 6) l[i] = f = flocon(-6);
      const k = D * f.t, co = Math.cos(f.a) * k, si = Math.sin(f.a) * k; x.setTransform(co, si, -si, co, (f.x + Math.sin(f.o) * f.b) * D, f.y * D); x.fill(f.f);
    });
    // Rien sur l'aperçu : on croirait que les flocons font partie du site créé
    const p = document.querySelector(".frame"); if (p) { const r = p.getBoundingClientRect(); x.setTransform(D, 0, 0, D, 0, 0); x.clearRect(r.left, r.top, r.width, r.height); }
  };
  const regle = () => { cancelAnimationFrame(boucle); boucle = 0; const va = window.neige.voulue && !calme.matches; c.hidden = !va; c.style.display = va ? "" : "none"; if (va && !document.hidden) { avant = performance.now(); boucle = requestAnimationFrame(image); } };
  let voulue = true; try { voulue = localStorage.getItem("imagine_neige") !== "false"; } catch {}
  window.neige = { voulue, change(o) { this.voulue = o; try { localStorage.setItem("imagine_neige", String(o)); } catch {} regle(); } };
  addEventListener("resize", taille); document.addEventListener("visibilitychange", regle); calme.addEventListener?.("change", regle); taille(); regle();
})();
