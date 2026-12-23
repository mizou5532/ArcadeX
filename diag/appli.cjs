// Lance la VRAIE appli (construite) sur un profil neuf et suit ses handles de l'extérieur, selon la variante.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const http = require('node:http'); const net = require('node:net');
const variante = process.argv[2];
const ROOT = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const handles = (pid) => Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${pid}).HandleCount`]).toString().trim());
const types = (pid) => { try { const out = execFileSync(process.env.HANDLE_EXE, ['-accepteula', '-nobanner', '-s', '-p', String(pid)]).toString(); return Object.fromEntries([...out.matchAll(/^\s*([\w<> ]+?)\s*:\s*(\d+)\s*$/gm)].map((m) => [m[1], Number(m[2])])); } catch (e) { return {}; } };
(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'arcadex-'));
  const profil = path.join(base, 'profil'); fs.mkdirSync(profil);
  fs.writeFileSync(path.join(profil, 'system-prefs.json'), JSON.stringify({ language: 'fr' }));
  const env = { ...process.env, STEAMMM_DEMO: '' };
  if (variante !== 'seule') {
    const steam = path.join(base, 'Steam'); fs.mkdirSync(path.join(steam, 'steamapps', 'common', 'Jeu'), { recursive: true }); fs.mkdirSync(path.join(steam, 'logs')); fs.mkdirSync(path.join(steam, 'config'));
    const esc = steam.replace(/\\/g, '\\\\');
    fs.writeFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders"\n{\n"0"\n{\n"path" "${esc}"\n"apps" { "730" "1" }\n}\n}\n`);
    fs.writeFileSync(path.join(steam, 'steamapps', 'appmanifest_730.acf'), `"AppState"\n{\n"appid" "730"\n"name" "Counter-Strike 2"\n"StateFlags" "4"\n"installdir" "Jeu"\n"SizeOnDisk" "1000"\n}\n`);
    fs.writeFileSync(path.join(steam, 'logs', 'content_log.txt'), ''); fs.writeFileSync(path.join(steam, 'steam.exe'), '');
    env.STEAMMM_STEAM_PATH = steam;
    if (variante === 'controle-direct') {
      fs.writeFileSync(path.join(steam, '.cef-enable-remote-debugging'), '');
      const { WebSocketServer } = require('ws');
      const srv = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify([{ title: 'SharedJSContext', webSocketDebuggerUrl: 'ws://127.0.0.1:8080/devtools/page/1' }])); });
      let n = 0; new WebSocketServer({ server: srv }).on('connection', (s) => s.on('message', (m) => { n++; const id = JSON.parse(String(m)).id; s.send(JSON.stringify({ id, result: { result: { value: { ready: true, overview: { update_network_bytes_per_second: n * 1000 }, items: [], methods: [] } } } })); }));
      srv.listen(8080, '127.0.0.1'); setInterval(() => console.log('messages Steam reçus :', n), 60000).unref();
    }
  }
  if (variante === 'sunshine') {
    fs.mkdirSync('C:\\Program Files\\Sunshine\\config', { recursive: true }); fs.writeFileSync('C:\\Program Files\\Sunshine\\sunshine.exe', '');
    fs.writeFileSync('C:\\Program Files\\Sunshine\\config\\sunshine.log', 'demarrage\n'.repeat(3000));
    let n = 0; net.createServer((s) => { n++; s.on('error', () => {}); }).listen(47989, '127.0.0.1'); setInterval(() => console.log('sondes Sunshine reçues :', n), 60000).unref();
  }
  const child = spawn(require('electron'), [ROOT, `--user-data-dir=${profil}`], { env, stdio: 'ignore' });
  await sleep(60000);
  const t0 = types(child.pid); const serie = [handles(child.pid)];
  for (let i = 0; i < 12; i++) { await sleep(20000); serie.push(handles(child.pid)); }
  const t1 = types(child.pid);
  const diff = Object.fromEntries(Object.keys({ ...t0, ...t1 }).map((k) => [k, (t1[k] || 0) - (t0[k] || 0)]).filter(([, v]) => v));
  console.log('RESULTAT ' + JSON.stringify({ variante, serie, parDeuxMinutes: (serie.at(-1) - serie[0]) / 2, types: diff }));
  child.kill(); process.exit(0);
})();
