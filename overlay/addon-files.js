// The Innkeeper addon's files in the game folder: whether they match the copy bundled with the app, installing
// it from the settings window, and replacing an older installed copy when the app starts. Tested in
// test/addon-files.test.js.

const fs = require('fs');
const path = require('path');
const { resolveChildDir } = require('./platform');

function isFolder(folder) {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function installedAddon(gameDir) {
  const iface = resolveChildDir(gameDir, 'Interface');
  const addons = resolveChildDir(iface, 'AddOns');
  return path.join(addons, 'Innkeeper');
}

// A game folder is a folder that holds the game's own Interface folder. Nothing is installed anywhere else.
function isGameFolder(gameDir) {
  return typeof gameDir === 'string' && !!gameDir && isFolder(resolveChildDir(gameDir, 'Interface'));
}

// True when every file under source, in any subfolder, has an equal file at the same place under target.
function sameFiles(source, target) {
  return fs.readdirSync(source, { withFileTypes: true }).every((entry) => {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) return isFolder(to) && sameFiles(from, to);
    return fs.existsSync(to) && fs.readFileSync(to).equals(fs.readFileSync(from));
  });
}

// source: the bundled addon folder, or null when this copy of the app carries none.
// 'unbundled' | 'no-game-folder' | 'missing' | 'different' | 'current'
function addonState(source, gameDir) {
  if (!source) return 'unbundled';
  if (!isGameFolder(gameDir)) return 'no-game-folder';
  const target = installedAddon(gameDir);
  if (!fs.existsSync(path.join(target, 'Innkeeper.toc'))) return 'missing';
  try {
    return sameFiles(source, target) ? 'current' : 'different';
  } catch {
    return 'different';
  }
}

// Copies the bundled addon into the game. Gives the state afterwards, or 'failed' when the copy failed: the
// settings window says so, as a silent failure would look like a button that does nothing.
function installAddon(source, gameDir) {
  if (!source || !isGameFolder(gameDir)) return addonState(source, gameDir);
  try {
    fs.cpSync(source, installedAddon(gameDir), { recursive: true });
  } catch {
    return 'failed';
  }
  return addonState(source, gameDir);
}

// At app start: a new app version replaces the addon the player installed earlier, so nobody keeps an old one.
// An addon the player never installed stays uninstalled. Gives 'updated', 'failed', or null when nothing was done.
function updateStaleAddon(source, gameDir) {
  if (addonState(source, gameDir) !== 'different') return null;
  return installAddon(source, gameDir) === 'current' ? 'updated' : 'failed';
}

module.exports = { addonState, installAddon, updateStaleAddon, isGameFolder, isFolder };
