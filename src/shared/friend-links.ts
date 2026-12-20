import { normalize } from './library';
import type { FriendAccount, FriendAccountPlatform, Game, LinkedFriend, XboxFriend } from './types';
import { t } from './i18n';

/**
 * Amis multi-plateformes (spec 2026-12-06-amis-multiplateformes-design) : règles des identifiants,
 * nettoyage de la liste des fiches, opérations (associer, retirer, fusionner) et statistiques « ensemble ».
 * Logique pure, partagée par le processus principal (revalidation) et l'interface.
 */

export const FRIEND_PLATFORMS: readonly FriendAccountPlatform[] = ['steam', 'epic', 'xbox', 'riot', 'battlenet', 'ubisoft', 'ea', 'gog', 'rockstar'];

export const MAX_ACCOUNTS = 12;
export const MAX_PEOPLE = 300;
export const MAX_NAME = 40;
const EPOCH = '1970-01-01T00:00:00.000Z';
const ID_RE = /^ami:[0-9a-f]{12}$/;

export function isFriendPlatform(v: unknown): v is FriendAccountPlatform {
  return typeof v === 'string' && (FRIEND_PLATFORMS as readonly string[]).includes(v);
}

const RULES: Record<FriendAccountPlatform, { label: string; placeholder: string; hint: string }> = {
  steam: { get label() { return t('Compte Steam'); }, placeholder: '', get hint() { return t('Relié depuis ta liste d’amis Steam.'); } },
  epic: { get label() { return t('Pseudo Epic'); }, get placeholder() { return t('ex. {example}', { example: 'Karim_FR' }); }, get hint() { return t('Son nom affiché sur Epic Games.'); } },
  xbox: { get label() { return t('Gamertag'); }, get placeholder() { return t('ex. {example}', { example: 'KarimPlays' }); }, get hint() { return t('Son gamertag Xbox, avec son suffixe #123 s’il en a un.'); } },
  riot: { label: 'Riot ID', get placeholder() { return t('Pseudo#TAG'); }, get hint() { return t('Son pseudo et son tag, séparés par # (ex. Karim#EUW).'); } },
  battlenet: { label: 'BattleTag', get placeholder() { return t('Pseudo#1234'); }, get hint() { return t('Son pseudo et son numéro, séparés par # (ex. Karim#2194).'); } },
  ubisoft: { get label() { return t('Pseudo Ubisoft'); }, get placeholder() { return t('ex. {example}', { example: 'Karim_Ubi' }); }, get hint() { return t('Son nom sur Ubisoft Connect.'); } },
  ea: { label: 'EA ID', get placeholder() { return t('ex. {example}', { example: 'KarimEA' }); }, get hint() { return t('Son identifiant sur l’EA app.'); } },
  gog: { get label() { return t('Pseudo GOG'); }, get placeholder() { return t('ex. {example}', { example: 'karim' }); }, get hint() { return t('Son nom d’utilisateur GOG.'); } },
  rockstar: { get label() { return t('Pseudo Rockstar'); }, get placeholder() { return t('ex. {example}', { example: 'Karim_R' }); }, get hint() { return t('Son nom sur le Rockstar Games Launcher.'); } },
};

/** Nom de l'identifiant, exemple et aide affichés dans le formulaire. */
export function accountRule(p: FriendAccountPlatform): { label: string; placeholder: string; hint: string } {
  return RULES[p];
}

const chars = (s: string) => [...s].length;
const RIOT_NAME = /^[\p{L}\p{N}\p{M} ._-]{3,16}$/u;
const RIOT_TAG = /^[\p{L}\p{N}]{3,5}$/u;
const BNET_NAME = /^[\p{L}\p{N}\p{M}]{2,12}$/u;

