'use strict';

const { app, BrowserWindow, ipcMain, Menu, shell, session, clipboard } = require('electron');
const path = require('path');
const net = require('net');
const dgram = require('dgram');
const http = require('http');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');

const DISCOVERY_PORT = 41234;
const DISCOVERY_MAGIC = 'HEROES_DUEL_LAN_V1';
const PROFILE_SCHEMA_VERSION = 1;
const MAX_MATCH_HISTORY = 500;

let mainWindow = null;
let desiredDisplayMode = 'fullscreen';
let serverProcess = null;
let serverPort = 0;
let discoverySocket = null;
let broadcastSocket = null;
let broadcastTimer = null;
let shuttingDown = false;
let playerDataDirectory = '';
let profileRecord = null;
let matchHistoryRecord = null;
let settingsRecord = null;
let profileWasCreated = false;

const discoveredRooms = new Map();

function writeJsonAtomic(filePath, value) {
  const temporaryPath = `${filePath}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporaryPath, filePath);
}

function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function normalizePlayerId(value) {
  const cleaned = String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return Array.from(cleaned).slice(0, 20).join('');
}

function defaultPlayerId() {
  return `玩家${Math.floor(1000 + Math.random() * 9000)}`;
}

function sanitizeSkins(value) {
  const result = {};
  if (!value || typeof value !== 'object') return result;
  for (const type of ['rifle', 'revolver', 'sniper', 'shotgun', 'odin', 'knife', 'smoke', 'flash', 'medkit']) {
    const id = String(value[type] || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    if (id) result[type] = id;
  }
  return result;
}

function executableDataDirectory() {
  if (process.env.GAME_DATA_DIR) {
    return path.resolve(process.env.GAME_DATA_DIR);
  }
  if (process.env.HEROES_DUEL_DATA_DIR) {
    return path.resolve(process.env.HEROES_DUEL_DATA_DIR);
  }
  return path.join(app.getPath('documents'), '双雄对决资料');
}

function restoreLegacyPlayerData(preferredDirectory) {
  const preferredProfile = path.join(preferredDirectory, 'profile.json');
  if (fs.existsSync(preferredProfile)) return preferredDirectory;

  const executableDirectory = path.dirname(process.execPath);
  const executableParent = path.dirname(executableDirectory);
  const candidates = [
    path.join(executableDirectory, '双雄对决资料'),
    path.join(executableParent, '双雄对决资料'),
    path.join(path.resolve(__dirname, '..'), '双雄对决资料'),
    path.join(os.homedir(), '双雄对决资料'),
    path.join(os.tmpdir(), 'heroes-duel-data-preserve'),
    path.join(app.getPath('userData'), '双雄对决资料'),
  ];
  const valid = candidates
    .filter((directory, index) => candidates.indexOf(directory) === index)
    .map(directory => ({
      directory,
      profile: path.join(directory, 'profile.json'),
    }))
    .filter(candidate => fs.existsSync(candidate.profile))
    .sort((a, b) => fs.statSync(b.profile).mtimeMs - fs.statSync(a.profile).mtimeMs);
  if (!valid.length) return preferredDirectory;

  try {
    fs.mkdirSync(preferredDirectory, { recursive: true });
    fs.cpSync(valid[0].directory, preferredDirectory, {
      recursive: true,
      force: false,
      errorOnExist: false,
    });
  } catch (error) {
    console.warn('[profile] failed to restore legacy data:', error.message);
  }
  return preferredDirectory;
}

function initializePlayerData() {
  const preferredDirectory = restoreLegacyPlayerData(executableDataDirectory());

  try {
    fs.mkdirSync(preferredDirectory, { recursive: true });
    playerDataDirectory = preferredDirectory;
  } catch (error) {
    throw new Error(`无法在游戏目录创建资料文件夹：${preferredDirectory}`);
  }

  const profilePath = path.join(playerDataDirectory, 'profile.json');
  const matchesPath = path.join(playerDataDirectory, 'matches.json');
  const settingsPath = path.join(playerDataDirectory, 'settings.json');
  const readmePath = path.join(playerDataDirectory, '说明.txt');
  const now = new Date().toISOString();

  let createdProfile = false;
  const loadedProfile = readJsonFile(profilePath, null);
  if (loadedProfile && normalizePlayerId(loadedProfile.playerId)) {
    profileRecord = {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      playerKey: String(loadedProfile.playerKey || crypto.randomUUID()),
      playerId: normalizePlayerId(loadedProfile.playerId),
      skins: sanitizeSkins(loadedProfile.skins),
      createdAt: loadedProfile.createdAt || now,
      updatedAt: loadedProfile.updatedAt || now,
    };
  } else {
    createdProfile = true;
    profileRecord = {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      playerKey: crypto.randomUUID(),
      playerId: defaultPlayerId(),
      skins: { knife: 'default' },
      createdAt: now,
      updatedAt: now,
    };
  }
  writeJsonAtomic(profilePath, profileRecord);

  const loadedMatches = readJsonFile(matchesPath, null);
  matchHistoryRecord = {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    matches: Array.isArray(loadedMatches?.matches)
      ? loadedMatches.matches.slice(-MAX_MATCH_HISTORY)
      : [],
  };
  writeJsonAtomic(matchesPath, matchHistoryRecord);

  settingsRecord = readJsonFile(settingsPath, null);
  if (!settingsRecord || typeof settingsRecord !== 'object' || Array.isArray(settingsRecord)) {
    settingsRecord = {
      schemaVersion: 1,
      settings: null,
      updatedAt: now,
    };
    writeJsonAtomic(settingsPath, settingsRecord);
  }

  fs.writeFileSync(readmePath, [
    '《双雄对决》玩家资料文件夹',
    '',
    'profile.json：玩家 ID、武器皮肤等个人资料。',
    'matches.json：最近的局域网比赛战绩，最多保留 500 场。',
    '',
    '这个文件夹位于游戏 EXE 同目录，方便移动和备份。',
    '移动游戏时请连“双雄对决资料”文件夹一起移动。',
    '卸载游戏前请先备份这个文件夹，避免被安装程序删除。',
    '游戏内可在“设置 → 玩家资料”修改 ID 并查看战绩。',
    '关闭游戏后再手动编辑 JSON 文件，避免写入冲突。',
    '',
  ].join('\r\n'), 'utf8');

  fs.writeFileSync(readmePath, [
    '《双雄对决》玩家资料文件夹',
    '',
    'profile.json：玩家 ID、武器皮肤等个人资料。',
    'matches.json：最近的联机比赛战绩，最多保留 500 场。',
    'settings.json：游戏设置。',
    '',
    '正式安装版固定从 Windows 用户“文档”目录读取资料。',
    '游戏升级、覆盖安装或重新安装不会删除这里的资料。',
    '这是个人资料唯一使用的目录，不再额外生成备份副本。',
    '关闭游戏后再手动编辑 JSON 文件，避免写入冲突。',
    '',
  ].join('\r\n'), 'utf8');

  return { createdProfile };
}

function playerProfilePayload(isNew = false) {
  return {
    id: profileRecord.playerId,
    playerKey: profileRecord.playerKey,
    directory: playerDataDirectory,
    isNew,
    electron: true,
    skins: sanitizeSkins(profileRecord.skins),
  };
}

function updatePlayerId(value) {
  const id = normalizePlayerId(value);
  if (!id) return { ok: false, message: '玩家 ID 不能为空' };
  if (id.length > 20) return { ok: false, message: '玩家 ID 不能超过 20 个字符' };
  profileRecord.playerId = id;
  profileRecord.updatedAt = new Date().toISOString();
  writeJsonAtomic(path.join(playerDataDirectory, 'profile.json'), profileRecord);
  return { ok: true, profile: playerProfilePayload(false) };
}

function updatePlayerSkin(typeValue, skinValue) {
  const type = String(typeValue || '').replace(/[^a-z]/g, '').slice(0, 24);
  const skinId = String(skinValue || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  if (!type || !skinId) return { ok: false, message: '皮肤数据无效' };
  profileRecord.skins = sanitizeSkins({
    ...(profileRecord.skins || {}),
    [type]: skinId,
  });
  profileRecord.updatedAt = new Date().toISOString();
  writeJsonAtomic(path.join(playerDataDirectory, 'profile.json'), profileRecord);
  return { ok: true, profile: playerProfilePayload(false) };
}

function updateSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, message: '设置数据无效' };
  }
  const serialized = JSON.stringify(value);
  if (!serialized || Buffer.byteLength(serialized, 'utf8') > 1024 * 1024) {
    return { ok: false, message: '设置数据过大' };
  }
  const parsed = JSON.parse(serialized);
  settingsRecord = {
    schemaVersion: 1,
    settings: parsed,
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(path.join(playerDataDirectory, 'settings.json'), settingsRecord);
  return { ok: true };
}

function appendMatchHistory(record) {
  if (!record || typeof record !== 'object') {
    return { ok: false, message: '战绩数据无效' };
  }

  const matchId = String(record.matchId || '').slice(0, 80);
  if (matchId && matchHistoryRecord.matches.some(match => match.matchId === matchId)) {
    return { ok: true, duplicate: true };
  }

  const result = ['win', 'loss', 'draw'].includes(record.result)
    ? record.result
    : 'draw';
  const mode = ['team', 'survival', 'ffa', 'mutation'].includes(record.mode)
    ? record.mode
    : 'team';
  const team = ['blue', 'red'].includes(record.team) ? record.team : null;
  const numeric = (value, max) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, Math.min(max, Math.round(parsed))) : 0;
  };
  const playedAt = Number.isFinite(Date.parse(record.playedAt))
    ? new Date(record.playedAt).toISOString()
    : new Date().toISOString();
  const playerRows = Array.isArray(record.players)
    ? record.players.slice(0, 20).map(player => ({
        id: String(player?.id || '').slice(0, 80),
        name: normalizePlayerId(player?.name) || '玩家',
        team: ['blue', 'red'].includes(player?.team) ? player.team : null,
        kills: numeric(player?.kills, 99999),
        deaths: numeric(player?.deaths, 99999),
        assists: numeric(player?.assists, 99999),
        energy: numeric(player?.energy, 999),
        wins: numeric(player?.wins, 999),
        losses: numeric(player?.losses, 999),
        byes: numeric(player?.byes, 999),
        eliminated: !!player?.eliminated,
        eliminatedRound: player?.eliminatedRound
          ? numeric(player.eliminatedRound, 999)
          : null,
      }))
    : [];
  const rankingSource = Array.isArray(record.ranking)
    ? record.ranking
    : playerRows;
  const ranking = rankingSource.slice(0, 20).map((player, index) => ({
    id: String(player?.id || '').slice(0, 80),
    name: normalizePlayerId(player?.name) || '玩家',
    kills: numeric(player?.kills, 99999),
    deaths: numeric(player?.deaths, 99999),
    assists: mode === 'ffa' || mode === 'mutation' ? 0 : numeric(player?.assists, 99999),
    energy: mode === 'mutation' ? numeric(player?.energy, 999) : null,
    wins: mode === 'mutation' ? numeric(player?.wins, 999) : null,
    losses: mode === 'mutation' ? numeric(player?.losses, 999) : null,
    byes: mode === 'mutation' ? numeric(player?.byes, 999) : null,
    eliminated: mode === 'mutation' ? !!player?.eliminated : false,
    eliminatedRound: mode === 'mutation' && player?.eliminatedRound
      ? numeric(player.eliminatedRound, 999)
      : null,
    rank: numeric(player?.rank, 999) || index + 1,
  }));

  const match = {
    matchId: matchId || crypto.randomUUID(),
    mode,
    playedAt,
    playerId: normalizePlayerId(record.playerId) || profileRecord.playerId,
    selfId: String(record.selfId || '').slice(0, 80) || null,
    mapId: String(record.mapId || 'unknown').slice(0, 40),
    team,
    result,
    blueScore: numeric(record.blueScore, 999),
    redScore: numeric(record.redScore, 999),
    winnerTeam: ['blue', 'red'].includes(record.winnerTeam)
      ? record.winnerTeam
      : null,
    players: playerRows,
    ranking,
    finishReason: (
      (mode === 'ffa' && ['killTarget', 'timeout'].includes(record.finishReason))
      || (mode === 'mutation' && ['lastAlive', 'allEliminated', 'timeout'].includes(record.finishReason))
    )
      ? record.finishReason
      : null,
    winnerId: String(record.winnerId || '').slice(0, 80) || null,
    rounds: numeric(record.rounds, 999),
    kills: numeric(record.kills, 99999),
    deaths: numeric(record.deaths, 99999),
    assists: numeric(record.assists, 99999),
    damage: numeric(record.damage, 99999999),
    durationSeconds: numeric(record.durationSeconds, 86400),
    energy: mode === 'mutation' ? numeric(record.energy, 999) : null,
    wins: mode === 'mutation' ? numeric(record.wins, 999) : null,
    losses: mode === 'mutation' ? numeric(record.losses, 999) : null,
    byes: mode === 'mutation' ? numeric(record.byes, 999) : null,
    eliminatedRound: mode === 'mutation' && record.eliminatedRound
      ? numeric(record.eliminatedRound, 999)
      : null,
    eliminated: mode === 'mutation' ? !!record.eliminated : false,
  };

  matchHistoryRecord.matches.push(match);
  matchHistoryRecord.matches = matchHistoryRecord.matches.slice(-MAX_MATCH_HISTORY);
  writeJsonAtomic(path.join(playerDataDirectory, 'matches.json'), matchHistoryRecord);
  return { ok: true, match };
}

function findFreePort(preferredPort = 0) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', error => {
      if (preferredPort && error.code === 'EADDRINUSE') {
        findFreePort(0).then(resolve, reject);
        return;
      }
      reject(error);
    });
    probe.listen(preferredPort, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

function waitForHealth(port, timeoutMs = 15000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (shuttingDown) return reject(new Error('Application is closing'));
      const req = http.get({
        host: '127.0.0.1',
        port,
        path: '/api/health',
        timeout: 1000,
      }, res => {
        res.resume();
        if (res.statusCode === 200) resolve();
        else retry();
      });
      req.on('timeout', () => req.destroy());
      req.on('error', retry);
    };
    const retry = () => {
      if (Date.now() - startedAt >= timeoutMs) {
        reject(new Error('Embedded server did not start'));
        return;
      }
      setTimeout(check, 150);
    };
    check();
  });
}

async function startEmbeddedServer() {
  // 自动化测试会在同一台电脑启动多个实例，使用随机端口避免争抢 8090。
  serverPort = await findFreePort(process.env.HEROES_DUEL_E2E === '1' ? 0 : 8090);
  const externalGameRoot = process.env.HEROES_DUEL_GAME_ROOT
    ? path.resolve(process.env.HEROES_DUEL_GAME_ROOT)
    : '';
  const appRoot = externalGameRoot || app.getAppPath();
  const serverScript = externalGameRoot
    ? path.join(externalGameRoot, 'server', 'index.js')
    : (app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'server', 'index.js')
      : path.join(appRoot, 'server', 'index.js'));

  serverProcess = spawn(process.execPath, [serverScript], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: String(serverPort),
      HEROES_DUEL_ROOT: appRoot,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProcess.stdout.on('data', data => {
    console.log('[embedded-server]', data.toString().trim());
  });
  serverProcess.stderr.on('data', data => {
    console.error('[embedded-server]', data.toString().trim());
  });
  serverProcess.on('exit', () => {
    serverProcess = null;
  });

  await waitForHealth(serverPort);
}

function lanHttpUrls() {
  const virtualAdapter = /vEthernet|VirtualBox|VMware|Hyper-V|Loopback|TAP|Tailscale|ZeroTier|GameViewer/i;
  const addresses = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal || entry.address.startsWith('169.254.')) continue;
      let priority = 3;
      if (entry.address.startsWith('192.168.')) priority = 0;
      else if (entry.address.startsWith('10.')) priority = 1;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(entry.address)) priority = 2;
      if (virtualAdapter.test(name)) priority += 10;
      addresses.push({
        name,
        address: entry.address,
        url: `http://${entry.address}:${serverPort}`,
        priority,
      });
    }
  }
  return addresses.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
}

