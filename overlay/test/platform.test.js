const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {
  extraPathDirs,
  findOnPath,
  defaultShell,
  missingClaudeCommand,
  enrichPosixEnv,
  resolveChildDir,
  windowIconName,
  gameFolderDialogTitle,
} = require('../platform');

test('extraPathDirs returns standard macOS and Linux bin folders and stays empty on Windows', () => {
  assert.deepEqual(extraPathDirs('win32', 'C:\\Users\\n'), []);
  const mac = extraPathDirs('darwin', '/Users/n');
  assert.ok(mac.includes('/opt/homebrew/bin'));
  assert.ok(mac.includes('/Users/n/.local/bin'));
  assert.ok(mac.includes('/usr/local/bin'));
  const linux = extraPathDirs('linux', '/home/n');
  assert.ok(linux.includes('/home/n/.local/bin'));
  assert.ok(linux.includes('/usr/local/bin'));
  assert.ok(!linux.includes('/opt/homebrew/bin'));
});

test('findOnPath finds executables on POSIX, skips non-executables, and checks GUI fallback dirs', () => {
  const files = new Map([
    ['/usr/bin/claude', { file: true, exec: false }],
    ['/opt/homebrew/bin/claude', { file: true, exec: true }],
  ]);
  const statSync = (p) => {
    const entry = files.get(p);
    if (!entry) throw new Error('ENOENT');
    return { isFile: () => entry.file };
  };
  const accessSync = (p) => {
    const entry = files.get(p);
    if (!entry || !entry.exec) throw new Error('EACCES');
  };
  const found = findOnPath('claude', {
    envPath: '/usr/bin:/bin',
    platform: 'darwin',
    homedir: '/Users/n',
    statSync,
    accessSync,
  });
  assert.equal(found, '/opt/homebrew/bin/claude');
});

test('findOnPath checks Windows extensions (.exe, .cmd, .bat) on win32 only', () => {
  const files = new Set(['C:\\tools\\claude.cmd']);
  const statSync = (p) => {
    if (!files.has(p)) throw new Error('ENOENT');
    return { isFile: () => true };
  };
  const accessSync = () => {};
  assert.equal(
    findOnPath('claude', { envPath: 'C:\\tools', platform: 'win32', homedir: 'C:\\Users\\n', statSync, accessSync }),
    'C:\\tools\\claude.cmd'
  );
  assert.equal(
    findOnPath('claude', { envPath: '/tools', platform: 'linux', homedir: '/home/n', statSync, accessSync }),
    null
  );
});

test('defaultShell picks powershell on Windows, login shell on macOS, and user shell on Linux', () => {
  assert.deepEqual(defaultShell('win32', {}, () => true), { file: 'powershell.exe', args: ['-NoLogo'] });
  assert.deepEqual(defaultShell('darwin', { SHELL: '/bin/zsh' }, (p) => p === '/bin/zsh'), { file: '/bin/zsh', args: ['-l'] });
  assert.deepEqual(defaultShell('darwin', { SHELL: '/bin/sh' }, (p) => p === '/bin/sh'), { file: '/bin/sh', args: [] });
  assert.deepEqual(defaultShell('linux', { SHELL: '/usr/bin/bash' }, (p) => p === '/usr/bin/bash'), { file: '/usr/bin/bash', args: [] });
  assert.deepEqual(defaultShell('linux', { SHELL: '/missing/shell' }, (p) => p === '/bin/bash'), { file: '/bin/bash', args: [] });
});

test('missingClaudeCommand uses cmd.exe on Windows and /bin/sh on POSIX', () => {
  const win = missingClaudeCommand('claude', 'win32');
  assert.equal(win.file, 'cmd.exe');
  assert.match(win.args[1], /Could not find "claude" on PATH/);

  const posix = missingClaudeCommand('claude', 'linux');
  assert.equal(posix.file, '/bin/sh');
  assert.ok(posix.args.includes('Could not find "claude" on PATH'));
});

test('enrichPosixEnv appends existing extra bin dirs and sets UTF-8 LANG when missing', () => {
  const env = { PATH: '/usr/bin' };
  const existing = new Set(['/Users/n/.local/bin', '/opt/homebrew/bin']);
  enrichPosixEnv(env, { platform: 'darwin', homedir: '/Users/n', existsSync: (p) => existing.has(p) });
  assert.equal(env.PATH, '/usr/bin:/opt/homebrew/bin:/Users/n/.local/bin');
  assert.equal(env.LANG, 'en_US.UTF-8');

  const winEnv = { PATH: 'C:\\Windows' };
  enrichPosixEnv(winEnv, { platform: 'win32', homedir: 'C:\\Users\\n', existsSync: () => true });
  assert.deepEqual(winEnv, { PATH: 'C:\\Windows' });
});

test('resolveChildDir matches exact folder first and falls back case-insensitively on POSIX', () => {
  const entries = ['screenshots', 'Interface'];
  const existsSync = (p) => entries.some((e) => p === path.join('/wow', e));
  const readdirSync = () => entries;
  assert.equal(
    resolveChildDir('/wow', 'Screenshots', { platform: 'linux', existsSync, readdirSync }),
    path.join('/wow', 'screenshots')
  );
  assert.equal(
    resolveChildDir('/wow', 'Interface', { platform: 'linux', existsSync, readdirSync }),
    path.join('/wow', 'Interface')
  );
  assert.equal(
    resolveChildDir('/wow', 'Missing', { platform: 'linux', existsSync, readdirSync }),
    path.join('/wow', 'Missing')
  );
});

test('windowIconName and gameFolderDialogTitle adapt to the host platform', () => {
  assert.equal(windowIconName('win32'), 'innkeeper.ico');
  assert.equal(windowIconName('linux'), 'innkeeper.png');
  assert.equal(windowIconName('darwin'), 'innkeeper.png');
  assert.match(gameFolderDialogTitle('win32'), /World of Warcraft\\_forever_/);
  assert.match(gameFolderDialogTitle('linux'), /World of Warcraft\/_forever_/);
  assert.match(gameFolderDialogTitle('darwin'), /World of Warcraft\/_forever_/);
});
