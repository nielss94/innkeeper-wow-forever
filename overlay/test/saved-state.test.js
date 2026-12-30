const test = require('node:test');
const assert = require('node:assert/strict');
// The default Discord addresses are read from the environment when saved-state.js loads.
for (const kind of ['LEVEL', 'DEATH', 'LOOT']) process.env[`INNKEEPER_WEBHOOK_${kind}`] = `https://discord.com/api/webhooks/9/${kind}`;
const { normalise, ownChannels, resolveModules, savedOr, claudeArgs, resolveClaudeArgs, sessionFile, projectName, folderKey } = require('../saved-state');

const SESSION = 'f4e83ea5-7fe5-449d-b1c8-994abb458339';

test('no saved state gives no projects, so no folder is opened by default', () => {
  assert.deepEqual(normalise(null).projects, []);
  assert.equal(normalise(null).activeProjectId, null);
});

test('the layout file of version 0.1, which has no projects, gives no projects', () => {
  const old = { alpha: 85, toolbar: { x: 1560, y: 8 }, panes: [{ kind: 'claude', x: 2680, y: 80, w: 720, h: 460 }] };
  assert.deepEqual(normalise(old).projects, []);
});

test('a saved project keeps its folder, its name, its pane positions and the Claude session id', () => {
  const state = normalise({
    version: 2,
    alpha: 70,
    bar: { x: 900, y: 0 },
    activeProjectId: 'a',
    projects: [
      {
        id: 'a',
        path: 'C:\\dev\\wowai',
        panes: [
          { kind: 'claude', x: 10, y: 20, w: 720, h: 460, sessionId: SESSION },
          { kind: 'shell', x: 30, y: 40, w: 500, h: 300, sessionId: SESSION },
        ],
      },
    ],
  });
  assert.equal(state.alpha, 70);
  assert.deepEqual(state.bar, { x: 900, y: 0 });
  assert.equal(state.activeProjectId, 'a');
  assert.deepEqual(state.projects, [
    {
      id: 'a',
      path: 'C:\\dev\\wowai',
      name: 'wowai',
      panes: [
        { kind: 'claude', x: 10, y: 20, w: 720, h: 460, sessionId: SESSION },
        { kind: 'shell', x: 30, y: 40, w: 500, h: 300 },
      ],
    },
  ]);
});

test('a pane with an unknown kind, a broken position or a session id that is no UUID is repaired or dropped', () => {
  const state = normalise({
    version: 2,
    projects: [
      {
        id: 'a',
        path: 'C:\\dev\\x',
        panes: [
          { kind: 'browser', x: 1, y: 1, w: 300, h: 200 },
          { kind: 'shell', x: 'left', y: 1, w: 300, h: 200 },
          { kind: 'claude', x: 1, y: 2, w: 300, h: 200, sessionId: '--dangerously-skip-permissions' },
        ],
      },
    ],
  });
  assert.deepEqual(state.projects[0].panes, [{ kind: 'claude', x: 1, y: 2, w: 300, h: 200 }]);
});

test('a minimised pane stays minimised, and only the value true counts as minimised', () => {
  const state = normalise({
    version: 2,
    projects: [
      {
        id: 'a',
        path: 'C:\\dev\\x',
        panes: [
          { kind: 'shell', x: 1, y: 2, w: 300, h: 200, min: true },
          { kind: 'shell', x: 3, y: 4, w: 300, h: 200, min: 'yes' },
        ],
      },
    ],
  });
  assert.deepEqual(state.projects[0].panes, [
    { kind: 'shell', x: 1, y: 2, w: 300, h: 200, min: true },
    { kind: 'shell', x: 3, y: 4, w: 300, h: 200 },
  ]);
});