function localEndpoint() {
  return {
    httpUrl: `http://127.0.0.1:${serverPort}`,
    wsUrl: `ws://127.0.0.1:${serverPort}/lan`,
    local: true,
    httpUrls: lanHttpUrls(),
  };
}

function setupDiscovery() {
  discoveredRooms.set('__local_info__', localEndpoint());

  discoverySocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  discoverySocket.on('message', (buffer, rinfo) => {
    let data;
    try {
      data = JSON.parse(buffer.toString('utf8'));
    } catch {
      return;
    }
    if (!data || data.magic !== DISCOVERY_MAGIC || !Array.isArray(data.codes)) return;
    const endpoint = {
      httpUrl: `http://${rinfo.address}:${data.port}`,
      wsUrl: `ws://${rinfo.address}:${data.port}/lan`,
      local: rinfo.address === '127.0.0.1',
      lastSeen: Date.now(),
    };
    for (const code of data.codes) {
      if (typeof code === 'string') discoveredRooms.set(code, endpoint);
    }
  });
  discoverySocket.on('error', error => {
    console.warn('[discovery] socket error:', error.message);
  });
  discoverySocket.bind(DISCOVERY_PORT);

  broadcastSocket = dgram.createSocket('udp4');
  broadcastSocket.bind(() => {
    try { broadcastSocket.setBroadcast(true); } catch {}
  });

  const pollRooms = () => {
    if (shuttingDown) return;
    const req = http.get({
      host: '127.0.0.1',
      port: serverPort,
      path: '/api/rooms',
      timeout: 1000,
    }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        try {
          const { rooms } = JSON.parse(body);
          const codes = (rooms || []).map(room => room.code);
          for (const room of rooms || []) {
            discoveredRooms.set(room.code, localEndpoint());
          }
          if (codes.length > 0 && broadcastSocket) {
            const packet = Buffer.from(JSON.stringify({
              magic: DISCOVERY_MAGIC,
              port: serverPort,
              codes,
            }));
            broadcastSocket.send(packet, 0, packet.length, DISCOVERY_PORT, '255.255.255.255', () => {});
          }
        } catch {}
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => {});
  };
  pollRooms();
  broadcastTimer = setInterval(pollRooms, 700);
}

