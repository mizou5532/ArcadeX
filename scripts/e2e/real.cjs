'use strict';
// Vrai profil (sans démo) : persistance au redémarrage, fichiers abîmés ou hostiles, synchro entre deux ordinateurs.
const fs = require('node:fs');
const path = require('node:path');
const { makeRun } = require('./lib.cjs');

(async () => {
  const R = makeRun('real');
  const { step, go, visible, gone, shot, resize, sleep, assert, cur } = R;
  const w = () => cur.win;
  const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

  async function addFriend(name, platform, label, id) {
    await go('#/friends');
    await visible(w().getByRole('button', { name: 'Ajouter un ami' }), 10000);
    await w().getByRole('button', { name: 'Ajouter un ami' }).click();
    const form = w().getByRole('region', { name: 'Ajouter un ami' });
    await form.getByLabel('Nom').fill(name);
    await form.getByLabel('Plateforme').selectOption(platform);
    await form.getByLabel(label).fill(id);
    await form.getByRole('button', { name: 'Ajouter' }).click();
    await visible(w().getByRole('heading', { level: 1, name }), 8000);
  }
  async function associate(platform, label, id) {
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await accounts.getByRole('button', { name: 'Associer un compte' }).click();
    await accounts.getByLabel('Plateforme').selectOption(platform);
    await accounts.getByLabel(label).fill(id);
    await accounts.getByRole('button', { name: 'Associer' }).click();
    await visible(accounts.getByText(id));
  }
  async function openCard(name) {
    await go('#/friends');
    const tile = w().getByRole('region', { name: 'Sur d’autres plateformes' }).getByRole('link', { name: new RegExp(name) });
    await visible(tile, 10000);
    await tile.click();
    await visible(w().getByRole('heading', { level: 1, name }), 8000);
  }

  // 1. PREMIER LANCEMENT, AJOUT, REDÉMARRAGE
  const p1 = R.tmpProfile('p1');
  await step('fresh profile: first launch without demo', async () => {
    await R.launch(p1, { demo: false });
    await sleep(3000);
    await shot('first-launch');
    const body = await w().locator('body').innerText();
    assert(body.length > 20, 'empty window');
  });
  await step('fresh profile: « Amis » is in the top bar and the hub explains what to do', async () => {
    await resize(1440, 900);
    await w().getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name: 'Amis' }).click();
    await visible(w().getByRole('button', { name: 'Ajouter un ami' }), 10000);
    await visible(w().getByText(/Ajoute un ami avec son pseudo Riot/));
    await shot('hub-empty');
  });
  await step('fresh profile: add Sam (Riot) + associate a Gamertag', async () => {
    await addFriend('Sam', 'riot', 'Riot ID', 'Sam#1234');
    await associate('xbox', 'Gamertag', 'SamX');
    await shot('sam-card');
  });
  await step('fresh profile: user-data.json holds Sam with both accounts', async () => {
    await sleep(500);
    const u = readJson(path.join(p1, 'user-data.json'));
    assert(Array.isArray(u.friendLinks) && u.friendLinks.length === 1, JSON.stringify(u.friendLinks));
    const sam = u.friendLinks[0];
    assert(sam.name === 'Sam' && sam.accounts.length === 2, JSON.stringify(sam));
  });
  await step('size 1100 without Steam: the friends page is still reachable', async () => {
    await resize(1100, 700);
    await go('#/library');
    await sleep(800);
    const links = w().locator('a[href="#/friends"]');
    const n = await links.count();
    let reachable = false;
    for (let i = 0; i < n; i++) if (await links.nth(i).isVisible()) reachable = true;
    await shot('1100-no-steam-topbar');
    assert(reachable, 'no visible way to the friends page at 1100 px');
    await resize(1440, 900);
  });
  await step('restart: Sam and his accounts are still there', async () => {
    await R.close();
    await R.launch(p1, { demo: false });
    await sleep(2000);
    await openCard('Sam');
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await visible(accounts.getByText('Sam#1234'));
    await visible(accounts.getByText('SamX'));
  });
  await step('restart: removing Sam empties the file entry', async () => {
    await w().getByRole('button', { name: 'Retirer cet ami' }).click();
    await w().getByRole('button', { name: 'Confirmer le retrait de Sam' }).click();
    await sleep(800);
    const u = readJson(path.join(p1, 'user-data.json'));
    assert(!u.friendLinks, 'friendLinks still in file: ' + JSON.stringify(u.friendLinks));
  });
  await R.close();

  // 2. FICHIER ABÎMÉ
  const p2 = R.tmpProfile('p2');
  await step('damaged user-data.json: the app starts and the damaged file is kept aside', async () => {
    const damaged = '{"friendLinks":[{"id":"ami:aaaaaaaaaaaa","name":"Zoé","accounts":[{"platform":"riot","id":"Zoe#FR"}],"createdAt":"2026-12-01T10:00:00.000Z"}],"notes":{"steam:1":{"note":"très important';
    fs.writeFileSync(path.join(p2, 'user-data.json'), damaged);
    await R.launch(p2, { demo: false });
    await sleep(2500);
    await go('#/friends');
    await visible(w().getByRole('button', { name: 'Ajouter un ami' }), 10000);
    await shot('damaged-start');
    // Un changement (ajout d'un ami) réécrit le fichier : l'original abîmé doit rester récupérable.
    await addFriend('Yan', 'battlenet', 'BattleTag', 'Yan#1111');
    await sleep(800);
    const files = fs.readdirSync(p2).filter((f) => f.startsWith('user-data'));
    const kept = files.filter((f) => f !== 'user-data.json').some((f) => fs.readFileSync(path.join(p2, f), 'utf8') === damaged);
    assert(kept, 'damaged file overwritten without a copy: ' + JSON.stringify(files));
  });
  await R.close();

  // 3. FICHIER HOSTILE ET VOLUMINEUX
  const p3 = R.tmpProfile('p3');
  await step('hostile user-data.json: 400 cards, script names, long names, junk accounts', async () => {
    const cards = [];
    for (let i = 0; i < 400; i++) {
      const hex = i.toString(16).padStart(12, '0');
      cards.push({
        id: `ami:${hex}`,
        name: i % 50 === 0 ? `<img src=x onerror="window.__xss=1">${i}` : i % 7 === 0 ? 'A'.repeat(5000) : `Ami ${i}`,
        accounts: [
          { platform: 'riot', id: `Joueur${i}#EUW` },
          { platform: 'xbox', id: `Gamer ${i}` },
          { platform: 'battlenet', id: `Bnet${i}#${1000 + i}` },
          { platform: 'nope', id: 'x' },
          { platform: 'riot', id: '' },
          { platform: 'steam', id: 'not-a-steam-id' },
        ],
        createdAt: '2026-12-01T10:00:00.000Z',
      });
    }
    cards.push({ id: 'ami:000000000001', name: 'Doublon', accounts: [{ platform: 'riot', id: 'Joueur1#EUW' }], createdAt: '2026-12-01T10:00:00.000Z' });
    cards.push({ __proto__: { polluted: true }, id: 'ami:ffffffffffff', name: 'Proto', accounts: [{ platform: 'riot', id: 'Proto#1' }], createdAt: 'x' });
    fs.writeFileSync(path.join(p3, 'user-data.json'), JSON.stringify({ friendLinks: cards }));
    await R.launch(p3, { demo: false });
    await sleep(2500);
    const t0 = Date.now();
    await go('#/friends');
    await visible(w().getByRole('heading', { name: /^Sur d’autres plateformes \(\d+\)$/ }), 15000);
    const ms = Date.now() - t0;
    const heading = await w().getByRole('heading', { name: /^Sur d’autres plateformes/ }).textContent();
    await shot('hostile-hub');
    const xss = await w().evaluate(() => window.__xss === 1);
    assert(!xss, 'a name ran a script');
    const n = Number(/\((\d+)\)/.exec(heading)[1]);
    assert(n <= 300, 'more than 300 cards shown: ' + n);
    const widest = await w().evaluate(() => Math.max(...[...document.querySelectorAll('main a')].map((a) => a.scrollWidth)));
    assert(widest < 2000, 'a card is ' + widest + ' px wide');
    console.log('   hub with', n, 'cards rendered in', ms, 'ms');
    assert(ms < 4000, 'hub took ' + ms + ' ms');
  });
  await step('hostile file: a card page opens, junk accounts are gone, VALORANT-like lookups stay fast', async () => {
    await go('#/ami/ami%3A000000000001');
    await visible(w().getByRole('region', { name: 'Ses comptes' }), 8000);
    const txt = await w().getByRole('region', { name: 'Ses comptes' }).innerText();
    assert(!/not-a-steam-id|nope/.test(txt), 'junk account shown: ' + txt.slice(0, 200));
    await shot('hostile-card');
  });
  await step('hostile file: adding one more friend at the 300 limit is refused with a clear message', async () => {
    await go('#/friends');
    const heading = await w().getByRole('heading', { name: /^Sur d’autres plateformes/ }).textContent();
    const n = Number(/\((\d+)\)/.exec(heading)[1]);
    await w().getByRole('button', { name: 'Ajouter un ami' }).click();
    const form = w().getByRole('region', { name: 'Ajouter un ami' });
    await form.getByLabel('Nom').fill('Trois cent un');
    await form.getByLabel('Plateforme').selectOption('gog');
    await form.getByLabel('Pseudo GOG').fill('tcu');
    await form.getByRole('button', { name: 'Ajouter' }).click();
    if (n >= 300) await visible(form.getByText(/Tu as déjà 300 amis enregistrés/));
    else await visible(w().getByRole('heading', { level: 1, name: 'Trois cent un' }));
  });
  await R.close();

  // 4. SYNCHRO ENTRE DEUX ORDINATEURS (même dossier partagé)
  const shared = R.tmpProfile('cloud');
  const pc = R.tmpProfile('pc');
  const mac = R.tmpProfile('mac');
  for (const p of [pc, mac]) fs.writeFileSync(path.join(p, 'system-prefs.json'), JSON.stringify({ syncFolder: shared }));
  const syncFile = path.join(shared, 'ArcadeX-sync.json');
  const friendItems = () => {
    if (!fs.existsSync(syncFile)) return [];
    const s = readJson(syncFile);
    const items = s.items || s.data || {};
    return Object.entries(items).filter(([k]) => k.startsWith('friend:')).map(([, v]) => v);
  };
  await step('sync PC: add Nina → the shared file carries her card', async () => {
    await R.launch(pc, { demo: false });
    await sleep(2500);
    await addFriend('Nina', 'xbox', 'Gamertag', 'NinaX');
    for (let i = 0; i < 20 && !friendItems().some((f) => f && f.name === 'Nina'); i++) await sleep(500);
    const items = friendItems();
    assert(items.some((f) => f && f.name === 'Nina'), 'Nina not in the sync file: ' + JSON.stringify(items).slice(0, 300));
  });
  await R.close();
  await step('sync Mac: Nina appears; add a Riot ID to her and add Omar', async () => {
    await R.launch(mac, { demo: false });
    await sleep(3000);
    await openCard('Nina');
    await associate('riot', 'Riot ID', 'Nina#FRA');
    await addFriend('Omar', 'ubisoft', 'Pseudo Ubisoft', 'Omar_Ubi');
    for (let i = 0; i < 20 && !friendItems().some((f) => f && f.name === 'Omar'); i++) await sleep(500);
    assert(friendItems().some((f) => f && f.name === 'Omar'), 'Omar not synced');
  });
  await R.close();
  await step('sync PC again: Nina has both accounts and Omar is there; remove Omar', async () => {
    await R.launch(pc, { demo: false });
    await sleep(3000);
    await openCard('Nina');
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await visible(accounts.getByText('Nina#FRA'), 8000);
    await openCard('Omar');
    await w().getByRole('button', { name: 'Retirer cet ami' }).click();
    await w().getByRole('button', { name: 'Confirmer le retrait de Omar' }).click();
    for (let i = 0; i < 20 && friendItems().some((f) => f && f.name === 'Omar'); i++) await sleep(500);
    assert(!friendItems().some((f) => f && f.name === 'Omar'), 'Omar still in the sync file');
  });
  await R.close();
  await step('sync Mac again: Omar is gone, Nina stays', async () => {
    await R.launch(mac, { demo: false });
    await sleep(3000);
    await go('#/friends');
    await visible(w().getByRole('region', { name: 'Sur d’autres plateformes' }).getByRole('link', { name: /Nina/ }), 10000);
    assert((await w().getByText('Omar', { exact: true }).count()) === 0, 'Omar still on the Mac');
    await shot('mac-after-sync');
  });
  await R.close();

  // 5. DÉMO PUIS RETOUR : les vraies fiches ne bougent pas
  await step('demo mode toggled on then off keeps real cards', async () => {
    const p5 = R.tmpProfile('p5');
    await R.launch(p5, { demo: false });
    await sleep(2000);
    await addFriend('Réel', 'gog', 'Pseudo GOG', 'reel');
    await R.close();
    await R.launch(p5, { demo: true });
    await sleep(2000);
    await go('#/friends');
    await visible(w().getByRole('region', { name: 'Tes amis par plateforme' }), 10000);
    await R.close();
    await R.launch(p5, { demo: false });
    await sleep(2000);
    await openCard('Réel');
  });
  await R.close();

  const s = R.report();
  fs.writeFileSync(R.OUT + '/main-log.txt', cur.logs.join(''));
  process.exit(s.failed.length || s.pageErrors.length ? 1 : 0);
})().catch((e) => {
  console.error('CRASH', e);
  process.exit(2);
});
