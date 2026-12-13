// Transparent, always-on-top canvas of terminal panes (running `claude`) drawn over WoW.
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, globalShortcut, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const pty = require('@lydell/node-pty');
const { startAddonBridge } = require('./addon-bridge');
const { normalise, resolveModules, savedOr, resolveClaudeArgs, projectName } = require('./saved-state');
const { hookSettings, parseSignal } = require('./finish-signals');
const { startDiscordShare, isWebhookUrl } = require('./discord-share');
const { decodeStrip, discordMessage, shouldPost, webhookFor } = require('./event-strip');
const {
  findOnPath,
  defaultShell,
  missingClaudeCommand,
  enrichPosixEnv,
  resolveChildDir,
  windowIconName,
  gameFolderDialogTitle,
} = require('./platform');

// The alert sound plays while the game has the keyboard, so it cannot wait for a click in the overlay.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// --window opens Innkeeper as an ordinary app window instead of the overlay, for desktops where a click-through
// overlay cannot work, such as Wayland compositors, which do not tell Electron where the cursor is.
const WINDOW = process.argv.includes('--window');
if (process.platform === 'linux' && !WINDOW) {
  app.commandLine.appendSwitch('enable-transparent-visuals');
}
// Text the hidden test run types into its first Claude pane: --smoke-input=<text>
const SMOKE_INPUT = (process.argv.find((a) => a.startsWith('--smoke-input=')) || '').slice('--smoke-input='.length) || null;

const SMOKE = process.argv.includes('--smoke');
const START_HIDDEN = process.argv.includes('--start-hidden');
// Folder the hidden test run opens as a project when its state file holds none: --smoke-project=<folder>
const SMOKE_PROJECT = (process.argv.find((a) => a.startsWith('--smoke-project=')) || '').slice('--smoke-project='.length) || null;

// Values a user changes live in the saved state (the settings window). This config is for what has no setting yet.
// It is read from config.json in the user's data folder, and when run from source also from overlay/config.json.
// The built app carries no config.json, so no address or path of the developer travels with it.
const config = Object.assign(
  {
    wowDir: null, // fallback for the game folder until one is chosen in the settings window
    workspace: null, // only the addon bridge writes here; panes run in the folder of their project tab
    hotkey: 'Control+Alt+C',
    ghostHotkey: 'Control+Alt+G', // ghosts all consoles of the open project, or brings them back
    claudeCommand: 'claude',
    display: 0, // index into screen.getAllDisplays(); 0 = primary
    addon: null, // companion addon for the bridge, e.g. { name: 'Innkeeper' }; null = no addon
    discordWebhook: null, // fallback for the Discord address until one is typed in the settings window
  },
  readJson(path.join(app.getPath('userData'), 'config.json')) || {},
  readJson(path.join(__dirname, 'config.json')) || {}
);

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

// ---------- modules: which parts of Innkeeper run (saved-state.js resolveModules) ----------

// Read once at start. A module is switched in the settings window, which saves the choice and restarts the app,
// so everything below can rely on `modules` staying the same while the app runs.
const startState = normalise(readJson(stateFile()));
const wowDir = savedOr(startState.wowDir, config.wowDir);
const discordWebhook = savedOr(startState.discordWebhook, config.discordWebhook);
const modules = resolveModules(startState.modules, {
  ai: !!findOnPath(config.claudeCommand),
  discord: isWebhookUrl(discordWebhook),
});

