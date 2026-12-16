# Journal : ArcadeX

On ajoute en bas. On ne relit jamais ce fichier en entier : on cherche un mot précis ou on lit la fin.
Une entrée : `## AAAA-MM-JJ HH:MM — titre`, puis 2 à 5 lignes.

## 2026-12-08 05:15 — Publication 0.3.64 (correctif Steam validé S1 + audit complet + migration ArcadeX)
- Validation terrain sur PC Windows (Steam réel) : RC-2 confirmée dans `content_log.txt`, S1 réussi sur CS2 (730) et REMATCH (2138720) lancés unitairement. Restent non vérifiés en réel : S2 groupé, S5 (mode standard) et S3–S4 / S6–S9.
- Release `v0.3.64` préparée avec notes bilingues EN/FR (`build/release-notes.md`), `engines.node` assoupli à `>=22`, première release publiée directement sous `mizou5532/ArcadeX`.
- Vercel (`<compte Vercel>/steammm`) annule toujours les builds via *Ignored Build Step* (`exit 0` posé le 2026-12-01) : à réactiver dans le tableau de bord Vercel pour valider P-1 en production.

## 2026-12-11 10:37 — Publication 0.3.65 (fini la fenêtre Steam qui flashe, synchro et sauvegardes plus sûres)
- Release `v0.3.65` publiée sous `mizou5532/ArcadeX` (commit `1513b14`) avec notes bilingues EN/FR : ArcadeX n'envoie plus rien à Steam sans un clic (fini la fenêtre qui flashe), surnoms Steam relus aux 60 min, boutons Reprendre/Commencer par jeu, synchro PC ↔ Mac et sauvegardes restaurées plus sûres, installeur Windows renommé **ArcadeX-Setup**, Xbox présent mais inactif en attendant l'enregistrement Microsoft.
- Artefacts vérifiés dans la release : `ArcadeX-Setup-0.3.65.exe`, `.exe.blockmap`, `latest.yml`, zips et dmg Mac (arm64 et x64) avec empreintes SHA-256.
- Entrée ajoutée le 2026-12-16 (audit complet) : ETAT.md et ce journal étaient restés à la 0.3.64.
