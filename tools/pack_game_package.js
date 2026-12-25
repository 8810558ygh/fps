'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { resolveSigningKey, signJsonTree } = require('./launcher_signature');
const { compareVersions } = require('../launcher/lib/version');

const root = path.resolve(__dirname, '..');
const configArgument = process.argv[2] || 'packaging/games/heroes-duel.json';
const configPath = path.resolve(root, configArgument);
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const releaseRoot = path.resolve(process.env.GAME_RELEASE_SITE || path.join(root, 'release-site'));
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const launcherConfig = JSON.parse(fs.readFileSync(
  path.join(root, 'launcher', 'config.json'),
  'utf8'
));
const version = String(config.version || packageJson.version);

function walkDirectory(directory, files, relativeRoot) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    const relativePath = path.relative(relativeRoot, absolutePath).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      walkDirectory(absolutePath, files, relativeRoot);
    } else if (entry.isFile()) {
      files.set(relativePath, absolutePath);
    }
  }
}

function expandPattern(pattern) {
  if (!/[?*]/.test(pattern)) return [pattern];
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  const matcher = new RegExp(`^${escaped}$`);
  return fs.readdirSync(root).filter(name => matcher.test(name));
}

const selected = new Map();
for (const include of config.include || []) {
  for (const relative of expandPattern(include)) {
    const absolute = path.join(root, relative);
    if (!fs.existsSync(absolute)) continue;
    const stat = fs.statSync(absolute);
    if (stat.isDirectory()) walkDirectory(absolute, selected, root);
    else if (stat.isFile()) selected.set(relative.replace(/\\/g, '/'), absolute);
  }
}

for (const moduleName of config.productionModules || []) {
  const moduleDirectory = path.join(root, 'node_modules', moduleName);
  if (!fs.existsSync(moduleDirectory)) {
    throw new Error(`缺少生产依赖：${moduleName}`);
  }
  walkDirectory(moduleDirectory, selected, root);
}

const generatedPackage = {
  name: config.packageName || config.id,
  version,
  private: true,
  description: config.description || config.name,
  main: config.entry || 'electron/main.js',
  dependencies: Object.fromEntries((config.productionModules || []).map(name => {
    const installed = JSON.parse(fs.readFileSync(
      path.join(root, 'node_modules', name, 'package.json'),
      'utf8'
    ));
    return [name, installed.version];
  })),
};
const packageBuffer = Buffer.from(`${JSON.stringify(generatedPackage, null, 2)}\n`, 'utf8');
const gameDescriptor = {
  schemaVersion: 1,
  id: config.id,
  version,
  entry: config.entry,
  runtime: config.runtime || 'bundled',
  dataDirectory: config.dataDirectory || config.id,
};

const outputDirectory = path.join(releaseRoot, 'games', config.id);
fs.mkdirSync(outputDirectory, { recursive: true });
const archiveName = `game-${version}.zip`;
const archivePath = path.join(outputDirectory, archiveName);
const zip = new AdmZip();
for (const [archiveNamePath, absolutePath] of [...selected.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const directory = path.posix.dirname(archiveNamePath);
  zip.addLocalFile(
    absolutePath,
    directory === '.' ? '' : directory,
    path.posix.basename(archiveNamePath)
  );
  const entry = zip.getEntry(archiveNamePath);
  entry.header.method = 8;
}
const packageEntry = zip.addFile('package.json', packageBuffer);
packageEntry.header.method = 8;
const descriptorEntry = zip.addFile(
  'game-package.json',
  Buffer.from(`${JSON.stringify(gameDescriptor, null, 2)}\n`, 'utf8')
);
descriptorEntry.header.method = 8;
zip.writeZip(archivePath);

const archiveBytes = fs.readFileSync(archivePath);
const sha256 = crypto.createHash('sha256').update(archiveBytes).digest('hex').toUpperCase();
const releaseEntry = {
  version,
  releasedAt: new Date().toISOString(),
  runtime: config.runtime || 'bundled',
  package: {
    url: archiveName,
    size: archiveBytes.length,
    sha256,
    format: 'zip',
    entry: '.',
  },
  minLauncherVersion: config.minLauncherVersion || '1.0.0',
  saveSchema: Number(config.saveSchema) || 1,
  releaseNotes: Array.isArray(config.releaseNotes) ? config.releaseNotes : [],
};

const releasesPath = path.join(outputDirectory, 'releases.json');
let releases = { schemaVersion: 1, gameId: config.id, defaultChannel: 'stable', channels: { stable: [] } };
if (fs.existsSync(releasesPath)) {
  try { releases = JSON.parse(fs.readFileSync(releasesPath, 'utf8')); } catch {}
}
releases.schemaVersion = 1;
releases.gameId = config.id;
releases.defaultChannel = releases.defaultChannel || 'stable';
releases.channels = releases.channels || {};
releases.channels.stable = (Array.isArray(releases.channels.stable) ? releases.channels.stable : [])
  .filter(release => release.version !== version)
  .concat(releaseEntry)
  .sort((a, b) => -compareVersions(a.version, b.version))
  .slice(0, 100);
fs.writeFileSync(releasesPath, `${JSON.stringify(releases, null, 2)}\n`, 'utf8');

const catalogPath = path.join(releaseRoot, 'catalog.json');
let catalog = { schemaVersion: 1, catalogVersion: 0, games: [], runtimes: {} };
if (fs.existsSync(catalogPath)) {
  try { catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')); } catch {}
}
catalog.schemaVersion = 1;
catalog.catalogVersion = Date.now();
catalog.generatedAt = new Date().toISOString();
catalog.games = Array.isArray(catalog.games) ? catalog.games : [];
const catalogGame = {
  id: config.id,
  name: config.name,
  description: config.description || '',
  releases: `games/${config.id}/releases.json`,
  dataDirectory: config.dataDirectory || config.id,
  dataLocation: config.dataLocation || 'documents',
};
const existingIndex = catalog.games.findIndex(game => game.id === config.id);
if (existingIndex >= 0) catalog.games[existingIndex] = catalogGame;
else catalog.games.push(catalogGame);
catalog.games.sort((a, b) => a.id.localeCompare(b.id));
catalog.runtimes = catalog.runtimes && typeof catalog.runtimes === 'object'
  ? catalog.runtimes
  : {};
if ((config.runtime || 'bundled') === 'bundled') {
  catalog.runtimes[launcherConfig.bundledRuntime] = {
    bundled: true,
    electronVersion: String(packageJson.devDependencies?.electron || '38.7.2'),
    arch: 'x64',
  };
}
fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');

const signingKey = resolveSigningKey(root);
if (signingKey) signJsonTree(releaseRoot, signingKey);

console.log(JSON.stringify({
  game: config.id,
  version,
  archivePath,
  size: archiveBytes.length,
  sha256,
  signed: !!signingKey,
}, null, 2));
