'use strict';

const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const {
  assertLauncherCompatibility,
  fetchSignedJson,
  normalizeCatalog,
  normalizeReleases,
  selectLatestRelease,
} = require('./manifest');
const { downloadFile } = require('./downloader');
const { extractZipSafely } = require('./archive');
const {
  ensureDir,
  readJson,
  safeFileStem,
  writeJsonAtomic,
} = require('./fs-utils');
const {
  createPaths,
  directorySize,
  gameDataDirectory,
  gameStatePath,
  logFile,
  runtimeDataDirectory,
  runtimeDirectory,
  versionsDirectory,
} = require('./paths');
const { compareVersions } = require('./version');

function removeDirectoryInside(rootDirectory, targetDirectory) {
  const root = path.resolve(rootDirectory);
  const target = path.resolve(targetDirectory);
  if (target === root || !target.startsWith(`${root}${path.sep}`)) {
    throw new Error('拒绝删除目标目录之外的路径');
  }
  fs.rmSync(target, { recursive: true, force: true });
}

function releaseCachePath(paths, gameId) {
  return path.join(paths.catalogCache, `releases-${gameId}.json`);
}

function defaultGameState() {
  return {
    schemaVersion: 1,
    selectedVersion: null,
    previousVersion: null,
    versions: {},
    lastLaunchAt: null,
    lastExitCode: null,
  };
}

class GameCenter extends EventEmitter {
  constructor({
    app,
    config,
    launcherVersion,
    fetchImpl = global.fetch,
    spawnImpl = spawn,
    spawnSyncImpl = spawnSync,
  }) {
    super();
    this.app = app;
    this.config = config;
    this.launcherVersion = launcherVersion;
    this.fetchImpl = fetchImpl;
    this.spawnImpl = spawnImpl;
    this.spawnSyncImpl = spawnSyncImpl;
    this.paths = createPaths(app);
    this.settings = {
      schemaVersion: 1,
      catalogUrl: config.catalogUrl,
      autoCheckUpdates: true,
      keepOldVersions: 1,
      ...(readJson(this.paths.settings, {}) || {}),
    };
    this.settings.catalogUrl = process.env.GAME_LAUNCHER_CATALOG_URL
      || this.settings.catalogUrl
      || config.catalogUrl;
    this.catalog = readJson(this.paths.catalogFile, null);
    this.releases = new Map();
    this.activeDownload = null;
    this.activeController = null;
    this.runningGame = null;
    this.catalogError = '';
    this.lastRefreshAt = null;
  }

  emitState() {
    this.emit('state', this.getState());
  }

  readGameState(gameId) {
    return {
      ...defaultGameState(),
      ...(readJson(gameStatePath(this.paths, gameId), {}) || {}),
    };
  }

  writeGameState(gameId, state) {
    writeJsonAtomic(gameStatePath(this.paths, gameId), state);
  }

  async fetchCatalogDocument(url, maximum) {
    return fetchSignedJson(url, this.config, {
      fetchImpl: this.fetchImpl,
      maxBytes: maximum,
    });
  }

  setCatalog(catalog) {
    this.catalog = catalog;
    writeJsonAtomic(this.paths.catalogFile, catalog);
  }

  async refreshCatalog({ includeReleases = true } = {}) {
    const catalogUrl = this.settings.catalogUrl;
    if (!catalogUrl) throw new Error('尚未设置游戏目录地址');
    const rawCatalog = await this.fetchCatalogDocument(
      catalogUrl,
      this.config.maxCatalogBytes
    );
    const catalog = normalizeCatalog(rawCatalog, catalogUrl);
    this.setCatalog(catalog);
    this.releases.clear();
    if (includeReleases) {
      const results = await Promise.allSettled(catalog.games.map(async game => {
        const rawReleases = await this.fetchCatalogDocument(
          game.releasesUrl,
          this.config.maxReleaseBytes
        );
        const normalized = normalizeReleases(
          rawReleases,
          game.releasesUrl,
          game.id,
          catalog.runtimes
        );
        this.releases.set(game.id, normalized);
        writeJsonAtomic(releaseCachePath(this.paths, game.id), normalized);
      }));
      const failures = results.filter(result => result.status === 'rejected');
      if (failures.length && this.releases.size === 0) {
        throw failures[0].reason;
      }
    } else {
      for (const game of catalog.games) {
        const cached = readJson(releaseCachePath(this.paths, game.id), null);
        if (cached) this.releases.set(game.id, cached);
      }
    }
    this.catalogError = '';
    this.lastRefreshAt = new Date().toISOString();
    this.emitState();
    return this.getState();
  }

