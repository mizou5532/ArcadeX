// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Achievement } from '@shared/types';
import { AchievementRing, achievementIconSrcs } from '../../src/renderer/components/AchievementRing';

describe('icônes de succès Steam (secours CDN et repli sans image cassée)', () => {
  it('normalise http en https et prépare des miroirs CDN officiels pour les icônes de succès', () => {
    const srcs = achievementIconSrcs(
      'http://media.steampowered.com/steamcommunity/public/images/apps/367520/hash123.jpg',
    );
    expect(srcs[0]).toBe('https://media.steampowered.com/steamcommunity/public/images/apps/367520/hash123.jpg');
    expect(srcs).toContain('https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/367520/hash123.jpg');
    expect(srcs).toContain('https://shared.fastly.steamstatic.com/community_assets/images/apps/367520/hash123.jpg');
    expect(srcs).toContain('https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/367520/hash123.jpg');
  });

  it('bascule sur les miroirs CDN puis sur le badge trophée en cas d’échec de chargement', () => {
    const ach: Achievement = {
      id: 'A1',
      name: 'Meurtrier',
      unlocked: true,
      icon: 'https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/367520/hash123.jpg',
    };
    const { container } = render(
      <AchievementRing
        summary={{ unlocked: 1, total: 10, recent: [ach] }}
        all={[ach]}
      />,
    );

    const img1 = container.querySelector('img');
    expect(img1?.getAttribute('src')).toContain('steamcdn-a.akamaihd.net');

    // Simule l'échec du premier hôte → bascule sur le miroir Cloudflare
    fireEvent.error(img1!);
    const img2 = container.querySelector('img');
    expect(img2?.getAttribute('src')).toContain('cdn.cloudflare.steamstatic.com');

    // Simule l'échec de tous les miroirs restants → plus aucune balise <img> cassée, badge trophée à la place
    fireEvent.error(img2!);
    const img3 = container.querySelector('img');
    expect(img3?.getAttribute('src')).toContain('shared.fastly.steamstatic.com');
    fireEvent.error(img3!);
    expect(container.querySelector('img')).toBeNull();
  });
});
