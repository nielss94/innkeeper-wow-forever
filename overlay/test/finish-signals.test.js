const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { hookSettings, parseSignal, nextAlert, inputOf, IDLE } = require('../finish-signals');

test('the hook settings make Claude Code write one file when it stops and one when it asks for attention on Windows', () => {
  const settings = hookSettings('C:\\Users\\N\\AppData\\Roaming\\app\\signals\\42', 'p3', 'win32');
  assert.deepEqual(Object.keys(settings.hooks), ['Stop', 'Notification']);
  const stop = settings.hooks.Stop[0].hooks[0];
  assert.equal(stop.type, 'command');
  assert.equal(
    stop.command,
    `powershell.exe -NoProfile -NonInteractive -Command "[Console]::In.ReadToEnd() | Set-Content -LiteralPath 'C:/Users/N/AppData/Roaming/app/signals/42/p3.done'"`
  );
  assert.match(settings.hooks.Notification[0].hooks[0].command, /p3\.attention'"$/);
});

test('no quote character PowerShell knows, straight or curly, can end the quoted path of the hook command', () => {
  const straight = hookSettings("C:\\Users\\O'Brien\\signals", 'p1', 'win32').hooks.Stop[0].hooks[0].command;
  assert.match(straight, /'C:\/Users\/O''Brien\/signals\/p1\.done'/);
  for (const quote of ['\u2018', '\u2019', '\u201A', '\u201B']) {
    const command = hookSettings(`C:\\Users\\O${quote}Brien\\signals`, 'p1', 'win32').hooks.Stop[0].hooks[0].command;
    assert.ok(command.includes(`O${quote}${quote}Brien`), `U+${quote.charCodeAt(0).toString(16)} is doubled`);
  }
});

test('a folder name with a character that bash or PowerShell would expand gives no hooks at all on Windows', () => {
  assert.equal(hookSettings('C:\\Users\\a$b\\signals', 'p1', 'win32'), null);
  assert.equal(hookSettings('C:\\Users\\a`b\\signals', 'p1', 'win32'), null);
  assert.equal(hookSettings('C:\\Users\\a"b\\signals', 'p1', 'win32'), null);
});

test('on Linux and macOS, hook settings use atomic POSIX shell commands and quote special characters safely', () => {
  const settings = hookSettings("/Users/O'Brien/App Support/signals/42", 'p3', 'darwin');
  assert.deepEqual(Object.keys(settings.hooks), ['Stop', 'Notification']);
  const stop = settings.hooks.Stop[0].hooks[0].command;
  assert.equal(
    stop,
    `cat > '/Users/O'\\''Brien/App Support/signals/42/p3.done.tmp' && mv -f '/Users/O'\\''Brien/App Support/signals/42/p3.done.tmp' '/Users/O'\\''Brien/App Support/signals/42/p3.done'`
  );
  assert.equal(hookSettings('/tmp/bad\npath', 'p1', 'linux'), null);
  assert.equal(hookSettings('/tmp/bad\0path', 'p1', 'darwin'), null);
});

test('the POSIX hook command writes stdin atomically even with spaces, quotes, and shell metacharacters in the path', { skip: process.platform === 'win32' }, () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'innkeeper-sig-'));
  const tricky = path.join(base, `O'Brien $HOME "quoted"`);
  fs.mkdirSync(tricky, { recursive: true });
  try {
    const cmd = hookSettings(tricky, 'p7', process.platform).hooks.Stop[0].hooks[0].command;
    execFileSync('/bin/sh', ['-c', cmd], { input: '{"hook_event_name":"Stop"}' });
    assert.equal(fs.readFileSync(path.join(tricky, 'p7.done'), 'utf8'), '{"hook_event_name":"Stop"}');
    assert.equal(fs.existsSync(path.join(tricky, 'p7.done.tmp')), false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('only a lone Enter in a running console counts as a prompt, and a lone Escape as an interrupt', () => {
  assert.equal(inputOf('\r', false), 'enter');
  assert.equal(inputOf('\r', true), null, 'in an exited console Enter restarts the process');
  assert.equal(inputOf('line one\rline two\r', false), null, 'a pasted text with line ends is not a prompt yet');
  assert.equal(inputOf('\x1b', false), 'interrupt');
  assert.equal(inputOf('\x1b[A', false), null, 'an arrow key starts with Escape but is no interrupt');
  assert.equal(inputOf('a', false), null);
});

test('an interrupted or restarted console is idle, so the notification a minute later does not alert', () => {
  const interrupted = nextAlert({ working: true, alert: null }, 'interrupt');
  assert.deepEqual(interrupted, IDLE);
  assert.deepEqual(nextAlert(interrupted, 'attention'), IDLE);
  assert.deepEqual(IDLE, { working: false, alert: null });
});

test('a signal file names its pane and its event, and any other file name is ignored', () => {
  assert.deepEqual(parseSignal('p3.done'), { paneId: 'p3', event: 'done' });
  assert.deepEqual(parseSignal('p12.attention'), { paneId: 'p12', event: 'attention' });
  assert.equal(parseSignal('p3.done.tmp'), null);
  assert.equal(parseSignal('..\\p3.done'), null);
  assert.equal(parseSignal('p3.working'), null);
});

test('a console that was given a prompt alerts "done" when Claude stops', () => {
  const working = nextAlert({ working: false, alert: null }, 'enter');
  assert.deepEqual(working, { working: true, alert: null });
  assert.deepEqual(nextAlert(working, 'done'), { working: false, alert: 'done' });
});

test('a console that waits for approval alerts "attention" and keeps working after the answer', () => {
  const asking = nextAlert({ working: true, alert: null }, 'attention');
  assert.deepEqual(asking, { working: true, alert: 'attention' });
  assert.deepEqual(nextAlert(asking, 'enter'), { working: true, alert: null });
});

test('an idle console does not alert: Claude Code also reports attention when nothing was asked for a minute', () => {
  const idle = { working: false, alert: null };
  assert.deepEqual(nextAlert(idle, 'attention'), idle);
  assert.deepEqual(nextAlert(idle, 'done'), idle);
});

test('looking at a console clears its alert and leaves the work state alone', () => {
  assert.deepEqual(nextAlert({ working: true, alert: 'attention' }, 'seen'), { working: true, alert: null });
  assert.deepEqual(nextAlert({ working: false, alert: 'done' }, 'seen'), { working: false, alert: null });
});
