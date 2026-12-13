/* global Terminal, FitAddon */
const api = window.overlay;
const SMOKE = new URLSearchParams(location.search).has('smoke');
const canvas = document.getElementById('canvas');
const toolbar = document.getElementById('toolbar');
const chipsEl = document.getElementById('chips');
const menu = document.getElementById('menu');
const welcome = document.getElementById('welcome');
// The opacity slider of the settings window. It is made here because the saved state sets its value at start.
const alphaInput = Object.assign(document.createElement('input'), { type: 'range', min: 30, max: 100, value: 85 });
let recent = []; // folders of closed projects, newest first: { path, name }
// the switches and sliders of the settings window, replaced by the saved ones
let settings = { alertSound: true, alertVisual: true, ghostMode: true, ghostAlpha: 35 };
let ghostHotkey = '';
let ghostHotkeyTaken = false;

// Ghost mode: a ghosted console is dimmed and lets every click through to the game. With the setting off,
// the ghost buttons disappear and every console is solid.
function applyGhostSettings() {
  document.body.classList.toggle('ghost-on', settings.ghostMode);
  document.documentElement.style.setProperty('--ghost-alpha', settings.ghostAlpha / 100);
  if (!settings.ghostMode) for (const pane of panes.values()) if (pane.ghost) pane.setGhost(false);
}

// The ghost hotkey: ghosts every open console of the open project, or makes them all solid when all are ghosts.
function toggleGhosts() {
  if (!settings.ghostMode) return;
  const open = [...panes.values()].filter((p) => p.project.id === activeId && !p.min);
  const allGhosts = open.length > 0 && open.every((p) => p.ghost);
  for (const pane of open) pane.setGhost(!allGhosts);
  setInteractive(false);
}
const alertLog = []; // every finish alert given, for the hidden test run

// ---------- finish alert: a short sound, made here so the app ships no sound file ----------

let audio = null;
function playAlert(kind) {
  audio = audio || new AudioContext();
  // "done" rises; "attention" dips and comes back, so the two can be told apart without looking.
  const notes = kind === 'done' ? [660, 880] : [520, 390, 520];
  notes.forEach((frequency, i) => {
    const at = audio.currentTime + i * 0.16;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.4);
  });
}
let hotkey = '';
let platform = 'win32';

function folderKey(folder) {
  if (/^[a-zA-Z]:[\\/]|^\\\\/.test(folder) || folder.includes('\\')) {
    return folder.replace(/[\\/]+$/, '').replace(/\//g, '\\').toLowerCase();
  }
  const trimmed = folder.replace(/\/+$/, '') || '/';
  return platform === 'linux' ? trimmed : trimmed.toLowerCase();
}

const tabsEl = document.getElementById('tabs');

const projects = new Map(); // project id -> { id, path, name, el, tab }
let activeId = null;
const panes = new Map(); // pane id -> pane; every pane belongs to one project
let restoring = true; // nothing is saved until the saved state has been put back
let zTop = 10;
let nextId = 1;
let dragging = false;
let interactive = false;
let saveTimer = null;

// ---------- click-through: only catch the mouse while it is over a pane or the toolbar ----------

function setInteractive(on) {
  if (on === interactive) return;
  interactive = on;
  api.setInteractive(on);
}
function updatePointerTarget(target) {
  setInteractive(dragging || !!(target && target.closest && target.closest('.interactive')));
  // A click outside the overlay goes to the game and is never seen here, so an open menu closes
  // by itself shortly after the mouse leaves it and the bar.
  if (menu.hidden) return;
  if (target && target.closest && target.closest('#menu, #toolbar')) {
    clearTimeout(menuTimer);
    menuTimer = null;
  } else if (!menuTimer) {
    menuTimer = setTimeout(closeMenu, 700);
  }
}
document.addEventListener('mousemove', (e) => updatePointerTarget(e.target));
api.onCursor((x, y) => {
  const inside = x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight;
  updatePointerTarget(inside ? document.elementFromPoint(x, y) : null);
});
document.addEventListener('mouseleave', () => {
  if (dragging) return;
  setInteractive(false);
  // The pointer can leave the window straight from the bar, over the top edge of the screen:
  // no mousemove outside the bar follows, so the menu's timer starts here too.
  if (!menu.hidden && !menuTimer) menuTimer = setTimeout(closeMenu, 700);
});

// ---------- dragging helper ----------

function drag(handle, onMove, onDone) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button, input')) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    dragging = true;
    const start = { x: e.clientX, y: e.clientY };
    const move = (ev) => onMove(ev.clientX - start.x, ev.clientY - start.y, start);
    const up = () => {
      dragging = false;
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      if (onDone) onDone();
      scheduleSave();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

// ---------- menu: one element under the bar, filled by the button that opens it ----------

let menuTimer = null;

function closeMenu() {
  clearTimeout(menuTimer);
  menuTimer = null;
  menu.hidden = true;
  menu.anchor = null;
  menu.replaceChildren();
}

// A switch of the settings window: a tick box bound to one key of `settings`.
function settingRow(label, key, onChange) {
  const row = Object.assign(document.createElement('label'), { className: 'row' });
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: settings[key] });
  box.addEventListener('change', () => {
    settings[key] = box.checked;
    renderChips();
    scheduleSave();
    if (onChange) onChange(box.checked);
  });
  row.append(box, label);
  return row;
}

