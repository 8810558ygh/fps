'use strict';

const { app, BrowserWindow, Menu, ipcMain, net, shell } = require('electron');
const fs = require('fs');
const path = require('path');

function commandLineValue(prefix) {
  const argument = process.argv.find(value => value.startsWith(`${prefix}=`));
  return argument ? argument.slice(prefix.length + 1) : '';
}

const gameHostRoot = commandLineValue('--game-host');
if (gameHostRoot) {
  const { startGameHost } = require('./lib/game-host');
  startGameHost(gameHostRoot);
} else {
  runLauncher();
}

function loadConfig() {
  const configPath = path.join(__dirname, 'config.json');
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  config.catalogUrl = process.env.GAME_LAUNCHER_CATALOG_URL || config.catalogUrl;
  if (process.env.GAME_LAUNCHER_ALLOW_UNSIGNED === '1') config.allowUnsigned = true;
  const publicKeyPath = process.env.GAME_LAUNCHER_PUBLIC_KEY
    || path.join(__dirname, 'security', 'public-key.pem');
  try {
    config.publicKeyPem = fs.readFileSync(publicKeyPath, 'utf8');
    config.allowUnsigned = false;
  } catch {
    config.publicKeyPem = '';
  }
  return config;
}

function runLauncher() {
  const { GameCenter } = require('./lib/game-center');
  let center = null;
  let mainWindow = null;
  let quitting = false;

  function sendState(state) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('launcher:state', state);
    }
  }

  async function createWindow() {
    const config = loadConfig();
    center = new GameCenter({
      app,
      config,
      launcherVersion: config.launcherVersion || '1.0.0',
      fetchImpl: (url, init) => net.fetch(url, init),
    });
    center.on('state', sendState);
    center.on('game-error', payload => {
      mainWindow?.webContents.send('launcher:game-error', payload);
    });
    center.on('game-exit', payload => {
      mainWindow?.webContents.send('launcher:game-exit', payload);
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });

    mainWindow = new BrowserWindow({
      width: 1180,
      height: 760,
      minWidth: 900,
      minHeight: 620,
      backgroundColor: '#08111b',
      title: 'ygh启动器',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    Menu.setApplicationMenu(null);
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    mainWindow.loadFile(path.join(__dirname, 'index.html'));
    mainWindow.on('closed', () => {
      mainWindow = null;
    });

    center.loadOfflineData();
    center.refreshCatalog().catch(error => {
      center.catalogError = error.message || '检查更新失败';
      center.emitState();
    });
  }

  ipcMain.handle('launcher:get-state', () => center?.getState() || null);
  ipcMain.handle('launcher:refresh', async () => {
    try {
      return await center.refreshCatalog();
    } catch (error) {
      center.catalogError = error.message || '检查更新失败';
      center.emitState();
      throw error;
    }
  });
  ipcMain.handle('launcher:install', (_event, gameId, version) => (
    center.installVersion(String(gameId || ''), String(version || ''))
  ));
  ipcMain.handle('launcher:cancel-download', () => center.cancelDownload());
  ipcMain.handle('launcher:launch', (_event, gameId, version) => (
    center.launchGame(String(gameId || ''), version ? String(version) : null)
  ));
  ipcMain.handle('launcher:stop', () => center.stopGame());
  ipcMain.handle('launcher:rollback', (_event, gameId) => (
    center.rollbackGame(String(gameId || ''))
  ));
  ipcMain.handle('launcher:select-version', (_event, gameId, version) => (
    center.selectVersion(String(gameId || ''), String(version || ''))
  ));
  ipcMain.handle('launcher:uninstall-version', (_event, gameId, version) => (
    center.uninstallVersion(String(gameId || ''), String(version || ''))
  ));
  ipcMain.handle('launcher:update-settings', (_event, settings) => (
    center.updateSettings(settings)
  ));
  ipcMain.handle('launcher:download-update', async () => {
    const result = await center.downloadLauncherUpdate();
    const error = await shell.openPath(result.path);
    return { ...result, opened: !error, openError: error || '' };
  });
  ipcMain.handle('launcher:open-folder', async (_event, target) => {
    const allowed = {
      root: center.paths.root,
      downloads: center.paths.downloads,
      logs: center.paths.logs,
      games: center.paths.games,
    };
    const directory = allowed[String(target || '')];
    if (!directory) return { ok: false, message: '目录类型无效' };
    fs.mkdirSync(directory, { recursive: true });
    const error = await shell.openPath(directory);
    return { ok: !error, message: error || '' };
  });

  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      if (!mainWindow) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    });
    app.whenReady().then(createWindow).catch(error => {
      console.error('[launcher] startup failed:', error);
      app.exit(1);
    });
  }
  app.on('before-quit', () => {
    quitting = true;
    if (center?.runningGame) center.stopGame();
  });
  app.on('window-all-closed', () => {
    if (!quitting) app.quit();
  });
}
