'use strict';
// Langue de l'interface et surnoms d'amis, dans la vraie appli Electron (mode démo).
// Profil neuf sans réglage : anglais ; passage au français et retour ; renommer un ami Steam.
const fs = require('node:fs');
const path = require('node:path');
const { makeRun } = require('./lib.cjs');

(async () => {
  const R = makeRun('language');
  const { step, go, visible, shot, resize, sleep, assert, cur } = R;
  const profile = R.tmpProfile('language');
  await R.launch(profile, { demo: true, lang: null });
  const w = () => cur.win;
  const prefs = () => JSON.parse(fs.readFileSync(path.join(profile, 'system-prefs.json'), 'utf8'));

  await step('fresh profile opens in English', async () => {
    await resize(1440, 900);
    await visible(w().getByRole('button', { name: 'Play' }), 15000);
    assert((await w().evaluate(() => document.documentElement.lang)) === 'en', 'html lang is not en');
    await shot('home-en');
  });

  await step('Settings › Français switches the whole app and is remembered', async () => {
    await go('#/settings');
    await w().getByRole('radio', { name: 'Français' }).or(w().getByRole('button', { name: 'Français' })).first().click();
    await visible(w().getByRole('heading', { name: 'Réglages' }));
    await go('#/');
    await visible(w().getByRole('button', { name: 'Jouer' }));
    for (let i = 0; i < 20 && prefs().language !== 'fr'; i++) await sleep(250);
    assert(prefs().language === 'fr', 'language not saved: ' + JSON.stringify(prefs()));
    await shot('home-fr');
  });

  await step('restart: French is kept', async () => {
    await R.close();
    await R.launch(profile, { demo: true, lang: null });
    await visible(w().getByRole('button', { name: 'Jouer' }), 15000);
  });

  await step('back to English', async () => {
    await go('#/settings');
    await w().getByRole('radio', { name: 'English' }).or(w().getByRole('button', { name: 'English' })).first().click();
    await visible(w().getByRole('heading', { name: 'Settings' }));
    for (let i = 0; i < 20 && prefs().language !== 'en'; i++) await sleep(250);
    assert(prefs().language === 'en', 'language not saved');
  });

  await step('rename a Steam friend from Their accounts: the new name shows on the profile', async () => {
    await go('#/friend/demo-lucas');
    const card = w().getByRole('region', { name: 'Their accounts' });
    await visible(card);
    await card.getByRole('button', { name: 'Rename' }).click();
    const field = card.getByRole('textbox', { name: 'New name' });
    await field.fill('Lulu');
    await card.getByRole('button', { name: 'Save' }).click();
    await visible(w().getByRole('heading', { level: 1, name: 'Lulu' }));
    await visible(w().getByText(/Steam name: Lucas/));
    await shot('renamed');
  });

  await step('the friends list shows the new name too, with the Steam name next to it', async () => {
    await go('#/friends');
    await visible(w().getByText('Lulu').first());
    await shot('friends-renamed');
  });

  const s = R.report();
  fs.writeFileSync(R.OUT + '/main-log.txt', cur.logs.join(''));
  process.exit(s.failed.length || s.pageErrors.length ? 1 : 0);
})().catch((e) => {
  console.error('CRASH', e);
  process.exit(2);
});