/** Vérifie et nettoie un identifiant (espaces, forme Unicode) ; sinon un message en clair. */
export function checkAccount(p: FriendAccountPlatform, raw: unknown): { id: string } | { error: string } {
  const s = typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  const bad = s === '' || /\p{Cc}/u.test(s);
  switch (p) {
    case 'steam':
      return !bad && (/^\d{17}$/.test(s) || /^demo-[a-z0-9-]{1,30}$/.test(s)) ? { id: s } : { error: t('Compte Steam invalide.') };
    case 'riot': {
      // Règles de Riot : pseudo de 3 à 16 caractères, tag de 3 à 5 lettres ou chiffres ; le message dit ce qui coince.
      const parts = s.split('#').map((x) => x.trim());
      if (bad || parts.length !== 2) return { error: t('Un Riot ID s’écrit Pseudo#TAG (ex. Karim#EUW).') };
      if (!RIOT_NAME.test(parts[0])) return { error: t('Le pseudo d’un Riot ID (avant le #) fait 3 à 16 caractères (ex. Karim#EUW).') };
      if (!RIOT_TAG.test(parts[1])) return { error: t('Le tag d’un Riot ID (après le #) fait 3 à 5 lettres ou chiffres (ex. Karim#EUW).') };
      return { id: `${parts[0]}#${parts[1]}` };
    }
    case 'battlenet': {
      const parts = s.split('#').map((x) => x.trim());
      if (bad || parts.length !== 2) return { error: t('Un BattleTag s’écrit Pseudo#1234 (ex. Karim#2194).') };
      if (!BNET_NAME.test(parts[0])) return { error: t('Le pseudo d’un BattleTag (avant le #) fait 2 à 12 lettres ou chiffres, sans espace (ex. Karim#2194).') };
      if (!/^\d{4,6}$/.test(parts[1])) return { error: t('Le numéro d’un BattleTag (après le #) fait 4 à 6 chiffres (ex. Karim#2194).') };
      return { id: `${parts[0]}#${parts[1]}` };
    }
    default:
      return !bad && chars(s) >= 2 && chars(s) <= 32 ? { id: s } : { error: t('{label} : de 2 à 32 caractères.', { label: RULES[p].label }) };
  }
}

const accountKey = (a: FriendAccount) => `${a.platform}:${a.id.normalize('NFC').toLocaleLowerCase('fr')}`;

/** Même compte : même plateforme, même identifiant sans tenir compte des majuscules. */
export function sameAccount(a: FriendAccount, b: FriendAccount): boolean {
  return accountKey(a) === accountKey(b);
}

function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Caractères de contrôle retirés avant de réduire les espaces : « a \u0007 b » donne « a b », pas « a  b »
  // (sinon un second nettoyage changerait encore le nom, et la synchro le verrait modifié).
  const s = raw.normalize('NFC').replace(/(?!\s)\p{Cc}/gu, '').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, MAX_NAME).join('').trim();
}

/**
 * Revalide une liste de fiches (fichier, synchro, interface) : fiches et comptes invalides écartés,
 * un compte Steam par fiche, chaque compte à une seule fiche (la première), bornes respectées.
 */
export function cleanFriendLinks(raw: unknown): LinkedFriend[] {
  if (!Array.isArray(raw)) return [];
  const out: LinkedFriend[] = [];
  const ids = new Set<string>();
  const taken = new Set<string>();
  for (const r of raw) {
    if (out.length >= MAX_PEOPLE) break;
    if (typeof r !== 'object' || r === null) continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== 'string' || !ID_RE.test(o.id) || ids.has(o.id)) continue;
    const name = cleanName(o.name);
    if (!name || !Array.isArray(o.accounts)) continue;
    const accounts: FriendAccount[] = [];
    for (const a of o.accounts) {
      if (accounts.length >= MAX_ACCOUNTS) break;
      if (typeof a !== 'object' || a === null) continue;
      const { platform, id } = a as Record<string, unknown>;
      if (!isFriendPlatform(platform)) continue;
      const checked = checkAccount(platform, id);
      if (!('id' in checked)) continue;
      const account = { platform, id: checked.id };
      if (platform === 'steam' && accounts.some((x) => x.platform === 'steam')) continue;
      if (taken.has(accountKey(account))) continue;
      taken.add(accountKey(account));
      accounts.push(account);
    }
    if (accounts.length === 0) continue;
    ids.add(o.id);
    const created = typeof o.createdAt === 'string' && Number.isFinite(Date.parse(o.createdAt)) ? o.createdAt : EPOCH;
    out.push({ id: o.id, name, accounts, createdAt: created });
  }
  return out;
}

