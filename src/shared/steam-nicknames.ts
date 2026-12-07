/**
 * Surnoms donnés aux amis dans Steam (lus par le Contrôle direct, spec 2026-12-06 §8.1) et nom
 * affiché d'un ami Steam : nom donné dans ArcadeX > surnom Steam > pseudo Steam.
 */

export const MAX_NICKNAME = 32;
const STEAM_ID = /^7656119\d{10}$/;

function cleanNickname(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.normalize('NFC').replace(/(?!\s)\p{Cc}/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, MAX_NICKNAME).join('').trim();
}

/**
 * Liste lue dans le client Steam : paires `[SteamID64, surnom]`. Une autre forme (client Steam qui
 * a changé) donne `null` : rien n'est affiché plutôt qu'un nom faux. Entrées invalides ignorées.
 */
export function parseNicknames(raw: unknown): Map<string, string> | null {
  if (!Array.isArray(raw)) return null;
  const out = new Map<string, string>();
  for (const e of raw) {
    if (!Array.isArray(e) || e.length < 2) continue;
    const [id, nick] = e as unknown[];
    if (typeof id !== 'string' || !STEAM_ID.test(id)) continue;
    const name = cleanNickname(nick);
    if (name) out.set(id, name);
  }
  return out;
}

/** Nom affiché d'un ami Steam. Un nom de fiche identique au pseudo actuel ne compte pas (recopié à la création). */
export function friendName(n: { persona: string; nickname?: string; card?: string }): string {
  if (n.card && n.card !== n.persona) return n.card;
  return n.nickname || n.persona;
}
