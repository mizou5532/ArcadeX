'use strict';
// Barre du haut à 1100 px : rien ne déborde de son bouton ni ne chevauche son voisin.
const { makeRun } = require('./lib.cjs');
(async () => {
  const R = makeRun('topbar');
  await R.launch(R.tmpProfile('tb'), { demo: true });
  for (const width of [1100, 1180, 1280]) {
    await R.step(`top bar at ${width} px: nothing spills out or overlaps`, async () => {
      await R.resize(width, 760);
      await R.go('#/library');
      await R.sleep(1000);
      const res = await R.cur.win.evaluate(() => {
        const header = document.querySelector('header');
        const kids = [...header.querySelectorAll(':scope > *, :scope > div > *')].filter((e) => e.getBoundingClientRect().width > 0);
        const issues = [];
        // Débordement : un enfant visible d'un bouton sort de ce bouton.
        for (const b of header.querySelectorAll('button, a')) {
          const r = b.getBoundingClientRect();
          if (!r.width) continue;
          for (const c of b.querySelectorAll('*')) {
            const cr = c.getBoundingClientRect();
            if (!cr.width || getComputedStyle(c).visibility === 'hidden') continue;
            if (cr.right > r.right + 1 || cr.left < r.left - 1) issues.push(`spill:${(b.getAttribute('aria-label') || b.textContent).trim().slice(0, 30)}>${c.tagName}:${(c.textContent || '').trim().slice(0, 12)}`);
          }
        }
        // Chevauchement entre les contrôles de la barre.
        const ctrls = [...header.querySelectorAll('button, a, nav')].filter((e) => e.getBoundingClientRect().width > 0 && !e.closest('nav, [role="dialog"]') || e.tagName === 'NAV');
        for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
          const a = ctrls[i].getBoundingClientRect(), b = ctrls[j].getBoundingClientRect();
          if (ctrls[i].contains(ctrls[j]) || ctrls[j].contains(ctrls[i])) continue;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 1 && oy > 1) issues.push(`overlap:${(ctrls[i].getAttribute('aria-label') || ctrls[i].textContent).trim().slice(0, 20)}|${(ctrls[j].getAttribute('aria-label') || ctrls[j].textContent).trim().slice(0, 20)}`);
        }
        return { issues, height: header.getBoundingClientRect().height };
      });
      await R.shot(`topbar-${width}`);
      R.assert(res.issues.length === 0, JSON.stringify(res.issues));
      R.assert(res.height <= 84, 'header height ' + res.height);
    });
  }
  await R.close();
  const s = R.report();
  process.exit(s.failed.length ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
