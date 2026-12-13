const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { addonState, installAddon, updateStaleAddon } = require('../addon-files');

// A bundled addon and a game folder in a fresh temporary folder.
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'innkeeper-addon-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'bundle', 'Innkeeper');
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, 'Innkeeper.toc'), '## Interface: 16001\n');
  fs.writeFileSync(path.join(source, 'Innkeeper.lua'), '-- new\n');
  const gameDir = path.join(root, '_forever_');
  fs.mkdirSync(path.join(gameDir, 'Interface', 'AddOns'), { recursive: true });
  const installed = path.join(gameDir, 'Interface', 'AddOns', 'Innkeeper');
  return { source, gameDir, installed };
}

test('an installed addon that differs from the bundled one is replaced by it at start', (t) => {
  const { source, gameDir, installed } = setup(t);
  fs.mkdirSync(installed);
  fs.writeFileSync(path.join(installed, 'Innkeeper.toc'), '## Interface: 16001\n');
  fs.writeFileSync(path.join(installed, 'Innkeeper.lua'), '-- old\n');

  assert.equal(updateStaleAddon(source, gameDir), 'updated');
  assert.equal(fs.readFileSync(path.join(installed, 'Innkeeper.lua'), 'utf8'), '-- new\n');
  assert.equal(addonState(source, gameDir), 'current');
});

test('an addon the player never installed is not installed at start', (t) => {
  const { source, gameDir, installed } = setup(t);

  assert.equal(updateStaleAddon(source, gameDir), null);
  assert.equal(fs.existsSync(installed), false);
});

test('an addon that is already current is left alone at start', (t) => {
  const { source, gameDir } = setup(t);
  installAddon(source, gameDir);

  assert.equal(updateStaleAddon(source, gameDir), null);
});

test('nothing is updated without a game folder or a bundled addon', (t) => {
  const { source, gameDir } = setup(t);

  assert.equal(updateStaleAddon(source, path.join(gameDir, 'missing')), null);
  assert.equal(updateStaleAddon(null, gameDir), null);
});