// items: { heading } | { label, hint, run } | { row: element }
function openMenu(anchor, items) {
  if (menu.anchor === anchor) return closeMenu();
  closeMenu();
  for (const item of items) {
    if (item.heading) {
      menu.appendChild(Object.assign(document.createElement('div'), { className: 'heading', textContent: item.heading }));
    } else if (item.row) {
      menu.appendChild(item.row);
    } else {
      const button = Object.assign(document.createElement('button'), { className: 'item' });
      button.appendChild(Object.assign(document.createElement('span'), { textContent: item.label }));
      if (item.hint) button.appendChild(Object.assign(document.createElement('span'), { className: 'hint', textContent: item.hint }));
      button.addEventListener('click', () => {
        closeMenu();
        item.run();
      });
      menu.appendChild(button);
    }
  }
  menu.anchor = anchor;
  menu.hidden = false;
  const box = anchor.getBoundingClientRect();
  menu.style.top = box.bottom + 6 + 'px';
  menu.style.left = clamp(box.left, 0, window.innerWidth - menu.offsetWidth) + 'px';
}

document.addEventListener('pointerdown', (e) => {
  if (!menu.hidden && !e.target.closest('#menu') && e.target.closest('button') !== menu.anchor) closeMenu();
});

// ---------- panes ----------

const panesOf = (project) => [...panes.values()].filter((p) => p.project === project);

