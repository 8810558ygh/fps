'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcherAPI', {
  getState: () => ipcRenderer.invoke('launcher:get-state'),
  refresh: () => ipcRenderer.invoke('launcher:refresh'),
  install: (gameId, version) => ipcRenderer.invoke('launcher:install', gameId, version),
  cancelDownload: () => ipcRenderer.invoke('launcher:cancel-download'),
  launch: (gameId, version) => ipcRenderer.invoke('launcher:launch', gameId, version),
  stop: () => ipcRenderer.invoke('launcher:stop'),
  rollback: gameId => ipcRenderer.invoke('launcher:rollback', gameId),
  selectVersion: (gameId, version) => ipcRenderer.invoke(
    'launcher:select-version',
    gameId,
    version
  ),
  uninstallVersion: (gameId, version) => ipcRenderer.invoke(
    'launcher:uninstall-version',
    gameId,
    version
  ),
  updateSettings: settings => ipcRenderer.invoke('launcher:update-settings', settings),
  downloadLauncherUpdate: () => ipcRenderer.invoke('launcher:download-update'),
  openFolder: target => ipcRenderer.invoke('launcher:open-folder', target),
  onState: callback => ipcRenderer.on('launcher:state', (_event, state) => callback(state)),
  onGameExit: callback => ipcRenderer.on('launcher:game-exit', (_event, payload) => callback(payload)),
  onGameError: callback => ipcRenderer.on('launcher:game-error', (_event, payload) => callback(payload)),
});