// The Innkeeper addon travels with the app: beside the exe's resources in a built app, in ../addon from source.
function bundledAddon() {
  const places = [path.join(process.resourcesPath || '', 'Innkeeper'), path.join(__dirname, '..', 'addon', 'Innkeeper')];
  return places.find((dir) => fs.existsSync(path.join(dir, 'Innkeeper.toc'))) || null;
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

// 'unbundled' | 'no-game-folder' | 'missing' | 'different' | 'current'
function addonState(gameDir) {
  const source = bundledAddon();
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

// What each module needs, as found right now. The settings window shows it beside the module's switch.
function moduleStatus(gameDir, webhook) {
  return {
    claudeFound: !!findOnPath(config.claudeCommand),
    webhookValid: isWebhookUrl(webhook),
    gameFolderFound: isGameFolder(gameDir),
    addon: addonState(gameDir),
  };
}

function installAddon(gameDir) {
  const source = bundledAddon();
  if (!source || !isGameFolder(gameDir)) return addonState(gameDir);
  try {
    fs.cpSync(source, installedAddon(gameDir), { recursive: true });
  } catch {
    return 'failed'; // the settings window says so; a silent failure would look like a button that does nothing
  }
  return addonState(gameDir);
}

async function pickGameFolder() {
  const result = await dialog.showOpenDialog(win, {
    title: gameFolderDialogTitle(),
    properties: ['openDirectory'],
  });
  return result.canceled ? null : result.filePaths[0];
}

let win = null;
let cursorTimer = null;
let ghostHotkeyTaken = false; // true when another program holds the ghost hotkey, so the settings window can say so
const ptys = new Map();

// ---------- terminals ----------

function claudeDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function commandFor(kind, cwd, pane) {
  if (kind === 'shell') return defaultShell();
  const exe = findOnPath(config.claudeCommand);
  if (!exe) return missingClaudeCommand(config.claudeCommand);
  const session = resolveClaudeArgs(claudeDir(), cwd, pane, fs.existsSync);
  const hooks = finishHookArgs(pane.id);
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(exe)) {
    // cmd.exe strips quotes from a command line that has several quoted parts, and a settings path with a
    // space must be quoted. Such a console starts without the hooks, so without a finish alert.
    const safeHooks = hooks.some((arg) => /\s/.test(arg)) ? [] : hooks;
    return { file: 'cmd.exe', args: ['/c', exe, ...session, ...safeHooks] };
  }
  return { file: exe, args: [...session, ...hooks] };
}

// ---------- finish alert: Claude Code's hooks write signal files, the overlay reads them (finish-signals.js) ----------

// One folder per running overlay, so two copies of the app never read each other's signals.
function signalDir() {
  return path.join(app.getPath('userData'), 'signals', String(process.pid));
}

// Writes the hook settings of one Claude pane and returns the arguments that make Claude Code load them.
function finishHookArgs(paneId) {
  if (!/^p\d+$/.test(paneId)) return [];
  const settings = hookSettings(signalDir(), paneId);
  if (!settings) return [];
  try {
    fs.mkdirSync(signalDir(), { recursive: true });
    const file = path.join(signalDir(), `${paneId}.hooks.json`);
    fs.writeFileSync(file, JSON.stringify(settings));
    return ['--settings', file];
  } catch {
    return []; // without the file the console still works; it only has no finish alert
  }
}

function readSignals() {
  let names;
  try {
    names = fs.readdirSync(signalDir());
  } catch {
    return; // the folder exists only once a Claude pane was started
  }
  for (const name of names) {
    const signal = parseSignal(name);
    if (!signal) continue;
    const file = path.join(signalDir(), name);
    let payload;
    try {
      // The rename fails while the hook still writes the file; the next round takes it then.
      fs.renameSync(file, `${file}.read`);
      payload = fs.readFileSync(`${file}.read`, 'utf8');
      fs.unlinkSync(`${file}.read`);
    } catch {
      continue;
    }
    signalsSeen.push({ ...signal, payload });
    send('pane:signal', signal.paneId, signal.event);
  }
}

const signalsSeen = []; // every signal read, with what Claude Code sent the hook; the hidden test run writes it out

// A copy of the app that crashed leaves its signal folder behind, and Windows hands its process id out again.
// So at start this copy empties its own folder and removes the folders of copies that no longer run.
function removeStaleSignalDirs() {
  const root = path.dirname(signalDir());
  let names = [];
  try {
    names = fs.readdirSync(root);
  } catch {}
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    let alive = false;
    if (name !== String(process.pid)) {
      try {
        process.kill(Number(name), 0); // signal 0 only asks whether the process exists
        alive = true;
      } catch (err) {
        if (err && err.code === 'EPERM') alive = true;
      }
    }
    if (alive) continue;
    try {
      fs.rmSync(path.join(root, name), { recursive: true, force: true });
    } catch {}
  }
}

const launches = []; // what each pane was started with; the hidden test run writes it out

function ptyEnv() {
  const env = Object.assign({}, process.env);
  // Don't let a parent Claude Code session (if we were launched from one) leak into the panes.
  for (const key of Object.keys(env)) {
    if (/^(CLAUDECODE|CLAUDE_CODE_ENTRYPOINT|CLAUDE_CODE_SSE_PORT|CLAUDE_CODE_SESSION_ID|CLAUDE_CODE_CHILD_SESSION|CLAUDE_AGENT_SDK_VERSION|ELECTRON_RUN_AS_NODE)$/.test(key)) {
      delete env[key];
    }
  }
  enrichPosixEnv(env);
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  return env;
}

