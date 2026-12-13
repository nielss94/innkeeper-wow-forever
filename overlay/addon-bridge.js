// Addon bridge: turns a companion addon's SavedVariables into workspace/wow-state.md.
// Off by default. No addon ships right now (see ../addon/README.md). To switch it on, set
// "addon": { "name": "<AddonFolder>", "exportKey": "export" } in overlay/config.json.
// WoW only writes SavedVariables on /reload, logout or exit, so the snapshot is only as fresh as the last one.
const path = require('path');
const fs = require('fs');
const { resolveChildDir } = require('./platform');

function unescapeLua(s) {
  return s.replace(/\\(\d{1,3}|[\s\S])/g, (_, c) => {
    if (/^\d/.test(c)) return String.fromCharCode(Number(c));
    return { n: '\n', r: '\r', t: '\t' }[c] ?? c;
  });
}

// onUpdate(savedAtMs) is called whenever a newer snapshot is found.
function startAddonBridge({ wowDir, workspace, addon }, onUpdate) {
  if (!addon || !addon.name) return { enabled: false, savedAt: () => null };
  const exportKey = addon.exportKey || 'export';
  let lastMtime = 0;
  let savedAt = null;

  function poll() {
    try {
      const accounts = resolveChildDir(resolveChildDir(wowDir, 'WTF'), 'Account');
      let newest = null;
      for (const account of fs.readdirSync(accounts)) {
        const savedVars = resolveChildDir(path.join(accounts, account), 'SavedVariables');
        const file = path.join(savedVars, `${addon.name}.lua`);
        if (!fs.existsSync(file)) continue;
        const mtime = fs.statSync(file).mtimeMs;
        if (!newest || mtime > newest.mtime) newest = { file, mtime };
      }
      if (!newest || newest.mtime === lastMtime) return;
      lastMtime = savedAt = newest.mtime;
      onUpdate(savedAt);
      const text = fs.readFileSync(newest.file, 'utf8');
      const match = text.match(new RegExp(`\\["${exportKey}"\\]\\s*=\\s*"((?:[^"\\\\]|\\\\[\\s\\S])*)"`));
      if (!match) return;
      fs.mkdirSync(workspace, { recursive: true });
      fs.writeFileSync(
        path.join(workspace, 'wow-state.md'),
        `<!-- Written by the overlay from the ${addon.name} addon. Snapshot saved ${new Date(newest.mtime).toISOString()} -->\n` +
          unescapeLua(match[1]) +
          '\n'
      );
    } catch {}
  }

  poll();
  setInterval(poll, 3000);
  return { enabled: true, savedAt: () => savedAt };
}

module.exports = { startAddonBridge };
