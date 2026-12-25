'use strict';

const fs = require('fs');
const path = require('path');
const { ensureDir } = require('./fs-utils');

function resolveLauncherRoot(app) {
  if (process.env.HEROES_LAUNCHER_ROOT) {
    return path.resolve(process.env.HEROES_LAUNCHER_ROOT);
  }
  const localAppData = process.env.LOCALAPPDATA
    || (app?.getPath ? app.getPath('userData') : process.cwd());
  return path.join(localAppData, 'YGHLauncher');
}

function createPaths(app) {
  const root = resolveLauncherRoot(app);
  const paths = {
    root,
    settings: path.join(root, 'settings.json'),
    state: path.join(root, 'state.json'),
    catalogCache: path.join(root, 'catalog-cache'),
    games: path.join(root, 'games'),
    runtimes: path.join(root, 'runtimes'),
    downloads: path.join(root, 'downloads'),
    runtimeData: path.join(root, 'runtime-data'),
    logs: path.join(root, 'logs'),
    catalogFile: path.join(root, 'catalog-cache', 'catalog.json'),
  };
  for (const directory of [
    paths.root,
    paths.catalogCache,
    paths.games,
    paths.runtimes,
    paths.downloads,
    paths.runtimeData,
    paths.logs,
  ]) {
    ensureDir(directory);
  }
  return paths;
}

function gameDirectory(paths, gameId) {
  return path.join(paths.games, gameId);
}

function versionsDirectory(paths, gameId) {
  return path.join(gameDirectory(paths, gameId), 'versions');
}

function gameStatePath(paths, gameId) {
  return path.join(gameDirectory(paths, gameId), 'state.json');
}

function runtimeDirectory(paths, runtimeId) {
  return path.join(paths.runtimes, runtimeId);
}

function gameDataDirectory(app, paths, game) {
  if (process.env[`GAME_DATA_DIR_${String(game.id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}`]) {
    return path.resolve(process.env[`GAME_DATA_DIR_${String(game.id).toUpperCase().replace(/[^A-Z0-9]/g, '_')}`]);
  }
  const directoryName = String(game.dataDirectory || game.id || 'GameData')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/g, '')
    .slice(0, 80) || 'GameData';
  if (game.dataLocation === 'documents' || game.dataDirectory) {
    return path.join(app.getPath('documents'), directoryName);
  }
  return path.join(paths.root, 'game-data', directoryName);
}

function runtimeDataDirectory(paths, gameId) {
  return ensureDir(path.join(paths.runtimeData, gameId));
}

function logFile(paths, gameId) {
  return path.join(paths.logs, `${gameId}.log`);
}

function directorySize(directory) {
  if (!fs.existsSync(directory)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) total += directorySize(entryPath);
    else if (entry.isFile()) total += fs.statSync(entryPath).size;
  }
  return total;
}

module.exports = {
  createPaths,
  directorySize,
  gameDataDirectory,
  gameDirectory,
  gameStatePath,
  logFile,
  runtimeDataDirectory,
  runtimeDirectory,
  versionsDirectory,
};