function resolveRoom(code) {
  const normalized = String(code || '').trim().toUpperCase();
  const endpoint = discoveredRooms.get(normalized);
  if (!endpoint) return null;
  if (endpoint.lastSeen && Date.now() - endpoint.lastSeen > 5000) {
    discoveredRooms.delete(normalized);
    return null;
  }
  return { ...endpoint };
}

function isTrustedMediaOrigin(origin) {
  try {
    const url = new URL(origin);
    return url.protocol === 'http:'
      && ['127.0.0.1', 'localhost'].includes(url.hostname)
      && Number(url.port) === serverPort;
  } catch {
    return false;
  }
}

function configureMediaPermissions() {
  const appSession = session.defaultSession;
  const allowedWindowPermission = permission => (
    permission === 'pointerLock' || permission === 'fullscreen'
  );
  appSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => (
    isTrustedMediaOrigin(requestingOrigin)
    && (permission === 'media' || allowedWindowPermission(permission))
  ));
  appSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const mediaTypes = Array.isArray(details?.mediaTypes) ? details.mediaTypes : [];
    const audioOnly = mediaTypes.length === 0
      ? true
      : mediaTypes.includes('audio') && !mediaTypes.includes('video');
    const trustedOrigin = isTrustedMediaOrigin(details?.requestingUrl || '');
    callback(
      trustedOrigin
      && (
        (permission === 'media' && audioOnly)
        || allowedWindowPermission(permission)
      )
    );
  });
}

