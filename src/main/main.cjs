const { app, BrowserWindow, ipcMain, dialog, protocol, session, shell, Menu } = require('electron');
const fs = require('node:fs'); const fsp = fs.promises; const path = require('node:path'); const crypto = require('node:crypto');

const DIST = path.join(__dirname, '..', '..', 'dist'), DEV = !app.isPackaged, MAC = process.platform === 'darwin';
const EXT = ['pdf', 'jpg', 'jpeg', 'png', 'tif', 'tiff', 'bmp', 'webp', 'docx'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' data: blob:; base-uri 'none'; form-action 'none'";
const PRINT_CSP = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src data:; font-src 'self'";

// Provjera bez prozora: Dok --provjera=<ulaz> --izlaz=<folder> [--vrsta=dokument|faktura|ui] [--rok=sekunde] [--snimci]. Koristi se u testu na Windowsu.
const arg = (n) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : null; };
const TEST = arg('provjera') ? { in: arg('provjera').split('|'), out: arg('izlaz') || path.join(app.getPath('temp'), 'dok-provjera'), kind: arg('vrsta') || 'dokument', shots: process.argv.includes('--snimci') } : null;
if (arg('podaci')) app.setPath('userData', arg('podaci'));

for (const sw of ['disable-renderer-backgrounding', 'disable-backgrounding-occluded-windows', 'disable-background-timer-throttling']) app.commandLine.appendSwitch(sw); // čitanje ne smije stati kad je prozor prekriven
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }]);
if (!TEST && !app.requestSingleInstanceLock()) app.quit();

let win = null, dirty = false, force = false, pending = [], isReady = false, bigBounds = null;
const prints = new Map(), saved = new Set();

const inDist = (p) => { const f = path.normalize(path.join(DIST, p)); return f.startsWith(DIST + path.sep) ? f : null; };
async function serve(req) {
  const u = new URL(req.url); if (u.host !== 'dok' && u.host !== 'papir') return new Response('', { status: 404 });
  const p = decodeURIComponent(u.pathname);
  if (p.startsWith('/print/')) { const html = prints.get(p.slice(7)); return html ? new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': PRINT_CSP } }) : new Response('', { status: 404 }); }
  const f = inDist(p === '/' ? 'index.html' : p); if (!f) return new Response('', { status: 403 });
  try { return new Response(await fsp.readFile(f), { headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' } }); } catch { return new Response('', { status: 404 }); }
}

// Prozor dobija samo spisak fajlova; sadržaj traži jedan po jedan kad dođu na red, pa i stotine stanu u memoriju.
const granted = new Set(), grant = (p) => { granted.add(p); return { name: path.basename(p), path: p, lazy: true }; };
async function readInput(p) { const st = await fsp.stat(p); if (st.size > 400e6) throw new Error('Fajl je veći od 400 MB.'); return { name: path.basename(p), path: p, data: new Uint8Array(await fsp.readFile(p)) }; }
const usable = (p) => typeof p === 'string' && EXT.includes(path.extname(p).slice(1).toLowerCase());
async function deliver(paths) { const ok = paths.filter(usable); if (!ok.length) return; if (!isReady) { pending.push(...ok); return; } const out = ok.map(grant); if (out.length) { win.webContents.send('files', out); if (win.isMinimized()) win.restore(); win.focus(); } }

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 320, minHeight: 380, show: false, backgroundColor: '#121212', title: 'Dok', titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 17 },
    ...(MAC ? {} : { titleBarOverlay: { color: '#00000000', symbolColor: '#ffffffb3', height: 48 }, icon: path.join(DIST, 'icon.png') }),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  win.once('ready-to-show', () => { if (!TEST) win.show(); });
  win.on('close', (e) => { if (dirty && !force) { e.preventDefault(); win.webContents.send('ask-close'); } });
  win.on('closed', () => { win = null; isReady = false; dirty = false; force = false; });
  win.loadURL('app://dok/');
}

app.on('web-contents-created', (_e, wc) => { wc.setWindowOpenHandler(() => ({ action: 'deny' })); wc.on('will-navigate', (e) => e.preventDefault()); wc.on('will-attach-webview', (e) => e.preventDefault()); });
app.on('open-file', (e, p) => { e.preventDefault(); if (!win && app.isReady()) createWindow(); deliver([p]); });
app.on('second-instance', (_e, argv) => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } deliver(argv.slice(1).filter((a) => !a.startsWith('-'))); });
app.on('window-all-closed', () => { if (!MAC) app.quit(); });
app.on('activate', () => { if (!win) createWindow(); });

