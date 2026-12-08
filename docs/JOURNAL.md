# Journal : ArcadeX

On ajoute en bas. On ne relit jamais ce fichier en entier : on cherche un mot précis ou on lit la fin.
Une entrée : `## AAAA-MM-JJ HH:MM — titre`, puis 2 à 5 lignes.

## 2026-12-08 05:15 — Publication 0.3.64 (correctif Steam validé S1 + audit complet + migration ArcadeX)
- Validation terrain sur PC Windows (Steam réel) : RC-2 confirmée dans `content_log.txt`, S1 réussi sur CS2 (730) et REMATCH (2138720) lancés unitairement. Restent non vérifiés en réel : S2 groupé, S5 (mode standard) et S3–S4 / S6–S9.
- Release `v0.3.64` préparée avec notes bilingues EN/FR (`build/release-notes.md`), `engines.node` assoupli à `>=22`, première release publiée directement sous `mizou5532/ArcadeX`.
- Vercel (`hamzahlal86-9766s-projects/steammm`) annule toujours les builds via *Ignored Build Step* (`exit 0` posé le 2026-12-01) : à réactiver dans le tableau de bord Vercel pour valider P-1 en production.