function applyWindowDisplayMode(win, mode) {
  if (!win || win.isDestroyed()) return false;
  const nextMode = mode === 'windowed' ? 'windowed' : 'fullscreen';
  desiredDisplayMode = nextMode;

  if (nextMode === 'windowed') {
    win.setFullScreen(false);
    setTimeout(() => {
      if (win.isDestroyed() || desiredDisplayMode !== 'windowed') return;
      win.setSize(1100, 720);
      win.center();
      win.focus();
    }, 70);
  } else {
    win.setFullScreen(true);
  }
  return true;
}

async function createWindow() {
  profileWasCreated = initializePlayerData().createdProfile;
  await startEmbeddedServer();
  configureMediaPermissions();
  setupDiscovery();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#07111c',
    title: '双雄对决',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.setZoomFactor(1);
  mainWindow.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown'
        || (input.key !== 'Escape' && input.code !== 'Escape')) {
      return;
    }

    // Esc 只切换游戏菜单，不触发 Chromium 的原生全屏退出。
    event.preventDefault();
    if (input.isAutoRepeat) return;
    mainWindow?.webContents.executeJavaScript(
      'window.PAUSE_MENU_HandleNativeEscape?.();',
      true
    ).catch(() => {});
  });
  mainWindow.loadURL(`http://127.0.0.1:${serverPort}/`);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('lan:resolve-room', (_event, code) => resolveRoom(code));
