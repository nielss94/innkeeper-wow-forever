// The overlay's saved state: the project tabs, the panes of each project and the session id of each Claude pane.
// Everything here is pure, so it is tested without Electron (test/saved-state.test.js).
const path = require('path');
const { isWebhookUrl } = require('./discord-share');

const VERSION = 2;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PANE_KINDS = ['claude', 'shell'];

function projectName(folder) {
  const trimmed = folder.replace(/[\\/]+$/, '');
  return trimmed.split(/[\\/]/).pop() || folder;
}

function isWindowsPath(folder) {
  return /^[a-zA-Z]:[\\/]|^\\\\/.test(folder) || folder.includes('\\');
}

function folderKey(folder, platform = process.platform) {
  if (isWindowsPath(folder)) {
    return folder.replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();
  }
  const trimmed = folder.replace(/\/+$/, '') || '/';
  return platform === 'linux' ? trimmed : trimmed.toLowerCase();
}

// The session id ends up on Claude Code's command line, so only a UUID on a Claude pane is accepted.
function sessionIdOf(pane) {
  return pane && pane.kind === 'claude' && typeof pane.sessionId === 'string' && UUID.test(pane.sessionId) ? pane.sessionId : undefined;
}

function normalisePane(raw) {
  if (!raw || !PANE_KINDS.includes(raw.kind)) return null;
  if (![raw.x, raw.y, raw.w, raw.h].every(Number.isFinite)) return null;
  const pane = { kind: raw.kind, x: raw.x, y: raw.y, w: raw.w, h: raw.h };
  const sessionId = sessionIdOf(raw);
  if (sessionId) pane.sessionId = sessionId;
  if (raw.min === true) pane.min = true;
  if (raw.ghost === true) pane.ghost = true;
  return pane;
}

// Every switch of the settings menu, with its default. A new feature that can be turned off adds its key here.
const SETTING_DEFAULTS = { alertSound: true, alertVisual: true, ghostMode: true };
// Every slider of the settings window: its default and the range a saved value is kept inside.
const SETTING_RANGES = { ghostAlpha: { initial: 35, min: 10, max: 80 } }; // opacity of a ghosted console, in percent

function normaliseSettings(raw) {
  const settings = { ...SETTING_DEFAULTS };
  for (const key of Object.keys(SETTING_DEFAULTS)) if (raw && typeof raw[key] === 'boolean') settings[key] = raw[key];
  for (const [key, range] of Object.entries(SETTING_RANGES)) {
    const saved = raw ? raw[key] : undefined;
    settings[key] = Number.isFinite(saved) ? Math.min(Math.max(saved, range.min), range.max) : range.initial;
  }
  return settings;
}

// The modules of Innkeeper. Each is a part of the app a user can leave off:
// ai = the Claude consoles and shells per project, which need Claude Code installed;
// discord = posting the addon's event screenshots to a Discord channel.
const MODULE_IDS = ['ai', 'discord'];

// true or false is the user's saved choice; null means nobody chose yet.
function normaliseModules(raw) {
  const modules = {};
  for (const id of MODULE_IDS) modules[id] = raw && typeof raw[id] === 'boolean' ? raw[id] : null;
  return modules;
}

// Which modules run: the saved choice, or for an undecided module whether what it needs was found on this PC
// (found.ai: Claude Code is installed; found.discord: the game folder and a Discord address are set).
function resolveModules(saved, found) {
  const running = {};
  for (const id of MODULE_IDS) running[id] = typeof saved[id] === 'boolean' ? saved[id] : !!found[id];
  return running;
}

// What the Discord module posts. The addon reports every level-up, death and blue-or-better drop; these choices,
// set in the settings window, decide which of them reach the channel (event-strip.js shouldPost).
// minQuality: 3 blue, 4 purple, 5 orange. minLevel and maxLevel bound the level a level-up reaches.
const SHARE_DEFAULTS = { levels: true, deaths: true, loot: true, minQuality: 3, gearOnly: true, minLevel: 1, maxLevel: 999 };

function normaliseShare(raw) {
  const share = { ...SHARE_DEFAULTS };
  if (!raw || typeof raw !== 'object') return share;
  for (const key of ['levels', 'deaths', 'loot', 'gearOnly']) if (typeof raw[key] === 'boolean') share[key] = raw[key];
  if ([3, 4, 5].includes(raw.minQuality)) share.minQuality = raw.minQuality;
  const level = (value) => (Number.isInteger(value) && value >= 1 && value <= 999 ? value : null);
  share.minLevel = level(raw.minLevel) ?? SHARE_DEFAULTS.minLevel;
  share.maxLevel = level(raw.maxLevel) ?? SHARE_DEFAULTS.maxLevel;
  return share;
}

// Where the Discord module posts each kind of event (event-strip.js webhookFor): a webhook address per event.
// The defaults are secrets, so they come from the environment (main.js loads overlay/.env); without them an event has
// no address. An empty text is the player's own clearing: that event is not posted.
const CHANNEL_ENV = { level: 'INNKEEPER_WEBHOOK_LEVEL', death: 'INNKEEPER_WEBHOOK_DEATH', loot: 'INNKEEPER_WEBHOOK_LOOT' };
const CHANNEL_DEFAULTS = Object.fromEntries(
  Object.entries(CHANNEL_ENV).map(([kind, name]) => [kind, (process.env[name] || '').trim()])
);