function createPane(project, opts) {
  const id = 'p' + nextId++;
  const kind = opts.kind || 'claude';
  // A Claude pane keeps one session id for its whole life, so the next start of the app can resume it.
  const sessionId = kind === 'claude' ? opts.sessionId || crypto.randomUUID() : undefined;
  const siblings = panesOf(project).length;
  const el = document.createElement('div');
  el.className = 'pane interactive';
  el.innerHTML =
    '<div class="titlebar"><span class="title"></span>' +
    '<button class="ghost-button gold" title="Ghost: see through it, and clicks go to the game. Its button on the bar brings it back.">&#9676;</button>' +
    '<button class="minimise gold" title="Minimise to the bar">&#8211;</button>' +
    '<button class="restart gold" title="Restart">&#8635;</button><button class="close red" title="Close">&#10005;</button></div>' +
    '<div class="term"></div><div class="resize"></div>';
  // A new pane opens in the centre column under the bar: WoW opens its own windows on the left,
  // and keeps the bags, the minimap and the quest tracker on the right.
  const rect = {
    x: opts.x ?? Math.round((window.innerWidth - 720) / 2) + siblings * 30,
    y: opts.y ?? 44 + siblings * 30,
    w: opts.w ?? 720,
    h: opts.h ?? 460,
  };
  const applyRect = () => {
    rect.w = clamp(rect.w, 260, window.innerWidth);
    rect.h = clamp(rect.h, 140, window.innerHeight);
    rect.x = clamp(rect.x, 0, window.innerWidth - rect.w);
    rect.y = clamp(rect.y, 0, window.innerHeight - rect.h);
    Object.assign(el.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
  };
  applyRect();
  project.el.appendChild(el);

  const title = el.querySelector('.title');

  const term = new Terminal({
    fontFamily: '"Cascadia Mono", Consolas, "SF Mono", Menlo, "DejaVu Sans Mono", "Liberation Mono", monospace',
    fontSize: 13,
    cursorBlink: true,
    scrollback: 5000,
    allowTransparency: true,
    theme: { background: 'rgba(0,0,0,0)', foreground: '#e6e6e6', cursor: '#f0c75e' },
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(el.querySelector('.term'));
  fit.fit();

  // The chip is this console's entry on the bar: it shows the title and brings the console back when minimised.
  const chip = Object.assign(document.createElement('button'), { className: 'chip' });
  const pane = { id, kind, sessionId, project, el, term, fit, rect, chip, min: false, exited: false };
  panes.set(id, pane);

  pane.setTitle = (text) => {
    title.textContent = text;
    chip.textContent = text;
    chip.title = text;
  };
  pane.setTitle(kind === 'claude' ? 'Claude' : 'Shell');

  const start = () => {
    pane.exited = false;
    pane.alertState = finishSignals.IDLE; // a restarted process has no prompt waiting for an answer
    api.createPty(id, { kind, cwd: project.path, sessionId }, term.cols, term.rows);
    renderChips();
  };

  // The finish alert of this console (finish-signals.js). input: 'enter' | 'done' | 'attention' | 'seen'.
  pane.alertState = finishSignals.IDLE;
  pane.signal = (input) => {
    const before = pane.alertState.alert;
    pane.alertState = finishSignals.nextAlert(pane.alertState, input);
    const alert = pane.alertState.alert;
    if (alert && alert !== before) {
      const watched = document.hasFocus() && !pane.min && project.id === activeId && el.classList.contains('focused');
      if (watched) {
        pane.alertState = finishSignals.nextAlert(pane.alertState, 'seen'); // the user is looking at it right now
      } else {
        alertLog.push({ pane: id, alert, sound: settings.alertSound, visual: settings.alertVisual });
        if (settings.alertSound) playAlert(alert);
      }
    }
    renderChips();
  };

  term.onData((data) => {
    const input = kind === 'claude' && finishSignals.inputOf(data, pane.exited);
    if (input) pane.signal(input);
    if (pane.exited) {
      if (data === '\r') {
        term.reset();
        start();
      }
      return;
    }
    api.write(id, data);
  });
  term.onResize(({ cols, rows }) => api.resize(id, cols, rows));
  term.onTitleChange((t) => {
    // A fresh shell reports the path of its own exe as title, which says nothing: keep "Shell" then.
    if (t && !/\.exe$/i.test(t)) pane.setTitle(t);
  });
  term.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true;
    const key = e.key.toLowerCase();
    const isMac = platform === 'darwin';
    const paste = isMac ? e.metaKey && !e.ctrlKey && !e.altKey && key === 'v' : e.ctrlKey && !e.altKey && !e.metaKey && key === 'v';
    const copy = isMac ? e.metaKey && !e.ctrlKey && !e.altKey && key === 'c' : e.ctrlKey && !e.altKey && !e.metaKey && key === 'c';
    if (paste) {
      navigator.clipboard.readText().then((text) => text && term.paste(text));
      e.preventDefault();
      return false;
    }
    if (copy && term.hasSelection()) {
      navigator.clipboard.writeText(term.getSelection());
      term.clearSelection();
      e.preventDefault();
      return false;
    }
    if (e.shiftKey && e.key === 'Enter') {
      api.write(id, '\x1b\r'); // newline without submitting in Claude Code
      e.preventDefault();
      return false;
    }
    return true;
  });

  const focus = () => {
    el.style.zIndex = ++zTop;
    for (const p of panes.values()) p.el.classList.toggle('focused', p === pane);
    pane.signal('seen'); // also redraws the chips
  };
  el.addEventListener('pointerdown', focus, true);
  focus();

  // A minimised console keeps running; only its window is hidden, so the game is in view again.
  pane.setMin = (on) => {
    pane.min = on;
    el.classList.toggle('min', on);
    if (on) {
      el.classList.remove('focused');
    } else {
      fit.fit();
      focus();
      term.focus();
    }
    renderChips();
    scheduleSave();
  };
  chip.addEventListener('click', () => {
    pane.signal('seen'); // any click on the chip counts as looking, also the one that minimises
    if (pane.ghost) {
      // The chip is the way back for a ghost: the console itself takes no clicks.
      pane.setGhost(false);
      if (pane.min) pane.setMin(false);
      focus();
      term.focus();
      return;
    }
    if (pane.min) pane.setMin(false);
    else if (el.classList.contains('focused')) pane.setMin(true);
    else {
      focus();
      term.focus();
    }
  });
  pane.ghost = false;
  pane.setGhost = (on) => {
    pane.ghost = on;
    el.classList.toggle('ghost', on);
    if (on) {
      el.classList.remove('focused');
      term.blur(); // the keyboard goes back to whatever the user clicks next, which is the game
    }
    renderChips();
    scheduleSave();
  };
  el.querySelector('.ghost-button').addEventListener('click', () => {
    pane.setGhost(true);
    setInteractive(false); // the console no longer takes clicks, so the pointer is over the game now
  });
  el.querySelector('.minimise').addEventListener('click', () => {
    pane.setMin(true);
    // The window disappears under the pointer, so clicks go to the game again. A minimise by the chip
    // leaves the pointer on the bar, which must keep taking clicks.
    setInteractive(false);
  });

  let origin;
  drag(
    el.querySelector('.titlebar'),
    (dx, dy, s) => {
      if (s !== origin) origin = Object.assign(s, { rx: rect.x, ry: rect.y });
      rect.x = s.rx + dx;
      rect.y = s.ry + dy;
      applyRect();
    },
    null
  );
  drag(
    el.querySelector('.resize'),
    (dx, dy, s) => {
      if (s.rw === undefined) Object.assign(s, { rw: rect.w, rh: rect.h });
      rect.w = s.rw + dx;
      rect.h = s.rh + dy;
      applyRect();
      fit.fit();
    },
    () => fit.fit()
  );

  pane.close = () => {
    api.kill(id);
    term.dispose();
    el.remove();
    chip.remove();
    panes.delete(id);
  };
  el.querySelector('.close').addEventListener('click', () => {
    pane.close();
    setInteractive(false);
    renderChips();
    scheduleSave();
  });
  el.querySelector('.restart').addEventListener('click', () => {
    api.kill(id);
    term.reset();
    start();
    term.focus();
  });

  start();
  if (opts.min) pane.setMin(true);
  if (opts.ghost && settings.ghostMode) pane.setGhost(true);
  scheduleSave();
  return pane;
}

// Puts the chips of the open project on the bar and the console count on every tab.
function renderChips() {
  const active = projects.get(activeId);
  const shown = active ? panesOf(active) : [];
  // The glow of a finish alert sits on the console, on its chip and on the tab of its project,
  // so it is seen whether the console is open, minimised or on another tab.
  const glow = (pane) => (settings.alertVisual && pane.alertState.alert) || null;
  for (const pane of panes.values()) {
    for (const target of [pane.el, pane.chip]) {
      target.classList.toggle('alert-done', glow(pane) === 'done');
      target.classList.toggle('alert-attention', glow(pane) === 'attention');
    }
    pane.chip.classList.toggle('focused', pane.el.classList.contains('focused'));
    pane.chip.classList.toggle('min', pane.min);
    pane.chip.classList.toggle('ghost', pane.ghost);
    pane.chip.classList.toggle('exited', pane.exited);
  }
  chipsEl.replaceChildren(...shown.map((pane) => pane.chip));
  for (const project of projects.values()) {
    const own = panesOf(project);
    project.tab.querySelector('.count').textContent = own.length || '';
    project.tab.classList.toggle('alert', own.some(glow));
  }
}

api.onSignal((id, event) => panes.get(id)?.signal(event));

api.onData((id, data) => panes.get(id)?.term.write(data));
api.onExit((id, code) => {
  const pane = panes.get(id);
  if (!pane || pane.exited) return;
  pane.exited = true;
  pane.term.write(`\r\n\x1b[33m[process exited with code ${code} - press Enter to restart]\x1b[0m\r\n`);
  renderChips();
});

// ---------- projects: one tab per folder, each with its own panes ----------

function addProject({ id, path, name }) {
  const el = document.createElement('div');
  el.className = 'project';
  canvas.appendChild(el);
  const tab = document.createElement('button');
  tab.className = 'tab interactive';
  tab.title = path;
  tab.innerHTML =
    '<span class="name"></span><span class="count"></span><span class="x" title="Close this project and its consoles">&#10005;</span>';
  tab.querySelector('.name').textContent = name;
  tab.addEventListener('click', (e) => (e.target.closest('.x') ? closeProject(id) : activate(id)));
  tabsEl.appendChild(tab);
  const project = { id, path, name, el, tab };
  projects.set(id, project);
  return project;
}

function activate(id) {
  activeId = projects.has(id) ? id : null;
  for (const project of projects.values()) {
    project.el.classList.toggle('active', project.id === activeId);
    project.tab.classList.toggle('active', project.id === activeId);
  }
  document.body.classList.toggle('no-projects', projects.size === 0);
  if (activeId) for (const pane of panesOf(projects.get(activeId))) if (!pane.min) pane.fit.fit();
  renderChips();
  renderWelcome();
  applyToolbar();
  scheduleSave();
}

// The welcome window is the way in while no project is open: one button, and the recent folders.
function renderWelcome() {
  welcome.hidden = projects.size > 0;
  const list = document.getElementById('welcome-recent');
  list.replaceChildren();
  if (!recent.length) return;
  list.appendChild(Object.assign(document.createElement('div'), { className: 'heading', textContent: 'Recent projects' }));
  for (const folder of recent) {
    const button = Object.assign(document.createElement('button'), { textContent: `${folder.name}  -  ${folder.path}`, title: folder.path });
    button.addEventListener('click', () => openProject(folder));
    list.appendChild(button);
  }
}

function closeProject(id) {
  const project = projects.get(id);
  const open = panesOf(project);
  if (open.length && !confirm(`Close ${project.name} and its ${open.length} console(s)?`)) return;
  for (const pane of open) pane.close();
  project.el.remove();
  project.tab.remove();
  projects.delete(id);
  recent = [{ path: project.path, name: project.name }, ...recent.filter((r) => folderKey(r.path) !== folderKey(project.path))].slice(0, 8);
  setInteractive(false);
  activate(activeId === id ? [...projects.keys()][0] : activeId);
}

// Opens the given folder as a project, or asks for one with the folder picker.
async function openProject(folder) {
  const picked = folder || (await api.pickProject());
  if (!picked) return;
  const key = folderKey(picked.path);
  recent = recent.filter((r) => folderKey(r.path) !== key);
  const existing = [...projects.values()].find((p) => folderKey(p.path) === key);
  const project = existing || addProject({ id: crypto.randomUUID(), path: picked.path, name: picked.name });
  activate(project.id);
  if (!existing) createPane(project, { kind: 'claude' }).term.focus();
}

function newPane(kind) {
  const project = projects.get(activeId);
  if (project) createPane(project, { kind }).term.focus();
}

// ---------- toolbar ----------

// toolbarPos.x is the centre of the bar, so the bar stays centred while tabs and chips come and go.
const toolbarPos = { x: 0, y: 0 };
function applyToolbar() {
  const half = toolbar.offsetWidth / 2;
  toolbarPos.x = clamp(toolbarPos.x, half, window.innerWidth - half);
  toolbarPos.y = clamp(toolbarPos.y, 0, window.innerHeight - toolbar.offsetHeight);
  toolbar.style.left = Math.round(toolbarPos.x - half) + 'px';
  toolbar.style.top = toolbarPos.y + 'px';
}
new ResizeObserver(applyToolbar).observe(toolbar);
window.addEventListener('resize', applyToolbar); // with --window, the window itself can shrink under the bar
drag(document.getElementById('grip'), (dx, dy, s) => {
  if (s.tx === undefined) Object.assign(s, { tx: toolbarPos.x, ty: toolbarPos.y });
  toolbarPos.x = s.tx + dx;
  toolbarPos.y = s.ty + dy;
  applyToolbar();
});

document.getElementById('add-project').addEventListener('click', (e) => {
  if (!recent.length) return openProject();
  openMenu(e.currentTarget, [
    { label: 'Open a folder...', run: () => openProject() },
    { heading: 'Recent projects' },
    ...recent.map((folder) => ({ label: folder.name, hint: folder.path, run: () => openProject(folder) })),
  ]);
});
document.getElementById('welcome-open').addEventListener('click', () => openProject());
document.getElementById('add-claude').addEventListener('click', () => newPane('claude'));
document.getElementById('add-shell').addEventListener('click', () => newPane('shell'));
// ---------- settings window: opened by the gear button, stays open until closed ----------

const settingsWindow = document.getElementById('settings-window');
const settingsPos = { x: null, y: null };

function placeSettings() {
  settingsPos.x = clamp(settingsPos.x, 0, window.innerWidth - settingsWindow.offsetWidth);
  settingsPos.y = clamp(settingsPos.y, 0, window.innerHeight - settingsWindow.offsetHeight);
  settingsWindow.style.left = settingsPos.x + 'px';
  settingsWindow.style.top = settingsPos.y + 'px';
}

function toggleSettings(open = settingsWindow.hidden) {
  closeMenu();
  settingsWindow.hidden = !open;
  if (!open) return setInteractive(false);
  if (settingsPos.x === null) {
    // first opening: centred under the bar, clear of WoW's own windows on the left and right
    settingsPos.x = Math.round((window.innerWidth - settingsWindow.offsetWidth) / 2);
    settingsPos.y = 70;
  }
  placeSettings();
}

// ---------- modules: the parts of Innkeeper a user switches on or off ----------

let runningModules = { ai: true, discord: false }; // what this start of the app runs; replaced at start
let wantedModules = { ai: null, discord: null }; // the saved choice per module; null = nobody chose yet
let gameDir = ''; // the game folder, for the Discord module and the addon
let discordWebhook = ''; // the address the Discord module posts to
// Which events the Discord module posts (saved-state.js normaliseShare). Saved at once and used by the app
// straight away, so unlike a module switch it needs no restart.
let discordShare = { levels: true, deaths: true, loot: true, minQuality: 3, gearOnly: true, minLevel: 1, maxLevel: 999 };
// Which channel each kind of event goes to (saved-state.js normaliseChannels); applied at once, like discordShare.
let discordChannels = { split: false, level: '', death: '', loot: '' };
let startChoice = ''; // modulesChoice() at start; a different value now means a restart is needed
// The saved projects while the AI module is off: kept as they were, so switching it back on restores them.
let dormant = null;

const wanted = (id) => wantedModules[id] ?? runningModules[id];
const modulesChoice = () => JSON.stringify([wanted('ai'), wanted('discord'), gameDir, discordWebhook]);

// The "Modules" section of the settings window. A switch is saved at once and takes effect when the app
// restarts, which the "Apply and restart" button does.
function buildModules() {
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const button = (text, run, className = 'gold') => {
    const node = el('button', { className, textContent: text });
    node.addEventListener('click', run);
    return node;
  };
  const moduleBox = (id, name, about) => {
    const box = el('input', { type: 'checkbox' });
    box.addEventListener('change', () => {
      wantedModules[id] = box.checked;
      scheduleSave();
      refresh();
    });
    const head = el('label', { className: 'row' }, box, el('span', { className: 'name', textContent: name }));
    return { box, block: el('div', { className: 'module' }, head, el('div', { className: 'row hint', textContent: about })) };
  };

  const ai = moduleBox('ai', 'Innkeeper AI', 'Claude consoles and shells per project, with the finish alert and ghost mode.');
  const aiStatus = el('span', {});
  const aiCheck = button('Check again', () => refresh());
  ai.block.append(el('div', { className: 'row' }, aiStatus, aiCheck));

  const discord = moduleBox('discord', 'Innkeeper Discord', 'Posts your level-ups, deaths and rare loot to a Discord channel. Needs the Innkeeper addon in the game.');
  const folderStatus = el('span', {});
  const folderRow = el('div', { className: 'row' }, folderStatus, button('Choose...', async () => {
    const picked = await api.pickGameFolder();
    if (!picked) return;
    gameDir = picked;
    scheduleSave();
    refresh();
  }));
  const webhookInput = el('input', { type: 'password', placeholder: 'https://discord.com/api/webhooks/...', value: discordWebhook });
  webhookInput.addEventListener('input', () => {
    discordWebhook = webhookInput.value.trim();
    scheduleSave();
    refresh();
  });
  const webhookStatus = el('span', {});
  const addonStatus = el('span', {});
  const addonInstall = button('Install the addon', async () => {
    const result = await api.installAddon(gameDir);
    await refresh();
    if (result === 'failed') mark(addonStatus, false, 'The addon could not be copied into the game folder.');
  });
  // What to post: changed here, used by the app at once.
  const shareBox = (key, text, ...extra) => {
    const box = el('input', { type: 'checkbox', checked: discordShare[key] });
    box.addEventListener('change', () => {
      discordShare[key] = box.checked;
      scheduleSave();
    });
    return el('label', { className: 'row' }, box, el('span', { textContent: text }), ...extra);
  };
  const levelInput = (key) => {
    const input = el('input', { type: 'number', min: 1, max: 999, value: discordShare[key], className: 'level' });
    input.addEventListener('change', () => {
      const value = Math.round(Number(input.value));
      if (Number.isInteger(value) && value >= 1 && value <= 999) discordShare[key] = value;
      input.value = discordShare[key];
      scheduleSave();
    });
    return input;
  };
  const quality = el('select', {},
    el('option', { value: '3', textContent: 'Blue and better' }),
    el('option', { value: '4', textContent: 'Purple and better' }),
    el('option', { value: '5', textContent: 'Orange only' }));
  quality.value = String(discordShare.minQuality);
  quality.addEventListener('change', () => {
    discordShare.minQuality = Number(quality.value);
    scheduleSave();
  });
  // Where to post: one channel for everything, or a webhook address per kind of event. Used by the app at once.
  const split = el('select', {},
    el('option', { value: 'one', textContent: 'One channel for everything' }),
    el('option', { value: 'split', textContent: 'A channel per event' }));
  split.value = discordChannels.split ? 'split' : 'one';
  const channelRows = [];
  const channelRow = (kind, text) => {
    const input = el('input', { type: 'password', placeholder: 'Empty: the main channel', value: discordChannels[kind] });
    const status = el('span', {});
    const check = async () => {
      const valid = await api.isWebhookUrl(discordChannels[kind]);
      mark(status, valid || !discordChannels[kind], valid ? '' : discordChannels[kind] ? 'Not a webhook address: posts go to the main channel.' : '');
    };
    input.addEventListener('input', () => {
      discordChannels[kind] = input.value.trim();
      scheduleSave();
      check();
    });
    check();
    const rows = [el('div', { className: 'row' }, el('span', { textContent: text }), input), el('div', { className: 'row' }, status)];
    channelRows.push(...rows);
    return rows;
  };
  const showChannels = () => {
    for (const row of channelRows) row.hidden = !discordChannels.split;
    if (!settingsWindow.hidden) placeSettings();
  };
  split.addEventListener('change', () => {
    discordChannels.split = split.value === 'split';
    scheduleSave();
    showChannels();
  });
  const whereRows = [
    el('div', { className: 'row share-head', textContent: 'Where to post' }),
    el('div', { className: 'row' }, split),
    ...channelRow('level', 'Level-ups'),
    ...channelRow('death', 'Deaths'),
    ...channelRow('loot', 'Loot'),
  ];
  showChannels();

  const shareRows = [
    el('div', { className: 'row share-head', textContent: 'What to post' }),
    shareBox('levels', 'Level-ups, from level', levelInput('minLevel'), el('span', { className: 'tight', textContent: 'to' }), levelInput('maxLevel')),
    shareBox('deaths', 'Deaths'),
    shareBox('loot', 'Loot', quality),
    shareBox('gearOnly', 'Only gear: weapons and armour'),
  ];

  discord.block.append(
    folderRow,
    el('div', { className: 'row' }, el('span', { textContent: 'Main webhook address' }), webhookInput),
    el('div', { className: 'row' }, webhookStatus),
    el('div', { className: 'row' }, addonStatus, addonInstall),
    ...whereRows,
    ...shareRows
  );

  const apply = el(
    'div',
    { className: 'row apply' },
    el('span', { textContent: 'Innkeeper restarts to apply this. Open consoles come back with their sessions.' }),
    button('Apply and restart', () => {
      saveNow();
      api.restartForModules();
    }, 'red')
  );

  const mark = (node, ok, text) => {
    node.textContent = text;
    node.className = ok ? 'status-ok' : 'status-bad';
  };
  const ADDON_TEXT = {
    unbundled: 'This copy of Innkeeper carries no addon.',
    'no-game-folder': 'Choose the game folder to install the addon.',
    missing: 'The Innkeeper addon is not in the game yet.',
    different: 'The addon in the game differs from the one in this app.',
    current: 'The Innkeeper addon is installed.',
  };

  async function refresh() {
    const status = await api.moduleStatus(gameDir, discordWebhook);
    ai.box.checked = wanted('ai');
    ai.box.disabled = !status.claudeFound && !wanted('ai'); // nothing to switch on without Claude Code
    mark(aiStatus, status.claudeFound, status.claudeFound ? 'Claude Code is installed.' : 'Claude Code is not installed. Get it at claude.com/claude-code.');
    aiCheck.hidden = status.claudeFound;

    discord.box.checked = wanted('discord');
    mark(folderStatus, status.gameFolderFound, gameDir ? `Game folder: ${gameDir}` : 'No game folder chosen.');
    mark(webhookStatus, status.webhookValid, status.webhookValid ? 'The webhook address looks right.' : 'Paste the webhook address of your Discord channel.');
    mark(addonStatus, status.addon === 'current', ADDON_TEXT[status.addon]);
    addonInstall.hidden = !['missing', 'different'].includes(status.addon);
    addonInstall.textContent = status.addon === 'different' ? 'Update the addon' : 'Install the addon';

    apply.hidden = modulesChoice() === startChoice;
    if (!settingsWindow.hidden) placeSettings();
  }

  document.getElementById('settings-modules').append(ai.block, discord.block, apply);
  refresh();
}

// Fills the window once the saved settings are loaded. Each section is a heading and its rows;
// a new feature that can be switched off adds a settingRow to a section here.
function buildSettingsWindow() {
  const testSound = Object.assign(document.createElement('button'), { className: 'gold', textContent: 'Test' });
  testSound.addEventListener('click', (e) => {
    e.preventDefault();
    playAlert('done');
  });
  const sound = settingRow('Play a sound when Claude is done or waits for you', 'alertSound');
  sound.appendChild(testSound);
  document.getElementById('settings-alert').append(sound, settingRow('Glow on the console, its chip and its tab', 'alertVisual'));

  const opacity = Object.assign(document.createElement('div'), { className: 'row', textContent: 'Console opacity' });
  opacity.appendChild(alphaInput);
  const keys = Object.assign(document.createElement('div'), { className: 'row hint', textContent: `${hotkey} hides and shows the overlay.` });
  document.getElementById('settings-overlay').append(opacity, keys);

  const ghostSlider = Object.assign(document.createElement('input'), { type: 'range', min: 10, max: 80, value: settings.ghostAlpha });
  ghostSlider.addEventListener('input', () => {
    settings.ghostAlpha = Number(ghostSlider.value);
    applyGhostSettings();
    scheduleSave();
  });
  const ghostOpacity = Object.assign(document.createElement('div'), { className: 'row', textContent: 'Ghost opacity' });
  ghostOpacity.appendChild(ghostSlider);
  const ghostKeys = Object.assign(document.createElement('div'), {
    className: 'row hint',
    textContent: ghostHotkeyTaken
      ? `Another program uses ${ghostHotkey}, so the ghost hotkey is off. The ghost buttons work.`
      : `${ghostHotkey} ghosts all consoles of the open project, or brings them all back.`,
  });
  document
    .getElementById('settings-ghost')
    .append(settingRow('Ghost button on every console', 'ghostMode', applyGhostSettings), ghostOpacity, ghostKeys);
}

document.getElementById('settings').addEventListener('click', () => toggleSettings());
document.getElementById('settings-close').addEventListener('click', () => toggleSettings(false));
document.getElementById('settings-hide').addEventListener('click', () => api.hide());
document.getElementById('settings-quit').addEventListener('click', () => {
  saveNow(); // a change made in the last 400 ms is written before the app quits
  api.quit();
});
drag(settingsWindow.querySelector('.titlebar'), (dx, dy, s) => {
  if (s.sx === undefined) Object.assign(s, { sx: settingsPos.x, sy: settingsPos.y });
  settingsPos.x = s.sx + dx;
  settingsPos.y = s.sy + dy;
  placeSettings();
});
alphaInput.addEventListener('input', () => {
  document.documentElement.style.setProperty('--alpha', alphaInput.value / 100);
  scheduleSave();
});

// ---------- WoW snapshot age ----------

const wowAge = document.getElementById('wow-age');
let wowSavedAt = null;
let wowBridgeOn = false; // no companion addon configured -> hide the badge
function renderWowAge() {
  wowAge.hidden = !wowBridgeOn;
  if (!wowBridgeOn) return;
  if (!wowSavedAt) {
    wowAge.textContent = 'WoW data: none';
    wowAge.className = 'stale';
    return;
  }
  const mins = Math.floor((Date.now() - wowSavedAt) / 60000);
  const text = mins < 1 ? 'just now' : mins < 60 ? `${mins} min old` : `${Math.floor(mins / 60)} h ${mins % 60} min old`;
  wowAge.textContent = `WoW data: ${text}`;
  wowAge.className = mins >= 30 ? 'stale' : mins < 1 ? 'fresh' : '';
}
api.onWowState((state) => {
  wowBridgeOn = !!state.enabled;
  wowSavedAt = state.savedAt;
  renderWowAge();
  applyToolbar();
});
setInterval(renderWowAge, 30000);

// ---------- saved state: project tabs, pane positions and Claude session ids ----------

function scheduleSave() {
  if (restoring) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}

function saveNow() {
  if (restoring) return;
  clearTimeout(saveTimer);
  {
    api.saveState({
      version: 2,
      alpha: Number(alphaInput.value),
      bar: toolbarPos,
      activeProjectId: dormant ? dormant.activeProjectId : activeId,
      projects: dormant
        ? dormant.projects
        : [...projects.values()].map((project) => ({
            id: project.id,
            path: project.path,
            panes: panesOf(project).map((p) => Object.assign({ kind: p.kind, sessionId: p.sessionId, min: p.min, ghost: p.ghost }, p.rect)),
          })),
      recent: recent.map((folder) => folder.path),
      settings,
      modules: wantedModules,
      discordWebhook,
      wowDir: gameDir,
      discordShare,
      discordChannels,
    });
  }
}

window.__alerts = () => ({ given: alertLog, audio: audio ? audio.state : 'never started' });

window.__dump = () =>
  [...panes.values()].map((p) => {
    const buffer = p.term.buffer.active;
    const lines = [];
    for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i).translateToString(true));
    return {
      project: p.project.name,
      kind: p.kind,
      rect: p.rect,
      min: p.min,
      ghost: p.ghost,
      alert: p.alertState,
      glows: p.chip.className,
      exited: p.exited,
      text: lines.join('\n').trimEnd(),
    };
  });