function isFolder(folder) {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function createPty(id, pane, cols, rows) {
  killPty(id);
  const kind = pane && pane.kind === 'shell' ? 'shell' : 'claude';
  const cwd = pane && typeof pane.cwd === 'string' ? pane.cwd : '';
  if (!isFolder(cwd)) {
    send('pty:data', id, `\r\nThe project folder does not exist: ${cwd}\r\n`);
    send('pty:exit', id, -1);
    return;
  }
  const { file, args } = commandFor(kind, cwd, { id, kind, sessionId: pane.sessionId });
  launches.push({ kind, cwd, args });
  let proc;
  try {
    proc = pty.spawn(file, args, {
      name: 'xterm-256color',
      cols: Math.max(cols | 0, 20),
      rows: Math.max(rows | 0, 5),
      cwd,
      env: ptyEnv(),
    });
  } catch (err) {
    send('pty:data', id, `\r\nFailed to start ${file}: ${err.message}\r\n`);
    send('pty:exit', id, -1);
    return;
  }
  ptys.set(id, proc);
  proc.onData((data) => send('pty:data', id, data));
  proc.onExit(({ exitCode }) => {
    // A process that killPty() stopped stays silent: its pane is closed or already runs a new process.
    if (ptys.get(id) !== proc) return;
    ptys.delete(id);
    send('pty:exit', id, exitCode);
  });
}

function killPty(id) {
  const proc = ptys.get(id);
  if (!proc) return;
  ptys.delete(id);
  try {
    proc.kill();
  } catch {}
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

// ---------- window ----------

function stateFile() {
  return path.join(app.getPath('userData'), SMOKE ? 'state-smoke.json' : 'state.json');
}

async function pickProject() {
  const result = await dialog.showOpenDialog(win, { title: 'Choose a project folder', properties: ['openDirectory'] });
  const folder = result.canceled ? null : result.filePaths[0];
  return folder ? { path: folder, name: projectName(folder) } : null;
}

function setClickThrough(ignore) {
  if (WINDOW || !win || win.isDestroyed()) return;
  if (process.platform === 'linux') win.setIgnoreMouseEvents(ignore);
  else win.setIgnoreMouseEvents(ignore, { forward: true });
}

// On Linux, Electron ignores `{ forward: true }` in setIgnoreMouseEvents, so the renderer never receives
// mousemove while clicks pass through. Poll the pointer while the window is visible and report window-local
// coordinates only when the cursor moves so the renderer can hit-test `.interactive` elements.
function startLinuxCursorWatch() {
  if (process.platform !== 'linux' || SMOKE) return;
  let last = null;
  cursorTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) {
      last = null;
      return;
    }
    try {
      const pt = screen.getCursorScreenPoint();
      if (last && last.x === pt.x && last.y === pt.y) return;
      last = pt;
      const b = win.getBounds();
      send('overlay:cursor', pt.x - b.x, pt.y - b.y);
    } catch {}
  }, 50);
}

function stopLinuxCursorWatch() {
  if (!cursorTimer) return;
  clearInterval(cursorTimer);
  cursorTimer = null;
}

