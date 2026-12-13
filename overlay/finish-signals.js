// The finish alert: how a Claude console tells the overlay that Claude stopped or asks for attention,
// and when that becomes an alert. Everything here is pure (test/finish-signals.test.js).
//
// Claude Code runs a hook command when it stops and when it notifies the user. Each Claude pane gets hook
// settings (passed with --settings) whose commands write an empty-ish file named <pane id>.<event> into a
// folder the overlay reads.

var finishSignals = (() => {
const EVENTS = { Stop: 'done', Notification: 'attention' };

function defaultPlatform() {
  return typeof process !== 'undefined' && process.platform ? process.platform : 'win32';
}

function posixQuote(value) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

// On Windows, powershell.exe with a double-quoted -Command is one of the few command lines that reads the same in
// Git Bash, cmd and PowerShell, whichever of them Claude Code runs its hooks in.
// On macOS and Linux, Claude Code runs hooks in a POSIX shell; writing to a .tmp file and moving it into place
// ensures the overlay never reads a half-written signal file (rename succeeds on open files on POSIX).
function signalCommand(signalDir, paneId, event, platform) {
  if (platform === 'win32') {
    const file = `${signalDir.replace(/\\/g, '/')}/${paneId}.${event}`.replace(/['‘’‚‛]/g, '$&$&');
    return `powershell.exe -NoProfile -NonInteractive -Command "[Console]::In.ReadToEnd() | Set-Content -LiteralPath '${file}'"`;
  }
  const dir = signalDir.replace(/\/+$/, '');
  const target = `${dir}/${paneId}.${event}`;
  const tmp = `${target}.tmp`;
  return `cat > ${posixQuote(tmp)} && mv -f ${posixQuote(tmp)} ${posixQuote(target)}`;
}

// Returns null when the folder name holds a character that cannot be safely quoted for that platform's shell:
// such a console runs without hooks, so without a finish alert.
function hookSettings(signalDir, paneId, platform = defaultPlatform()) {
  if (platform === 'win32' ? /[$`"]/.test(signalDir) : /[\0\r\n]/.test(signalDir)) return null;
  const hooks = {};
  for (const [hookName, event] of Object.entries(EVENTS)) {
    hooks[hookName] = [{ hooks: [{ type: 'command', command: signalCommand(signalDir, paneId, event, platform) }] }];
  }
  return { hooks };
}

function parseSignal(fileName) {
  const match = /^(p\d+)\.(done|attention)$/.exec(fileName);
  return match ? { paneId: match[1], event: match[2] } : null;
}

// What the user's typing means for the alert. data is one piece of keyboard input as the terminal reports it.
// A paste arrives as one piece with line ends inside, so only a lone Enter is a prompt.
function inputOf(data, exited) {
  if (exited) return null; // in an exited console Enter restarts the process
  if (data === '\r') return 'enter';
  if (data === '\x1b') return 'interrupt';
  return null;
}

// The state of a console that was just started, restarted or interrupted.
const IDLE = Object.freeze({ working: false, alert: null });

// state: { working, alert }. working is true from the moment the user presses Enter in the console until
// Claude stops or the user interrupts it. input: 'enter' | 'interrupt' | 'done' | 'attention' | 'seen'.
// Only a working console alerts: Claude Code also sends a notification when a console sat idle for a while.
function nextAlert(state, input) {
  if (input === 'enter') return { working: true, alert: null };
  if (input === 'interrupt') return IDLE;
  if (input === 'seen') return { working: state.working, alert: null };
  if (!state.working) return state;
  if (input === 'done') return { working: false, alert: 'done' };
  if (input === 'attention') return { working: true, alert: 'attention' };
  return state;
}

// The file is also loaded by the overlay's page with a script tag, where there is no module system
// and every top-level name is shared with the page's other scripts: hence the wrapping function.
return { hookSettings, parseSignal, nextAlert, inputOf, IDLE };
})();
if (typeof module !== 'undefined') module.exports = finishSignals;