test('recent folders keep their order, lose duplicates and open projects, and stop at eight', () => {
  const many = Array.from({ length: 12 }, (_, i) => `C:\\dev\\r${i}`);
  const state = normalise({
    version: 2,
    projects: [{ id: 'a', path: 'C:\\dev\\open', panes: [] }],
    recent: ['C:\\dev\\y', 'c:\\DEV\\Y\\', 5, 'C:\\dev\\open', ...many],
  });
  assert.equal(state.recent.length, 8);
  assert.deepEqual(state.recent[0], { path: 'C:\\dev\\y', name: 'y' });
  assert.deepEqual(state.recent[1], { path: 'C:\\dev\\r0', name: 'r0' });
  assert.deepEqual(normalise(null).recent, []);
});

test('both finish-alert switches are on by default, a saved switch is kept, and an unknown or non-boolean one is dropped', () => {
  const defaults = normalise(null).settings;
  assert.equal(defaults.alertSound, true);
  assert.equal(defaults.alertVisual, true);
  const state = normalise({ version: 2, projects: [], settings: { alertSound: false, alertVisual: 'no', debug: true } });
  assert.equal(state.settings.alertSound, false);
  assert.equal(state.settings.alertVisual, true);
  assert.equal('debug' in state.settings, false);
});

test('ghost mode is on by default with a ghost opacity of 35, and a saved opacity is kept inside 10 to 80', () => {
  assert.deepEqual(normalise(null).settings, { alertSound: true, alertVisual: true, ghostMode: true, ghostAlpha: 35 });
  const saved = (settings) => normalise({ version: 2, projects: [], settings }).settings;
  assert.equal(saved({ ghostMode: false }).ghostMode, false);
  assert.equal(saved({ ghostAlpha: 50 }).ghostAlpha, 50);
  assert.equal(saved({ ghostAlpha: 3 }).ghostAlpha, 10);
  assert.equal(saved({ ghostAlpha: 200 }).ghostAlpha, 80);
  assert.equal(saved({ ghostAlpha: 'half' }).ghostAlpha, 35);
});

test('a ghosted pane stays ghosted, and only the value true counts as ghosted', () => {
  const state = normalise({
    version: 2,
    projects: [
      {
        id: 'a',
        path: 'C:\\dev\\x',
        panes: [
          { kind: 'shell', x: 1, y: 2, w: 300, h: 200, ghost: true },
          { kind: 'shell', x: 3, y: 4, w: 300, h: 200, ghost: 1 },
        ],
      },
    ],
  });
  assert.deepEqual(state.projects[0].panes, [
    { kind: 'shell', x: 1, y: 2, w: 300, h: 200, ghost: true },
    { kind: 'shell', x: 3, y: 4, w: 300, h: 200 },
  ]);
});

test('the same folder saved twice is one project, and a project without a folder is dropped', () => {
  const state = normalise({
    version: 2,
    projects: [
      { id: 'a', path: 'C:\\dev\\x', panes: [] },
      { id: 'b', path: 'c:\\DEV\\x\\', panes: [] },
      { id: 'c', panes: [] },
    ],
  });
  assert.deepEqual(
    state.projects.map((p) => p.id),
    ['a']
  );
});

test('an active project that is not in the list falls back to the first project', () => {
  const state = normalise({ version: 2, activeProjectId: 'gone', projects: [{ id: 'a', path: 'C:\\dev\\x', panes: [] }] });
  assert.equal(state.activeProjectId, 'a');
});

test('a Claude pane starts with a fixed session id, and resumes it once Claude Code has saved that session', () => {
  assert.deepEqual(claudeArgs(SESSION, false), ['--session-id', SESSION]);
  assert.deepEqual(claudeArgs(SESSION, true), ['--resume', SESSION]);
  assert.deepEqual(claudeArgs(undefined, false), []);
});