/** Identifiant d'une nouvelle fiche : « ami: » + 12 chiffres hexadécimaux. */
export function newFriendId(rand: () => number = Math.random): string {
  let hex = '';
  for (let i = 0; i < 12; i++) hex += Math.min(15, Math.floor(rand() * 16)).toString(16);
  return `ami:${hex}`;
}

/** Page publique du compte (Steam, VALORANT sur tracker.gg, carrière Overwatch) ; null ailleurs. */
export function accountUrl(a: FriendAccount): string | null {
  const checked = checkAccount(a.platform, a.id);
  if (!('id' in checked)) return null;
  const id = checked.id;
  if (a.platform === 'steam') return /^\d{17}$/.test(id) ? `https://steamcommunity.com/profiles/${id}/` : null;
  if (a.platform === 'riot') return `https://tracker.gg/valorant/profile/riot/${encodeURIComponent(id)}/overview`;
  if (a.platform === 'battlenet') return `https://overwatch.blizzard.com/fr-fr/career/${encodeURIComponent(id.replace('#', '-'))}/`;
  return null;
}

export function personOfSteam(links: readonly LinkedFriend[], steamId: string): LinkedFriend | undefined {
  return links.find((p) => p.accounts.some((a) => a.platform === 'steam' && a.id === steamId));
}

export function accountOwner(links: readonly LinkedFriend[], a: FriendAccount): LinkedFriend | undefined {
  return links.find((p) => p.accounts.some((x) => sameAccount(x, a)));
}

const gamertagKey = (s: string) => s.normalize('NFC').toLocaleLowerCase('fr').replace(/\s+/g, '');

/** Même gamertag : sans tenir compte des majuscules ni des espaces ; le suffixe (#123) compte. */
export function sameGamertag(a: string, b: string): boolean {
  return gamertagKey(a) === gamertagKey(b);
}

/** Fiche d'un ami Xbox : un compte xbox égal à son gamertag ou à son gamertag avec suffixe. */
export function personOfXbox(links: readonly LinkedFriend[], f: { gamertag: string; uniqueGamertag?: string }): LinkedFriend | undefined {
  const names = [f.gamertag, ...(f.uniqueGamertag ? [f.uniqueGamertag] : [])];
  return links.find((p) => p.accounts.some((a) => a.platform === 'xbox' && names.some((n) => sameGamertag(a.id, n))));
}