function createWindow() {
  const displays = screen.getAllDisplays();
  const display = displays[config.display] || screen.getPrimaryDisplay();
  const b = display.workArea;
  const look = WINDOW
    ? { width: Math.min(1280, b.width), height: Math.min(800, b.height), backgroundColor: '#0d0e12' }
    : {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        resizable: false,
        movable: false,
        hasShadow: false,
        fullscreenable: false,
      };
  win = new BrowserWindow({
    ...look,
    show: false,
    title: 'Innkeeper',
    icon: path.join(__dirname, 'assets', 'icons', windowIconName()),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  if (WINDOW) win.setMenu(null);
  else win.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform === 'darwin' && !WINDOW) {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  setClickThrough(true);
  // In a window the close button hides Innkeeper, so Discord sharing keeps running; the tray quits it.
  win.on('close', (e) => {
    if (WINDOW && !quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'), { query: SMOKE ? { smoke: '1' } : {} });
  win.once('ready-to-show', () => {
    if (!SMOKE && !START_HIDDEN) showWindow();
  });
  win.on('closed', () => {
    stopLinuxCursorWatch();
    win = null;
  });
  if (!WINDOW) startLinuxCursorWatch();
  if (SMOKE) runSmoke();
}

let quitting = false;

// The overlay appears without taking the keyboard from the game; the window comes to the front like any app.
function showWindow() {
  if (!win) return;
  if (WINDOW) {
    win.show();
    win.focus();
  } else win.showInactive();
}

function toggleOverlay() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else showWindow();
}

// A tray icon (the menu bar on macOS) shows, hides and quits the overlay, which has no other button to do so.
let tray = null; // kept here so the icon is not garbage collected
function createTray() {
  const icon = path.join(__dirname, 'assets', 'icons', windowIconName());
  // Windows picks the right size from the .ico; Linux panels and the macOS menu bar show the picture as given.
  const size = { linux: 32, darwin: 18 }[process.platform];
  tray = new Tray(size ? nativeImage.createFromPath(icon).resize({ width: size }) : icon);
  tray.setToolTip('Innkeeper');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Show or hide overlay (${config.hotkey.replace('Control', 'Ctrl')})`, click: toggleOverlay },
      { type: 'separator' },
      { label: 'Quit Innkeeper', click: () => app.quit() },
    ])
  );
  // On macOS a click opens the menu, as it does for every menu bar icon.
  if (process.platform !== 'darwin') tray.on('click', toggleOverlay);
}

async function runSmoke() {
  // Hidden run: start the panes, wait, dump what the terminals show, exit.
  // With input, Claude needs time to answer. --smoke-wait=<ms> sets a longer run, to see a later signal.
  const wait = Number((process.argv.find((a) => a.startsWith('--smoke-wait=')) || '').slice('--smoke-wait='.length));
  await new Promise((r) => setTimeout(r, wait || (SMOKE_INPUT ? 45000 : 12000)));
  const out = path.join(__dirname, 'smoke-out');
  fs.mkdirSync(out, { recursive: true });
  try {
    const dump = await win.webContents.executeJavaScript('window.__dump()');
    const alerts = await win.webContents.executeJavaScript('window.__alerts()');
    fs.writeFileSync(path.join(out, 'smoke.json'), JSON.stringify({ launches, signalsSeen, alerts, panes: dump }, null, 2));
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, 'smoke.png'), image.toPNG());
  } catch (err) {
    fs.writeFileSync(path.join(out, 'smoke.json'), JSON.stringify({ error: String(err) }));
  }
  app.quit();
}

// ---------- Discord sharing (off unless config.discordWebhook is set; see discord-share.js) ----------

// Reads the event the Innkeeper addon drew into its screenshot (event-strip.js), cuts that strip off and keeps
// the event as one JSON line in events.jsonl, for later integrations. A screenshot without a readable strip
// goes out as it is, with no text. An event the share choices leave out is kept in events.jsonl but not posted.

// The share choices of the settings window; kept up to date on every save, so a change applies at once.
let discordShare = startState.discordShare;
// Which channel each kind of event goes to; also kept up to date on every save.
let discordChannels = startState.discordChannels;

function prepareShot(file) {
  const image = nativeImage.createFromPath(file);
  const { width, height } = image.getSize();
  const decoded = width && height ? decodeStrip({ width, height, data: image.toBitmap() }) : null;
  const shown = decoded ? image.crop({ x: 0, y: 0, width, height: height - decoded.stripHeight }) : image;
  const name = path.basename(file).replace(/\.png$/i, '.jpg');
  if (decoded) {
    try {
      fs.appendFileSync(path.join(app.getPath('userData'), 'events.jsonl'), `${JSON.stringify({ ...decoded.fields, screenshot: file })}\n`);
    } catch {}
    if (!shouldPost(decoded.fields, discordShare)) return null;
  }
  return {
    buffer: shown.toJPEG(90),
    name,
    type: 'image/jpeg',
    message: decoded ? discordMessage(decoded.fields, name) : { username: 'Innkeeper' },
    webhook: webhookFor(decoded ? decoded.fields : {}, discordWebhook, discordChannels),
  };
}

// ---------- addon bridge (off unless config.addon is set; see addon-bridge.js) ----------

let bridge = { enabled: false, savedAt: () => null };

function sendWowState() {
  if (win && !win.isDestroyed()) win.webContents.send('wow:state', { enabled: bridge.enabled, savedAt: bridge.savedAt() });
}

// ---------- app ----------

if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  app.whenReady().then(() => {
    ipcMain.on('pty:create', (_e, id, pane, cols, rows) => createPty(id, pane, cols, rows));
    ipcMain.on('pty:write', (_e, id, data) => ptys.get(id)?.write(data));
    ipcMain.on('pty:resize', (_e, id, cols, rows) => {
      try {
        ptys.get(id)?.resize(Math.max(cols | 0, 20), Math.max(rows | 0, 5));
      } catch {}
    });
    ipcMain.on('pty:kill', (_e, id) => killPty(id));
    ipcMain.on('overlay:interactive', (_e, on) => setClickThrough(!on));
    ipcMain.on('overlay:hide', () => win && win.hide());
    ipcMain.on('overlay:quit', () => app.quit());
    ipcMain.handle('state:load', () => normalise(readJson(stateFile())));
    ipcMain.on('state:save', (_e, state) => {
      try {
        // Written beside the state file and renamed over it, so a crash mid-write leaves the old state.
        const saved = normalise(state);
        discordShare = saved.discordShare;
        discordChannels = saved.discordChannels;
        fs.writeFileSync(`${stateFile()}.tmp`, JSON.stringify(saved, null, 2));
        fs.renameSync(`${stateFile()}.tmp`, stateFile());
      } catch {}
    });
    ipcMain.handle('project:pick', pickProject);
    ipcMain.handle('config:get', () => ({
      platform: process.platform,
      hotkey: config.hotkey,
      ghostHotkey: config.ghostHotkey,
      ghostHotkeyTaken,
      windowMode: WINDOW,
      smokeProject: SMOKE && SMOKE_PROJECT ? { path: SMOKE_PROJECT, name: projectName(SMOKE_PROJECT) } : null,
      smokeInput: SMOKE ? SMOKE_INPUT : null,
      smokeSettings: SMOKE && process.argv.includes('--smoke-settings'),
      modules, // the modules that run in this start of the app
      wowDir,
      discordWebhook,
    }));
    ipcMain.handle('modules:status', (_e, gameDir, webhook) => moduleStatus(gameDir, webhook));
    ipcMain.handle('discord:valid', (_e, url) => isWebhookUrl(url));
    ipcMain.handle('addon:install', (_e, gameDir) => installAddon(gameDir));
    ipcMain.handle('wow:pick-folder', pickGameFolder);
    ipcMain.on('modules:restart', () => {
      if (SMOKE) return;
      // The user pressed a button in the overlay, so the restarted app must be visible, also when this one
      // was started hidden.
      app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== '--start-hidden') });
      app.quit();
    });
    ipcMain.handle('wow:state', () => ({ enabled: bridge.enabled, savedAt: bridge.savedAt() }));

    if (process.platform === 'darwin') {
      // Standard Edit menu so Cmd+C / Cmd+V / Cmd+A work inside settings text inputs on macOS.
      Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]));
    }

    removeStaleSignalDirs();
    createWindow();
    setInterval(readSignals, 400);
    if (!SMOKE) {
      globalShortcut.register(config.hotkey, toggleOverlay);
      createTray();
      // While the overlay is hidden the hotkey does nothing: ghosting consoles nobody sees would only surprise.
      // register() returns false when another program already holds the key combination.
      ghostHotkeyTaken = !globalShortcut.register(config.ghostHotkey, () => {
        if (win && win.isVisible()) send('overlay:ghost-toggle');
      });
      if (config.workspace) bridge = startAddonBridge({ ...config, wowDir }, sendWowState);
      // Without a game folder there is no Screenshots folder to watch; the settings window asks for the folder.
      if (modules.discord && isGameFolder(wowDir)) startDiscordShare({ wowDir, discordWebhook }, (line) => console.error(`[discord] ${line}`), prepareShot);
      sendWowState(); // the first poll runs before `bridge` is assigned
    }
  });

  app.on('activate', showWindow);
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    stopLinuxCursorWatch();
    globalShortcut.unregisterAll();
    for (const id of [...ptys.keys()]) killPty(id);
    try {
      fs.rmSync(signalDir(), { recursive: true, force: true });
    } catch {} // a hook may still hold a file; the next start removes the folder
  });
}
