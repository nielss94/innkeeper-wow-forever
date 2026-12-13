// Platform differences between Windows, macOS and Linux. Kept pure where possible so it is tested without Electron
// (test/platform.test.js).
const fs = require('fs');
const os = require('os');
const path = require('path');

// Extra directories checked on macOS and Linux when the app starts from Finder, the Dock or a desktop launcher,
// which do not always inherit the user's shell PATH.
function extraPathDirs(platform = process.platform, homedir = os.homedir()) {
  if (platform === 'win32') return [];
  const dirs = [
    path.posix.join(homedir, '.local', 'bin'),
    path.posix.join(homedir, '.claude', 'local'),
    '/usr/local/bin',
  ];
  if (platform === 'darwin') dirs.unshift('/opt/homebrew/bin', '/opt/homebrew/sbin');
  if (platform === 'linux') dirs.push('/snap/bin');
  return dirs;
}

function isExecutableFile(candidate, platform, statSync, accessSync) {
  try {
    if (!statSync(candidate).isFile()) return false;
    if (platform !== 'win32') accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findOnPath(
  name,
  {
    envPath = process.env.PATH || '',
    platform = process.platform,
    homedir = os.homedir(),
    statSync = fs.statSync,
    accessSync = fs.accessSync,
  } = {}
) {
  if (!name) return null;
  const p = platform === 'win32' ? path.win32 : path.posix;
  if (p.isAbsolute(name)) return isExecutableFile(name, platform, statSync, accessSync) ? name : null;

  const sep = platform === 'win32' ? ';' : ':';
  const exts = platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
  const dirs = [];
  const seen = new Set();
  for (const dir of [...envPath.split(sep), ...extraPathDirs(platform, homedir)]) {
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    dirs.push(dir);
  }

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = p.join(dir, name + ext);
      if (isExecutableFile(candidate, platform, statSync, accessSync)) return candidate;
    }
  }
  return null;
}

function defaultShell(platform = process.platform, env = process.env, existsSync = fs.existsSync) {
  if (platform === 'win32') return { file: 'powershell.exe', args: ['-NoLogo'] };
  const candidates = [
    env.SHELL,
    platform === 'darwin' ? '/bin/zsh' : '/bin/bash',
    '/bin/zsh',
    '/bin/bash',
    '/bin/sh',
  ].filter(Boolean);
  const file = candidates.find((candidate) => existsSync(candidate)) || '/bin/sh';
  // macOS terminals run login shells so ~/.zprofile and ~/.bash_profile are sourced when launched from Finder/Dock.
  const args = platform === 'darwin' && /(^|\/)(zsh|bash|fish|ksh)$/.test(file) ? ['-l'] : [];
  return { file, args };
}

function missingClaudeCommand(claudeCommand, platform = process.platform) {
  const message = `Could not find "${claudeCommand}" on PATH`;
  if (platform === 'win32') return { file: 'cmd.exe', args: ['/k', `echo ${message}`] };
  return { file: '/bin/sh', args: ['-c', 'printf "%s\\n" "$1"; exit 1', '_', message] };
}

// Appends missing standard bin directories (that actually exist) to PATH on POSIX, and ensures UTF-8 locale
// when launched from a GUI session without LANG set.
function enrichPosixEnv(env, { platform = process.platform, homedir = os.homedir(), existsSync = fs.existsSync } = {}) {
  if (platform === 'win32') return env;
  const current = (env.PATH || '').split(':').filter(Boolean);
  const seen = new Set(current);
  for (const dir of extraPathDirs(platform, homedir)) {
    if (!seen.has(dir) && existsSync(dir)) {
      current.push(dir);
      seen.add(dir);
    }
  }
  if (current.length) env.PATH = current.join(':');
  if (!env.LANG && !env.LC_ALL) env.LANG = 'en_US.UTF-8';
  return env;
}

// Finds a direct child folder by exact name first, then case-insensitively on POSIX (helps Wine/Proton WoW installs
// on case-sensitive Linux filesystems where Interface, AddOns or Screenshots may differ in case).
function resolveChildDir(parent, name, { platform = process.platform, readdirSync = fs.readdirSync, existsSync = fs.existsSync } = {}) {
  const exact = path.join(parent, name);
  if (platform === 'win32' || existsSync(exact)) return exact;
  try {
    const lower = name.toLowerCase();
    const match = readdirSync(parent).find((entry) => entry.toLowerCase() === lower);
    if (match) return path.join(parent, match);
  } catch {}
  return exact;
}

function windowIconName(platform = process.platform) {
  return platform === 'win32' ? 'innkeeper.ico' : 'innkeeper.png';
}

function gameFolderDialogTitle(platform = process.platform) {
  const sep = platform === 'win32' ? '\\' : '/';
  return `Choose the game folder, such as ...${sep}World of Warcraft${sep}_forever_`;
}

module.exports = {
  extraPathDirs,
  findOnPath,
  defaultShell,
  missingClaudeCommand,
  enrichPosixEnv,
  resolveChildDir,
  windowIconName,
  gameFolderDialogTitle,
};