(async function init() {
  const [state, config, wowState] = await Promise.all([api.loadState(), api.getConfig(), api.getWowState()]);
  wowBridgeOn = !!wowState?.enabled;
  wowSavedAt = wowState?.savedAt ?? null;
  renderWowAge();
  platform = config.platform || 'win32';
  hotkey = config.hotkey;
  document.body.classList.toggle('window-mode', !!config.windowMode);
  recent = state.recent;
  settings = state.settings;
  ghostHotkey = config.ghostHotkey;
  ghostHotkeyTaken = config.ghostHotkeyTaken;
  applyGhostSettings();
  api.onGhostToggle(toggleGhosts);
  runningModules = config.modules;
  // A module nobody chose yet becomes a saved choice now: what runs in this start. Otherwise a switch could
  // show "off" today and come up "on" after a restart, once what the module needs is found.
  wantedModules = { ...state.modules };
  for (const id of Object.keys(runningModules)) if (wantedModules[id] === null) wantedModules[id] = runningModules[id];
  gameDir = config.wowDir;
  discordWebhook = config.discordWebhook;
  discordShare = { ...state.discordShare };
  discordChannels = { ...state.discordChannels };
  startChoice = modulesChoice();
  for (const id of Object.keys(runningModules)) document.body.classList.toggle(`mod-${id}`, runningModules[id]);
  if (!runningModules.ai) dormant = { projects: state.projects, activeProjectId: state.activeProjectId };
  buildModules();
  buildSettingsWindow();
  if (config.smokeSettings) toggleSettings(true); // the hidden test run takes its picture with the window open
  if (config.smokeInput) {
    // The hidden test run types a prompt into the first Claude pane, the way a user would.
    setTimeout(() => {
      const pane = [...panes.values()].find((p) => p.kind === 'claude');
      pane.term.input(config.smokeInput);
      setTimeout(() => pane.term.input('\r'), 500);
    }, 12000);
  }
  alphaInput.value = state.alpha;
  document.documentElement.style.setProperty('--alpha', state.alpha / 100);

  // With the AI module off, no project tab or console is made; the saved ones wait in `dormant`.
  for (const saved of runningModules.ai ? state.projects : []) {
    const project = addProject(saved);
    for (const pane of saved.panes) createPane(project, pane);
  }
  if (runningModules.ai && !projects.size && config.smokeProject) {
    const project = addProject({ id: crypto.randomUUID(), ...config.smokeProject });
    createPane(project, { kind: 'claude' });
    createPane(project, { kind: 'shell' });
  }
  activate(state.activeProjectId ?? [...projects.keys()][0]);
  toolbarPos.x = state.bar?.x ?? Math.round(window.innerWidth / 2);
  toolbarPos.y = state.bar?.y ?? 0;
  applyToolbar();
  restoring = false;
  scheduleSave();
})();