  loadOfflineData() {
    if (!this.catalog) return;
    for (const game of this.catalog.games || []) {
      const cached = readJson(releaseCachePath(this.paths, game.id), null);
      if (cached) this.releases.set(game.id, cached);
    }
    this.emitState();
  }

  updateSettings(next) {
    const catalogUrl = String(next?.catalogUrl || '').trim();
    if (catalogUrl && !/^https?:\/\//i.test(catalogUrl)
        && !(process.env.GAME_LAUNCHER_ALLOW_FILE_URL === '1' && /^file:/i.test(catalogUrl))) {
      throw new Error('游戏目录地址必须使用 HTTPS');
    }
    this.settings = {
      ...this.settings,
      catalogUrl: catalogUrl || this.settings.catalogUrl,
      autoCheckUpdates: next?.autoCheckUpdates !== false,
      keepOldVersions: Math.max(0, Math.min(5, Number(next?.keepOldVersions) || 0)),
    };
    writeJsonAtomic(this.paths.settings, this.settings);
    this.emitState();
    return this.settings;
  }

  findGame(gameId) {
    return this.catalog?.games?.find(game => game.id === gameId) || null;
  }

  findRelease(gameId, version) {
    const releases = this.releases.get(gameId);
    for (const list of Object.values(releases?.channels || {})) {
      const release = list.find(item => item.version === version);
      if (release) return release;
    }
    return null;
  }

  latestRelease(gameId) {
    const releases = this.releases.get(gameId);
    if (!releases) return null;
    return selectLatestRelease(releases, releases.defaultChannel);
  }

  validateInstalledPackage(versionDirectory, release) {
    const packagePath = path.join(versionDirectory, 'package.json');
    const packageJson = readJson(packagePath, null);
    if (!packageJson || typeof packageJson !== 'object') {
      throw new Error('游戏包缺少有效的 package.json');
    }
    if (release.gameId && packageJson.version
        && compareVersions(packageJson.version, release.version) !== 0) {
      throw new Error('游戏包版本号与版本清单不一致');
    }
    const mainPath = path.resolve(versionDirectory, String(packageJson.main || 'main.js'));
    const root = path.resolve(versionDirectory);
    if (!mainPath.startsWith(`${root}${path.sep}`) || !fs.existsSync(mainPath)) {
      throw new Error('游戏包入口文件不存在');
    }
    const entryRoot = path.resolve(versionDirectory, release.package.entry || '.');
    if (!entryRoot.startsWith(root)) throw new Error('游戏入口目录无效');
    return { packageJson, entryRoot };
  }

  setDownloadProgress(progress) {
    if (!this.activeDownload) return;
    this.activeDownload = {
      ...this.activeDownload,
      ...progress,
    };
    this.emitState();
  }

  cancelDownload() {
    this.activeController?.abort();
    return true;
  }

