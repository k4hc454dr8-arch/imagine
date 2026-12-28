# Tests d'Imagine

Un test par erreur trouvée. A1 à A12 : première série. B1 à B14 : deuxième série. I1 à I10 : limites contournées en rafale, adresses internet, demandes abîmées et délais (28/12/2026).

- `serveur.test.ts` : les vrais programmes du serveur, sur une base d'essai (faux Stripe, OVH, e-mails et IA).
- `ecrans.py` : les vrais écrans, dans un navigateur, avec un faux serveur.
- `base/structure.sql` : la structure de la base avant les corrections. Les fichiers de `supabase/migrations` sont rejoués dessus.

Lancer : `tests/lancer.sh` (il faut PostgreSQL, Deno et Playwright). GitHub les lance à chaque modification.

Nouvelle erreur trouvée : on écrit d'abord son test, on vérifie qu'il échoue, puis on corrige.

**Le robot** (`robot.test.ts`) joue au hasard clients, commerçants, employé IA et tricheurs, parfois au même instant, et vérifie après chaque coup que les règles tiennent (« jamais deux clients à la même heure », « annulé n'est jamais confirmé »…). S'il casse une règle, il donne son numéro de tirage : `GRAINE=123 tests/lancer.sh` rejoue la même partie. `COUPS=5000` pour une longue partie.