test('a pane resumes only when its session file exists, and a session id that is no UUID never reaches the command line', () => {
  const dir = 'C:\\Users\\N\\.claude';
  const cwd = 'C:\\dev\\x';
  const file = `C:\\Users\\N\\.claude\\projects\\C--dev-x\\${SESSION}.jsonl`;
  const pane = { kind: 'claude', sessionId: SESSION };
  assert.deepEqual(resolveClaudeArgs(dir, cwd, pane, (f) => f === file), ['--resume', SESSION]);
  assert.deepEqual(resolveClaudeArgs(dir, cwd, pane, () => false), ['--session-id', SESSION]);
  assert.deepEqual(resolveClaudeArgs(dir, cwd, { kind: 'claude', sessionId: '--dangerously-skip-permissions' }, () => true), []);
  assert.deepEqual(resolveClaudeArgs(dir, cwd, { kind: 'shell', sessionId: SESSION }, () => true), []);
});

test('the session file is where Claude Code keeps the sessions of a folder on Windows, macOS and Linux', () => {
  assert.equal(
    sessionFile('C:\\Users\\N\\.claude', 'C:\\dev\\wowai\\workspace', SESSION),
    `C:\\Users\\N\\.claude\\projects\\C--dev-wowai-workspace\\${SESSION}.jsonl`
  );
  assert.equal(
    sessionFile('/Users/bart/.claude', '/Users/bart/dev/wowai', SESSION),
    `/Users/bart/.claude/projects/-Users-bart-dev-wowai/${SESSION}.jsonl`
  );
  assert.equal(
    sessionFile('/home/bart/.claude', '/home/bart/dev/wowai', SESSION),
    `/home/bart/.claude/projects/-home-bart-dev-wowai/${SESSION}.jsonl`
  );
});

test('folderKey preserves case on Linux while treating Windows and macOS paths case-insensitively', () => {
  assert.equal(folderKey('C:\\dev\\Wow\\', 'linux'), folderKey('c:/DEV/wow', 'linux'));
  assert.notEqual(folderKey('/home/bart/Dev', 'linux'), folderKey('/home/bart/dev', 'linux'));
  assert.equal(folderKey('/home/bart/Dev/', 'linux'), folderKey('/home/bart/Dev', 'linux'));
  assert.equal(folderKey('/Users/Bart/Dev/', 'darwin'), folderKey('/users/bart/dev', 'darwin'));
  assert.equal(folderKey('/', 'linux'), '/');
});

test('a project is named after the last part of its folder', () => {
  assert.equal(projectName('C:\\dev\\wowai\\'), 'wowai');
  assert.equal(projectName('Z:/games/World of Warcraft'), 'World of Warcraft');
});

test('a module nobody switched yet is undecided, and a saved choice is kept', () => {
  assert.deepEqual(normalise(null).modules, { ai: null, discord: null });
  const saved = normalise({ version: 2, projects: [], modules: { ai: false, discord: true, chess: true } }).modules;
  assert.deepEqual(saved, { ai: false, discord: true });
  assert.deepEqual(normalise({ version: 2, projects: [], modules: { ai: 'yes' } }).modules, { ai: null, discord: null });
});

test('an undecided module is on when what it needs was found, and a saved choice wins over what was found', () => {
  assert.deepEqual(resolveModules({ ai: null, discord: null }, { ai: true, discord: false }), { ai: true, discord: false });
  assert.deepEqual(resolveModules({ ai: false, discord: true }, { ai: true, discord: false }), { ai: false, discord: true });
  assert.deepEqual(resolveModules({ ai: true, discord: null }, { ai: false, discord: true }), { ai: true, discord: true });
});

test('the WoW folder is kept as text, and one never saved is null', () => {
  assert.equal(normalise({ version: 2, projects: [], wowDir: 'D:/Games/WoW' }).wowDir, 'D:/Games/WoW');
  assert.equal(normalise({ version: 2, projects: [], wowDir: 5 }).wowDir, null);
  assert.equal(normalise(null).wowDir, null);
});

test('a folder the user cleared stays cleared: empty text is a saved choice, unlike null', () => {
  const cleared = normalise({ version: 2, projects: [], wowDir: '' });
  assert.equal(cleared.wowDir, '');
  assert.equal(savedOr(cleared.wowDir, 'D:/fallback'), '');
  assert.equal(savedOr(null, 'D:/fallback'), 'D:/fallback');
  assert.equal(savedOr(null, null), '');
});

