'use strict';
// Grosse bibliothèque (3 000 jeux de toutes plateformes) + 300 fiches d'amis : temps d'affichage des pages.
const fs = require('node:fs');
const path = require('node:path');
const { makeRun } = require('./lib.cjs');

(async () => {
  const R = makeRun('perf');
  const { step, go, visible, shot, sleep, assert, cur } = R;
  const w = () => cur.win;

  // 1. Des jeux complets et réalistes : ceux de la démo, multipliés.
  await R.launch(R.tmpProfile('perf-src'), { demo: true });
  const demo = await w().evaluate(() => window.steammm.getLibrary().then((l) => l.games));
  await R.close();
  // Sans Steam configuré, l'appli retire (à raison) les jeux Steam : on prend ceux des autres plateformes.
  const pool = demo.filter((g) => g.platform !== 'steam');
  console.log('   non-Steam demo games:', pool.length, [...new Set(pool.map((g) => g.platform))].join(','));
  const games = [];
  for (let i = 0; i < 3000; i++) {
    const g = JSON.parse(JSON.stringify(pool[i % pool.length]));
    g.id = `${g.id}-${i}`;
    g.title = `${g.title} ${i}`;
    games.push(g);
  }
  const people = [];
  for (let i = 0; i < 300; i++) {
    people.push({
      id: `ami:${(0xa00000000000 + i).toString(16)}`,
      name: `Ami ${i}`,
      accounts: [
        { platform: 'riot', id: `Joueur${i}#EUW` },
        { platform: 'xbox', id: `Gamer${i}` },
        { platform: 'battlenet', id: `Bnet${i}#${1000 + i}` },
        { platform: 'ubisoft', id: `Ubi${i}` },
        { platform: 'epic', id: `Epic${i}` },
      ],
      createdAt: new Date(Date.UTC(2026, 10, 1) + i * 60000).toISOString(),
    });
  }
  const profile = R.tmpProfile('perf');
  fs.mkdirSync(path.join(profile, 'cache'), { recursive: true });
  fs.writeFileSync(path.join(profile, 'cache', 'library.json'), JSON.stringify({ games, refreshedAt: new Date().toISOString() }));
  fs.writeFileSync(path.join(profile, 'user-data.json'), JSON.stringify({ friendLinks: people }));

  await R.launch(profile, { demo: false });
  await sleep(3000);
  const timed = async (name, hash, ready, limit) => {
    await step(`${name} (limit ${limit} ms)`, async () => {
      await go('#/stats');
      await sleep(800);
      const t0 = Date.now();
      await go(hash);
      await visible(ready(), 20000);
      const ms = Date.now() - t0;
      console.log(`   ${name}: ${ms} ms`);
      await shot(name);
      assert(ms < limit, `${ms} ms`);
    });
  };
  let n = 0;
  await step('a big library is loaded from the cache (> 1500 games)', async () => {
    n = await w().evaluate(() => window.steammm.getLibrary().then((l) => l.games.length));
    console.log('   games kept:', n);
    assert(n > 1500, 'games ' + n);
  });
  const countRe = () => new RegExp(String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u202f\\u00a0]?') + ' jeux');
  await timed('library page', '#/library', () => w().getByText(countRe()), 3000);
  await timed('friends hub with 300 cards', '#/friends', () => w().getByRole('heading', { name: /^Sur d’autres plateformes \(300\)$/ }), 3000);
  await timed('a friend card (Ensemble over 3000 games)', '#/ami/ami%3Aa00000000005', () => w().getByRole('region', { name: 'Ensemble' }), 3000);
  const valorant = games.find((g) => g.platform === 'riot').id;
  await timed('VALORANT page with 300 Riot friends', '#/game/' + encodeURIComponent(valorant), () => w().getByRole('complementary', { name: 'Tes amis sur Riot Games' }), 4000);
  await timed('stats page', '#/stats', () => w().locator('main'), 4000);
  await step('library scroll stays smooth (long tasks while scrolling)', async () => {
    await go('#/library');
    await visible(w().getByText(countRe()), 10000);
    const long = await w().evaluate(async () => {
      // Le vrai conteneur qui défile : le plus grand élément dont le contenu dépasse.
      const main = [...document.querySelectorAll('main, main *')].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.scrollHeight - a.scrollHeight)[0] || document.scrollingElement;
      const start = main.scrollTop;
      let longest = 0;
      const obs = new PerformanceObserver((list) => list.getEntries().forEach((e) => (longest = Math.max(longest, e.duration))));
      obs.observe({ type: 'longtask', buffered: false });
      for (let i = 0; i < 40; i++) {
        main.scrollTop += 600;
        await new Promise((r) => requestAnimationFrame(() => r()));
      }
      await new Promise((r) => setTimeout(r, 300));
      obs.disconnect();
      // Étalonnage : une tâche volontairement longue (150 ms) doit être vue, sinon la mesure ne prouve rien.
      let calib = 0;
      const obs2 = new PerformanceObserver((list) => list.getEntries().forEach((e) => (calib = Math.max(calib, e.duration))));
      obs2.observe({ type: 'longtask', buffered: false });
      await new Promise((r) => setTimeout(() => { const t = performance.now(); while (performance.now() - t < 150); r(); }, 0));
      await new Promise((r) => setTimeout(r, 300));
      obs2.disconnect();
      return { calib, longest, moved: main.scrollTop - start, height: main.scrollHeight, tag: main.tagName, cards: document.querySelectorAll('main img, main [data-game-id], main a[href*="game"]').length };
    });
    console.log('   scroll:', JSON.stringify(long));
    console.log('   longest task while scrolling:', Math.round(long.longest), 'ms');
    assert(long.calib >= 100, 'the long-task probe sees nothing: ' + long.calib);
    assert(long.moved > 5000, 'did not scroll: ' + long.moved);
    assert(long.longest < 250, 'long task ' + long.longest);
  });
  const mem = await cur.app.evaluate(({ app }) => app.getAppMetrics().reduce((s, m) => s + m.memory.workingSetSize, 0));
  console.log('   total memory (all processes):', Math.round(mem / 1024), 'MB');
  await R.close();
  const s = R.report();
  process.exit(s.failed.length || s.pageErrors.length ? 1 : 0);
})().catch((e) => {
  console.error('CRASH', e);
  process.exit(2);
});
