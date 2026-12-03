'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const electron = require('electron');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'heroes-duel-manor-e2e-'));
const port = 9353;
let child = null;
let socket = null;
let nextId = 1;
const pending = new Map();

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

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
    () => evaluate('Boolean(window.loadMap && window.PROFILE?.ready && window.LoadingManager)'),
    20000,
    'game scripts'
  );
  await evaluate("loadMap('medieval_manor'); buildMapSelect(); true");
  const aiButton = await evaluate(`(() => {
    const rect = document.getElementById('lobbyAiBtn').getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await call('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: aiButton.x,
    y: aiButton.y,
    button: 'left',
    clickCount: 1,
  });
  await call('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: aiButton.x,
    y: aiButton.y,
    button: 'left',
    clickCount: 1,
  });
  await waitFor(() => evaluate('running && gameMode === "ai"'), 30000, 'AI match');
  try {
    await waitFor(
      () => evaluate('document.pointerLockElement === renderer.domElement'),
      5000,
      'automatic pointer lock'
    );
  } catch (error) {
    const debug = await evaluate(`(async () => ({
      running,
      fullscreen: await window.electronAPI.isFullscreen(),
      pointerLockError: window.__GAME_POINTER_LOCK_ERROR || '',
      userActivation: navigator.userActivation
        ? {
            active: navigator.userActivation.isActive,
            hasBeenActive: navigator.userActivation.hasBeenActive,
          }
        : null,
      captureClickActive: window.__CAPTURE_CLICK_ACTIVE__ || false
    }))()`);
    throw new Error(`${error.message}: ${JSON.stringify(debug)}`);
  }
  const inputCapture = await evaluate(`(async () => ({
    locked: document.pointerLockElement === renderer.domElement,
    fullscreen: await window.electronAPI.isFullscreen(),
    pointerLockError: window.__GAME_POINTER_LOCK_ERROR || ''
  }))()`);
  await evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true
    }));
    true;
  `);
  await waitFor(
    () => evaluate(`(async () => (
      !document.pointerLockElement
      && !(await window.electronAPI.isFullscreen())
    ))()`),
    5000,
    'Escape fullscreen exit'
  );

  const aiFireVisual = await evaluate(`(() => {
    const before = EFFECTS_GetVisibleTracerCount();
    const saved = {
      p1: p1.pos.clone(),
      p2: p2.pos.clone(),
      p2Yaw: p2.yaw,
      p2Pitch: p2.pitch,
      state: gameState,
    };
    gameState = 'combat';
    aiEnabled = true;
    p1.deadUntil = 0;
    p2.deadUntil = 0;
    p1.pos.set(0, 0, 33);
    p2.pos.set(0, 0, 22);
    p2.yaw = 0;
    p2.pitch = 0;
    p2.ammo = Math.max(1, p2.weapon.mag);
    p2.nextShot = 0;
    p2.reloadEnd = 0;
    p2.isMelee = false;
    p2.mesh.position.copy(p2.pos);
    p2.mesh.rotation.y = p2.yaw;
    aiFire(performance.now());
    const after = EFFECTS_GetVisibleTracerCount();
    const muzzleIntensity = p2.muzzle?.intensity || 0;
    p1.pos.copy(saved.p1);
    p2.pos.copy(saved.p2);
    p2.yaw = saved.p2Yaw;
    p2.pitch = saved.p2Pitch;
    gameState = saved.state;
    return { before, after, muzzleIntensity };
  })()`);
  if (!inputCapture.locked || !inputCapture.fullscreen || aiFireVisual.after <= aiFireVisual.before) {
    throw new Error(`Input capture or AI tracer failed: ${JSON.stringify({ inputCapture, aiFireVisual })}`);
  }

  const result = await evaluate(`(() => {
    const saved = {
      position: p1.pos.clone(),
      yaw: p1.yaw,
      pitch: p1.pitch,
      vy: p1.vy,
      onGround: p1.onGround,
    };
    function walk(x, y, z, dz) {
      p1.pos.set(x, y, z);
      p1.prevY = y;
      p1.vy = 0;
      p1.onGround = true;
      if (p1.input) {
        p1.input.forward = 0;
        p1.input.right = 0;
        p1.input.jump = false;
      }
      let firstDeviation = null;
      for (let i = 0; i < 110; i++) {
        p1.pos.z += dz;
        p1.prevY = p1.pos.y;
        collideWorld(p1);
        if (!firstDeviation && Math.abs(p1.pos.x - x) > 0.08) {
          firstDeviation = {
            i,
            x: Number(p1.pos.x.toFixed(3)),
            y: Number(p1.pos.y.toFixed(3)),
            z: Number(p1.pos.z.toFixed(3)),
            blockers: colliders.filter(c => (
              c.x1 >= p1.pos.x - 0.5
              && c.x0 <= p1.pos.x + 0.5
              && c.z1 >= p1.pos.z - 0.5
              && c.z0 <= p1.pos.z + 0.5
              && c.top >= p1.pos.y - 0.2
              && c.bottom <= p1.pos.y + 1.9
            )).slice(0, 8),
          };
        }
      }
      return {
        x: Number(p1.pos.x.toFixed(3)),
        y: Number(p1.pos.y.toFixed(3)),
        z: Number(p1.pos.z.toFixed(3)),
        firstDeviation,
      };
    }
    const routes = {
      west12: walk(-8.5, 0, 12.7, -0.08),
      east12: walk(17.5, 0, 10, -0.08),
      west23: walk(-18.5, 4.3, 8, -0.08),
      east23: walk(21, 4.3, 2, -0.08),
    };
    p1.pos.copy(saved.position);
    p1.yaw = saved.yaw;
    p1.pitch = saved.pitch;
    p1.vy = saved.vy;
    p1.onGround = saved.onGround;
    return {
      mapId: getCurrentMapId(),
      listed: getAvailableMaps().some(map => map.id === 'medieval_manor'),
      colliders: colliders.length,
      routes,
      thirdFloorCeiling: Math.max(...colliders
        .filter(c => (c.bottom || 0) >= 13)
        .map(c => c.bottom || 0)),
    };
  })()`);
  const aiNavigation = await evaluate(`(() => {
    const paths = {
      blueToThird: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: 32 },
        { x: 14, y: 8.6, z: 1 }
      ),
      redToThird: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: -26 },
        { x: -17, y: 8.6, z: 1 }
      ),
      blueToHall: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: 32 },
        { x: 0, y: 0, z: 4.8 }
      ),
      redToHall: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: -26 },
        { x: 0, y: 0, z: 4.8 }
      ),
    };
    const length = path => path.reduce((total, point, index) => {
      if (!index) return total;
      const previous = path[index - 1];
      return total + Math.hypot(
        point.x - previous.x,
        point.y - previous.y,
        point.z - previous.z
      );
    }, 0);
    return {
      blueToThirdMaxY: Math.max(0, ...paths.blueToThird.map(point => point.y)),
      redToThirdMaxY: Math.max(0, ...paths.redToThird.map(point => point.y)),
      blueToThirdLength: length(paths.blueToThird),
      redToThirdLength: length(paths.redToThird),
      blueToHallLength: length(paths.blueToHall),
      redToHallLength: length(paths.redToHall),
      blueToThirdPoints: paths.blueToThird.length,
      redToThirdPoints: paths.redToThird.length,
    };
  })()`);

  const expected = [
    ['west12', -8.5, 4.3],
    ['east12', 17.5, 4.3],
    ['west23', -18.5, 8.6],
    ['east23', 21, 8.6],
  ];
  for (const [route, x, y] of expected) {
    const actual = result.routes[route];
    if (Math.abs(actual.x - x) > 0.05 || actual.y < y - 0.15) {
      throw new Error(`Stair route failed: ${route} ${JSON.stringify(actual)}`);
    }
  }
  if (!result.listed || result.mapId !== 'medieval_manor') {
    throw new Error('Manor is not available in the map selector');
  }
  if (result.thirdFloorCeiling < 13.4) {
    throw new Error(`Third floor height is too low: ${result.thirdFloorCeiling}`);
  }
  if (aiNavigation.blueToThirdMaxY < 8.5
      || aiNavigation.redToThirdMaxY < 8.5
      || aiNavigation.blueToThirdPoints < 8
      || aiNavigation.redToThirdPoints < 8
      || aiNavigation.blueToHallLength <= 0
      || aiNavigation.redToHallLength <= 0) {
    throw new Error(`Manor AI navigation failed: ${JSON.stringify(aiNavigation)}`);
  }
  const minimapFloors = await evaluate(`(() => {
    p1.pos.set(0, 4.3, 5);
    MINIMAP_ToggleLarge();
    const buttons = [...document.querySelectorAll('#minimapFloorTabs button')];
    const initialFloor = MINIMAP_GetActiveFloor();
    MINIMAP_SetFloor(0);
    MINIMAP_SendTeamPing(4, 5, 0);
    const firstFloorPing = MINIMAP_GetTeamPings().at(-1);
    MINIMAP_SetFloor(2);
    MINIMAP_SendTeamPing(9, -2, 2);
    const thirdFloorPing = MINIMAP_GetTeamPings().at(-1);
    const activeThirdFloor = MINIMAP_GetActiveFloor();
    const activeButton = document.querySelector('#minimapFloorTabs button.active')?.dataset.floor;
    MINIMAP_ToggleLarge();
    return {
      tabsVisible: getComputedStyle(document.getElementById('minimapFloorTabs')).display !== 'none',
      labels: buttons.map(button => button.textContent),
      initialFloor,
      firstFloorPing: firstFloorPing?.floor,
      thirdFloorPing: thirdFloorPing?.floor,
      activeThirdFloor,
      activeButton,
    };
  })()`);
  if (!minimapFloors.tabsVisible
      || minimapFloors.labels.join('|') !== '1F|2F|3F'
      || minimapFloors.initialFloor !== 1
      || minimapFloors.firstFloorPing !== 0
      || minimapFloors.thirdFloorPing !== 2
      || minimapFloors.activeThirdFloor !== 2
      || minimapFloors.activeButton !== '2') {
    throw new Error(`Manor minimap floor test failed: ${JSON.stringify(minimapFloors)}`);
  }
  console.log(JSON.stringify({
    ...result,
    inputCapture,
    aiFireVisual,
    aiNavigation,
    minimapFloors,
  }, null, 2));
}

async function cleanup() {
  try { socket?.close(); } catch {}
  try { child?.kill(); } catch {}
  await sleep(250);
  const base = path.resolve(os.tmpdir()) + path.sep;
  const resolved = path.resolve(tempRoot);
  if (resolved.startsWith(base)) {
    try { fs.rmSync(resolved, { recursive: true, force: true }); } catch {}
  }
}

main().catch(error => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
}).finally(cleanup);
