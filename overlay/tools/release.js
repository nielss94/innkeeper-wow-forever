// Builds the app for the current OS, makes its installer(s) and publishes a GitHub release: `npm run release [-- --dry-run]`.
// The release text is doc/releases/v<version>.md followed by doc/install.md; doc/releasing.md gives the steps.
// It refuses to start unless the tree is clean, the commit is pushed and the release does not exist yet, so a
// release always points at a commit anyone can check out.
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { expectedInstallers } = require('./build');

const overlayDir = path.join(__dirname, '..');
const repoDir = path.join(overlayDir, '..');
const DRY_RUN = process.argv.includes('--dry-run');

const version = require(path.join(overlayDir, 'package.json')).version;
const tag = `v${version}`;
const notesFile = path.join(repoDir, 'doc', 'releases', `${tag}.md`);
const installGuide = path.join(repoDir, 'doc', 'install.md');
const installers = expectedInstallers(version, process.platform, process.arch);

function run(file, args, options = {}) {
  // With stdio 'inherit' the output goes to the terminal and execFileSync returns null.
  return (execFileSync(file, args, { cwd: repoDir, encoding: 'utf8', ...options }) ?? '').trim();
}

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

function ghInstallHint(platform = process.platform) {
  if (platform === 'win32') return 'winget install --id GitHub.cli -e';
  if (platform === 'darwin') return 'brew install gh';
  return 'https://cli.github.com/';
}

function gh(args, options) {
  try {
    return run('gh', args, options);
  } catch (err) {
    if (err.code === 'ENOENT') fail(`the GitHub CLI is missing: ${ghInstallHint()}`);
    throw err;
  }
}

function checkReady() {
  if (!fs.existsSync(notesFile)) fail(`write the release notes first: ${path.relative(repoDir, notesFile)}`);
  try {
    gh(['auth', 'status'], { stdio: 'pipe' });
  } catch {
    fail('the GitHub CLI is not logged in: gh auth login');
  }
  if (run('git', ['status', '--porcelain'])) fail('the working tree has changes; commit or stash them first');
  run('git', ['fetch', '--quiet']);
  const head = run('git', ['rev-parse', 'HEAD']);
  let upstream;
  try {
    upstream = run('git', ['rev-parse', '@{upstream}'], { stdio: 'pipe' });
  } catch {
    fail('the branch has no upstream; push it first');
  }
  if (head !== upstream) fail('HEAD is not the pushed commit; push or pull first');
  let exists = true;
  try {
    gh(['release', 'view', tag], { stdio: 'pipe' });
  } catch {
    exists = false;
  }
  if (exists) fail(`release ${tag} exists already; raise the version in overlay/package.json`);
  return head;
}

function build() {
  execSync('npm run package', { cwd: overlayDir, stdio: 'inherit' });
  execSync('npm run installer', { cwd: overlayDir, stdio: 'inherit' });
  for (const installer of installers) {
    if (!fs.existsSync(installer)) fail(`the installer was not made: ${installer}`);
  }
}

function publish(commit) {
  const text = `${fs.readFileSync(notesFile, 'utf8').trim()}\n\n${fs.readFileSync(installGuide, 'utf8').trim()}\n`;
  const textFile = path.join(os.tmpdir(), `innkeeper-release-${tag}.md`);
  fs.writeFileSync(textFile, text);
  gh(['release', 'create', tag, ...installers, '--target', commit, '--title', `Innkeeper ${version}`, '--notes-file', textFile],
    { stdio: 'inherit' });
  fs.rmSync(textFile, { force: true });
}

function main() {
  const commit = checkReady();
  const names = installers.map((file) => path.basename(file)).join(', ');
  if (DRY_RUN) {
    console.log(`release: ready to build ${tag} from ${commit.slice(0, 7)} and publish ${names}`);
    return;
  }
  build();
  publish(commit);
}

if (require.main === module) main();

module.exports = { run };
