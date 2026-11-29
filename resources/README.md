# Ressources embarquées dans l'installeur

- `legendary.exe` (n° 69) : **Legendary 0.20.34**, outil libre (licence GPL-3.0) qui permet à Steammm de
  mettre à jour les jeux Epic lui-même. Il n'est **pas** versionné : les workflows GitHub Actions le
  téléchargent depuis la release officielle et vérifient son empreinte SHA-256
  (`01ea22ea51749f46a0019657f64fc0d34429fb7cbf9b590c0848c0e0bd9c1f07`) avant de construire l'installeur.
  Code source : https://github.com/derrod/legendary (licence : voir `LEGENDARY-LICENSE.txt`).
