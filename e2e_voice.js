'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const electronExecutable = require('electron');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'heroes-duel-voice-e2e-'));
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
    await sleep(100);
  }
  throw new Error(`${label} timed out${lastError ? `: ${lastError.message}` : ''}`);
}

async function pageTarget(port) {
  return waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await response.json();
    return targets.find(target => target.type === 'page');
  }, 30000, `DevTools page on ${port}`);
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

function launch(name, port) {
  const userData = path.join(tempRoot, name);
  const playerData = path.join(tempRoot, `${name}-data`);
  const child = spawn(electronExecutable, [
    __dirname,
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ], {
    cwd: __dirname,
    env: {
      ...process.env,
      HEROES_DUEL_DATA_DIR: playerData,
      HEROES_DUEL_E2E: '1',
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  children.push(child);
}

async function connectClient(port) {
  const target = await pageTarget(port);
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.open();
  await client.call('Runtime.enable');
  return client;
}

async function main() {
  launch('host', 9341);
  launch('joiner', 9342);
  const [host, joiner] = await Promise.all([
    connectClient(9341),
    connectClient(9342),
  ]);
  await Promise.all([
    waitFor(() => host.evaluate(
      'Boolean(window.LANNET && window.LAN_VOICE_getState && window.PROFILE?.ready)'
    ), 20000, 'host voice scripts'),
    waitFor(() => joiner.evaluate(
      'Boolean(window.LANNET && window.LAN_VOICE_getState && window.PROFILE?.ready)'
    ), 20000, 'joiner voice scripts'),
  ]);

  await Promise.all([
    host.evaluate('lanShowLobby(); true'),
    joiner.evaluate('lanShowLobby(); true'),
  ]);
  await Promise.all([
    waitFor(() => host.evaluate('LANNET.connected'), 10000, 'host server'),
    waitFor(() => joiner.evaluate('LANNET.connected'), 10000, 'joiner server'),
  ]);

  await host.evaluate("document.getElementById('lanCreateBtn').click(); true");
  await waitFor(() => host.evaluate('LAN.room?.players.length === 1'), 10000, 'room create');
  const code = await host.evaluate('LAN.room.code');
  await joiner.evaluate(`
    document.getElementById('lanRoomCodeInput').value = ${JSON.stringify(code)};
    document.getElementById('lanJoinBtn').click();
    true;
  `);
  await waitFor(() => joiner.evaluate('LAN.room?.players.length === 2'), 20000, 'room join');

  await Promise.all([
    waitFor(() => host.evaluate(
      'LAN_VOICE_getState().joined && LAN_VOICE_getState().participants.length === 1'
    ), 10000, 'host voice presence'),
    waitFor(() => joiner.evaluate(
      'LAN_VOICE_getState().joined && LAN_VOICE_getState().participants.length === 1'
    ), 10000, 'joiner voice presence'),
  ]);
  await Promise.all([
    waitFor(() => host.evaluate(
      'LAN_VOICE_getState().peers.some(peer => peer.connectionState === "connected")'
    ), 15000, 'host WebRTC connection'),
    waitFor(() => joiner.evaluate(
      'LAN_VOICE_getState().peers.some(peer => peer.connectionState === "connected")'
    ), 15000, 'joiner WebRTC connection'),
  ]);

  await Promise.all([
    host.evaluate("document.getElementById('lanRoomVoiceBtn').click(); true"),
    joiner.evaluate("document.getElementById('lanRoomVoiceBtn').click(); true"),
  ]);
  await Promise.all([
    waitFor(() => host.evaluate(
      'LAN_VOICE_getState().micEnabled && LAN_VOICE_getState().peers.every(peer => peer.sendingTrack)'
    ), 10000, 'host mic sending'),
    waitFor(() => joiner.evaluate(
      'LAN_VOICE_getState().micEnabled && LAN_VOICE_getState().peers.every(peer => peer.sendingTrack)'
    ), 10000, 'joiner mic sending'),
  ]);

  const stats = await Promise.all([
    waitFor(async () => {
      const value = await host.evaluate('LAN_VOICE_getPeerStats()');
      const peer = Object.values(value)[0];
      return peer && peer.inboundBytes > 0 && peer.outboundBytes > 0 ? value : null;
    }, 15000, 'host audio packets'),
    waitFor(async () => {
      const value = await joiner.evaluate('LAN_VOICE_getPeerStats()');
      const peer = Object.values(value)[0];
      return peer && peer.inboundBytes > 0 && peer.outboundBytes > 0 ? value : null;
    }, 15000, 'joiner audio packets'),
  ]);

  const ui = await Promise.all([
    host.evaluate(`({
      roomOn: document.getElementById('lanRoomVoiceBtn').classList.contains('voice-on'),
      text: document.getElementById('lanRoomVoiceText').textContent,
      rosterOn: document.querySelectorAll('.lan-voice-seat.is-on').length
    })`),
    joiner.evaluate(`({
      roomOn: document.getElementById('lanRoomVoiceBtn').classList.contains('voice-on'),
      text: document.getElementById('lanRoomVoiceText').textContent,
      rosterOn: document.querySelectorAll('.lan-voice-seat.is-on').length
    })`),
  ]);
  if (ui.some(value => !value.roomOn || value.text !== '语音开启' || value.rosterOn < 1)) {
    throw new Error(`Voice controls did not reflect enabled state: ${JSON.stringify(ui)}`);
  }

  await host.evaluate("document.getElementById('lanRoomVoiceBtn').click(); true");
  await waitFor(() => host.evaluate(
    '!LAN_VOICE_getState().micEnabled && LAN_VOICE_getState().peers.every(peer => !peer.sendingTrack)'
  ), 10000, 'host mic stopped');
  const disabled = await host.evaluate(`({
    state: LAN_VOICE_getState(),
    text: document.getElementById('lanRoomVoiceText').textContent,
    stillJoined: LAN_VOICE_getState().joined
  })`);
  if (disabled.state.micEnabled
      || !disabled.stillJoined
      || disabled.text !== '语音关闭') {
    throw new Error(`Voice did not stop cleanly: ${JSON.stringify(disabled)}`);
  }

  const hud = await host.evaluate(`(() => {
    LAN_VOICE_handleMessage({ type: 'matchStart' });
    return getComputedStyle(document.getElementById('lanVoiceHud')).display;
  })()`);
  if (hud === 'none') throw new Error('In-game voice control stayed hidden');

  console.log(JSON.stringify({
    roomCode: code,
    connectedPeers: 2,
    audioPackets: {
      host: Object.values(stats[0])[0],
      joiner: Object.values(stats[1])[0],
    },
    micToggle: {
      enabledText: ui[0].text,
      disabledText: disabled.text,
      sendingTrackAfterOff: disabled.state.peers.map(peer => peer.sendingTrack),
    },
    voiceStillJoinedWhileMuted: disabled.stillJoined,
    inGameHudVisible: hud !== 'none',
  }, null, 2));
}

async function cleanup() {
  for (const socket of sockets) {
    try { socket.close(); } catch {}
  }
  for (const child of children) {
    try { child.kill(); } catch {}
  }
  await sleep(250);
  const tempBase = path.resolve(os.tmpdir()) + path.sep;
  const resolvedRoot = path.resolve(tempRoot);
  if (resolvedRoot.startsWith(tempBase)) {
    try { fs.rmSync(resolvedRoot, { recursive: true, force: true }); } catch {}
  }
}

main().catch(error => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
}).finally(cleanup);
