# Les formats du propriétaire (français du Québec)

| Quoi | Bon | Jamais |
|---|---|---|
| Heure | `19:00` (24 h, heure de Montréal) | `7:00 PM`, `19 h 00` |
| Nombre | `12,5` ; `12 345,5` | `12.5` |
| Date courte | `mer. 4 nov.` | `11/04`, `2026-11-04` à l'écran |
| Pourcentage | `19,1 %` (espace insécable avant %) | `19.1%` |
| Rang | `1re`, `2e`, `3e` (`1er` seulement devant un mot masculin : « 1er rang ») | `2ème`, `2nd`, `1st` |
| Montant | `12,50 $` | `$12.50` |
| Donnée inconnue | `—` ou `À compléter` | `0`, `null`, `undefined`, `NaN` |
| Sigles | `LNH` | `NHL` |

## Le code (vérifié avec Node 22 le 7 déc. 2026)

Attention : en `fr-CA`, le navigateur écrit l'heure « 19 h 05 ». Le propriétaire veut « 19:05 » : assemble l'heure toi-même.

```js
const FUSEAU = "America/Toronto"; // l'heure de Montréal

export function heure(d) {
  const p = new Intl.DateTimeFormat("fr-CA", { timeZone: FUSEAU, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const v = (type) => p.find((x) => x.type === type).value;
  return `${v("hour")}:${v("minute")}`; // « 19:05 »
}

export const dateCourte = (d) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: FUSEAU, weekday: "short", day: "numeric", month: "short" }).format(d); // « mer. 4 nov. »

export const montant = (n) => (n == null ? "—" : new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(n)); // « 12,50 $ »

export const pourcentage = (x) => (x == null ? "—" : new Intl.NumberFormat("fr-CA", { style: "percent", maximumFractionDigits: 1 }).format(x)); // 0.191 → « 19,1 % »

export const nombre = (n) => (n == null ? "—" : new Intl.NumberFormat("fr-CA").format(n)); // « 12 345,5 »

export const rang = (n) => (n === 1 ? "1re" : `${n}e`); // ou « 1er » quand le mot est masculin (« 1er rang »)
```

Écris un test pour chacune (avec des dates en hiver et en été : l'heure avancée change le décalage) et pour la donnée inconnue.
