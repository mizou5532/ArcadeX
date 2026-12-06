import { describe, expect, it } from 'vitest';
import {
  FRIEND_PLATFORMS,
  MAX_ACCOUNTS,
  MAX_NAME,
  MAX_PEOPLE,
  accountUrl,
  addAccount,
  addPerson,
  checkAccount,
  cleanFriendLinks,
  linkToSteam,
  removeAccount,
  removePerson,
  sameAccount,
} from '../../src/shared/friend-links';
import type { FriendAccount, FriendAccountPlatform, LinkedFriend } from '../../src/shared/types';
import { canonical, flattenUserData, mergeItems, unflattenUserData } from '../../src/main/sync-merge';
import type { UserData } from '../../src/main/storage';

/**
 * Essais au hasard (graine fixe, donc rejouables) des règles des fiches d'amis : des entrées hostiles ou
 * absurdes ne doivent jamais faire planter, ni laisser passer une fiche que le nettoyage changerait encore.
 */

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = [
  'Karim', 'léa', 'ÉLODIE', 'İstanbul', 'straße', 'Ωmega', '李小龍', 'é', 'é', '😀', '👩‍👩‍👧', '#', '##', '#EUW', '#FR', '#2194',
  '#12', '#1234567', ' ', '  ', ' ', ' ', '\t', '\n', '\u0000', '\u0007', '\u007f', '​', '‮', '﻿', '\ud800',
  '.', '_', '-', '<img src=x onerror=alert(1)>', '"', "'", '/', '\\', '%', '?', '&', 'a'.repeat(20), '0', '7', '123', 'x',
];

function str(r: () => number, max = 6): string {
  let s = '';
  const n = Math.floor(r() * max);
  for (let i = 0; i < n; i++) s += PIECES[Math.floor(r() * PIECES.length)];
  return s;
}

const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

function anyValue(r: () => number, depth = 0): unknown {
  const k = Math.floor(r() * 9);
  if (k === 0) return null;
  if (k === 1) return Math.floor(r() * 1e6) - 5e5;
  if (k === 2) return r() < 0.5;
  if (k === 3 && depth < 2) return Array.from({ length: Math.floor(r() * 4) }, () => anyValue(r, depth + 1));
  if (k === 4 && depth < 2) return { [str(r, 2) || 'k']: anyValue(r, depth + 1) };
  return str(r);
}

function rawAccount(r: () => number): unknown {
  if (r() < 0.1) return anyValue(r);
  const platform = r() < 0.9 ? pick(r, FRIEND_PLATFORMS) : str(r, 2);
  const id = r() < 0.2 ? anyValue(r) : r() < 0.3 ? `${pick(r, ['76561198000000001', '76561198000000002', 'demo-karim'])}` : str(r);
  return { platform, id };
}

function rawCard(r: () => number): unknown {
  if (r() < 0.05) return anyValue(r);
  const hex = Array.from({ length: 12 }, () => '0123456789abcdef'[Math.floor(r() * (r() < 0.3 ? 2 : 16))]).join('');
  return {
    id: r() < 0.9 ? `ami:${hex}` : str(r, 3),
    name: r() < 0.9 ? str(r, 8) : anyValue(r),
    accounts: r() < 0.95 ? Array.from({ length: Math.floor(r() * 16) }, () => rawAccount(r)) : anyValue(r),
    createdAt: r() < 0.7 ? new Date(Date.UTC(2026, 0, 1) + Math.floor(r() * 3e10)).toISOString() : anyValue(r),
  };
}

const rawList = (r: () => number, n = 30): unknown[] => Array.from({ length: Math.floor(r() * n) }, () => rawCard(r));

/** Ce que doit respecter toute liste gardée : ce que le fichier, la synchro et l'interface supposent. */
function expectValid(list: LinkedFriend[]): void {
  expect(list.length).toBeLessThanOrEqual(MAX_PEOPLE);
  const ids = new Set<string>();
  const owners = new Map<string, string>();
  for (const p of list) {
    expect(p.id).toMatch(/^ami:[0-9a-f]{12}$/);
    expect(ids.has(p.id)).toBe(false);
    ids.add(p.id);
    expect(p.name).toBe(p.name.trim());
    expect(p.name.length).toBeGreaterThan(0);
    expect([...p.name].length).toBeLessThanOrEqual(MAX_NAME);
    expect(p.name).not.toMatch(/\p{Cc}/u);
    expect(p.name).not.toMatch(/\s{2}/);
    expect(p.accounts.length).toBeGreaterThan(0);
    expect(p.accounts.length).toBeLessThanOrEqual(MAX_ACCOUNTS);
    expect(p.accounts.filter((a) => a.platform === 'steam').length).toBeLessThanOrEqual(1);
    for (const a of p.accounts) {
      expect(checkAccount(a.platform, a.id)).toEqual({ id: a.id });
      const key = `${a.platform}:${a.id.normalize('NFC').toLocaleLowerCase('fr')}`;
      expect(owners.get(key) ?? p.id).toBe(p.id);
      owners.set(key, p.id);
    }
    expect(Number.isFinite(Date.parse(p.createdAt))).toBe(true);
  }
}

