'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  resolveRoom: code => ipcRenderer.invoke('lan:resolve-room', code),
  getLocalInfo: () => ipcRenderer.invoke('lan:local-info'),
  copyText: text => ipcRenderer.invoke('app:copy-text', text),
  setFullscreen: enabled => ipcRenderer.invoke('window:set-fullscreen', enabled),
  isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  setDisplayMode: mode => ipcRenderer.invoke('window:set-display-mode', mode),
  getDisplayInfo: () => ipcRenderer.invoke('window:get-display-info'),
  quitGame: () => ipcRenderer.invoke('app:quit'),
  captureGame: () => ipcRenderer.invoke('window:capture-game'),
  getProfile: () => ipcRenderer.invoke('profile:get'),
  setPlayerId: playerId => ipcRenderer.invoke('profile:set-id', playerId),
  setWeaponSkin: (type, skinId) => ipcRenderer.invoke('profile:set-skin', type, skinId),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: settings => ipcRenderer.invoke('settings:set', settings),
  getMatches: limit => ipcRenderer.invoke('profile:matches', limit),
  addMatch: record => ipcRenderer.invoke('profile:add-match', record),
  openPlayerDataFolder: () => ipcRenderer.invoke('profile:open-folder'),
});
