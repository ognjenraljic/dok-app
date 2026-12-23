// HTML dokumenti -> digitalni PDF (ulaz za scripts/degrade.py koji pravi skenove). electron scripts/make-scans.cjs <izlaz> <html...>
const { app, BrowserWindow } = require('electron'); const fs = require('fs'), path = require('path');
const [out, ...files] = process.argv.slice(2).filter(a => !a.startsWith('--'));
setTimeout(() => { console.error('isteklo vrijeme'); app.exit(2); }, 30000); app.disableHardwareAcceleration();
app.whenReady().then(async () => { fs.mkdirSync(out, { recursive: true });
  await Promise.all(files.map(async (f, i) => {
    const w = new BrowserWindow({ show: false, width: 794, height: 1123, webPreferences: { offscreen: true, zoomFactor: 1 } });
    await w.loadFile(path.resolve(f)); const pdf = await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
    const name = path.basename(f, '.html'); fs.writeFileSync(path.join(out, name + '.digital.pdf'), pdf); w.destroy(); console.log(name, pdf.length);
  })); app.exit(0); }).catch((e) => { console.error(e); app.exit(1); });