describe('fiches d’amis : essais au hasard', () => {
  it('cleaning never throws, keeps only valid cards and is stable (cleaning twice changes nothing)', () => {
    const r = rng(20261206);
    for (let i = 0; i < 1500; i++) {
      const raw = r() < 0.05 ? anyValue(r) : rawList(r);
      const once = cleanFriendLinks(raw);
      expectValid(once);
      expect(canonical(cleanFriendLinks(once))).toBe(canonical(once));
      expect(canonical(cleanFriendLinks(JSON.parse(JSON.stringify(once))))).toBe(canonical(once));
    }
  });

  it('checking an identifier never throws and gives back an identifier that checks the same', () => {
    const r = rng(7);
    for (let i = 0; i < 20000; i++) {
      const p = pick(r, FRIEND_PLATFORMS);
      const raw = r() < 0.05 ? anyValue(r) : str(r, 5);
      const res = checkAccount(p, raw);
      if ('id' in res) {
        expect(checkAccount(p, res.id)).toEqual(res);
        expect(res.id).toBe(res.id.trim());
        expect(res.id).not.toMatch(/\p{Cc}/u);
      } else {
        expect(res.error.length).toBeGreaterThan(5);
      }
    }
  });

  it('a public page is always an https address on the expected site, whatever the identifier', () => {
    const r = rng(99);
    const hosts: Partial<Record<FriendAccountPlatform, string>> = { steam: 'steamcommunity.com', riot: 'tracker.gg', battlenet: 'overwatch.blizzard.com' };
    for (let i = 0; i < 20000; i++) {
      const p = pick(r, FRIEND_PLATFORMS);
      const id = r() < 0.5 ? str(r, 5) : `${str(r, 2)}#${str(r, 2)}`;
      const url = accountUrl({ platform: p, id });
      if (url === null) continue;
      const u = new URL(url);
      expect(u.protocol).toBe('https:');
      expect(u.hostname).toBe(hosts[p]);
      expect(u.hash).toBe('');
      expect(u.search).toBe('');
      expect(url).not.toMatch(/[\s"'<>\\]/);
    }
  });

  it('adding, moving and removing accounts and cards in any order keeps the list valid', () => {
    const r = rng(4242);
    const now = new Date('2026-12-06T12:00:00Z');
    for (let run = 0; run < 150; run++) {
      let links = cleanFriendLinks(rawList(r, 12));
      for (let step = 0; step < 40; step++) {
        const p = pick(r, FRIEND_PLATFORMS);
        const checked = checkAccount(p, r() < 0.5 ? pick(r, ['Karim#EUW', 'Mehdi#7777', 'Lea#2194', 'KarimEA', 'Nora_Ubi', '76561198000000001', '76561198000000002']) : str(r, 4));
        const account: FriendAccount | null = 'id' in checked ? { platform: p, id: checked.id } : null;
        const someone = links.length ? pick(r, links) : null;
        const op = Math.floor(r() * 6);
        if (op === 0 && account && p !== 'steam' && links.length < MAX_PEOPLE) links = addPerson(links, str(r, 6), account, now, r).links;
        else if (op === 1 && account && someone) links = addAccount(links, { personId: someone.id }, account, now, r);
        else if (op === 2 && account && p === 'steam') links = addAccount(links, { steamId: account.id, name: str(r, 4) }, { platform: 'riot', id: 'Steam#EUW' }, now, r);
        else if (op === 3 && someone) links = removeAccount(links, someone.id, pick(r, someone.accounts));
        else if (op === 4 && someone) links = removePerson(links, someone.id);
        else if (op === 5 && someone) links = linkToSteam(links, someone.id, pick(r, ['76561198000000001', '76561198000000002']), str(r, 4), now, r);
        expectValid(links);
        expect(canonical(cleanFriendLinks(links))).toBe(canonical(links));
      }
    }
  });

  it('two computers merging the same changes end up with the same cards, all valid', () => {
    const r = rng(1312);
    const empty: UserData = { favorites: [], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} };
    const items = (links: LinkedFriend[]) => flattenUserData({ ...empty, friendLinks: links });
    for (let i = 0; i < 400; i++) {
      const base = cleanFriendLinks(rawList(r, 10));
      const edit = (links: LinkedFriend[]): LinkedFriend[] => {
        let out = links;
        for (let k = 0; k < 4; k++) {
          const someone = out.length ? pick(r, out) : null;
          const checked = checkAccount('riot', `${pick(r, ['Karim', 'Mehdi', 'Lea', 'Nora'])}#${pick(r, ['EUW', 'FRA', '1234'])}`);
          const a = { platform: 'riot' as const, id: 'id' in checked ? checked.id : 'Karim#EUW' };
          if (r() < 0.4 || !someone) out = addPerson(out, str(r, 3), a, new Date(Date.UTC(2026, 11, 1 + k)), r).links;
          else if (r() < 0.5) out = addAccount(out, { personId: someone.id }, a, new Date(), r);
          else out = removePerson(out, someone.id);
        }
        return out;
      };
      const pc = edit(base);
      const mac = edit(base);
      const onPc = unflattenUserData(mergeItems(items(base), items(pc), items(mac), true), empty).friendLinks ?? [];
      const onMac = unflattenUserData(mergeItems(items(base), items(mac), items(pc), false), empty).friendLinks ?? [];
      expect(canonical(onMac)).toBe(canonical(onPc));
      expectValid(onPc);
      for (const p of onPc) for (const a of p.accounts) expect(onPc.filter((q) => q.accounts.some((b) => sameAccount(a, b)))).toHaveLength(1);
    }
  });
});
