'use strict';
// Appli empaquetée (dist/linux-unpacked) : ce qu'un utilisateur lance après installation.
const fs = require('node:fs');
const path = require('node:path');
const { makeRun, ROOT } = require('./lib.cjs');

// L'appli empaquetée par electron-builder (`--linux dir`) ; APP_EXE pour en essayer une autre.
const EXE = process.env.APP_EXE || path.join(ROOT, 'dist', 'linux-unpacked', 'steammm');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

(async () => {
  const R = makeRun('packaged');
  const { step, go, visible, shot, sleep, assert, cur, clipboard, setClipboard, opened } = R;
  const w = () => cur.win;
  const profile = R.tmpProfile('pkg');

  await step('packaged demo: starts and shows Home with the 47 demo games', async () => {
    await R.launch(profile, { demo: true, exe: EXE, args: [] });
    await visible(w().getByText(/Reprendre/i), 20000);
    // Le compteur de la barre de recherche affirme le nombre réel de jeux du catalogue démo (47).
    await visible(w().getByText(/Rechercher parmi tes 47 jeux/), 10000);
    const version = await cur.app.evaluate(({ app }) => app.getVersion());
    assert(version === VERSION, 'version ' + version + ', attendu ' + VERSION);
    const packaged = await cur.app.evaluate(({ app }) => app.isPackaged);
    assert(packaged, 'not packaged');
    await shot('home');
  });
  await step('packaged demo: friends hub, add a friend, his card, copy his ID', async () => {
    await go('#/friends');
    await visible(w().getByRole('region', { name: 'Tes amis par plateforme' }), 10000);
    await w().getByRole('button', { name: 'Ajouter un ami' }).click();
    const form = w().getByRole('region', { name: 'Ajouter un ami' });
    await form.getByLabel('Nom').fill('Paquet');
    await form.getByLabel('Plateforme').selectOption('riot');
    await form.getByLabel('Riot ID').fill('Paquet#EUW');
    await form.getByRole('button', { name: 'Ajouter' }).click();
    await visible(w().getByRole('heading', { level: 1, name: 'Paquet' }));
    await setClipboard('rien');
    await w().getByRole('region', { name: 'Ses comptes' }).getByRole('button', { name: 'Copier Riot ID Paquet#EUW' }).click();
    await sleep(400);
    assert((await clipboard()) === 'Paquet#EUW', 'clipboard ' + (await clipboard()));
    await shot('card');
  });
  await step('packaged demo: VALORANT shows « Tes amis sur Riot Games » with the new friend', async () => {
    await go('#/game/riot%3Avalorant');
    const card = w().getByRole('complementary', { name: 'Tes amis sur Riot Games' });
    await visible(card, 10000);
    assert((await card.innerText()).includes('Paquet#EUW'), 'new friend missing');
    await shot('valorant');
  });
  await step('packaged demo: a public profile link opens in the browser, not in the app', async () => {
    await go('#/friend/demo-karim');
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await visible(accounts, 10000);
    await accounts.getByRole('link', { name: 'Voir le profil Riot ID Karim#EUW' }).click();
    await sleep(600);
    const list = await opened();
    assert(list.some((u) => u.startsWith('https://tracker.gg/')), JSON.stringify(list));
  });
  await R.close();

  const real = R.tmpProfile('pkg-real');
  await step('packaged real profile: a friend card survives a restart', async () => {
    await R.launch(real, { demo: false, exe: EXE, args: [] });
    await sleep(2500);
    await go('#/friends');
    await visible(w().getByRole('button', { name: 'Ajouter un ami' }), 10000);
    await w().getByRole('button', { name: 'Ajouter un ami' }).click();
    const form = w().getByRole('region', { name: 'Ajouter un ami' });
    await form.getByLabel('Nom').fill('Durable');
    await form.getByLabel('Plateforme').selectOption('battlenet');
    await form.getByLabel('BattleTag').fill('Durable # 4242');
    await form.getByRole('button', { name: 'Ajouter' }).click();
    await visible(w().getByRole('heading', { level: 1, name: 'Durable' }));
    await visible(w().getByText('Durable#4242'));
    await R.close();
    await R.launch(real, { demo: false, exe: EXE, args: [] });
    await sleep(2500);
    await go('#/friends');
    await visible(w().getByRole('region', { name: 'Sur d’autres plateformes' }).getByRole('link', { name: /Durable/ }), 10000);
    const u = JSON.parse(fs.readFileSync(path.join(real, 'user-data.json'), 'utf8'));
    assert(u.friendLinks && u.friendLinks[0].accounts[0].id === 'Durable#4242', JSON.stringify(u.friendLinks));
    await shot('real-restart');
  });
  await step('packaged real profile: empty library says so and links to the settings', async () => {
    await go('#/library');
    await visible(w().getByText('Aucun jeu pour l’instant'), 10000);
    await w().getByRole('link', { name: 'Ouvrir les réglages' }).click();
    await sleep(600);
    assert(w().url().includes('#/settings'), w().url());
  });
  await R.close();

  const s = R.report();
  fs.writeFileSync(R.OUT + '/main-log.txt', cur.logs.join(''));
  process.exit(s.failed.length || s.pageErrors.length ? 1 : 0);
})().catch((e) => {
  console.error('CRASH', e);
  process.exit(2);
});
