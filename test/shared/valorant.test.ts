import { describe, expect, it } from 'vitest';
import type { ValorantMatch } from '@shared/types';
import { agentName, mapName, queueLabel, rankColor, rankName, valorantStats } from '@shared/valorant';

describe('Valorant : noms', () => {
  it('nomme les rangs', () => {
    expect(rankName(0)).toBe('Non classé');
    expect(rankName(3)).toBe('Fer 1');
    expect(rankName(14)).toBe('Or 3');
    expect(rankName(21)).toBe('Ascendant 1');
    expect(rankName(27)).toBe('Radiant');
    expect(rankName(null)).toBe('Non classé');
    expect(rankName(99)).toBe('Non classé');
  });
  it('une couleur par groupe de rang', () => {
    expect(rankColor(3)).toBe(rankColor(5));
    expect(rankColor(3)).not.toBe(rankColor(6));
    expect(rankColor(27)).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it('nomme cartes et agents connus, sinon un repli lisible', () => {
    expect(mapName('/Game/Maps/Bonsai/Bonsai')).toBe('Split');
    expect(mapName('/Game/Maps/Ascent/Ascent')).toBe('Ascent');
    expect(mapName('/Game/Maps/HURM/HURM_Alley/HURM_Alley')).toBe('District');
    expect(mapName('/Game/Maps/Zzz/NewMap')).toBe('NewMap');
    expect(agentName('add6443a-41bd-e414-f6ad-e58d267f4e95')).toBe('Jett');
    expect(agentName('ADD6443A-41BD-E414-F6AD-E58D267F4E95')).toBe('Jett');
    expect(agentName('00000000-0000-0000-0000-000000000000')).toBe('Agent inconnu');
  });
  it('libellés de file', () => {
    expect(queueLabel('competitive')).toBe('Compétition');
    expect(queueLabel('unrated')).toBe('Non classé');
    expect(queueLabel('weird')).toBe('weird');
  });
});

describe('Valorant : statistiques', () => {
  const m = (o: Partial<ValorantMatch>): ValorantMatch => ({ id: 'x', startedAt: '2026-12-01T20:00:00Z', minutes: 40, queue: 'competitive', map: 'Ascent', agent: 'Jett', result: 'win', score: [13, 7], kills: 20, deaths: 10, assists: 5, ...o });
  it('sur les parties connues', () => {
    const s = valorantStats([m({ id: 'a' }), m({ id: 'b', result: 'loss', kills: 10, deaths: 20, agent: 'Sage', startedAt: '2026-11-01T20:00:00Z' }), m({ id: 'c', result: 'draw', agent: 'Jett' })]);
    expect(s).toMatchObject({ count: 3, wins: 1, minutes: 120, since: '2026-11-01T20:00:00Z' });
    expect(s.winRate).toBeCloseTo(1 / 3);
    expect(s.kd).toBeCloseTo(50 / 40);
    expect(s.topAgents[0]).toEqual({ agent: 'Jett', count: 2 });
  });
  it('sans partie', () => {
    expect(valorantStats([])).toMatchObject({ count: 0, wins: 0, winRate: null, kd: null, minutes: 0, since: null, topAgents: [] });
  });
});