/** Fiches dont aucun compte n'est un ami déjà affiché (Steam ou Xbox), triées par nom. */
export function unlistedPeople(
  links: readonly LinkedFriend[],
  listed: { steamIds: readonly string[]; xbox: readonly XboxFriend[] },
): LinkedFriend[] {
  const shown = new Set<string>();
  for (const f of listed.xbox) {
    const p = personOfXbox(links, f);
    if (p) shown.add(p.id);
  }
  const steam = new Set(listed.steamIds);
  return links
    .filter((p) => !shown.has(p.id) && !p.accounts.some((a) => a.platform === 'steam' && steam.has(a.id)))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** Retire un compte de toutes les fiches sauf `keep` ; une fiche vidée disparaît. */
function withoutAccount(links: readonly LinkedFriend[], a: FriendAccount, keep: string | null): LinkedFriend[] {
  return links
    .map((p) => (p.id === keep ? p : { ...p, accounts: p.accounts.filter((x) => !sameAccount(x, a)) }))
    .filter((p) => p.accounts.length > 0);
}

function freshId(links: readonly LinkedFriend[], rand: () => number): string {
  let id = newFriendId(rand);
  for (let i = 0; i < 20 && links.some((p) => p.id === id); i++) id = newFriendId(rand);
  return id;
}

/**
 * Associe un compte à une fiche (ou à l'ami Steam, dont la fiche est créée au besoin). Le compte quitte
 * toute autre fiche ; un compte Steam remplace l'ancien ; fiche inconnue ou pleine : rien ne change.
 */
export function addAccount(
  links: readonly LinkedFriend[],
  target: { personId: string } | { steamId: string; name: string },
  a: FriendAccount,
  now: Date,
  rand: () => number = Math.random,
): LinkedFriend[] {
  let person = 'personId' in target ? links.find((p) => p.id === target.personId) : personOfSteam(links, target.steamId);
  const created = !person && 'steamId' in target;
  if (!person) {
    if (!('steamId' in target)) return [...links];
    person = { id: freshId(links, rand), name: cleanName(target.name) || t('Ami Steam'), accounts: [{ platform: 'steam', id: target.steamId }], createdAt: now.toISOString() };
  }
  if (person.accounts.some((x) => sameAccount(x, a))) {
    // Fiche créée à l'instant pour cet ami Steam avec ce compte même : elle est déjà complète,
    // il faut la garder (la jeter ferait disparaître l'association demandée).
    return created ? [...links, person] : [...links];
  }
  const kept = person.accounts.filter((x) => !(a.platform === 'steam' && x.platform === 'steam'));
  if (kept.length >= MAX_ACCOUNTS) return [...links];
  const updated: LinkedFriend = { ...person, accounts: [...kept, a] };
  const rest = withoutAccount(links, a, person.id);
  return created ? [...rest, updated] : rest.map((p) => (p.id === updated.id ? updated : p));
}

/** Retire un compte d'une fiche ; la fiche disparaît avec son dernier compte. */
export function removeAccount(links: readonly LinkedFriend[], personId: string, a: FriendAccount): LinkedFriend[] {
  return links
    .map((p) => (p.id === personId ? { ...p, accounts: p.accounts.filter((x) => !sameAccount(x, a)) } : p))
    .filter((p) => p.accounts.length > 0);
}

export function removePerson(links: readonly LinkedFriend[], personId: string): LinkedFriend[] {
  return links.filter((p) => p.id !== personId);
}

/** Renomme une fiche (nom nettoyé, 40 caractères au plus) ; un nom vide ou une fiche inconnue ne changent rien. */
export function renamePerson(links: readonly LinkedFriend[], personId: string, name: string): LinkedFriend[] {
  const clean = cleanName(name);
  if (!clean || !links.some((p) => p.id === personId)) return [...links];
  return links.map((p) => (p.id === personId ? { ...p, name: clean } : p));
}

/** Nouvelle fiche hors Steam avec son premier compte (qui quitte son ancienne fiche). */
export function addPerson(links: readonly LinkedFriend[], name: string, a: FriendAccount, now: Date, rand: () => number = Math.random): { links: LinkedFriend[]; id: string } {
  const id = freshId(links, rand);
  const person: LinkedFriend = { id, name: cleanName(name) || t('Ami'), accounts: [a], createdAt: now.toISOString() };
  return { links: [...withoutAccount(links, a, null), person], id };
}

/**
 * Relie une fiche à un ami Steam : si l'ami Steam a déjà sa fiche, les comptes y sont réunis (sans doublon)
 * et l'autre fiche disparaît ; sinon le compte Steam est ajouté à la fiche.
 */
export function linkToSteam(links: readonly LinkedFriend[], personId: string, steamId: string, steamName: string, now: Date, rand: () => number = Math.random): LinkedFriend[] {
  const person = links.find((p) => p.id === personId);
  if (!person) return [...links];
  const steamPerson = personOfSteam(links, steamId);
  if (!steamPerson || steamPerson.id === personId) return addAccount(links, { personId }, { platform: 'steam', id: steamId }, now, rand);
  const accounts = [...steamPerson.accounts];
  for (const a of person.accounts) {
    if (a.platform === 'steam' || accounts.length >= MAX_ACCOUNTS || accounts.some((x) => sameAccount(x, a))) continue;
    accounts.push(a);
  }
  return links.filter((p) => p.id !== personId).map((p) => (p.id === steamPerson.id ? { ...p, accounts } : p));
}

const nameKey = (s: string) => normalize(s).replace(/\s+/g, ' ');

/**
 * « Même personne ? » : fiche hors Steam dont le nom (ou un pseudo avant #) est celui d'un ami Steam,
 * tel qu'affiché (surnom compris) ou son pseudo Steam.
 */
export function sameNameSuggestions(links: readonly LinkedFriend[], steamFriends: readonly { steamId: string; name: string; personaName?: string }[]): { personId: string; steamId: string }[] {
  const out: { personId: string; steamId: string }[] = [];
  for (const p of links) {
    if (p.accounts.some((a) => a.platform === 'steam')) continue;
    const keys = new Set([p.name, ...p.accounts.map((a) => a.id.split('#')[0])].map(nameKey).filter((k) => chars(k) >= 3));
    for (const f of steamFriends) if (keys.has(nameKey(f.name)) || (f.personaName !== undefined && keys.has(nameKey(f.personaName)))) out.push({ personId: p.id, steamId: f.steamId });
  }
  return out;
}

/** Plateformes où j'ai un jeu (non masqué) et où il a un compte ; Steam s'il est mon ami Steam. */
export function platformsInCommon(myGames: readonly Game[], accounts: readonly FriendAccount[], steamFriend: boolean): FriendAccountPlatform[] {
  const mine = new Set(myGames.filter((g) => !g.hidden).map((g) => g.platform));
  const theirs = new Set<string>(accounts.map((a) => a.platform));
  if (steamFriend) theirs.add('steam');
  return FRIEND_PLATFORMS.filter((p) => mine.has(p) && theirs.has(p));
}

/** Mes jeux des plateformes en commun (hors Steam, comparé ailleurs) : installés, puis les plus joués. */
export function playTogether(myGames: readonly Game[], platforms: readonly FriendAccountPlatform[], max = 8): Game[] {
  const set = new Set<string>(platforms.filter((p) => p !== 'steam'));
  return myGames
    .filter((g) => !g.hidden && set.has(g.platform))
    .sort((a, b) => Number(b.installed) - Number(a.installed) || (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0) || a.title.localeCompare(b.title, 'fr'))
    .slice(0, max);
}

/** Fiches qui ont un compte sur une plateforme, par nom (carte « Tes amis sur … » d'une fiche de jeu). */
export function friendsOnPlatform(links: readonly LinkedFriend[], p: FriendAccountPlatform): { person: LinkedFriend; ids: string[] }[] {
  return links
    .map((person) => ({ person, ids: person.accounts.filter((a) => a.platform === p).map((a) => a.id) }))
    .filter((f) => f.ids.length > 0)
    .sort((a, b) => a.person.name.localeCompare(b.person.name, 'fr'));
}

/** Nombre d'amis par plateforme (Steam : amis Steam + fiches reliées à un compte Steam hors de la liste). */
export function platformCounts(
  links: readonly LinkedFriend[],
  steamFriendIds: readonly string[],
  extra?: { xbox: readonly XboxFriend[] },
): { platform: FriendAccountPlatform; count: number }[] {
  const steam = new Set(steamFriendIds);
  for (const p of links) for (const a of p.accounts) if (a.platform === 'steam') steam.add(a.id);
  // Amis du compte Xbox connecté sans fiche : comptés en plus (une fiche qui a leur gamertag l'est déjà).
  const xboxAlone = (extra?.xbox ?? []).filter((f) => !personOfXbox(links, f)).length;
  return FRIEND_PLATFORMS.map((platform) => ({
    platform,
    count:
      platform === 'steam'
        ? steam.size
        : links.filter((p) => p.accounts.some((a) => a.platform === platform)).length + (platform === 'xbox' ? xboxAlone : 0),
  })).filter((c) => c.count > 0);
}