function normaliseChannels(raw) {
  const channels = { ...CHANNEL_DEFAULTS };
  for (const kind of Object.keys(channels)) if (raw && typeof raw[kind] === 'string') channels[kind] = raw[kind].trim();
  return channels;
}

// The addresses to write to the state file: without those that are the default, so a changed .env applies at the next
// start and its secrets are not copied.
function ownChannels(channels) {
  return Object.fromEntries(Object.entries(channels).filter(([kind, url]) => url !== CHANNEL_DEFAULTS[kind]));
}

// Up to 0.5.3 there was one main address (discordWebhook), and addresses per event only with discordChannels.split
// on, where an empty or invalid one meant the main address. A player's own main address is copied to the events
// that used it, so their posts stay in their channel. The main address that is now the level-up default was the
// shared one: events that used it get their own default, as do events that had no address at all.
function migrateChannels(raw) {
  const old = raw.discordChannels || {};
  if (typeof raw.discordWebhook !== 'string' && typeof old.split !== 'boolean') return raw.discordChannels;
  const main = typeof raw.discordWebhook === 'string' ? raw.discordWebhook.trim() : '';
  const ownMain = isWebhookUrl(main) && main !== CHANNEL_DEFAULTS.level;
  const channels = {};
  for (const kind of Object.keys(CHANNEL_DEFAULTS)) {
    const own = typeof old[kind] === 'string' ? old[kind].trim() : '';
    if (old.split === true && isWebhookUrl(own)) channels[kind] = own;
    else if (ownMain) channels[kind] = main;
  }
  return channels;
}

// A saved text, or the fallback while nothing was ever saved. An empty saved text wins over the fallback.
function savedOr(saved, fallback) {
  return typeof saved === 'string' ? saved : fallback || '';
}

const MAX_RECENT = 8;

// The folders of closed projects, newest first, without the folders that are open as a project.
function normaliseRecent(raw, openFolders) {
  const recent = [];
  const seen = new Set(openFolders);
  for (const folder of Array.isArray(raw) ? raw : []) {
    if (typeof folder !== 'string' || !folder || seen.has(folderKey(folder))) continue;
    seen.add(folderKey(folder));
    recent.push({ path: folder, name: projectName(folder) });
    if (recent.length === MAX_RECENT) break;
  }
  return recent;
}

// Turns whatever the state file holds into a state the overlay can trust. Anything unreadable is dropped.
function normalise(raw) {
  const state = {
    version: VERSION,
    alpha: 85,
    bar: null,
    activeProjectId: null,
    projects: [],
    recent: [],
    settings: normaliseSettings(null),
    modules: normaliseModules(null),
    // The game folder, such as ...\World of Warcraft\_forever_.
    // null = never saved; '' = the user cleared it, which is a choice and must not be overruled (savedOr).
    wowDir: null,
    discordShare: normaliseShare(null),
    discordChannels: normaliseChannels(null), // secrets; the state file holds only the player's own (ownChannels)
  };
  if (!raw || raw.version !== VERSION || !Array.isArray(raw.projects)) return state;
  state.settings = normaliseSettings(raw.settings);
  state.modules = normaliseModules(raw.modules);
  if (typeof raw.wowDir === 'string') state.wowDir = raw.wowDir;
  state.discordShare = normaliseShare(raw.discordShare);
  state.discordChannels = normaliseChannels(migrateChannels(raw));
  if (Number.isFinite(raw.alpha)) state.alpha = Math.min(Math.max(raw.alpha, 30), 100);
  if (raw.bar && Number.isFinite(raw.bar.x) && Number.isFinite(raw.bar.y)) state.bar = { x: raw.bar.x, y: raw.bar.y };

  const folders = new Set();
  const ids = new Set();
  for (const project of raw.projects) {
    if (!project || typeof project.path !== 'string' || !project.path) continue;
    if (typeof project.id !== 'string' || !project.id || ids.has(project.id)) continue;
    const key = folderKey(project.path);
    if (folders.has(key)) continue;
    folders.add(key);
    ids.add(project.id);
    state.projects.push({
      id: project.id,
      path: project.path,
      name: projectName(project.path),
      panes: (Array.isArray(project.panes) ? project.panes : []).map(normalisePane).filter(Boolean),
    });
  }
  state.activeProjectId = ids.has(raw.activeProjectId) ? raw.activeProjectId : state.projects[0]?.id ?? null;
  state.recent = normaliseRecent(raw.recent, folders);
  return state;
}

// Where Claude Code keeps the session of a folder: <claude dir>/projects/<folder with every non-alphanumeric as "-">/<id>.jsonl
function sessionFile(claudeDir, cwd, sessionId) {
  const p = isWindowsPath(claudeDir) ? path.win32 : path.posix;
  return p.join(claudeDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`);
}

// A new pane tells Claude Code which session id to use; a pane whose session was saved resumes it.
function claudeArgs(sessionId, hasSavedSession) {
  if (!sessionId) return [];
  return hasSavedSession ? ['--resume', sessionId] : ['--session-id', sessionId];
}

// The session arguments for a pane: none for a shell or for a session id that is no UUID.
// exists(file) tells whether Claude Code has saved the session.
function resolveClaudeArgs(claudeDir, cwd, pane, exists) {
  const sessionId = sessionIdOf(pane);
  return claudeArgs(sessionId, !!sessionId && exists(sessionFile(claudeDir, cwd, sessionId)));
}

module.exports = { CHANNEL_ENV, normalise, ownChannels, resolveModules, savedOr, claudeArgs, resolveClaudeArgs, sessionFile, projectName, folderKey };
