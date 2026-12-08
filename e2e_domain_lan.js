'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const electron = require('electron');
const edgeExecutable = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const root = __dirname;
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'heroes-duel-domain-lan-'));
const staticPort = 9402;
const electronDevtoolsPort = 9403;
const browserDevtoolsPort = 9404;
const children = [];
const sockets = [];

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitFor(check, timeoutMs, label) {
  const startedAt = Date.now();
  let lastError = null;
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(150);
  }
  throw new Error(`${label} timed out${lastError ? `: ${lastError.message}` : ''}`);
}

function track(child) {
  children.push(child);
  return child;
}

class CdpClient {
  constructor(url) {
    this.nextId = 1;
    this.pending = new Map();
    this.socket = new WebSocket(url);
    sockets.push(this.socket);
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.socket.once('open', resolve);
      this.socket.once('error', reject);
    });
    this.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }

  call(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.call('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description
        || result.exceptionDetails.text
        || 'Evaluation failed'
      );
    }
    return result.result.value;
  }
}

function contentTypes() {
  return {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.wav': 'audio/wav',
  };
}

function createStaticServer() {
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }
    if (!pathname.startsWith('/fps/')) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    let relative = pathname.slice('/fps/'.length);
    if (!relative || relative.endsWith('/')) relative += 'index.html';
    const filePath = path.resolve(root, relative);
    if (!filePath.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.readFile(filePath, (error, data) => {
      if (error) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': contentTypes()[path.extname(filePath).toLowerCase()]
          || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(staticPort, '0.0.0.0', () => resolve(server));
  });
}

async function pageTarget(port) {
  return waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await response.json();
    return targets.find(target => target.type === 'page');
  }, 30000, `DevTools page ${port}`);
}

async function connectPage(port) {
  const target = await pageTarget(port);
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.open();
  await client.call('Runtime.enable');
  return client;
}

async function waitForExpression(client, expression, timeoutMs, label) {
  return waitFor(
    () => client.evaluate(`Boolean(${expression})`),
    timeoutMs,
    label
  );
}

function launchElectronHost() {
  const userData = path.join(tempRoot, 'electron-profile');
  const dataDir = path.join(tempRoot, 'electron-data');
  return track(spawn(electron, [
    root,
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${electronDevtoolsPort}`,
  ], {
    cwd: root,
    env: {
      ...process.env,
      HEROES_DUEL_DATA_DIR: dataDir,
      HEROES_DUEL_E2E: '1',
    },
    stdio: 'ignore',
    windowsHide: true,
  }));
}

function launchBrowserGuest() {
  const userData = path.join(tempRoot, 'browser-profile');
  return track(spawn(edgeExecutable, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${browserDevtoolsPort}`,
    `http://127.0.0.1:${staticPort}/fps/`,
  ], {
    cwd: root,
    stdio: 'ignore',
    windowsHide: true,
  }));
}

