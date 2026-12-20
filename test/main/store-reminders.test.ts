import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { StoreRemindersStore } from '../../src/main/store-reminders';

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe('StoreRemindersStore (rappels de jeux gratuits et jeux récupérés)', () => {
  it('programme, bascule, recalcule selon le délai et persiste sur disque', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-rem-'));
    dirs.push(dir);
    let now = Date.parse('2026-12-20T12:00:00Z');

    const store = new StoreRemindersStore(dir, () => now);
    const initial = await store.get();
    expect(initial).toEqual({ lead: 'eve-19', reminders: [], claimed: [] });

    // Active un rappel sur un jeu gratuit qui expire le 25 déc. à 16:00
    const s1 = await store.toggleReminder({
      id: 'epic:control',
      title: 'Control',
      shop: 'Epic Games Store',
      url: 'https://store.epicgames.com/p/control',
      endsAt: '2026-12-25T16:00:00Z',
    });
    expect(s1.reminders).toHaveLength(1);
    const eveAt = s1.reminders[0].notifyAt;

    // Changer le délai à « 6 h avant » recalcule la date du rappel non envoyé
    const s2 = await store.setLead('6h');
    expect(s2.lead).toBe('6h');
    expect(s2.reminders[0].notifyAt).toBe('2026-12-25T10:00:00.000Z');
    expect(s2.reminders[0].notifyAt).not.toBe(eveAt);

    // Nouvelle instance (redémarrage de l'appli) retrouve les données persistées
    const reloaded = new StoreRemindersStore(dir, () => now);
    expect((await reloaded.get()).reminders).toHaveLength(1);

    // Bascule à nouveau : retire le rappel
    const s3 = await reloaded.toggleReminder({
      id: 'epic:control',
      title: 'Control',
      shop: 'Epic Games Store',
      url: 'https://store.epicgames.com/p/control',
      endsAt: '2026-12-25T16:00:00Z',
    });
    expect(s3.reminders).toHaveLength(0);
  });

  it('marquer un jeu gratuit comme récupéré retire son rappel et permet d’annuler', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-rem-'));
    dirs.push(dir);
    const now = Date.parse('2026-12-20T12:00:00Z');
    const store = new StoreRemindersStore(dir, () => now);

    await store.toggleReminder({
      id: 'gog:dredge',
      title: 'Dredge',
      shop: 'GOG',
      url: 'https://www.gog.com/game/dredge',
      endsAt: '2026-12-25T16:00:00Z',
    });
    const claimed = await store.markClaimed({
      id: 'gog:dredge',
      title: 'Dredge',
      shop: 'GOG',
      regular: 3299,
      currency: 'CAD',
    });
    expect(claimed.reminders).toHaveLength(0);
    expect(claimed.claimed).toHaveLength(1);
    expect(claimed.claimed[0]).toMatchObject({ id: 'gog:dredge', regular: 3299, currency: 'CAD' });

    const undone = await store.unmarkClaimed('gog:dredge');
    expect(undone.claimed).toHaveLength(0);
  });

  it('déclenche dueReminders une seule fois à l’échéance et ignore les offres déjà terminées', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-rem-'));
    dirs.push(dir);
    let now = Date.parse('2026-12-20T12:00:00Z');
    const store = new StoreRemindersStore(dir, () => now);
    await store.setLead('6h');

    await store.toggleReminder({
      id: 'epic:soon',
      title: 'Control',
      shop: 'Epic Games Store',
      url: 'https://store.epicgames.com/p/control',
      endsAt: '2026-12-21T16:00:00Z', // rappel prévu le 21 déc. à 10:00
    });

    // Avant 10:00 : rien à envoyer
    expect(await store.dueReminders(Date.parse('2026-12-21T09:59:00Z'))).toEqual([]);

    // À 10:05 : déclenché une fois
    const due1 = await store.dueReminders(Date.parse('2026-12-21T10:05:00Z'));
    expect(due1.map((r) => r.id)).toEqual(['epic:soon']);

    // Re-vérification 15 min plus tard : déjà notifié → vide
    expect(await store.dueReminders(Date.parse('2026-12-21T10:20:00Z'))).toEqual([]);
  });

  it('refuse les liens non https pour les rappels', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-rem-'));
    dirs.push(dir);
    const store = new StoreRemindersStore(dir, () => Date.parse('2026-12-20T12:00:00Z'));
    const res = await store.toggleReminder({
      id: 'bad',
      title: 'Test',
      shop: 'Epic',
      url: 'javascript:alert(1)',
      endsAt: '2026-12-25T16:00:00Z',
    });
    expect(res.reminders).toHaveLength(0);
  });

  it('respecte maxCount dans dueReminders et garde le surplus pour le passage suivant', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-rem-'));
    dirs.push(dir);
    const now = Date.parse('2026-12-20T12:00:00Z');
    const store = new StoreRemindersStore(dir, () => now);
    await store.setLead('6h');

    for (let i = 1; i <= 4; i++) {
      await store.toggleReminder({
        id: `epic:game-${i}`,
        title: `Game ${i}`,
        shop: 'Epic Games Store',
        url: `https://store.epicgames.com/p/game-${i}`,
        endsAt: '2026-12-21T16:00:00Z',
      });
    }

    const first = await store.dueReminders(Date.parse('2026-12-21T10:05:00Z'), 3);
    expect(first).toHaveLength(3);
    const second = await store.dueReminders(Date.parse('2026-12-21T10:20:00Z'), 3);
    expect(second).toHaveLength(1);
    expect(second[0].id).toBe('epic:game-4');
  });
});