test('the Discord share choices default to every level-up, death and blue-or-better gear drop', () => {
  assert.deepEqual(normalise(null).discordShare, {
    levels: true, deaths: true, loot: true, minQuality: 3, gearOnly: true, minLevel: 1, maxLevel: 999,
  });
});

test('saved Discord share choices are kept, and unreadable ones fall back to the default', () => {
  const raw = { version: 2, projects: [], discordShare: { levels: false, minQuality: 4, gearOnly: false, minLevel: 10, maxLevel: 60 } };
  const share = normalise(raw).discordShare;
  assert.equal(share.levels, false);
  assert.equal(share.minQuality, 4);
  assert.equal(share.gearOnly, false);
  assert.deepEqual([share.minLevel, share.maxLevel], [10, 60]);
  const odd = normalise({ version: 2, projects: [], discordShare: { minQuality: 2, minLevel: 0, maxLevel: 'x', deaths: 'yes' } }).discordShare;
  assert.equal(odd.minQuality, 3, 'green is not offered: the addon reports blue and better only');
  assert.equal(odd.minLevel, 1);
  assert.equal(odd.maxLevel, 999);
  assert.equal(odd.deaths, true);
});

const DEFAULTS = normalise(null).discordChannels;
const channelsOf = (raw) => normalise({ version: 2, projects: [], ...raw }).discordChannels;
const hook = (name) => `https://discord.com/api/webhooks/1/${name}`;

test('each Discord event gets its default address from its own environment variable', () => {
  const address = (kind) => `https://discord.com/api/webhooks/9/${kind}`;
  assert.deepEqual(DEFAULTS, { level: address('LEVEL'), death: address('DEATH'), loot: address('LOOT') });
});

test('the state file gets only the addresses that differ from the default, and a cleared one stays cleared', () => {
  const channels = { level: DEFAULTS.level, death: '', loot: hook('own') };
  assert.deepEqual(ownChannels(channels), { death: '', loot: hook('own') });
  assert.deepEqual(channelsOf({ discordChannels: ownChannels(channels) }), channels);
});

test('saved Discord addresses are kept, a cleared one stays cleared, and anything that is no text gets the default', () => {
  assert.deepEqual(channelsOf({ discordChannels: { level: ` ${hook('a')} `, death: '', loot: 5 } }), { level: hook('a'), death: '', loot: DEFAULTS.loot });
});

test('an old main address of the player moves to every event that used it', () => {
  const own = { level: hook('main'), death: hook('main'), loot: hook('main') };
  assert.deepEqual(channelsOf({ discordWebhook: hook('main') }), own);
  assert.deepEqual(channelsOf({ discordWebhook: hook('main'), discordChannels: { split: false, level: '', death: hook('unused'), loot: '' } }), own);
  assert.deepEqual(channelsOf({ discordWebhook: hook('main'), discordChannels: { split: true, level: '', death: hook('d'), loot: 'junk' } }), { ...own, death: hook('d') });
});

test('the old shared main address, or none, gives each event its default', () => {
  assert.deepEqual(channelsOf({ discordWebhook: DEFAULTS.level, discordChannels: { split: false, level: '', death: '', loot: '' } }), DEFAULTS);
  assert.deepEqual(channelsOf({ discordWebhook: '', discordChannels: { split: false, level: '', death: '', loot: '' } }), DEFAULTS);
});

test('moving the old addresses happens once: the saved result loads unchanged', () => {
  const once = normalise({ version: 2, projects: [], discordWebhook: hook('main') });
  assert.ok(!('discordWebhook' in once));
  assert.deepEqual(normalise({ ...once, discordChannels: { ...once.discordChannels, loot: '' } }).discordChannels, { level: hook('main'), death: hook('main'), loot: '' });
});