async function main() {
  const staticServer = await createStaticServer();

  launchElectronHost();
  launchBrowserGuest();

  const host = await connectPage(electronDevtoolsPort);
  const guest = await connectPage(browserDevtoolsPort);

  await waitForExpression(
    host,
    'window.LAN && window.LANNET && window.PROFILE?.ready && window.electronAPI',
    30000,
    'Electron host scripts'
  );
  await waitForExpression(
    guest,
    'window.LAN_DOMAIN_ShouldUseEntry && window.LAN && !window.electronAPI',
    30000,
    'static entry scripts'
  );

  const entryPage = await guest.evaluate('LAN_DOMAIN_ShouldUseEntry()');
  if (!entryPage) throw new Error('Static entry page was not detected');

  await host.evaluate('lanShowLobby(); true');
  await waitForExpression(host, 'LANNET.connected', 15000, 'host local connection');
  await host.evaluate("document.getElementById('lanCreateBtn').click(); true");
  await waitForExpression(
    host,
    'LAN.room && LAN.room.players.length === 1',
    15000,
    'host room creation'
  );
  const roomCode = await host.evaluate('LAN.room.code');
  const hostCode = await waitFor(
    () => host.evaluate("document.getElementById('lanInviteDomain').value"),
    15000,
    'generated host code'
  );
  if (!/^l[0-9a-z]{1,7}(?:-[0-9a-z]{1,4})?$/i.test(hostCode)) {
    throw new Error(`Unexpected host code: ${hostCode}`);
  }
  if (hostCode.length > 13) {
    throw new Error(`Host code is too long: ${hostCode}`);
  }
  const decodedHostUrl = await guest.evaluate(
    `LAN_DOMAIN_Resolve(${JSON.stringify(hostCode)})`
  );
  const rawIpInput = decodedHostUrl
    .replace(/^http:\/\//i, '')
    .replace(/\/+$/, '');
  const decodedIpUrl = await guest.evaluate(
    `LAN_DOMAIN_Resolve(${JSON.stringify(rawIpInput)})`
  );
  if (decodedIpUrl !== decodedHostUrl) {
    throw new Error(`IP input did not resolve identically: ${rawIpInput}`);
  }
  const decodedTcpTunnel = await guest.evaluate(
    `LAN_DOMAIN_Resolve('frp-way.com:30598')`
  );
  if (decodedTcpTunnel !== 'http://frp-way.com:30598/') {
    throw new Error(`Sakura TCP address used the wrong protocol: ${decodedTcpTunnel}`);
  }

  await guest.evaluate("document.getElementById('lobbyLanBtn').click(); true");
  await waitForExpression(
    guest,
    'document.getElementById("lanDomainEntryOverlay").style.display === "flex"',
    10000,
    'domain entry modal'
  );
  await guest.evaluate(`
    document.getElementById('lanDomainEntryInput').value = ${JSON.stringify(hostCode)};
    document.getElementById('lanDomainEntryForm').requestSubmit();
    true;
  `);

  await waitFor(
    async () => {
      const current = await guest.evaluate('location.href');
      return !current.startsWith(`http://127.0.0.1:${staticPort}/fps/`);
    },
    15000,
    'domain redirect'
  );
  await waitForExpression(
    guest,
    'window.LAN && window.LANNET && !window.electronAPI',
    30000,
    'host page after redirect'
  );
  const target = await guest.evaluate(`({
    href: location.href,
    voiceButtonDisplay: document.getElementById('lanRoomVoiceBtn').style.display,
    electron: !!window.electronAPI
  })`);
  if (target.href.includes('/fps/') || target.electron) {
    throw new Error(`Guest did not reach the host page: ${JSON.stringify(target)}`);
  }

  await guest.evaluate(`(async () => {
    await PROFILE_SetId('网页测试玩家');
    lanShowLobby();
    return true;
  })()`);
  await waitForExpression(guest, 'LANNET.connected', 15000, 'guest host connection');
  await guest.evaluate(`
    document.getElementById('lanRoomCodeInput').value = ${JSON.stringify(roomCode)};
    document.getElementById('lanJoinBtn').click();
    true;
  `);
  await waitForExpression(
    guest,
    `LAN.room && LAN.room.code === ${JSON.stringify(roomCode)}
      && LAN.room.players.length === 2`,
    15000,
    'guest room join'
  );
  await waitForExpression(
    host,
    'LAN.room && LAN.room.players.length === 2',
    10000,
    'host sees guest'
  );

  const webVoice = await guest.evaluate(`({
    roomButton: getComputedStyle(document.getElementById('lanRoomVoiceBtn')).display,
    hudButton: getComputedStyle(document.getElementById('lanGameVoiceBtn')).display,
    voiceJoined: LAN_VOICE_getState().joined
  })`);
  if (webVoice.roomButton !== 'none'
      || webVoice.hudButton !== 'none'
      || webVoice.joined) {
    throw new Error(`Web voice was not disabled: ${JSON.stringify(webVoice)}`);
  }

  await host.evaluate("document.getElementById('lanReadyBtn').click(); true");
  await guest.evaluate("document.getElementById('lanReadyBtn').click(); true");
  await waitForExpression(
    host,
    'LAN.room && LAN.room.players.every(player => player.ready || player.isAI)',
    10000,
    'both players ready'
  );
  await host.evaluate("document.getElementById('lanStartBtn').click(); true");
  await waitForExpression(
    host,
    'running && LAN.active && LAN.mode === "team"',
    90000,
    'LAN match start'
  );
  await waitForExpression(
    guest,
    'running && LAN.active && LAN.mode === "team"',
    30000,
    'guest entered match'
  );

  const result = await guest.evaluate(`({
    roomCode: LAN.room?.code,
    players: LAN.room?.players.length,
    target: location.host,
    socket: LANNET.currentUrl,
    voiceJoined: LAN_VOICE_getState().joined,
    running
  })`);
  if (result.roomCode !== roomCode
      || result.players !== 2
      || result.voiceJoined
      || !result.running
      || result.socket !== `ws://${result.target}/lan`) {
    throw new Error(`Domain LAN validation failed: ${JSON.stringify(result)}`);
  }

  console.log(JSON.stringify({
    staticEntry: `http://127.0.0.1:${staticPort}/fps/`,
    hostCode,
    rawIpInput,
    decodedTcpTunnel,
    roomCode,
    result,
    webVoice,
  }, null, 2));

  await new Promise(resolve => staticServer.close(resolve));
}

async function cleanup() {
  for (const socket of sockets) {
    try { socket.close(); } catch {}
  }
  for (const child of children) {
    if (child.exitCode === null) {
      try { child.kill(); } catch {}
    }
  }
  await sleep(500);
  const tempBase = path.resolve(os.tmpdir()) + path.sep;
  const resolved = path.resolve(tempRoot);
  if (resolved.startsWith(tempBase)) {
    try { fs.rmSync(resolved, { recursive: true, force: true }); } catch {}
  }
}

main().catch(error => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
}).finally(cleanup);
