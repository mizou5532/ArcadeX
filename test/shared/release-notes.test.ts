import { describe, expect, it } from 'vitest';
import { countReleaseKinds, detectReleaseTopic, parseReleaseNotes, sectionKind, splitHighlights } from '../../src/shared/release-notes';

describe('parseReleaseNotes', () => {
  it('lit les sections et les points du Markdown de build/release-notes.md', () => {
    const md = [
      '## Nouveautés de la version 0.3.72',
      '',
      '### Nouveautés',
      '- **Page Amis toute neuve** : vois qui joue en ce moment.',
      '- **Connexion Xbox** : relie ton compte',
      '  pour voir tes jeux.',
      '',
      '### Améliorations',
      '- **Jeux en commun** : la liste complète.',
      '',
      '### Corrections',
      '- La barre du haut ne passe plus sous les boutons de Windows.',
    ].join('\r\n');
    expect(parseReleaseNotes(md)).toEqual([
      { title: 'Nouveautés', kind: 'new', items: [
        { title: 'Page Amis toute neuve', text: 'vois qui joue en ce moment.' },
        { title: 'Connexion Xbox', text: 'relie ton compte pour voir tes jeux.' },
      ] },
      { title: 'Améliorations', kind: 'improved', items: [{ title: 'Jeux en commun', text: 'la liste complète.' }] },
      { title: 'Corrections', kind: 'fixed', items: [{ text: 'La barre du haut ne passe plus sous les boutons de Windows.' }] },
    ]);
  });

  it('lit aussi le HTML de GitHub (titres, puces, gras, entités)', () => {
    const html = '<h2>What&#8217;s new in 0.3.72</h2><h3>Fixed</h3><ul><li><strong>Small window</strong>: the top bar &amp; buttons fit.</li></ul>';
    expect(parseReleaseNotes(html)).toEqual([{ title: 'Fixed', kind: 'fixed', items: [{ title: 'Small window', text: 'the top bar & buttons fit.' }] }]);
  });

  it('un gras sans séparateur reste dans la phrase (anciennes notes)', () => {
    const md = '### Page Amis\n- **On joue à quoi ce soir ?** montre maintenant tous vos jeux en commun.';
    expect(parseReleaseNotes(md)).toEqual([{ title: 'Page Amis', kind: 'other', items: [{ text: 'On joue à quoi ce soir ? montre maintenant tous vos jeux en commun.' }] }]);
  });

  it('un texte sans titre ni puce devient un point ; rien d’utile → liste vide', () => {
    expect(parseReleaseNotes('Corrections diverses')).toEqual([{ title: '', kind: 'other', items: [{ text: 'Corrections diverses' }] }]);
    expect(parseReleaseNotes('')).toEqual([]);
    expect(parseReleaseNotes(null)).toEqual([]);
    expect(parseReleaseNotes('## Nouveautés de la version 1.0\n\n---\n')).toEqual([]);
  });

  it('coupe les textes trop longs et limite le nombre de points', () => {
    const long = parseReleaseNotes(`- ${'a'.repeat(1000)}`)[0]!.items[0]!.text;
    expect(long.length).toBe(400);
    expect(long.endsWith('…')).toBe(true);
    const many = Array.from({ length: 40 }, (_, i) => `- Point ${i}`).join('\n');
    expect(parseReleaseNotes(many)[0]!.items).toHaveLength(24);
  });
});

describe('sectionKind', () => {
  it.each([
    ['New', 'new'], ['Nouveautés', 'new'], ['Nouveau', 'new'], ['Improved', 'improved'], ['Améliorations', 'improved'],
    ['Fixed', 'fixed'], ['Bug fixes', 'fixed'], ['Corrections', 'fixed'], ['Page Amis', 'other'],
  ])('%s → %s', (title, kind) => expect(sectionKind(title)).toBe(kind));
});

describe('splitHighlights', () => {
  it('met en avant 3 nouveautés au plus, le reste en lignes', () => {
    const notes = parseReleaseNotes('### New\n- **A**: a\n- **B**: b\n- **C**: c\n- **D**: d\n### Fixed\n- **E**: e');
    const { highlights, rest } = splitHighlights(notes);
    expect(highlights.map((p) => p.title)).toEqual(['A', 'B', 'C']);
    expect(rest.map((p) => [p.title, p.kind])).toEqual([['D', 'new'], ['E', 'fixed']]);
  });

  it('sans section « Nouveautés » : les premiers points (pas les corrections)', () => {
    const notes = parseReleaseNotes('### Corrections\n- **E**: e\n### Page Amis\n- **A**: a');
    const { highlights, rest } = splitHighlights(notes);
    expect(highlights.map((p) => p.title)).toEqual(['A']);
    expect(rest.map((p) => p.title)).toEqual(['E']);
  });
});

describe('countReleaseKinds', () => {
  it('compte les nouveautés, améliorations et corrections par section', () => {
    const notes = parseReleaseNotes('### Nouveautés\n- **A** : a\n- **B** : b\n### Améliorations\n- **C** : c\n### Corrections\n- **D** : d');
    expect(countReleaseKinds(notes)).toEqual({ new: 2, improved: 1, fixed: 1, other: 0 });
  });
});

describe('detectReleaseTopic', () => {
  it.each([
    [{ title: 'Boutique comparateur de prix', text: 'Compare les soldes PC.' }, 'store'],
    [{ title: 'Price-comparison Store', text: 'Compare deals.' }, 'store'],
    [{ title: 'Jeux gratuits et rappels', text: 'Epic, GOG et Steam.' }, 'free'],
    [{ title: 'Free games of the week & reminders', text: 'Claim before they expire.' }, 'free'],
    [{ title: 'Bundles Humble et Fanatical', text: 'Signal sur ta liste de souhaits.' }, 'bundles'],
    [{ title: 'Prix dans la recherche rapide', text: 'Tape un jeu dans Ctrl+K.' }, 'search'],
    [{ title: 'Liste de souhaits multi-boutiques', text: 'Suit tous les prix.' }, 'wishlist'],
    [{ title: 'Option pour masquer la Boutique', text: 'Cache l’onglet dans Réglages.' }, 'settings'],
    [{ title: 'Badge « Plus bas historique »', text: 'Clé IsThereAnyDeal.' }, 'low'],
    [{ title: 'Page Amis toute neuve', text: 'Vois qui joue en ce moment.' }, 'friends'],
    [{ title: 'Connexion Xbox', text: 'Relie ton compte.' }, 'xbox'],
    [{ title: 'Tes jeux GOG achetés', text: 'Depuis GOG Galaxy.' }, 'gog'],
    [{ title: 'Mode salon', text: 'Pratique sur la télé.' }, 'salon'],
    [{ title: 'Une fenêtre plus vivante', text: 'Cartes illustrées et icônes.' }, 'window'],
    [{ text: 'Un petit détail réparé.', kind: 'fixed' as const }, 'fix'],
    [{ text: 'Autre nouveauté surprise.', kind: 'new' as const }, 'general'],
  ])('associe %j → %s', (point, expected) => {
    expect(detectReleaseTopic(point)).toBe(expected);
  });
});