ipcMain.handle('lan:local-info', () => localEndpoint());
ipcMain.handle('window:set-fullscreen', (event, enabled) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!win) return false;
  applyWindowDisplayMode(win, enabled === false ? 'windowed' : 'fullscreen');
  return win.isFullScreen();
});
ipcMain.handle('window:is-fullscreen', event => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  return !!win?.isFullScreen();
});
ipcMain.handle('window:set-display-mode', (event, mode) => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  const applied = applyWindowDisplayMode(win, mode);
  return {
    ok: applied,
    mode: desiredDisplayMode,
    fullscreen: !!win?.isFullScreen(),
  };
});
ipcMain.handle('window:get-display-info', event => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  const [width, height] = win?.getContentSize() || [0, 0];
  return {
    mode: desiredDisplayMode,
    fullscreen: !!win?.isFullScreen(),
    width,
    height,
  };
});
ipcMain.handle('app:quit', () => {
  setImmediate(() => app.quit());
  return true;
});
ipcMain.handle('window:capture-game', async event => {
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  if (!win) return false;
  win.show();
  win.focus();
  win.webContents.focus();
  await new Promise(resolve => setTimeout(resolve, 60));
  const [width, height] = win.getContentSize();
  const point = {
    x: Math.max(4, width - 18),
    y: Math.max(4, height - 18),
  };
  win.webContents.sendInputEvent({
    type: 'mouseDown',
    ...point,
    button: 'left',
    clickCount: 1,
  });
  win.webContents.sendInputEvent({
    type: 'mouseUp',
    ...point,
    button: 'left',
    clickCount: 1,
  });
  await new Promise(resolve => setTimeout(resolve, 120));
  applyWindowDisplayMode(win, desiredDisplayMode);
  return true;
});
ipcMain.handle('app:copy-text', (_event, value) => {
  const text = String(value ?? '');
  if (!text || text.length > 4096) {
    return { ok: false, message: 'invalid clipboard text' };
  }
  clipboard.writeText(text);
  return { ok: clipboard.readText() === text };
});
ipcMain.handle('profile:get', () => playerProfilePayload(profileWasCreated));
ipcMain.handle('profile:set-id', (_event, playerId) => updatePlayerId(playerId));
ipcMain.handle('profile:set-skin', (_event, type, skinId) => updatePlayerSkin(type, skinId));
ipcMain.handle('settings:get', () => settingsRecord || {
  schemaVersion: 1,
  settings: null,
  updatedAt: null,
});
ipcMain.handle('settings:set', (_event, settings) => updateSettings(settings));
ipcMain.handle('profile:matches', (_event, limit = 20) => {
  const count = Math.max(1, Math.min(100, Number(limit) || 20));
  return {
    directory: playerDataDirectory,
    matches: matchHistoryRecord.matches.slice(-count).reverse(),
  };
});
ipcMain.handle('profile:add-match', (_event, record) => appendMatchHistory(record));
ipcMain.handle('profile:open-folder', async () => {
  const error = await shell.openPath(playerDataDirectory);
  return { ok: !error, message: error || '' };
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(createWindow).catch(error => {
    console.error('[electron] startup failed:', error);
    app.quit();
  });
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(broadcastTimer);
  try { discoverySocket?.close(); } catch {}
  try { broadcastSocket?.close(); } catch {}
  if (serverProcess) {
    try { serverProcess.kill(); } catch {}
    serverProcess = null;
  }
}

app.on('before-quit', shutdown);
app.on('window-all-closed', () => {
  app.quit();
});

