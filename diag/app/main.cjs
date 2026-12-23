// Expérience : répète UNE opération du processus principal d'ArcadeX, pour voir laquelle accumule des handles.
const { app, BrowserWindow, net: enet, safeStorage, Notification, clipboard, screen } = require('electron');
const os = require('node:os');
const { execFile } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.DIAG_DIR;
const scen = process.env.DIAG_SCENARIO;
const count = Number(process.env.DIAG_COUNT || 150);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true }, () => res()));
const enc = (s) => Buffer.from(s, 'utf16le').toString('base64');
const LIST = '$l = Get-Process | ForEach-Object { $_.ProcessName + [char]9 + $_.Path }\n[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($l -join [char]10)))';
const probePort = (port) => new Promise((resolve) => {
  const sock = net.createConnection({ host: '127.0.0.1', port });
  let done = false;
  const finish = (v) => { if (done) return; done = true; sock.destroy(); resolve(v); };
  sock.setTimeout(150);
  sock.once('connect', () => finish(true));
  sock.once('timeout', () => finish(null));
  sock.once('error', () => finish(null));
});
const pipe = (p) => new Promise((resolve) => { const s = net.createConnection(p); s.once('error', () => { s.destroy(); resolve(); }); s.once('connect', () => { s.destroy(); resolve(); }); });
const fetchLocal = async (port) => {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), 1200);
  try { const r = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: c.signal }); await r.json(); } catch {} finally { clearTimeout(t); }
};
const logFile = path.join(dir, 'log.txt');
fs.writeFileSync(logFile, 'ligne\n'.repeat(5000));
const ops = {
  fetch_https: async () => { try { const r = await fetch('https://api.steampowered.com/ISteamWebAPIUtil/GetServerInfo/v1/'); await r.text(); } catch {} },
  net_fetch: async () => { try { const r = await enet.fetch('https://api.steampowered.com/ISteamWebAPIUtil/GetServerInfo/v1/'); await r.text(); } catch {} },
  divers: async () => { safeStorage.isEncryptionAvailable(); Notification.isSupported(); app.getLoginItemSettings(); os.cpus(); os.networkInterfaces(); screen.getAllDisplays(); clipboard.readText(); },
  rien: () => sleep(50),
  tasklist: () => run('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH']),
  reg: () => run('reg', ['query', 'HKCU\\Software\\Microsoft\\GameBar', '/v', 'RunningAppID']),
  powershell: () => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', enc(LIST)]),
  sonde_fermee: async () => { await probePort(47989); await probePort(47990); },
  sonde_ouverte: () => probePort(Number(process.env.DIAG_OPEN_PORT)),
  cef_ferme: () => fetchLocal(8080),
  cef_ouvert: () => fetchLocal(Number(process.env.DIAG_OPEN_PORT)),
  tube_discord: () => pipe('\\\\?\\pipe\\discord-ipc-0'),
  fichier: async () => { await fs.promises.readFile(logFile, 'utf8'); await fs.promises.stat(logFile); const h = await fs.promises.open(logFile, 'r'); await h.close(); },
};
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false }); await w.loadURL('about:blank');
  const op = ops[scen];
  const mark = (n) => fs.writeFileSync(path.join(dir, n), String(process.pid));
  const wait = async (n) => { while (!fs.existsSync(path.join(dir, n))) await sleep(200); };
  for (let i = 0; i < 15; i++) await op();
  await sleep(4000); global.gc?.(); await sleep(1000);
  mark('chaud'); await wait('go');
  for (let i = 0; i < count; i++) { await op(); await sleep(10); }
  await sleep(4000); global.gc?.(); await sleep(1000);
  mark('fini'); await wait('stop');
  app.exit(0);
});
