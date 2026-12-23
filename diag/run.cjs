// Lance chaque scénario dans un vrai Electron et compte les handles DEPUIS L'EXTÉRIEUR, avant et après.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const http = require('node:http');
const electron = require('electron');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const handles = (pid) => Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).HandleCount`]).toString().trim());
const types = (pid) => {
  try {
    const out = execFileSync(process.env.HANDLE_EXE, ['-accepteula', '-nobanner', '-s', '-p', String(pid)]).toString();
    return Object.fromEntries([...out.matchAll(/^\s*([\w<> ]+?)\s*:\s*(\d+)\s*$/gm)].map((m) => [m[1], Number(m[2])]));
  } catch (e) { return { erreur: String(e.message).slice(0, 80) }; }
};
const waitFile = async (f, ms) => { const end = Date.now() + ms; while (!fs.existsSync(f)) { if (Date.now() > end) throw new Error('trop long : ' + path.basename(f)); await sleep(300); } return Number(fs.readFileSync(f, 'utf8')); };
const plan = [['rien', 150], ['fichier', 150], ['tasklist', 150], ['reg', 150], ['powershell', 50], ['sonde_fermee', 150], ['sonde_ouverte', 150], ['cef_ferme', 60], ['cef_ouvert', 150], ['tube_discord', 150]];
(async () => {
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end('[]'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const rows = [];
  for (const [scen, count] of plan) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-'));
    const child = spawn(electron, ['--js-flags=--expose-gc', path.join(__dirname, 'app')], { env: { ...process.env, DIAG_DIR: dir, DIAG_SCENARIO: scen, DIAG_COUNT: String(count), DIAG_OPEN_PORT: String(srv.address().port) }, stdio: 'inherit' });
    try {
      const pid = await waitFile(path.join(dir, 'chaud'), 180000);
      const t0 = types(pid); const a = handles(pid);
      fs.writeFileSync(path.join(dir, 'go'), '');
      await waitFile(path.join(dir, 'fini'), 600000);
      const b = handles(pid); const t1 = types(pid);
      const diff = Object.fromEntries(Object.keys({ ...t0, ...t1 }).map((k) => [k, (t1[k] || 0) - (t0[k] || 0)]).filter(([, v]) => v !== 0 && !Number.isNaN(v)));
      rows.push({ scen, count, avant: a, apres: b, parOperation: ((b - a) / count).toFixed(2), types: JSON.stringify(diff) });
      fs.writeFileSync(path.join(dir, 'stop'), '');
    } catch (e) { rows.push({ scen, count, erreur: e.message }); }
    await sleep(1500); child.kill();
    console.log(JSON.stringify(rows.at(-1)));
  }
  console.log('=== Electron ' + require('electron/package.json').version); console.table(rows);
  process.exit(0);
})();