app.whenReady().then(() => {
  const s = session.defaultSession, local = (q) => { q.protocol.handle('app', serve); q.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(app|data|blob|devtools|chrome-devtools):/.test(d.url) })); }; // nijedan zahtjev ne ide na internet
  local(s); local(session.fromPartition('papir'));
  s.setPermissionRequestHandler((_w, perm, cb) => cb(perm === 'clipboard-sanitized-write')); s.setPermissionCheckHandler((_w, perm) => perm === 'clipboard-sanitized-write');
  menu(); if (!TEST) pending.push(...process.argv.slice(1).filter((a) => !a.startsWith('-') && usable(a) && fs.existsSync(a)));
  createWindow(); if (TEST) runTest();
});

function menu() {
  const send = (k) => () => win?.webContents.send('files', { command: k });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(MAC ? [{ label: 'Dok', submenu: [{ role: 'about', label: 'O aplikaciji' }, { type: 'separator' }, { role: 'hide', label: 'Sakrij' }, { role: 'quit', label: 'Zatvori Dok' }] }] : []),
    { label: 'Fajl', submenu: [{ label: 'Otvori…', accelerator: 'CmdOrCtrl+O', click: send('open') }, { label: 'Sačuvaj…', accelerator: 'CmdOrCtrl+S', click: send('save') }, { type: 'separator' }, MAC ? { role: 'close', label: 'Zatvori prozor' } : { role: 'quit', label: 'Izlaz' }] },
    { label: 'Uredi', submenu: [{ label: 'Poništi', accelerator: 'CmdOrCtrl+Z', click: send('undo') }, { label: 'Ponovi', accelerator: MAC ? 'Shift+Cmd+Z' : 'Ctrl+Y', click: send('redo') }, { type: 'separator' }, { role: 'cut', label: 'Isijeci' }, { role: 'copy', label: 'Kopiraj' }, { role: 'paste', label: 'Zalijepi' }, { role: 'selectAll', label: 'Izaberi sve' }] },
    { label: 'Prikaz', submenu: [{ label: 'Mali prozor', accelerator: 'CmdOrCtrl+Shift+M', click: send('widget') }, { role: 'togglefullscreen', label: 'Preko cijelog ekrana' }, ...(DEV ? [{ role: 'toggleDevTools' }] : [])] },
    { label: 'Pomoć', submenu: [{ label: 'Kako se koristi Dok', accelerator: 'F1', click: send('help') }] },
  ]));
}

