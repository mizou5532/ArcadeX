'use strict';
// Campagne « comme un humain » dans la vraie appli Electron, mode démo.
const { makeRun } = require('./lib.cjs');

(async () => {
  const R = makeRun('demo');
  const { step, go, visible, gone, shot, clipboard, setClipboard, opened, resize, audit, sleep, assert, cur } = R;
  const profile = R.tmpProfile('demo');
  await R.launch(profile, { demo: true });
  const w = () => cur.win;
  const nav = () => w().getByRole('navigation', { name: 'Navigation' });
  const toast = (text) => w().getByText(text, { exact: false });

  await step('launch: window opens on Home, no crash', async () => {
    await resize(1600, 1000);
    await visible(w().getByText(/Reprendre/i), 15000);
    const title = await w().title();
    assert(/ArcadeX/i.test(title), 'title=' + title);
    await shot('home');
  });

  // NAVIGATION PAR LES VRAIS BOUTONS
  await step('nav: Bibliothèque', async () => {
    await nav().getByRole('link', { name: 'Bibliothèque' }).click();
    await visible(w().getByRole('heading', { name: /Bibliothèque/ }).or(w().getByText(/jeux/).first()));
    assert(w().url().includes('#/library'), w().url());
    await shot('library');
  });
  await step('nav: Stats', async () => {
    await nav().getByRole('link', { name: 'Stats' }).click();
    await sleep(800);
    assert(w().url().includes('#/stats'), w().url());
    await shot('stats');
  });
  await step('nav: Amis (top bar pill)', async () => {
    await nav().getByRole('link', { name: 'Amis' }).click();
    await visible(w().getByRole('region', { name: 'Tes amis par plateforme' }));
    assert(w().url().includes('#/friends'), w().url());
    await shot('friends');
  });
  await step('nav: Liste de souhaits', async () => {
    await w().getByRole('button', { name: /^Liste de souhaits/ }).first().click();
    await sleep(800);
    assert(w().url().includes('#/wishlist'), w().url());
    await shot('wishlist');
  });
  await step('nav: Réglages', async () => {
    await w().getByRole('button', { name: 'Réglages' }).click();
    await visible(w().getByRole('region', { name: 'Apparence' }));
    await shot('settings');
  });
  await step('nav: Mode salon (TV) then back', async () => {
    await go('#/library');
    await w().getByRole('button', { name: 'Mode salon (TV)' }).click();
    await sleep(1200);
    assert(w().url().includes('#/salon'), w().url());
    await shot('salon');
    await w().keyboard.press('Escape');
    await sleep(800);
    await shot('after-salon-escape');
    if (w().url().includes('#/salon')) {
      await go('#/');
    }
  });
  await step('nav: Accueil button', async () => {
    await go('#/library');
    await w().getByRole('button', { name: 'Accueil' }).click();
    await sleep(600);
    assert(/#\/$/.test(w().url()), w().url());
  });

  // AMIS MULTI-PLATEFORMES
  await step('friends hub: per platform, same person, other platforms', async () => {
    await go('#/friends');
    await visible(w().getByRole('region', { name: 'Tes amis par plateforme' }));
    const chips = await w().getByRole('region', { name: 'Tes amis par plateforme' }).getByRole('listitem').allTextContents();
    assert(chips[0] === 'Steam 7', 'chips ' + JSON.stringify(chips));
    await visible(w().getByRole('region', { name: 'Même personne ?' }));
    await visible(w().getByRole('heading', { name: 'Sur d’autres plateformes (3)' }));
  });
  await step('friends hub: « Même personne ? » → Associer (toast, list updates)', async () => {
    await w().getByRole('region', { name: 'Même personne ?' }).getByRole('button', { name: /^Associer Nora/ }).click();
    await visible(toast('reliée à son compte Steam'));
    await gone(w().getByRole('region', { name: 'Même personne ?' }));
    await visible(w().getByRole('heading', { name: 'Sur d’autres plateformes (2)' }));
  });
  await step('add friend: empty name and malformed Riot ID are refused', async () => {
    await w().getByRole('button', { name: 'Ajouter un ami' }).click();
    const form = w().getByRole('region', { name: 'Ajouter un ami' });
    await visible(form);
    const focused = await w().evaluate(() => document.activeElement && document.activeElement.getAttribute('maxlength'));
    assert(focused, 'name field not focused');
    await form.getByLabel('Plateforme').selectOption('riot');
    await form.getByLabel('Riot ID').fill('Lea#EUW');
    await form.getByRole('button', { name: 'Ajouter' }).click();
    await visible(form.getByRole('alert'));
    assert((await form.getByRole('alert').textContent()).includes('Donne-lui un nom'), await form.getByRole('alert').textContent());
    await form.getByLabel('Nom').fill('Léa');
    await form.getByLabel('Riot ID').fill('Lea');
    await form.getByRole('button', { name: 'Ajouter' }).click();
    await visible(form.getByRole('alert'));
    await shot('add-friend-errors');
  });
  await step('add friend: an account already on Karim’s card is refused', async () => {
    const form = w().getByRole('region', { name: 'Ajouter un ami' });
    await form.getByLabel('Riot ID').fill('karim#euw');
    await form.getByRole('button', { name: 'Ajouter' }).click();
    await visible(form.getByText('Ce compte est déjà associé à Karim.'));
  });
  await step('add friend: Léa with a Riot ID opens her new card', async () => {
    const form = w().getByRole('region', { name: 'Ajouter un ami' });
    await form.getByLabel('Riot ID').fill('  Léa #EUW ');
    await form.getByRole('button', { name: 'Ajouter' }).click();
    await visible(w().getByRole('heading', { level: 1, name: 'Léa' }));
    assert(/#\/ami\/ami%3A[0-9a-f]{12}$/.test(w().url()), w().url());
    await visible(w().getByRole('region', { name: 'Ses comptes' }).getByText('Léa#EUW'));
    await shot('lea-card');
  });
  await step('card: associate a BattleTag (malformed refused) and a Gamertag', async () => {
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await accounts.getByRole('button', { name: 'Associer un compte' }).click();
    await accounts.getByLabel('Plateforme').selectOption('battlenet');
    await accounts.getByLabel('BattleTag').fill('Lea2194');
    await accounts.getByRole('button', { name: 'Associer' }).click();
    await visible(accounts.getByRole('alert'));
    await accounts.getByLabel('BattleTag').fill('Lea#2194');
    await accounts.getByRole('button', { name: 'Associer' }).click();
    await visible(accounts.getByText('Lea#2194'));
    await accounts.getByRole('button', { name: 'Associer un compte' }).click();
    await accounts.getByLabel('Plateforme').selectOption('xbox');
    await accounts.getByLabel('Gamertag').fill('LeaPlays');
    await accounts.getByRole('button', { name: 'Associer' }).click();
    await visible(accounts.getByText('LeaPlays'));
    await visible(w().getByText('Ami sur 3 plateformes'));
    await shot('lea-3-accounts');
  });
  await step('card: « Copier » puts the exact ID in the real clipboard', async () => {
    await setClipboard('rien');
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await accounts.getByRole('button', { name: 'Copier BattleTag Lea#2194' }).click();
    await visible(toast('Identifiant copié'));
    const text = await clipboard();
    assert(text === 'Lea#2194', 'clipboard=' + JSON.stringify(text));
  });
  await step('card: remove one account (Gamertag)', async () => {
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await accounts.getByRole('button', { name: 'Retirer Gamertag LeaPlays' }).click();
    await gone(accounts.getByText('LeaPlays'));
    await visible(w().getByText('Ami sur 2 plateformes'));
  });
  await step('hub: Léa listed under other platforms with platform names', async () => {
    await go('#/friends');
    const other = w().getByRole('region', { name: 'Sur d’autres plateformes' });
    await visible(other.getByRole('link', { name: /Léa/ }));
    const txt = await other.getByRole('link', { name: /Léa/ }).textContent();
    assert(/Riot Games/.test(txt) && /Battle\.net/.test(txt), 'tile=' + txt);
    await visible(w().getByRole('heading', { name: 'Sur d’autres plateformes (3)' }));
    await shot('hub-with-lea');
  });
  await step('game page: « Tes amis sur Riot Games » on VALORANT, copy Mehdi, open Léa', async () => {
    await go('#/game/riot%3Avalorant');
    const card = w().getByRole('complementary', { name: 'Tes amis sur Riot Games' });
    await visible(card, 10000);
    await card.scrollIntoViewIfNeeded();
    const rows = await card.getByRole('listitem').allTextContents();
    assert(rows.length === 3 && rows.some((r) => r.includes('Léa#EUW')), 'rows=' + JSON.stringify(rows));
    await setClipboard('rien');
    await card.getByRole('button', { name: 'Copier Riot ID Mehdi#7777' }).click();
    await sleep(400);
    assert((await clipboard()) === 'Mehdi#7777', 'clipboard=' + (await clipboard()));
    await shot('valorant-friends');
    await card.getByRole('link', { name: 'Léa' }).click();
    await visible(w().getByRole('heading', { level: 1, name: 'Léa' }));
  });
  await step('card: remove Léa (two-step confirmation) → back on the hub', async () => {
    await w().getByRole('button', { name: 'Retirer cet ami' }).click();
    await w().getByRole('button', { name: 'Annuler' }).click();
    await visible(w().getByRole('heading', { level: 1, name: 'Léa' }));
    await w().getByRole('button', { name: 'Retirer cet ami' }).click();
    await w().getByRole('button', { name: 'Confirmer le retrait de Léa' }).click();
    await sleep(800);
    assert(/#\/friends$/.test(w().url()), w().url());
    await gone(w().getByText('Léa#EUW'));
    assert((await w().getByText('Léa', { exact: true }).count()) === 0, 'Léa still listed');
  });
  await step('Steam profile: « Ses comptes », public page link goes to the browser (https)', async () => {
    await go('#/friend/demo-karim');
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await visible(accounts, 10000);
    const before = (await opened()).length;
    await accounts.getByRole('link', { name: 'Voir le profil Riot ID Karim#EUW' }).click();
    await sleep(800);
    const list = await opened();
    assert(list.length === before + 1 && /^https:\/\//.test(list[list.length - 1]), 'opened=' + JSON.stringify(list));
    const wins = await cur.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    assert(wins === 1, 'a new window opened: ' + wins);
    await visible(w().getByRole('region', { name: 'Ensemble' }));
    await shot('karim-profile');
    R.cur.lastOpened = list[list.length - 1];
  });
  await step('Steam profile: associate an EA ID to Karim, then remove it', async () => {
    const accounts = w().getByRole('region', { name: 'Ses comptes' });
    await accounts.getByRole('button', { name: 'Associer un compte' }).click();
    await accounts.getByLabel('Plateforme').selectOption('ea');
    await accounts.getByLabel('EA ID').fill('KarimEA');
    await accounts.getByRole('button', { name: 'Associer' }).click();
    await visible(accounts.getByText('KarimEA'));
    await accounts.getByRole('button', { name: 'Retirer EA ID KarimEA' }).click();
    await gone(accounts.getByText('KarimEA'));
  });
  await step('friend without Steam: Mehdi card, « Relier » to a Steam friend select present', async () => {
    await go('#/ami/ami%3Ade0000000004');
    await visible(w().getByRole('heading', { level: 1, name: 'Mehdi' }));
    await visible(w().getByRole('region', { name: 'C’est aussi un ami Steam ?' }));
    await visible(w().getByRole('region', { name: 'Ensemble' }));
    await go('#/ami/ami%3Ainconnu');
    await visible(w().getByRole('heading', { name: 'Ami introuvable' }));
  });

  // CLAVIER SEULEMENT
  await step('keyboard only: add a friend and remove him', async () => {
    await go('#/friends');
    await visible(w().getByRole('button', { name: 'Ajouter un ami' }));
    await w().getByRole('button', { name: 'Ajouter un ami' }).focus();
    await w().keyboard.press('Enter');
    await w().keyboard.type('Clavier');
    await w().keyboard.press('Tab');
    const tag = await w().evaluate(() => document.activeElement.tagName);
    assert(tag === 'SELECT', 'focus after name: ' + tag);
    // Choix de la plateforme au clavier : on vise « Xbox » en tapant ses premières lettres.
    await w().keyboard.type('Xbox');
    await w().keyboard.press('Tab');
    const label = await w().evaluate(() => document.activeElement.closest('label') && document.activeElement.closest('label').textContent);
    assert(/Gamertag/.test(label || ''), 'label after select: ' + label);
    await w().keyboard.type('ClavierX');
    await w().keyboard.press('Enter');
    await visible(w().getByRole('heading', { level: 1, name: 'Clavier' }));
    await w().getByRole('button', { name: 'Retirer cet ami' }).focus();
    await w().keyboard.press('Enter');
    await w().getByRole('button', { name: 'Confirmer le retrait de Clavier' }).focus();
    await w().keyboard.press('Enter');
    await sleep(800);
    assert(/#\/friends$/.test(w().url()), w().url());
  });
  await step('keyboard: Échap closes the Steam friends popover', async () => {
    const btn = w().getByRole('button', { name: /^Amis Steam/ });
    await btn.click();
    await visible(w().getByRole('dialog', { name: 'Amis Steam' }));
    await w().keyboard.press('Escape');
    await gone(w().getByRole('dialog', { name: 'Amis Steam' }));
  });

  // BIBLIOTHÈQUE, RECHERCHE, ACTIONS
  await step('search: Ctrl+K « valo » + Entrée opens VALORANT', async () => {
    await go('#/library');
    await w().keyboard.press('Control+k');
    await sleep(300);
    await w().keyboard.type('valo');
    await sleep(500);
    await shot('search-valo');
    await w().keyboard.press('Enter');
    await sleep(1200);
    assert(decodeURIComponent(w().url()).includes('#/game/riot:valorant'), w().url());
  });
  await step('game: Jouer in demo shows « action simulée »', async () => {
    await w().getByRole('button', { name: /^Jouer/ }).first().click();
    await visible(toast('Mode démo'));
  });
  await step('game: Forza Horizon 5 « Boutique ↗ » opens the Xbox page in the browser', async () => {
    await go('#/game/' + encodeURIComponent('xbox:Microsoft.624F8B84B80'));
    await visible(w().getByRole('complementary', { name: 'Infos' }), 10000);
    const before = (await opened()).length;
    await w().getByRole('button', { name: 'Boutique ↗' }).click();
    await sleep(800);
    const list = await opened();
    assert(list.length === before + 1 && /^https:\/\/www\.xbox\.com\//.test(list[list.length - 1]), 'opened=' + JSON.stringify(list.slice(before)));
  });
  await step('library: platform chip filters to Riot games only', async () => {
    await go('#/library');
    await sleep(800);
    const chip = w().getByRole('button', { name: /^Riot Games/ }).first();
    await chip.click();
    await sleep(800);
    await shot('library-riot');
    const text = await w().locator('main').innerText();
    assert(/VALORANT/.test(text) && !/Forza Horizon 5/.test(text), 'filter not applied');
    await chip.click();
  });
  await step('settings: « Autres plateformes » card lists the 9 platforms', async () => {
    await go('#/settings');
    const card = w().getByRole('region', { name: 'Autres plateformes' });
    await visible(card, 10000);
    await card.scrollIntoViewIfNeeded();
    const txt = await card.innerText();
    for (const n of ['Riot Games', 'Xbox', 'Battle.net', 'Ubisoft Connect', 'GOG', 'EA app', 'Amazon Games', 'Rockstar']) assert(txt.includes(n), n + ' missing');
    await shot('settings-stores');
  });

  // THÈMES
  const themes = ['Nuit', 'OLED', 'Ardoise', 'Néon', 'Clair', 'Néon Arcade', 'Terminal rétro', 'Cartes holo', 'Brume du Matin'];
  for (const t of themes) {
    await step(`theme ${t}: friends hub, card and VALORANT render`, async () => {
      await go('#/settings');
      await visible(w().getByRole('radiogroup', { name: 'Thème' }), 10000);
      await w().getByRole('radio', { name: new RegExp('^' + t + ' :') }).click();
      await sleep(400);
      await go('#/friends');
      await visible(w().getByRole('region', { name: 'Tes amis par plateforme' }), 10000);
      if (t === 'Brume du Matin') {
        // Ce thème a une barre latérale : l'entrée « Amis » y est.
        await visible(w().getByRole('link', { name: 'Amis' }));
      }
      await shot(`theme-${t}-friends`);
      await go('#/ami/ami%3Ade0000000004');
      await visible(w().getByRole('heading', { level: 1, name: 'Mehdi' }));
      await shot(`theme-${t}-mehdi`);
      await go('#/game/riot%3Avalorant');
      await visible(w().getByRole('complementary', { name: 'Tes amis sur Riot Games' }), 10000);
      await shot(`theme-${t}-valorant`);
    });
  }
  await step('theme back to Nuit', async () => {
    await go('#/settings');
    await w().getByRole('radio', { name: /^Nuit :/ }).click();
  });

  // TAILLES DE FENÊTRE
  for (const [wd, ht] of [[1100, 700], [1280, 800], [1920, 1080]]) {
    for (const [name, hash] of [['friends', '#/friends'], ['mehdi', '#/ami/ami%3Ade0000000004'], ['karim', '#/friend/demo-karim'], ['valorant', '#/game/riot%3Avalorant'], ['library', '#/library'], ['home', '#/']]) {
      await step(`size ${wd}x${ht}: ${name} fits`, async () => {
        const got = await resize(wd, ht);
        await go(hash);
        await sleep(1200);
        const a = await audit();
        await shot(`size-${wd}-${name}`);
        assert(!a.overflowX, `horizontal scroll at ${got}`);
        assert(a.outside.length === 0, 'outside the window: ' + JSON.stringify(a.outside));
        assert(a.textOverflow.length === 0, 'text overflow: ' + JSON.stringify(a.textOverflow));
      });
    }
  }
  await step('size 1100: friends page reachable from the visible UI', async () => {
    await resize(1100, 700);
    await go('#/library');
    await sleep(800);
    const pill = nav().getByRole('link', { name: 'Amis' });
    const pillVisible = await pill.isVisible().catch(() => false);
    if (!pillVisible) {
      // En démo l'accès passe par le bouton « Amis Steam » → « Voir tous tes amis ».
      await w().getByRole('button', { name: /^Amis Steam/ }).click();
      const dlg = w().getByRole('dialog', { name: 'Amis Steam' });
      await visible(dlg);
      await dlg.getByRole('button', { name: /Voir|Tous|amis/i }).last().click();
      await sleep(800);
    } else {
      await pill.click();
    }
    assert(w().url().includes('#/friends'), w().url());
  });

  await R.close();
  const s = R.report();
  const fs = require('node:fs');
  fs.writeFileSync(R.OUT + '/main-log.txt', cur.logs.join(''));
  process.exit(s.failed.length || s.pageErrors.length ? 1 : 0);
})().catch((e) => {
  console.error('CRASH', e);
  process.exit(2);
});
