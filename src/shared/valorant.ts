import type { ValorantMatch } from './types';
import { t } from './i18n';

/**
 * Valorant (spec 2026-12-07-connexion-xbox-riot §6) : noms des rangs, files, cartes et agents tirés de
 * tables du code (aucun service tiers), et statistiques sur les parties connues.
 */

// Clés complètes (« Argent {n} ») : « Argent » seul veut déjà dire « Money » dans l'interface.
const RANK_GROUPS: readonly { name: (n: number) => string; color: string }[] = [
  { name: (n: number) => t('Fer {n}', { n }), color: '#6b6b6b' },
  { name: (n: number) => t('Bronze {n}', { n }), color: '#a5714a' },
  { name: (n: number) => t('Argent {n}', { n }), color: '#b8c2c8' },
  { name: (n: number) => t('Or {n}', { n }), color: '#e1b74b' },
  { name: (n: number) => t('Platine {n}', { n }), color: '#3ea6b5' },
  { name: (n: number) => t('Diamant {n}', { n }), color: '#c27ce8' },
  { name: (n: number) => t('Ascendant {n}', { n }), color: '#3fb67a' },
  { name: (n: number) => t('Immortel {n}', { n }), color: '#d6465a' },
];
const UNRANKED_COLOR = '#8a8f98';
const RADIANT_COLOR = '#f3d36b';

const validTier = (tier: number | null | undefined): tier is number => typeof tier === 'number' && Number.isInteger(tier) && tier >= 3 && tier <= 27;

/** Rang d'après le palier Valorant (3 = Fer 1 … 26 = Immortel 3, 27 = Radiant). */
export function rankName(tier: number | null | undefined): string {
  if (!validTier(tier)) return t('Non classé');
  if (tier === 27) return 'Radiant';
  const group = RANK_GROUPS[Math.floor((tier - 3) / 3)];
  return group.name(((tier - 3) % 3) + 1);
}

export function rankColor(tier: number | null | undefined): string {
  if (!validTier(tier)) return UNRANKED_COLOR;
  if (tier === 27) return RADIANT_COLOR;
  return RANK_GROUPS[Math.floor((tier - 3) / 3)].color;
}

const QUEUES: Record<string, () => string> = {
  competitive: () => t('Compétition'),
  unrated: () => t('Non classé'),
  swiftplay: () => t('Vélocité'),
  spikerush: () => 'Spike Rush',
  deathmatch: () => t('Combat à mort'),
  ggteam: () => t('Escalade'),
  onefa: () => t('Réplication'),
  hurm: () => t('Combat à mort par équipe'),
  premier: () => 'Premier',
  custom: () => t('Personnalisée'),
};

export function queueLabel(code: string): string {
  return Object.prototype.hasOwnProperty.call(QUEUES, code) ? QUEUES[code]() : code;
}

const MAPS: Record<string, string> = {
  Ascent: 'Ascent', Bonsai: 'Split', Duality: 'Bind', Triad: 'Haven', Port: 'Icebox', Foxtrot: 'Breeze',
  Canyon: 'Fracture', Pitt: 'Pearl', Jam: 'Lotus', Juliett: 'Sunset', Infinity: 'Abyss', Rook: 'Corrode',
  HURM_Alley: 'District', HURM_Yard: 'Piazza', HURM_Bowl: 'Kasbah', HURM_Helix: 'Drift', HURM_HighTide: 'Glitch',
};

/** Nom d'une carte d'après son chemin (« /Game/Maps/Bonsai/Bonsai » → « Split ») ; inconnue : son dernier segment. */
export function mapName(mapId: string): string {
  const last = mapId.split('/').filter(Boolean).at(-1) ?? mapId;
  if (last === 'Range') return t('Le Stand');
  return Object.prototype.hasOwnProperty.call(MAPS, last) ? MAPS[last] : last;
}