const own = (e) => win && e.sender === win.webContents;
const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!own(e)) throw new Error('nedozvoljeno'); return fn(...a); });
handle('pick', async (kind) => { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: kind === 'faktura' ? 'Fakture' : 'Dokumenti', extensions: EXT }] }); if (r.canceled) return []; return r.filePaths.filter(usable).map(grant); });
handle('read-file', async (p) => { if (!granted.has(p)) throw new Error('nedozvoljeno'); return (await readInput(p)).data; });
handle('save', async ({ name, data, ext, label, dir }) => {
  const clean = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180), base = dir && path.isAbsolute(dir) ? path.dirname(dir) : app.getPath('documents');
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(base, clean), filters: [{ name: label || ext.toUpperCase(), extensions: [ext] }] }); if (r.canceled || !r.filePath) return null;
  await writeSafe(r.filePath, data);
  saved.add(r.filePath); return r.filePath;
});
async function writeSafe(file, data) { const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp'; try { await fsp.writeFile(tmp, Buffer.from(data)); await fsp.rename(tmp, file); } catch (e) { await fsp.rm(tmp, { force: true }); throw new Error(['EBUSY', 'EPERM', 'EACCES'].includes(e.code) ? 'Fajl je otvoren u drugom programu ili je zaključan. Zatvori ga pa pokušaj ponovo.' : e.code === 'ENOSPC' ? 'Na disku nema mjesta.' : 'Fajl nije sačuvan: ' + e.message); } }

// Više dokumenata odjednom: folder se bira jednom, a postojeći fajl se nikad ne prepisuje.
const folders = new Map();
handle('folder', async () => { let dir; if (TEST) dir = path.join(TEST.out, 'folder'); else { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Sačuvaj ovdje' }); if (r.canceled) return null; dir = r.filePaths[0]; } await fsp.mkdir(dir, { recursive: true }); const id = crypto.randomUUID(); folders.set(id, dir); saved.add(dir); return { id, dir, name: path.basename(dir) }; });
handle('save-in', async ({ id, name, data }) => { const dir = folders.get(id); if (!dir) throw new Error('nedozvoljeno'); const clean = String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180), ext = path.extname(clean), stem = clean.slice(0, clean.length - ext.length); let f = path.join(dir, clean); for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${stem} (${i})${ext}`); await writeSafe(f, data); saved.add(f); return f; });

// Tabela u koju se stalno dopisuje. Prozor zna samo njen broj, putanja ostaje ovdje.
const tablesFile = () => path.join(app.getPath('userData'), 'tabele.json'), tables = () => { try { return JSON.parse(fs.readFileSync(tablesFile(), 'utf8')); } catch { return {}; } };
const stampOf = async (f) => { const s = await fsp.stat(f); return `${s.mtimeMs}/${s.size}`; }, copies = (id) => path.join(app.getPath('userData'), 'kopije', id), written = new Map();
const tableOf = (id) => { const f = typeof id === 'string' && Object.hasOwn(tables(), id) ? tables()[id] : null; if (!f) throw new Error('Tabela više nije izabrana. Otvori tip fakture i izaberi je ponovo.'); return f; };
const remember = async (f) => { const all = tables(), have = Object.entries(all).find(([, p]) => p === f)?.[0], id = have || crypto.randomUUID(); all[id] = f; await fsp.mkdir(app.getPath('userData'), { recursive: true }); await writeSafe(tablesFile(), JSON.stringify(all, null, 1)); return { id, name: path.basename(f), dir: path.dirname(f) }; };
const busy = async (f) => { const d = path.dirname(f), n = path.basename(f); for (const q of ['~$' + n, '~$' + n.slice(2), `.~lock.${n}#`]) if (fs.existsSync(path.join(d, q))) return true; return false; };
handle('table-open', async () => { let f; if (TEST) f = path.join(TEST.out, 'tabela.xlsx'); else { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], buttonLabel: 'Izaberi', filters: [{ name: 'Excel tabela', extensions: ['xlsx', 'xlsm'] }] }); if (r.canceled) return null; f = r.filePaths[0]; } return remember(await fsp.realpath(f)); });
handle('table-new', async ({ name, data }) => { let f; if (TEST) f = path.join(TEST.out, 'nova-tabela.xlsx'); else { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) + '.xlsx'), buttonLabel: 'Napravi', filters: [{ name: 'Excel tabela', extensions: ['xlsx'] }] }); if (r.canceled || !r.filePath) return null; f = r.filePath; } await writeSafe(f, data); return remember(await fsp.realpath(f)); });
handle('table-read', async (id) => { const f = tableOf(id); if (!fs.existsSync(f)) throw new Error(`Tabela „${path.basename(f)}“ više nije u folderu „${path.basename(path.dirname(f))}“. Vrati je ili izaberi drugu u tipu fakture.`); if (await busy(f)) throw new Error(`Tabela „${path.basename(f)}“ je otvorena. Sačuvaj je i zatvori, pa pokušaj ponovo.`); return { data: new Uint8Array(await fsp.readFile(f)), stamp: await stampOf(f), name: path.basename(f) }; });
handle('table-write', async ({ id, data, stamp }) => {
  const f = tableOf(id); if (await busy(f)) throw new Error(`Tabela „${path.basename(f)}“ je otvorena. Sačuvaj je i zatvori, pa pokušaj ponovo.`); if ((await stampOf(f)) !== stamp) throw new Error('Tabela je u međuvremenu promijenjena. Pokušaj ponovo.');
  const dir = copies(id), copy = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}${path.extname(f)}`); await fsp.mkdir(dir, { recursive: true }); await fsp.copyFile(f, copy); await writeSafe(f, data); written.set(id, { stamp: await stampOf(f), copy }); saved.add(f);
  for (const old of (await fsp.readdir(dir)).filter((n) => /\.xls[xm]$/.test(n)).sort().slice(0, -20)) await fsp.rm(path.join(dir, old), { force: true }); return f;
});
handle('table-undo', async (id) => { const f = tableOf(id), w = written.get(id); if (!w) throw new Error('Nema šta da se poništi.'); if (await busy(f)) throw new Error('Tabela je otvorena. Zatvori je pa pokušaj ponovo.'); if ((await stampOf(f)) !== w.stamp) throw new Error('Tabela je poslije upisa mijenjana, pa je ne vraćam. Ranija verzija je sačuvana u kopijama.'); await writeSafe(f, await fsp.readFile(w.copy)); written.delete(id); return true; });
handle('reveal', (p) => { if (saved.has(p)) shell.showItemInFolder(p); });
handle('open', (p) => (saved.has(p) ? shell.openPath(p) : null));
ipcMain.on('dirty', (e, v) => { if (own(e)) { dirty = v; if (MAC) win.setDocumentEdited(v); } });
ipcMain.on('close-now', (e) => { if (own(e)) { force = true; win.close(); } });
ipcMain.on('ready', async (e) => { if (!own(e)) return; isReady = true; const p = pending; pending = []; if (p.length) deliver(p); });

handle('print-pdf', async ({ html }) => {
  const id = crypto.randomUUID(); prints.set(id, html);
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: 'papir', backgroundThrottling: false } });
  try {
    await w.loadURL('app://papir/print/' + id); await w.webContents.executeJavaScriptInIsolatedWorld(7, [{ code: 'document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode().catch(() => 0)))).then(() => 1)' }]);
    return new Uint8Array(await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }));
  } finally { prints.delete(id); w.destroy(); }
});

handle('widget', (on) => {
  if (on) { bigBounds = win.getBounds(); win.setMinimumSize(320, 380); const b = { width: 340, height: 460 }; win.setBounds({ x: bigBounds.x + bigBounds.width - b.width, y: bigBounds.y, ...b }, true); win.setAlwaysOnTop(true, 'floating'); }
  else { win.setAlwaysOnTop(false); if (bigBounds) win.setBounds(bigBounds, true); win.setMinimumSize(320, 380); }
  win.webContents.send('widget-state', on); return on;
});

// Lokalni AI: samo Ollama na ovom računaru, nikad druga adresa.
handle('ollama', async (op, body) => {
  const url = 'http://127.0.0.1:11434/api/' + (op === 'tags' ? 'tags' : 'chat'), ctl = new AbortController(), t = setTimeout(() => ctl.abort(), op === 'tags' ? 1500 : 180000);
  try { const r = await fetch(url, op === 'tags' ? { signal: ctl.signal } : { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, stream: false }) }); if (!r.ok) return { error: 'HTTP ' + r.status }; return await r.json(); } catch (e) { return { error: e.name === 'AbortError' ? 'timeout' : 'nedostupno' }; } finally { clearTimeout(t); }
});

async function runTest() {
  fs.mkdirSync(TEST.out, { recursive: true }); setTimeout(() => { console.error('PROVJERA: isteklo vrijeme'); app.exit(3); }, (+arg('rok') || 240) * 1000);
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 'warning' || /^\[t\]/.test(e.message)) console.log(e.level, e.message); });
  ipcMain.handle('test-write', async (e, name, data) => { if (!own(e)) return; const f = path.join(TEST.out, path.basename(name)); if (data === 'shot') fs.writeFileSync(f, (await win.webContents.capturePage()).toPNG()); else fs.writeFileSync(f, typeof data === 'string' ? data : Buffer.from(data)); });
  ipcMain.on('test-done', (e, r) => { fs.writeFileSync(path.join(TEST.out, 'rezultat-' + TEST.kind + '.json'), JSON.stringify(r, null, 1)); console.log('PROVJERA:', JSON.stringify(r)); app.exit(r.ok ? 0 : 1); });
  while (!isReady) await new Promise((r) => setTimeout(r, 50)); if (TEST.shots) { win.setPosition(0, 0); win.showInactive(); }
  const files = []; for (const p of TEST.in) files.push(TEST.kind === 'novo' ? grant(path.resolve(p)) : await readInput(path.resolve(p))); win.webContents.send('test', { files, kind: TEST.kind, shots: TEST.shots });
}
