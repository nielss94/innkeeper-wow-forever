// Cross-platform packager and installer runner for Innkeeper (Windows, macOS, Linux).
// Usage:
//   node tools/build.js package [--platform=win32|darwin|linux] [--arch=x64|arm64]
//   node tools/build.js installer [--platform=win32|darwin|linux] [--arch=x64|arm64]
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const overlayDir = path.join(__dirname, '..');
const repoDir = path.join(overlayDir, '..');

const SUPPORTED_PLATFORMS = ['win32', 'darwin', 'linux'];
const SUPPORTED_ARCHS = ['x64', 'arm64'];

function readVersion() {
  return require(path.join(overlayDir, 'package.json')).version;
}

function parseTarget(argv, defaults = { platform: process.platform, arch: process.arch }) {
  const flag = (name) => {
    const prefix = `--${name}=`;
    const found = argv.find((a) => a.startsWith(prefix));
    return found ? found.slice(prefix.length) : null;
  };
  const platform = flag('platform') || defaults.platform;
  const arch = flag('arch') || defaults.arch;
  if (!SUPPORTED_PLATFORMS.includes(platform)) {
    throw new Error(`Unsupported platform "${platform}" (expected one of: ${SUPPORTED_PLATFORMS.join(', ')})`);
  }
  if (!SUPPORTED_ARCHS.includes(arch)) {
    throw new Error(`Unsupported arch "${arch}" (expected one of: ${SUPPORTED_ARCHS.join(', ')})`);
  }
  return { platform, arch };
}

function iconFor(platform) {
  if (platform === 'win32') return path.join(overlayDir, 'assets', 'icons', 'innkeeper.ico');
  if (platform === 'darwin') return path.join(overlayDir, 'assets', 'icons', 'innkeeper.icns');
  return path.join(overlayDir, 'assets', 'icons', 'innkeeper.png');
}

function packageOutDir(version) {
  return path.join(repoDir, 'dist', `v${version}`);
}

function packagedDir(version, platform, arch) {
  return path.join(packageOutDir(version), `Innkeeper-${platform}-${arch}`);
}

function prepackagedPath(version, platform, arch) {
  const dir = packagedDir(version, platform, arch);
  return platform === 'darwin' ? path.join(dir, 'Innkeeper.app') : dir;
}

function smokeOutDir(version, platform, arch) {
  const dir = packagedDir(version, platform, arch);
  if (platform === 'darwin') {
    return path.join(dir, 'Innkeeper.app', 'Contents', 'Resources', 'app', 'smoke-out');
  }
  return path.join(dir, 'resources', 'app', 'smoke-out');
}

function expectedInstallers(version, platform, arch) {
  const out = path.join(repoDir, 'dist', 'installer');
  if (platform === 'win32') {
    return [path.join(out, `Innkeeper-Setup-${version}.exe`)];
  }
  if (platform === 'darwin') {
    return [path.join(out, `Innkeeper-${version}-${arch}.dmg`)];
  }
  const appImageArch = arch === 'x64' ? 'x86_64' : arch;
  const debArch = arch === 'x64' ? 'amd64' : arch;
  return [
    path.join(out, `Innkeeper-${version}-${appImageArch}.AppImage`),
    path.join(out, `Innkeeper-${version}-${debArch}.deb`),
  ];
}

function builderArgs(version, platform, arch) {
  const prepackaged = prepackagedPath(version, platform, arch);
  const archFlag = `--${arch}`;
  if (platform === 'win32') return ['--win', 'nsis', archFlag, '--prepackaged', prepackaged];
  if (platform === 'darwin') return ['--mac', 'dmg', archFlag, '--prepackaged', prepackaged];
  return ['--linux', 'AppImage', 'deb', archFlag, '--prepackaged', prepackaged];
}

function localBin(name) {
  const ext = process.platform === 'win32' ? '.cmd' : '';
  return path.join(overlayDir, 'node_modules', '.bin', `${name}${ext}`);
}

async function runPackage({ platform, arch }) {
  const { packager } = require('@electron/packager');
  const version = readVersion();
  const options = {
    dir: overlayDir,
    name: 'Innkeeper',
    platform,
    arch,
    out: packageOutDir(version),
    overwrite: true,
    asar: false,
    icon: iconFor(platform),
    appBundleId: 'app.innkeeper.overlay',
    appCategoryType: 'public.app-category.utilities',
    extraResource: [path.join(repoDir, 'addon', 'Innkeeper')],
    ignore: [/^\/smoke-out/, /^\/test/, /^\/tools/, /^\/config\.json/, /^\/\.env/, /^\/\.agent-grid/],
  };
  const paths = await packager(options);
  if (platform === 'linux') {
    // @electron/packager stages in a 0700 mkdtemp folder and moves it into place; restore 0755 so .deb /opt/Innkeeper is readable by non-root users.
    for (const p of paths) fs.chmodSync(p, 0o755);
  }
  console.log(`Packaged ${platform}/${arch}: ${paths.join(', ')}`);
  return paths;
}

function runInstaller({ platform, arch }) {
  const version = readVersion();
  const prepackaged = prepackagedPath(version, platform, arch);
  if (!fs.existsSync(prepackaged)) {
    throw new Error(`Prepackaged app not found at ${prepackaged}; run "npm run package" first`);
  }
  // A hidden test run on the build writes a screenshot of the settings window here; it must not ship.
  fs.rmSync(smokeOutDir(version, platform, arch), { recursive: true, force: true });

  const args = builderArgs(version, platform, arch);
  const env = Object.assign({}, process.env);
  if (!env.CSC_LINK) env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';

  const bin = localBin('electron-builder');
  execFileSync(bin, args, {
    cwd: overlayDir,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  const artifacts = expectedInstallers(version, platform, arch);
  for (const file of artifacts) {
    if (!fs.existsSync(file)) throw new Error(`Expected installer was not created: ${file}`);
  }
  console.log(`Built installers for ${platform}/${arch}:\n${artifacts.map((a) => `  ${a}`).join('\n')}`);
  return artifacts;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const target = parseTarget(rest);
  if (command === 'package') {
    await runPackage(target);
  } else if (command === 'installer') {
    runInstaller(target);
  } else {
    console.error('Usage: node tools/build.js <package|installer> [--platform=win32|darwin|linux] [--arch=x64|arm64]');
    process.exit(1);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`build: ${err.message}`);
    process.exit(1);
  });
}

module.exports = {
  parseTarget,
  iconFor,
  packageOutDir,
  packagedDir,
  prepackagedPath,
  smokeOutDir,
  expectedInstallers,
  builderArgs,
};
