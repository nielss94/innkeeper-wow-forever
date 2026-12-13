// Turns every .svg in assets/icons into a .png (256 px), a Windows .ico (16 to 256 px), and a macOS .icns
// (16 to 1024 px), and draws sheet.png with all of them at desktop, taskbar and title-bar size.
// Run: npx electron tools/render-icons.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'assets', 'icons');
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const ICNS_TYPES = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
  ['ic13', 256],
  ['ic14', 512],
];

// One hidden window draws every page in turn: a new window per page made the second load fail.
let win = null;
async function capture(file, width, height) {
  win = win || new BrowserWindow({ width, height, useContentSize: true, show: false, frame: false, transparent: true });
  win.setContentSize(width, height);
  await win.loadFile(file);
  await new Promise((r) => setTimeout(r, 400));
  return win.webContents.capturePage();
}

process.on('unhandledRejection', (error) => {
  console.error(error);
  app.exit(1);
});

// An .ico file is a small directory followed by one image per size; each image may be a PNG file as is.
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size === 256 ? 0 : size, entry); // width; 0 stands for 256
    header.writeUInt8(size === 256 ? 0 : size, entry + 1); // height
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

// An .icns file is an 8-byte header followed by OSType chunks containing raw PNG data.
function icns(pngBySize) {
  const chunks = ICNS_TYPES.map(([type, size]) => {
    const data = pngBySize.get(size);
    const hdr = Buffer.alloc(8);
    hdr.write(type, 0, 4, 'ascii');
    hdr.writeUInt32BE(8 + data.length, 4);
    return Buffer.concat([hdr, data]);
  });
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([header, body]);
}

app.whenReady().then(async () => {
  const names = fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4));
  for (const name of names) {
    const page = path.join(dir, `${name}.render.html`);
    fs.writeFileSync(page, `<body style="margin:0;background:transparent"><img src="${name}.svg" width="1024" height="1024" style="display:block">`);
    const hi = (await capture(page, 1024, 1024)).resize({ width: 1024, height: 1024, quality: 'best' });
    fs.unlinkSync(page);
    const full = hi.resize({ width: 256, height: 256, quality: 'best' });
    fs.writeFileSync(path.join(dir, `${name}.png`), full.toPNG());
    const pngs = SIZES.map((size) => ({ size, data: hi.resize({ width: size, height: size, quality: 'best' }).toPNG() }));
    fs.writeFileSync(path.join(dir, `${name}.ico`), ico(pngs));
    if (name === 'tankard') {
      fs.writeFileSync(path.join(dir, 'innkeeper.png'), hi.resize({ width: 512, height: 512, quality: 'best' }).toPNG());
      fs.writeFileSync(path.join(dir, 'innkeeper.ico'), ico(pngs));
      const bySize = new Map(
        [16, 32, 64, 128, 256, 512, 1024].map((size) => [size, hi.resize({ width: size, height: size, quality: 'best' }).toPNG()])
      );
      fs.writeFileSync(path.join(dir, 'innkeeper.icns'), icns(bySize));
    }
  }

  const cell = (name) =>
    `<div class="cell"><b>${name}</b><div class="row dark"><img src="${name}.png" width="160"><img src="${name}.png" width="48"><img src="${name}.png" width="32"><img src="${name}.png" width="16"></div>` +
    `<div class="row light"><img src="${name}.png" width="48"><img src="${name}.png" width="32"><img src="${name}.png" width="16"></div></div>`;
  const sheet = path.join(dir, 'sheet.html');
  fs.writeFileSync(
    sheet,
    `<style>body{margin:0;background:#16161a;color:#eee;font:16px "Segoe UI";display:flex;gap:16px;padding:16px}
     .cell{display:flex;flex-direction:column;gap:8px;align-items:center}.row{display:flex;gap:14px;align-items:flex-end;padding:12px;border-radius:8px}
     .dark{background:#24303c}.light{background:#e9e9ec}</style>${names.map(cell).join('')}`
  );
  const image = await capture(sheet, names.length * 340, 330);
  fs.unlinkSync(sheet);
  fs.writeFileSync(path.join(dir, 'sheet.png'), image.toPNG());
  app.quit();
});
