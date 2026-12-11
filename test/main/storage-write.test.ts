import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Renommage refusé un instant (antivirus, OneDrive…) : simulé ici sur le vrai système de fichiers.
const fail = vi.hoisted(() => ({ codes: [] as string[] }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  const rename = async (from: string, to: string) => {
    const code = fail.codes.shift();
    if (code) throw Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
    return real.rename(from, to);
  };
  return { ...real, default: { ...real, rename }, rename };
});

const { Storage, writeFileAtomic } = await import('../../src/main/storage');
const crypto = { encrypt: (s: string) => Buffer.from(s, 'utf8'), decrypt: (b: Buffer) => b.toString('utf8') };
const data = { favorites: ['steam:1'], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} };

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-write-'));
  fail.codes = [];
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('écriture atomique (n° 3 de l’audit)', () => {
  it('retries a rename briefly refused by an antivirus lock (EPERM, EBUSY, EACCES) instead of losing the save', async () => {
    const storage = new Storage(dir, crypto, 1);
    fail.codes = ['EPERM', 'EBUSY', 'EACCES'];
    await storage.writeUserData(data);
    expect(JSON.parse(await readFile(path.join(dir, 'user-data.json'), 'utf8'))).toEqual(data);
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('gives up after a few tries with the error (never swallowed) and leaves no temporary file behind', async () => {
    fail.codes = Array(10).fill('EBUSY');
    await expect(writeFileAtomic(path.join(dir, 'x.json'), '{}', 1)).rejects.toMatchObject({ code: 'EBUSY' });
    expect(await readdir(dir)).toEqual([]);
    fail.codes = ['ENOSPC'];
    await expect(writeFileAtomic(path.join(dir, 'x.json'), '{}', 1)).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(fail.codes).toEqual([]); // pas de nouvel essai pour une autre erreur
    expect(await readdir(dir)).toEqual([]);
  });
});