const AGENTS: Record<string, string> = {
  'add6443a-41bd-e414-f6ad-e58d267f4e95': 'Jett',
  'a3bfb853-43b2-7238-a4f1-ad90e9e46bcc': 'Reyna',
  'f94c3b30-42be-e959-889c-5aa313dba261': 'Raze',
  '569fdd95-4d10-43ab-ca70-79becc718b46': 'Sage',
  '320b2a48-4d9b-a075-30f1-1f93a9b638fa': 'Sova',
  'eb93336a-449b-9c1b-0a54-a891f7921d69': 'Phoenix',
  '9f0d8ba9-4140-b941-57d3-a7ad57c6b417': 'Brimstone',
  '707eab51-4836-f488-046a-cda6bf494859': 'Viper',
  '8e253930-4c05-31dd-1b6c-968525494517': 'Omen',
  '117ed9e3-49f3-6512-3ccf-0cada7e3823b': 'Cypher',
  '5f8d3a7f-467b-97f3-062c-13acf203c006': 'Breach',
  '1e58de9c-4950-5125-93e9-a0aee9f98746': 'Killjoy',
  '6f2a04ca-43e0-be17-7f36-b3908627744d': 'Skye',
  '7f94d92c-4234-0a36-9646-3a87eb8b5c89': 'Yoru',
  '41fb69c1-4189-7b37-f117-bcaf1e96f1bf': 'Astra',
  '601dbbe7-43ce-be57-2a40-4abd24953621': 'KAY/O',
  '22697a3d-45bf-8dd7-4fec-84a9e28c69d7': 'Chamber',
  'bb2a4828-46eb-8cd1-e765-15848195d751': 'Neon',
  'dade69b4-4f5a-8528-247b-219e5a1facd6': 'Fade',
  '95b78ed7-4637-86d9-7e41-71ba8c293152': 'Harbor',
  'e370fa57-4757-3604-3648-499e1f642d3f': 'Gekko',
  'cc8b64c8-4b25-4ff9-6e7f-37b4da43d235': 'Deadlock',
  '0e38b510-41a8-5780-5e8f-568b2a4f2d6c': 'Iso',
  '1dbf2edd-4729-0984-3115-daa5eed44993': 'Clove',
  'efba5359-4016-a1e5-7626-b1ae76895940': 'Vyse',
  'b444168c-4e35-8076-db47-ef9bf368f384': 'Tejo',
  'df1cb487-4902-002e-5c17-d28e83e78588': 'Waylay',
};

export function agentName(uuid: string): string {
  const key = uuid.toLowerCase();
  return Object.prototype.hasOwnProperty.call(AGENTS, key) ? AGENTS[key] : t('Agent inconnu');
}

export interface ValorantStats {
  count: number; wins: number; winRate: number | null; kd: number | null; minutes: number; since: string | null;
  topAgents: { agent: string; count: number }[];
}

/** Taux de victoire, K/D, temps en partie et agents les plus joués sur les parties connues. */
export function valorantStats(matches: readonly ValorantMatch[]): ValorantStats {
  const count = matches.length;
  const wins = matches.filter((m) => m.result === 'win').length;
  const kills = matches.reduce((s, m) => s + m.kills, 0);
  const deaths = matches.reduce((s, m) => s + m.deaths, 0);
  const minutes = matches.reduce((s, m) => s + m.minutes, 0);
  let since: string | null = null;
  for (const m of matches) if (since === null || Date.parse(m.startedAt) < Date.parse(since)) since = m.startedAt;
  const agents = new Map<string, number>();
  for (const m of matches) agents.set(m.agent, (agents.get(m.agent) ?? 0) + 1);
  const topAgents = [...agents]
    .map(([agent, n]) => ({ agent, count: n }))
    .sort((a, b) => b.count - a.count || a.agent.localeCompare(b.agent, 'fr'))
    .slice(0, 3);
  return { count, wins, winRate: count ? wins / count : null, kd: count ? kills / Math.max(1, deaths) : null, minutes, since, topAgents };
}
