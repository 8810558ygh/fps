'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const electron = require('electron');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'heroes-duel-manor-5v5-'));
const port = 9355;
let child = null;
let socket = null;
let nextId = 1;
const pending = new Map();

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(check, timeoutMs, label) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch {}
    await sleep(100);
  }
  throw new Error(`${label} timed out`);
}

function call(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await call('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description
      || result.exceptionDetails.text
      || 'Evaluation failed');
  }
  return result.result.value;
}

async function main() {
  child = spawn(electron, [
    __dirname,
    `--user-data-dir=${path.join(tempRoot, 'profile')}`,
    `--remote-debugging-port=${port}`,
  ], {
    cwd: __dirname,
    env: {
      ...process.env,
      HEROES_DUEL_DATA_DIR: path.join(tempRoot, 'data'),
      HEROES_DUEL_E2E: '1',
    },
    stdio: 'ignore',
    windowsHide: true,
  });

  const target = await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await response.json();
    return targets.find(item => item.type === 'page');
  }, 30000, 'game page');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id);
    if (message.error) item.reject(new Error(message.error.message));
    else item.resolve(message.result);
  });
  await call('Runtime.enable');
  await waitFor(
    () => evaluate('Boolean(window.LANNET && window.PROFILE?.ready)'),
    20000,
    'game scripts'
  );

  await evaluate('lanShowLobby(); true');
  await waitFor(() => evaluate('LANNET.connected'), 10000, 'LAN connection');
  await evaluate("document.getElementById('lanCreateBtn').click(); true");
  await waitFor(() => evaluate('LAN.room?.players.length === 1'), 10000, 'room creation');
  await evaluate(`
    LANNET.send({ type: 'setMap', mapId: 'medieval_manor' });
    const blue = LAN.room.players.find(player => player.id === LAN.selfId);
    for (let i = 0; i < 4; i++) LANNET.send({ type: 'addAI', team: 'blue' });
    for (let i = 0; i < 5; i++) LANNET.send({ type: 'addAI', team: 'red' });
    LANNET.send({ type: 'ready', ready: true });
    true;
  `);
  await waitFor(() => evaluate(`
    LAN.room?.players.length === 10
    && LAN.room.mapId === 'medieval_manor'
    && LAN.room.players.filter(player => player.team === 'blue').length === 5
    && LAN.room.players.filter(player => player.team === 'red').length === 5
  `), 15000, '5v5 room setup');
  await waitFor(() => evaluate(
    '!document.getElementById("lanStartBtn").disabled'
  ), 10000, '5v5 start enabled');
  await evaluate("document.getElementById('lanStartBtn').click(); true");
  await waitFor(
    () => evaluate('running && LAN.active && LAN.mode === "team"'),
    90000,
    '5v5 match start'
  );
  await waitFor(
    () => evaluate('document.pointerLockElement === renderer.domElement'),
    5000,
    '5v5 automatic pointer lock'
  );
  const inputCapture = await evaluate(`(async () => ({
    locked: document.pointerLockElement === renderer.domElement,
    fullscreen: await window.electronAPI.isFullscreen(),
    pointerLockError: window.__GAME_POINTER_LOCK_ERROR || ''
  }))()`);
  await evaluate('document.exitPointerLock(); true');
  await waitFor(() => evaluate(
    'LAN.playerStates.size === 10 && LAN_AI.units.size === 9'
  ), 20000, '5v5 AI units');

  const initial = await evaluate(`(() => ({
    players: LAN.playerStates.size,
    ai: LAN_AI.units.size,
    positions: Object.fromEntries(
      [...LAN.playerStates.values()]
        .filter(state => state.isAI)
        .map(state => [state.id, { x: state.x, y: state.y, z: state.z }])
    )
  }))()`);

  await sleep(18000);
  const result = await evaluate(`(() => {
    const states = [...LAN.playerStates.values()].filter(state => state.isAI);
    const active = states.filter(state => state.alive && state.connected !== false);
    const floors = new Map();
    let moved = 0;
    let maxY = 0;
    for (const state of states) {
      const floor = state.y >= 6.3 ? 2 : (state.y >= 2.1 ? 1 : 0);
      floors.set(floor, (floors.get(floor) || 0) + 1);
      maxY = Math.max(maxY, state.y || 0);
      const before = ${JSON.stringify(initial.positions)}[state.id];
      if (before && Math.hypot(state.x - before.x, state.z - before.z) > 2.5) moved++;
    }
    const graph = LAN_AI_NAV.getGraphInfo();
    return {
      roomPlayers: LAN.room?.players.length,
      statePlayers: LAN.playerStates.size,
      aiUnits: LAN_AI.units.size,
      activeAi: active.length,
      floors: Object.fromEntries(floors),
      movedAi: moved,
      maxY,
      graph,
      render: {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        pixelRatio: renderer.getPixelRatio(),
      },
    };
  })()`);
  const aiVertical = await evaluate(`(() => {
    const unit = [...LAN_AI.units.values()].find(item => (
      item.player?.baseVisible
      && item.player.deadUntil !== Infinity
      && !item.player.downed
      && LAN.playerStates.get(item.player.netId)?.alive
    ));
    if (!unit) return { ok: false, reason: 'no-live-ai' };
    unit.player.downed = false;
    unit.player.deadUntil = 0;
    unit.player.baseVisible = true;
    const target = { x: 4.9, y: 4.3, z: 7.7 };
    unit.player.pos.set(4.9, 0, 0);
    unit.player.prevY = 0;
    unit.player.vy = 0;
    unit.player.onGround = true;
    unit.navGoal = null;
    unit.navPath = [];
    unit.navPathIndex = 0;
    unit.nextPathRefreshAt = 0;
    const now = performance.now();
    for (let i = 0; i < 360; i++) {
      _lanAIMoveTowardGoal(unit, target, 1 / 60, SPEED, now + i * 16.67, true);
      unit.player.prevY = unit.player.pos.y;
      _lanAIApplyPhysics(unit, 1 / 60);
    }
    return {
      ok: true,
      x: unit.player.pos.x,
      y: unit.player.pos.y,
      z: unit.player.pos.z,
    };
  })()`);
  const fpsSample = await evaluate(`new Promise(resolve => {
    const startedAt = performance.now();
    let frames = 0;
    function sample(now) {
      frames++;
      if (now - startedAt < 3000) {
        requestAnimationFrame(sample);
        return;
      }
      resolve({
        fps: Number((frames * 1000 / (now - startedAt)).toFixed(1)),
        frameMs: Number(((now - startedAt) / frames).toFixed(2)),
      });
    }
    requestAnimationFrame(sample);
  })`);

  if (result.roomPlayers !== 10
      || result.statePlayers !== 10
      || result.aiUnits !== 9
      || result.activeAi < 2
      || result.movedAi < 6
      || result.render.calls > 850
      || fpsSample.fps < 45
      || !inputCapture.locked
      || !inputCapture.fullscreen) {
    throw new Error(`Manor 5v5 test failed: ${JSON.stringify(result)}`);
  }
  if (!aiVertical.ok || aiVertical.y < 4.15 || Math.abs(aiVertical.x - 4.9) > 0.1) {
    throw new Error(`Manor AI stair traversal failed: ${JSON.stringify(aiVertical)}`);
  }
  console.log(JSON.stringify({
    initialAi: Object.keys(initial.positions).length,
    inputCapture,
    result,
    aiVertical,
    fpsSample,
  }, null, 2));
}

async function cleanup() {
  try { socket?.close(); } catch {}
  try { child?.kill(); } catch {}
  await sleep(250);
  const base = path.resolve(os.tmpdir()) + path.sep;
  const root = path.resolve(tempRoot);
  if (root.startsWith(base)) {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  }
}

main().catch(error => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
}).finally(cleanup);
