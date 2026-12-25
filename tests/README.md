# Tests d'Imagine

Un test par erreur trouvée. A1 à A12 : première série. B1 à B14 : deuxième série.

- `serveur.test.ts` : les vrais programmes du serveur, sur une base d'essai (faux Stripe, OVH, e-mails et IA).
- `ecrans.py` : les vrais écrans, dans un navigateur, avec un faux serveur.
- `base/structure.sql` : la structure de la base avant les corrections. Les fichiers de `supabase/migrations` sont rejoués dessus.

Lancer : `tests/lancer.sh` (il faut PostgreSQL, Deno et Playwright). GitHub les lance à chaque modification.

Nouvelle erreur trouvée : on écrit d'abord son test, on vérifie qu'il échoue, puis on corrige.