  backupGameDataIfNeeded(game, previousVersion, nextVersion, state, release) {
    if (!previousVersion || previousVersion === nextVersion) return null;
    const previous = state.versions?.[previousVersion];
    if (!previous || Number(previous.saveSchema) === Number(release.saveSchema)) return null;
    const source = gameDataDirectory(this.app, this.paths, {
      id: game.id,
      dataDirectory: game.dataDirectory || `${game.id}-data`,
      dataLocation: game.dataLocation,
    });
    if (!fs.existsSync(source)) return null;
    const backupRoot = path.join(this.paths.root, 'backups', game.id);
    const destination = path.join(
      backupRoot,
      `${safeFileStem(previousVersion)}-to-${safeFileStem(nextVersion)}-${Date.now()}`
    );
    ensureDir(path.dirname(destination));
    fs.cpSync(source, destination, { recursive: true, errorOnExist: false });
    const backups = fs.readdirSync(backupRoot, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => path.join(backupRoot, entry.name))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const oldBackup of backups.slice(3)) {
      removeDirectoryInside(backupRoot, oldBackup);
    }
    return destination;
  }

  async installVersion(gameId, version) {
    if (this.activeDownload) throw new Error('已有下载任务正在进行');
    const game = this.findGame(gameId);
    const release = this.findRelease(gameId, version);
    if (!game || !release) throw new Error('找不到对应游戏版本');
    assertLauncherCompatibility(release, this.launcherVersion);
    const versionsRoot = versionsDirectory(this.paths, gameId);
    const finalDirectory = path.join(versionsRoot, version);
    if (fs.existsSync(finalDirectory)) return this.getState();

    const downloadDirectory = path.join(this.paths.downloads, gameId);
    const archivePath = path.join(
      downloadDirectory,
      `${safeFileStem(gameId)}-${safeFileStem(version)}.zip`
    );
    const stagingDirectory = path.join(
      versionsRoot,
      `.staging-${safeFileStem(version)}-${process.pid}-${Date.now()}`
    );
    this.activeController = new AbortController();
    this.activeDownload = {
      gameId,
      version,
      phase: 'download',
      received: 0,
      total: release.package.size,
      percent: 0,
      message: '正在下载游戏本体',
    };
    this.emitState();
    try {
      await downloadFile(release.package.url, archivePath, {
        expectedSize: release.package.size,
        sha256: release.package.sha256,
        fetchImpl: this.fetchImpl,
        signal: this.activeController.signal,
        segmented: true,
        onProgress: progress => {
          if (!this.activeDownload) return;
          this.activeDownload.received = progress.received;
          this.activeDownload.total = progress.total;
          this.activeDownload.percent = progress.percent;
          this.setDownloadProgress({});
        },
      });
      this.activeDownload.phase = 'extract';
      this.activeDownload.message = '正在校验并解压游戏';
      this.emitState();
      ensureDir(versionsRoot);
      removeDirectoryInside(versionsRoot, stagingDirectory);
      extractZipSafely(archivePath, stagingDirectory);
      this.validateInstalledPackage(stagingDirectory, release);
      if (fs.existsSync(finalDirectory)) {
        removeDirectoryInside(versionsRoot, finalDirectory);
      }
      fs.renameSync(stagingDirectory, finalDirectory);

      const state = this.readGameState(gameId);
      const previousSelectedVersion = state.selectedVersion || null;
      const backupDirectory = this.backupGameDataIfNeeded(
        game,
        previousSelectedVersion,
        version,
        state,
        release
      );
      state.previousVersion = state.selectedVersion || null;
      state.selectedVersion = version;
      state.versions[version] = {
        version,
        installedAt: new Date().toISOString(),
        size: release.package.size,
        runtime: release.runtime,
        saveSchema: release.saveSchema,
        releaseNotes: release.releaseNotes,
      };
      if (backupDirectory) state.lastDataBackup = backupDirectory;
      this.writeGameState(gameId, state);
      this.cleanupOldVersions(gameId);
      this.activeDownload = null;
      this.activeController = null;
      this.emitState();
      return this.getState();
    } catch (error) {
      if (fs.existsSync(stagingDirectory)) {
        removeDirectoryInside(versionsRoot, stagingDirectory);
      }
      this.activeDownload = null;
      this.activeController = null;
      this.emitState();
      throw error;
    }
  }

  async downloadLauncherUpdate() {
    const update = this.catalog?.launcher;
    if (!update || compareVersions(update.version, this.launcherVersion) <= 0) {
      throw new Error('启动器已经是最新版本');
    }
    if (this.activeDownload) throw new Error('已有下载任务正在进行');
    const destination = path.join(
      this.paths.downloads,
      `ygh-launcher-${safeFileStem(update.version)}-setup.exe`
    );
    this.activeController = new AbortController();
    this.activeDownload = {
      kind: 'launcher',
      gameId: null,
      version: update.version,
      phase: 'download',
      received: 0,
      total: update.package.size,
      percent: 0,
      message: '正在下载启动器更新',
    };
    this.emitState();
    try {
      const result = await downloadFile(update.package.url, destination, {
        expectedSize: update.package.size,
        sha256: update.package.sha256,
        fetchImpl: this.fetchImpl,
        signal: this.activeController.signal,
        segmented: true,
        onProgress: progress => {
          if (!this.activeDownload) return;
          this.activeDownload.received = progress.received;
          this.activeDownload.total = progress.total;
          this.activeDownload.percent = progress.percent;
          this.setDownloadProgress({});
        },
      });
      this.activeDownload = null;
      this.activeController = null;
      this.emitState();
      return { ...result, version: update.version };
    } catch (error) {
      this.activeDownload = null;
      this.activeController = null;
      this.emitState();
      throw error;
    }
  }

  runtimeDescriptor(runtimeId) {
    return this.catalog?.runtimes?.[runtimeId] || null;
  }

  async ensureExternalRuntime(runtimeId) {
    const directory = runtimeDirectory(this.paths, runtimeId);
    const metadataPath = path.join(directory, 'runtime.json');
    const existing = readJson(metadataPath, null);
    if (existing?.executable && fs.existsSync(path.join(directory, existing.executable))) {
      return path.join(directory, existing.executable);
    }
    const descriptor = this.runtimeDescriptor(runtimeId);
    if (!descriptor || descriptor.bundled) return null;
    if (!this.config.allowRemoteRuntimeDownload) {
      throw new Error('启动器已禁止下载额外 Electron 运行时');
    }
    if (!descriptor.url || !descriptor.size || !descriptor.sha256) {
      throw new Error('运行时下载信息不完整');
    }
    const archivePath = path.join(
      this.paths.downloads,
      'runtimes',
      `${safeFileStem(runtimeId)}.zip`
    );
    const staging = `${directory}.staging-${process.pid}-${Date.now()}`;
    const runtimesRoot = this.paths.runtimes;
    this.activeDownload = {
      gameId: null,
      runtimeId,
      phase: 'download',
      received: 0,
      total: descriptor.size,
      percent: 0,
      message: '正在下载 Electron 运行时',
    };
    this.activeController = new AbortController();
    this.emitState();
    try {
      await downloadFile(descriptor.url, archivePath, {
        expectedSize: descriptor.size,
        sha256: descriptor.sha256,
        fetchImpl: this.fetchImpl,
        signal: this.activeController.signal,
        segmented: true,
        onProgress: progress => {
          if (!this.activeDownload) return;
          this.activeDownload.received = progress.received;
          this.activeDownload.total = progress.total;
          this.activeDownload.percent = progress.percent;
          this.setDownloadProgress({});
        },
      });
      this.activeDownload.phase = 'extract';
      this.activeDownload.message = '正在解压 Electron 运行时';
      this.emitState();
      removeDirectoryInside(runtimesRoot, staging);
      extractZipSafely(archivePath, staging);
      const candidates = [];
      const walk = (directory, depth) => {
        if (depth > 2) return;
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
          const entryPath = path.join(directory, entry.name);
          if (entry.isFile() && entry.name.toLowerCase() === 'electron.exe') {
            candidates.push(path.relative(staging, entryPath));
          } else if (entry.isDirectory()) {
            walk(entryPath, depth + 1);
          }
        }
      };
      walk(staging, 0);
      if (!candidates.length) throw new Error('运行时压缩包中未找到 electron.exe');
      writeJsonAtomic(path.join(staging, 'runtime.json'), {
        schemaVersion: 1,
        id: runtimeId,
        executable: candidates[0],
        installedAt: new Date().toISOString(),
      });
      if (fs.existsSync(directory)) removeDirectoryInside(runtimesRoot, directory);
      fs.renameSync(staging, directory);
      this.activeDownload = null;
      this.activeController = null;
      this.emitState();
      return path.join(directory, candidates[0]);
    } catch (error) {
      if (fs.existsSync(staging)) removeDirectoryInside(runtimesRoot, staging);
      this.activeDownload = null;
      this.activeController = null;
      this.emitState();
      throw error;
    }
  }

  isBundledRuntime(runtimeId) {
    if (runtimeId === 'bundled' || runtimeId === this.config.bundledRuntime) return true;
    return !!this.runtimeDescriptor(runtimeId)?.bundled;
  }

  launcherEntryPath() {
    return path.join(__dirname, '..', 'main.js');
  }

  async launchGame(gameId, requestedVersion = null) {
    if (this.runningGame) throw new Error('V1 同时只能运行一个游戏');
    const game = this.findGame(gameId);
    const state = this.readGameState(gameId);
    const version = requestedVersion || state.selectedVersion;
    if (!game || !version || !state.versions?.[version]) {
      throw new Error('该游戏尚未安装');
    }
    const versionDirectory = path.join(versionsDirectory(this.paths, gameId), version);
    const metadata = state.versions[version];
    const release = this.findRelease(gameId, version) || {
      version,
      gameId,
      runtime: metadata.runtime || 'bundled',
      package: { entry: '.' },
    };
    if (!fs.existsSync(versionDirectory)) throw new Error('游戏版本目录不存在');
    const { packageJson } = this.validateInstalledPackage(versionDirectory, release);
    const dataDirectory = ensureDir(gameDataDirectory(this.app, this.paths, {
      id: gameId,
      dataDirectory: game.dataDirectory || `${gameId}-data`,
      dataLocation: game.dataLocation,
    }));
    const runtimeData = runtimeDataDirectory(this.paths, gameId);
    const environment = {
      ...process.env,
      GAME_LAUNCHER: '1',
      GAME_LAUNCHER_VERSION: this.launcherVersion,
      GAME_ID: gameId,
      GAME_VERSION: version,
      GAME_ROOT: versionDirectory,
      GAME_DATA_DIR: dataDirectory,
      GAME_RUNTIME_DATA_DIR: runtimeData,
      HEROES_DUEL_GAME_ROOT: versionDirectory,
    };
    let executable;
    let args;
    const runtimeId = release.runtime || metadata.runtime || 'bundled';
    if (this.isBundledRuntime(runtimeId)) {
      executable = process.execPath;
      args = [];
      if (!this.app.isPackaged) args.push(this.launcherEntryPath());
      args.push(
        `--game-host=${versionDirectory}`,
        `--game-id=${gameId}`,
        `--game-version=${version}`,
        `--user-data-dir=${runtimeData}`
      );
    } else {
      executable = await this.ensureExternalRuntime(runtimeId);
      args = [
        versionDirectory,
        `--user-data-dir=${runtimeData}`,
      ];
    }
    if (!executable) throw new Error('无法解析游戏运行时');
    if (!fs.existsSync(path.join(versionDirectory, String(packageJson.main || 'main.js')))) {
      throw new Error('游戏入口不存在');
    }
    const logPath = logFile(this.paths, gameId);
    const logFd = fs.openSync(logPath, 'a');
    const child = this.spawnImpl(executable, args, {
      cwd: versionDirectory,
      env: environment,
      stdio: ['ignore', logFd, logFd],
      windowsHide: false,
    });
    fs.closeSync(logFd);
    this.runningGame = {
      gameId,
      version,
      processId: child.pid,
      startedAt: new Date().toISOString(),
    };
    state.selectedVersion = version;
    state.lastLaunchAt = this.runningGame.startedAt;
    this.writeGameState(gameId, state);
    child.once('error', error => {
      this.emit('game-error', { gameId, message: error.message });
    });
    child.once('exit', (code, signal) => {
      const latest = this.readGameState(gameId);
      latest.lastExitCode = code;
      if (code && latest.previousVersion && latest.versions?.[latest.previousVersion]) {
        latest.failedVersion = version;
      }
      this.writeGameState(gameId, latest);
      this.runningGame = null;
      this.emit('game-exit', {
        gameId,
        version,
        code,
        signal,
        canRollback: !!latest.previousVersion
          && latest.previousVersion !== version
          && !!latest.versions?.[latest.previousVersion],
      });
      this.emitState();
    });
    this.emitState();
    return this.runningGame;
  }

  stopGame() {
    const running = this.runningGame;
    if (!running) return false;
    if (process.platform === 'win32') {
      this.spawnSyncImpl('taskkill.exe', ['/PID', String(running.processId), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      try { process.kill(running.processId, 'SIGTERM'); } catch {}
    }
    return true;
  }

  rollbackGame(gameId) {
    if (this.runningGame) throw new Error('请先退出正在运行的游戏');
    const state = this.readGameState(gameId);
    if (!state.previousVersion || !state.versions?.[state.previousVersion]) {
      throw new Error('没有可以回退的版本');
    }
    const failed = state.selectedVersion;
    state.selectedVersion = state.previousVersion;
    state.previousVersion = failed;
    this.writeGameState(gameId, state);
    this.emitState();
    return this.getState();
  }

  selectVersion(gameId, version) {
    if (this.runningGame?.gameId === gameId) throw new Error('游戏运行期间不能切换版本');
    const state = this.readGameState(gameId);
    if (!state.versions?.[version]) throw new Error('该版本尚未安装');
    if (state.selectedVersion && state.selectedVersion !== version) {
      state.previousVersion = state.selectedVersion;
    }
    state.selectedVersion = version;
    this.writeGameState(gameId, state);
    this.emitState();
    return this.getState();
  }

  uninstallVersion(gameId, version) {
    if (this.runningGame?.gameId === gameId) throw new Error('请先退出正在运行的游戏');
    const state = this.readGameState(gameId);
    if (!state.versions?.[version]) return this.getState();
    const root = versionsDirectory(this.paths, gameId);
    removeDirectoryInside(root, path.join(root, version));
    delete state.versions[version];
    if (state.selectedVersion === version) {
      state.selectedVersion = state.previousVersion && state.versions[state.previousVersion]
        ? state.previousVersion
        : Object.keys(state.versions).sort((a, b) => -compareVersions(a, b))[0] || null;
    }
    if (state.previousVersion === version) state.previousVersion = null;
    this.writeGameState(gameId, state);
    this.emitState();
    return this.getState();
  }

  cleanupOldVersions(gameId) {
    if (this.runningGame?.gameId === gameId) return;
    const state = this.readGameState(gameId);
    const keep = new Set([state.selectedVersion, state.previousVersion].filter(Boolean));
    const extraAllowed = Math.max(0, Number(this.settings.keepOldVersions) || 0);
    const extras = Object.keys(state.versions)
      .filter(version => !keep.has(version))
      .sort((a, b) => compareVersions(b, a))
      .slice(extraAllowed);
    const root = versionsDirectory(this.paths, gameId);
    for (const version of extras) {
      removeDirectoryInside(root, path.join(root, version));
      delete state.versions[version];
    }
    this.writeGameState(gameId, state);
  }

  getState() {
    const games = (this.catalog?.games || []).map(game => {
      const releases = this.releases.get(game.id) || null;
      const latest = this.latestRelease(game.id);
      const gameState = this.readGameState(game.id);
      const installedVersions = Object.keys(gameState.versions || {})
        .filter(version => fs.existsSync(
          path.join(versionsDirectory(this.paths, game.id), version)
        ))
        .sort((a, b) => -compareVersions(a, b))
        .map(version => ({
          ...gameState.versions[version],
          selected: gameState.selectedVersion === version,
          sizeOnDisk: directorySize(path.join(
            versionsDirectory(this.paths, game.id),
            version
          )),
        }));
      return {
        ...game,
        latestVersion: latest?.version || null,
        latestRelease: latest ? {
          version: latest.version,
          size: latest.package.size,
          releaseNotes: latest.releaseNotes,
          releasedAt: latest.releasedAt,
          runtime: latest.runtime,
        } : null,
        selectedVersion: gameState.selectedVersion,
        previousVersion: gameState.previousVersion,
        installedVersions,
        updateAvailable: !!latest
          && !!gameState.selectedVersion
          && compareVersions(latest.version, gameState.selectedVersion) > 0,
        installed: installedVersions.length > 0,
      };
    });
    return {
      launcherVersion: this.launcherVersion,
      catalogUrl: this.settings.catalogUrl,
      catalogUpdatedAt: this.lastRefreshAt,
      catalogError: this.catalogError,
      launcherUpdate: this.catalog?.launcher
        ? {
          ...this.catalog.launcher,
          available: compareVersions(
            this.catalog.launcher.version,
            this.launcherVersion
          ) > 0,
        }
        : null,
      games,
      activeDownload: this.activeDownload,
      runningGame: this.runningGame,
      paths: {
        root: this.paths.root,
        logs: this.paths.logs,
        downloads: this.paths.downloads,
      },
      settings: this.settings,
    };
  }
}

module.exports = {
  GameCenter,
  releaseCachePath,
  removeDirectoryInside,
};
