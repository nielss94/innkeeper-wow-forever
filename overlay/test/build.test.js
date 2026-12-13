const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  parseTarget,
  iconFor,
  prepackagedPath,
  smokeOutDir,
  expectedInstallers,
  builderArgs,
} = require('../tools/build');

test('parseTarget reads platform and arch overrides and rejects unsupported values', () => {
  assert.deepEqual(parseTarget(['--platform=darwin', '--arch=arm64']), { platform: 'darwin', arch: 'arm64' });
  assert.deepEqual(parseTarget([], { platform: 'linux', arch: 'x64' }), { platform: 'linux', arch: 'x64' });
  assert.throws(() => parseTarget(['--platform=freebsd', '--arch=x64']), /Unsupported platform/);
  assert.throws(() => parseTarget(['--platform=linux', '--arch=ia32']), /Unsupported arch/);
});

test('iconFor picks .ico on Windows, .icns on macOS and .png on Linux', () => {
  assert.equal(path.basename(iconFor('win32')), 'innkeeper.ico');
  assert.equal(path.basename(iconFor('darwin')), 'innkeeper.icns');
  assert.equal(path.basename(iconFor('linux')), 'innkeeper.png');
});

test('prepackagedPath and smokeOutDir account for macOS .app bundle layout', () => {
  assert.ok(prepackagedPath('0.5.3', 'darwin', 'arm64').endsWith(path.join('Innkeeper-darwin-arm64', 'Innkeeper.app')));
  assert.ok(prepackagedPath('0.5.3', 'linux', 'x64').endsWith('Innkeeper-linux-x64'));
  assert.ok(prepackagedPath('0.5.3', 'win32', 'x64').endsWith('Innkeeper-win32-x64'));

  assert.ok(smokeOutDir('0.5.3', 'darwin', 'arm64').endsWith(path.join('Innkeeper.app', 'Contents', 'Resources', 'app', 'smoke-out')));
  assert.ok(smokeOutDir('0.5.3', 'linux', 'x64').endsWith(path.join('resources', 'app', 'smoke-out')));
});

test('expectedInstallers and builderArgs match electron-builder output names on every platform', () => {
  assert.deepEqual(
    expectedInstallers('0.5.3', 'win32', 'x64').map((p) => path.basename(p)),
    ['Innkeeper-Setup-0.5.3.exe']
  );
  assert.deepEqual(
    expectedInstallers('0.5.3', 'darwin', 'arm64').map((p) => path.basename(p)),
    ['Innkeeper-0.5.3-arm64.dmg']
  );
  assert.deepEqual(
    expectedInstallers('0.5.3', 'darwin', 'x64').map((p) => path.basename(p)),
    ['Innkeeper-0.5.3-x64.dmg']
  );
  assert.deepEqual(
    expectedInstallers('0.5.3', 'linux', 'x64').map((p) => path.basename(p)),
    ['Innkeeper-0.5.3-x86_64.AppImage', 'Innkeeper-0.5.3-amd64.deb']
  );
  assert.deepEqual(
    expectedInstallers('0.5.3', 'linux', 'arm64').map((p) => path.basename(p)),
    ['Innkeeper-0.5.3-arm64.AppImage', 'Innkeeper-0.5.3-arm64.deb']
  );

  assert.deepEqual(builderArgs('0.5.3', 'win32', 'x64').slice(0, 4), ['--win', 'nsis', '--x64', '--prepackaged']);
  assert.deepEqual(builderArgs('0.5.3', 'darwin', 'arm64').slice(0, 4), ['--mac', 'dmg', '--arm64', '--prepackaged']);
  assert.deepEqual(builderArgs('0.5.3', 'linux', 'x64').slice(0, 5), ['--linux', 'AppImage', 'deb', '--x64', '--prepackaged']);
});
