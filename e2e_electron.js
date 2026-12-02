'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const packagedMode = process.env.HEROES_DUEL_E2E_PACKAGED === '1';
const packagedDirectory = process.env.HEROES_DUEL_E2E_PACKAGED_DIR
  ? path.resolve(process.env.HEROES_DUEL_E2E_PACKAGED_DIR)
  : path.join(__dirname, 'dist', 'win-unpacked');
const executable = packagedMode
  ? path.join(packagedDirectory, '双雄对决.exe')
  : require('electron');
const edgeExecutable = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'heroes-duel-e2e-'));
const processes = [];
const sockets = [];
const clients = [];
const dataDirectories = new Map();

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
    clients.push(this);
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.socket.once('open', resolve);
      this.socket.once('error', reject);
    });
    this.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (!message.id || !this.pending.has(message.id)) return;
      const { resolve, reject } = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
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

async function waitForPageExpression(client, expression, timeoutMs, label) {
  return waitFor(() => client.evaluate(`Boolean(${expression})`), timeoutMs, label);
}

async function samplePerformance(client, durationMs = 3000) {
  return client.evaluate(`
    new Promise(resolve => {
      const gl = renderer.getContext();
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererName = debugInfo
        ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);
      const startedAt = performance.now();
      let frames = 0;
      function sample(now) {
        frames++;
        if (now - startedAt < ${durationMs}) {
          requestAnimationFrame(sample);
          return;
        }
        resolve({
          fps: Number((frames * 1000 / (now - startedAt)).toFixed(1)),
          frameMs: Number(((now - startedAt) / frames).toFixed(2)),
          pixelRatio: renderer.getPixelRatio(),
          drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
          cssViewport: [innerWidth, innerHeight],
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          shadows: renderer.shadowMap.enabled,
          autoOptimization: SETTINGS.performance.autoOptimization,
          renderer: rendererName,
          hardwareConcurrency: navigator.hardwareConcurrency
        });
      }
      requestAnimationFrame(sample);
    })
  `);
}

function launch(name, port) {
  const userData = path.join(tempRoot, name);
  const portableDirectory = path.join(tempRoot, `${name}-portable`);
  const playerData = path.join(portableDirectory, '双雄对决资料');
  dataDirectories.set(name, playerData);
  const launchArguments = [
    ...(packagedMode ? [] : [__dirname]),
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
  ];
  const child = spawn(executable, launchArguments, {
    cwd: __dirname,
    env: {
      ...process.env,
      PORTABLE_EXECUTABLE_DIR: portableDirectory,
      HEROES_DUEL_DATA_DIR: playerData,
      HEROES_DUEL_E2E: '1',
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  processes.push(child);
  return child;
}

function launchBrowser(name, port, url) {
  const userData = path.join(tempRoot, `${name}-browser`);
  const child = spawn(edgeExecutable, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    url,
  ], {
    cwd: __dirname,
    stdio: 'ignore',
    windowsHide: true,
  });
  processes.push(child);
  return child;
}

async function main() {
  if (!fs.existsSync(executable)) {
    throw new Error(`Packaged executable not found: ${executable}`);
  }

  launch('host', 9331);
  launch('joiner', 9332);

  const hostTarget = await pageTarget(9331);
  const joinerTarget = await pageTarget(9332);
  const host = new CdpClient(hostTarget.webSocketDebuggerUrl);
  const joiner = new CdpClient(joinerTarget.webSocketDebuggerUrl);
  await Promise.all([host.open(), joiner.open()]);
  await Promise.all([
    host.call('Runtime.enable'),
    joiner.call('Runtime.enable'),
  ]);

  await Promise.all([
    waitForPageExpression(host, 'window.LANNET && window.LAN && window.electronAPI', 20000, 'host game scripts'),
    waitForPageExpression(joiner, 'window.LANNET && window.LAN && window.electronAPI', 20000, 'joiner game scripts'),
  ]);
  await Promise.all([
    waitForPageExpression(host, 'window.PROFILE && PROFILE.ready', 10000, 'host profile'),
    waitForPageExpression(joiner, 'window.PROFILE && PROFILE.ready', 10000, 'joiner profile'),
  ]);
  await host.evaluate("enterGame('ai'); true");
  await waitForPageExpression(host, 'running && gameMode === "ai"', 10000, 'AI match start');
  const aiUsesHdWeapon = await host.evaluate('!p2._lanSimpleWeapon');
  const aiCharacterPartCount = await host.evaluate('getPlayerHitMeshes(p2).length');
  if (!aiUsesHdWeapon || aiCharacterPartCount !== 13) {
    throw new Error('AI opponent did not retain the standard HD weapon');
  }
  const musicianAmmoDropTest = await host.evaluate(`(() => {
    const saved = {
      active: SurvivalState.active,
      phase: SurvivalState.phase,
      wave: SurvivalState.wave,
      mapIndex: SurvivalState.mapIndex,
      endlessMode: SurvivalState.endlessMode,
      endlessLoop: SurvivalState.endlessLoop,
      waveQueue: SurvivalState.waveQueue.slice()
    };
    try {
      if (typeof despawnAmmoDrop === 'function') despawnAmmoDrop();
      if (typeof clearAllZombies === 'function') clearAllZombies();
      PlayerZombie.forceStopMusic();
      SurvivalState.active = true;
      SurvivalState.phase = 'wave';
      SurvivalState.wave = 3;
      SurvivalState.mapIndex = 0;
      SurvivalState.endlessMode = true;
      SurvivalState.endlessLoop = 0;
      SurvivalState.waveQueue = [];
      PlayerZombie.resetWaveFlag();
      const musician = PlayerZombie.spawn(0, 0);
      musician.hp = 1;
      PlayerZombie.damage(10, null);
      return {
        dropped: isAmmoDropActive(),
        musicianDead: !!musician.dead
      };
    } finally {
      if (typeof despawnAmmoDrop === 'function') despawnAmmoDrop();
      if (typeof clearAllZombies === 'function') clearAllZombies();
      PlayerZombie.forceStopMusic();
      SurvivalState.active = saved.active;
      SurvivalState.phase = saved.phase;
      SurvivalState.wave = saved.wave;
      SurvivalState.mapIndex = saved.mapIndex;
      SurvivalState.endlessMode = saved.endlessMode;
      SurvivalState.endlessLoop = saved.endlessLoop;
      SurvivalState.waveQueue = saved.waveQueue;
    }
  })()`);
  if (!musicianAmmoDropTest.dropped || !musicianAmmoDropTest.musicianDead) {
    throw new Error(`Musician ammo drop failed: ${JSON.stringify(musicianAmmoDropTest)}`);
  }
  const meleeConeTargetCount = await host.evaluate(`
    (() => {
      const savedPosition = p1.cam.position.clone();
      const savedQuaternion = p1.cam.quaternion.clone();
      p1.cam.position.set(0, 1.6, 0);
      p1.cam.quaternion.set(0, 0, 0, 1);
      p1.cam.updateMatrixWorld(true);
      const makeTarget = (x, z) => ({
        team: 'red',
        baseVisible: true,
        hp: 100,
        height: 1.84,
        pos: new THREE.Vector3(x, 0, z)
      });
      const count = findMeleeTargetsInCone(
        p1,
        [makeTarget(-0.5, -1.5), makeTarget(0.5, -1.5), makeTarget(0, 1.5)],
        []
      ).length;
      p1.cam.position.copy(savedPosition);
      p1.cam.quaternion.copy(savedQuaternion);
      p1.cam.updateMatrixWorld(true);
      return count;
    })()
  `);
  if (meleeConeTargetCount !== 2) {
    throw new Error(`Melee cone did not collect all forward targets: ${meleeConeTargetCount}`);
  }
  const meleeTimingTest = await host.evaluate(`(() => {
    const saved = {
      gameState,
      isMelee: p1.isMelee,
      equipEnd: p1.equipEnd,
      meleeRecovery: p1.meleeRecovery,
      deadUntil: p1.deadUntil,
      resolver: _resolveMeleeHit,
    };
    let hits = 0;
    try {
      gameState = 'combat';
      p1.isMelee = true;
      p1.equipEnd = 0;
      p1.meleeRecovery = 0;
      p1.deadUntil = 0;
      p1.input.fire = false;
      _resolveMeleeHit = function () { hits++; };
      const now = performance.now();
      tryMelee(p1, now, false);
      const immediateHits = hits;
      resolvePendingMeleeHit(p1, now + MELEE.lightImpactMs - 20);
      const earlyHits = hits;
      resolvePendingMeleeHit(p1, now + MELEE.lightImpactMs + 1);
      const impactHits = hits;
      return {
        immediateHits,
        earlyHits,
        impactHits,
        impactMs: MELEE.lightImpactMs,
        animationMs: MELEE.lightFireMs,
      };
    } finally {
      cancelPendingMelee(p1);
      _resolveMeleeHit = saved.resolver;
      gameState = saved.gameState;
      p1.isMelee = saved.isMelee;
      p1.equipEnd = saved.equipEnd;
      p1.meleeRecovery = saved.meleeRecovery;
      p1.deadUntil = saved.deadUntil;
    }
  })()`);
  if (meleeTimingTest.immediateHits !== 0
      || meleeTimingTest.earlyHits !== 0
      || meleeTimingTest.impactHits !== 1
      || meleeTimingTest.impactMs <= 0
      || meleeTimingTest.impactMs >= meleeTimingTest.animationMs) {
    throw new Error(`Melee impact timing failed: ${JSON.stringify(meleeTimingTest)}`);
  }
  await sleep(1500);
  const aiPerformanceBase = await samplePerformance(host, 2500);
  const aiScoreboardUi = await host.evaluate(`
    (() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {
        code: 'Tab',
        bubbles: true,
        cancelable: true
      }));
      const result = {
        visible: document.getElementById('scorePanel').classList.contains('visible'),
        rows: Array.from(document.querySelectorAll('#spPlayerRows .sp-player-row')).map(row => ({
          name: row.querySelector('.sp-player-name')?.textContent || '',
          kills: row.querySelector('.sp-kills')?.textContent || '',
          deaths: row.querySelector('.sp-deaths')?.textContent || ''
        })),
        containsHealth: document.getElementById('scorePanel').textContent.includes('HP')
      };
      window.dispatchEvent(new KeyboardEvent('keyup', {
        code: 'Tab',
        bubbles: true,
        cancelable: true
      }));
      return result;
    })()
  `);
  if (!aiScoreboardUi.visible || aiScoreboardUi.rows.length !== 2 || aiScoreboardUi.containsHealth) {
    throw new Error('AI TAB scoreboard is not using the unified K/D layout');
  }
  const aiActualKillTest = await host.evaluate(`(async () => {
    let error = '';
    gameMode = 'ai';
    running = true;
    gameState = 'combat';
    p2.hp = 1;
    p2.armor = 0;
    p2.invulnUntil = 0;
    p2.deadUntil = 0;
    p2.baseVisible = true;
    p2.mesh.visible = true;
    KILL_FEED.reset();
    const roundBefore = roundNumber;
    try {
      damage(p2, 100, p1, { weapon: 'sniper', headshot: true });
    } catch (caught) {
      error = caught?.stack || caught?.message || String(caught);
    }
    const killFeedback = {
      rows: document.getElementById('lanKillFeed')?.children.length || 0,
      confirmVisible: document.getElementById('lanKillConfirm')
        ?.classList.contains('show') || false,
      roundEnded: gameState === 'roundEnd',
    };
    if (gameState === 'roundEnd') stateEndTime = performance.now() - 1;
    const advanced = await new Promise(resolve => {
      const startedAt = performance.now();
      const check = () => {
        if (gameState !== 'roundEnd' && roundNumber > roundBefore) {
          resolve(true);
        } else if (performance.now() - startedAt > 1500) {
          resolve(false);
        } else {
          requestAnimationFrame(check);
        }
      };
      check();
    });
    const result = {
      error,
      killFeedback,
      advanced,
      roundBefore,
      roundAfter: roundNumber,
    };
    KILL_FEED.reset();
    resetMatch();
    return result;
  })()`);
  if (aiActualKillTest.error
      || aiActualKillTest.killFeedback.rows !== 1
      || !aiActualKillTest.killFeedback.confirmVisible
      || !aiActualKillTest.killFeedback.roundEnded
      || !aiActualKillTest.advanced) {
    throw new Error(`AI actual kill flow failed: ${JSON.stringify(aiActualKillTest)}`);
  }
  await host.evaluate("setWeapon(p2, 'shotgun'); true");
  await sleep(500);
  const aiPerformanceAfterWeaponSwitch = await samplePerformance(host, 2500);
  const singleNewMatchReset = await host.evaluate(`(() => {
    setWeapon(p1, 'sniper');
    setWeapon(p1, 'knife');
    p1.pos.set(4, 0, 7);
    p1.mesh.position.copy(p1.pos);
    p1.medkits = 3;
    resetMatch();
    return {
      weaponKey: p1.weaponKey,
      primaryWeaponKey: p1.primaryWeaponKey,
      ammo: p1.ammo,
      reserve: p1.reserve,
      medkits: p1.medkits,
      atSpawn: Math.hypot(p1.pos.x - p1.spawn.x, p1.pos.z - p1.spawn.z) < 0.01,
      pitch: p1.pitch
    };
  })()`);
  if (singleNewMatchReset.weaponKey !== 'rifle'
      || singleNewMatchReset.primaryWeaponKey !== 'rifle'
      || singleNewMatchReset.ammo !== 25
      || singleNewMatchReset.reserve !== 50
      || singleNewMatchReset.medkits !== 0
      || !singleNewMatchReset.atSpawn
      || singleNewMatchReset.pitch !== 0) {
    throw new Error(`Single-player new match state leaked: ${JSON.stringify(singleNewMatchReset)}`);
  }
  const securityLocalTest = await host.evaluate(`(async () => {
    loadMap('indoor_complex');
    gameState = 'combat';
    running = true;
    p1.hp = Math.max(100, p1.hp);
    p1.deadUntil = 0;
    p1.invulnUntil = Infinity;
    p2.hp = 0;
    p2.deadUntil = Infinity;
    p2.baseVisible = false;
    p2.mesh.visible = false;
    p1.pos.set(-35, 0, 24.75);
    p1.mesh.position.copy(p1.pos);
    SECURITY_HandleKeyDown({ code: 'KeyF', repeat: false, preventDefault() {} });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const entered = {
      active: SECURITY_IsActive(),
      cam: SECURITY_GetRenderCamera()?.position.toArray() || null,
      hud: document.body.classList.contains('security-camera-active'),
      cameraCount: SECURITY_GetState().cameraCount,
      cameraModels: SECURITY_GetState().cameraModels,
      cameraNames: SECURITY_GetState().cameraNames,
      playerVisible: p1.mesh.visible,
      minimapVisible: (() => {
        const style = getComputedStyle(document.getElementById('minimap'));
        return style.display !== 'none' && Number(style.opacity) > 0.5;
      })(),
      cameraMarker: SECURITY_GetMinimapCameraInfo(),
      operatorMarker: MINIMAP_getOperatorMarker(),
      layout: (() => {
        const title = document.getElementById('securityCameraTitle').getBoundingClientRect();
        const minimap = document.getElementById('minimap').getBoundingClientRect();
        return {
          titleLeft: title.left,
          titleRight: title.right,
          minimapRight: minimap.right,
          titleGap: title.left - minimap.right,
          rightMargin: innerWidth - title.right,
          viewportWidth: innerWidth,
        };
      })(),
      monitorCollider: colliders.some(box =>
        box.x0 < -35 && box.x1 > -35
        && box.z0 < 26.3 && box.z1 > 26.3
        && box.top > 0.8
      ),
      powerCollider: colliders.some(box =>
        box.x0 < 35 && box.x1 > 35
        && box.z0 < -28 && box.z1 > -28
        && box.top > 2.5
      ),
      powerPanelBlocker: (() => {
        const ray = new THREE.Raycaster(
          new THREE.Vector3(35, 1.5, -24.8),
          new THREE.Vector3(0, 0, -1),
          0,
          8
        );
        const hit = ray.intersectObjects(wallMeshes, false)[0];
        return !!hit && hit.point.z < -27;
      })()
    };
    SECURITY_HandleMouseDown({ button: 0 });
    const switched = SECURITY_GetState().cameraIndex;
    const switchedMarker = SECURITY_GetMinimapCameraInfo();
    SECURITY_HandleKeyDown({ code: 'KeyF', repeat: false, preventDefault() {} });
    await new Promise(resolve => requestAnimationFrame(resolve));

    p1.pos.set(35, 0, -24.7);
    p1.mesh.position.copy(p1.pos);
    SECURITY_HandleKeyDown({ code: 'KeyF', repeat: false, preventDefault() {} });
    await new Promise(resolve => setTimeout(resolve, 2150));
    const powerOff = SECURITY_GetState().powered;
    SECURITY_HandleKeyUp({ code: 'KeyF' });
    await new Promise(resolve => setTimeout(resolve, 100));
    SECURITY_HandleKeyDown({ code: 'KeyF', repeat: false, preventDefault() {} });
    await new Promise(resolve => setTimeout(resolve, 2150));
    const powerRestored = SECURITY_GetState().powered;
    SECURITY_HandleKeyUp({ code: 'KeyF' });
    return {
      entered,
      switched,
      switchedMarker,
      exited: !SECURITY_IsActive(),
      powerOff,
      powerRestored
    };
  })()`);
  if (!securityLocalTest.entered.active
      || !securityLocalTest.entered.hud
      || !securityLocalTest.entered.cam
      || securityLocalTest.entered.cameraCount !== 9
      || securityLocalTest.entered.cameraModels !== 9
      || securityLocalTest.entered.cameraNames.length !== 9
      || !securityLocalTest.entered.cameraNames.includes('东北走廊拐角')
      || !securityLocalTest.entered.cameraNames.includes('西南走廊拐角')
      || !securityLocalTest.entered.cameraNames.includes('监控室内部')
      || !securityLocalTest.entered.playerVisible
      || !securityLocalTest.entered.minimapVisible
      || securityLocalTest.entered.cameraMarker?.cameraIndex !== 0
      || Math.abs(securityLocalTest.entered.cameraMarker?.x) > 0.01
      || Math.abs(securityLocalTest.entered.cameraMarker?.z - 12) > 0.01
      || Math.abs(securityLocalTest.entered.operatorMarker?.x - (-35)) > 0.01
      || Math.abs(securityLocalTest.entered.operatorMarker?.z - 24.75) > 0.01
      || securityLocalTest.entered.operatorMarker?.color !== '#6db3ff'
      || securityLocalTest.entered.layout?.titleGap < 20
      || securityLocalTest.entered.layout?.rightMargin < 20
      || securityLocalTest.entered.layout?.titleLeft < securityLocalTest.entered.layout?.viewportWidth * 0.55
      || !securityLocalTest.entered.monitorCollider
      || !securityLocalTest.entered.powerCollider
      || !securityLocalTest.entered.powerPanelBlocker
      || securityLocalTest.switched !== 1
      || securityLocalTest.switchedMarker?.cameraIndex !== 1
      || Math.abs(securityLocalTest.switchedMarker?.x) > 0.01
      || Math.abs(securityLocalTest.switchedMarker?.z + 12) > 0.01
      || !securityLocalTest.exited
      || securityLocalTest.powerOff
      || !securityLocalTest.powerRestored) {
    throw new Error(`Security camera local test failed: ${JSON.stringify(securityLocalTest)}`);
  }
  const securityPeerTest = await host.evaluate(`(() => {
    const saved = {
      gameMode,
      running,
      gameState,
      isHost: NET.isHost,
      role: NET.role,
      myPeerId: NET.myPeerId,
      mySeat: NET.mySeat,
      p1Pos: p1.pos.clone(),
      p2Pos: p2.pos.clone()
    };
    try {
      gameMode = 'online';
      running = true;
      gameState = 'combat';
      NET.isHost = true;
      NET.role = 'player';
      NET.myPeerId = 'peer-host-test';
      NET.mySeat = 'blue';
      p2.hp = 100;
      p2.deadUntil = 0;
      p2.baseVisible = true;
      p1.pos.set(-35, 0, 24.75);
      p1.mesh.position.copy(p1.pos);
      SECURITY_ResetLocal();

      SECURITY_HandleKeyDown({ code: 'KeyF', repeat: false, preventDefault() {} });
      const hostEntered = SECURITY_IsActive()
        && SECURITY_GetState().controllerId === 'peer-host';
      SECURITY_HandleKeyDown({ code: 'KeyF', repeat: false, preventDefault() {} });
      const hostExited = !SECURITY_IsActive()
        && SECURITY_GetState().controllerId === null;

      p2.pos.set(-35, 0, 24.75);
      p2.mesh.position.copy(p2.pos);
      SECURITY_HandlePeerMessage({
        type: 'securityRequest', action: 'enter'
      }, 'peer-guest-test');
      const remoteController = SECURITY_GetState().controllerId;
      SECURITY_HandlePeerMessage({
        type: 'securityRequest', action: 'look', yaw: 0.36, pitch: 0.21
      }, 'peer-guest-test');
      const remoteLook = SECURITY_GetState();

      const sharedState = SECURITY_GetPeerState();
      NET.isHost = false;
      SECURITY_ResetLocal();
      SECURITY_ApplyPeerState(sharedState);
      const guestEntered = SECURITY_IsActive()
        && SECURITY_GetState().controllerId === 'peer-client';

      SECURITY_HandleKeyDown({ code: 'KeyF', repeat: false, preventDefault() {} });
      NET.isHost = true;
      SECURITY_ResetLocal();
      p2.pos.set(35, 0, -24.7);
      p2.mesh.position.copy(p2.pos);
      SECURITY_HandlePeerMessage({
        type: 'securityRequest', action: 'power'
      }, 'peer-guest-test');
      const remotePowerOff = SECURITY_GetState().powered === false;

      return {
        hostEntered,
        hostExited,
        remoteController,
        remoteYaw: remoteLook.yaw,
        remotePitch: remoteLook.pitch,
        guestEntered,
        remotePowerOff
      };
    } finally {
      gameMode = saved.gameMode;
      running = saved.running;
      gameState = saved.gameState;
      NET.isHost = saved.isHost;
      NET.role = saved.role;
      NET.myPeerId = saved.myPeerId;
      NET.mySeat = saved.mySeat;
      p1.pos.copy(saved.p1Pos);
      p1.mesh.position.copy(p1.pos);
      p2.pos.copy(saved.p2Pos);
      p2.mesh.position.copy(p2.pos);
      SECURITY_ResetLocal();
    }
  })()`);
  if (!securityPeerTest.hostEntered
      || !securityPeerTest.hostExited
      || securityPeerTest.remoteController !== 'peer-client'
      || Math.abs(securityPeerTest.remoteYaw - 0.36) >= 0.05
      || Math.abs(securityPeerTest.remotePitch - 0.21) >= 0.05
      || !securityPeerTest.guestEntered
      || !securityPeerTest.remotePowerOff) {
    throw new Error(`Peer security system failed: ${JSON.stringify(securityPeerTest)}`);
  }
  await host.evaluate('exitToLobby(); true');

  await host.evaluate(`
    SETTINGS_Open();
    document.getElementById('profilePlayerId').value = '测试玩家A';
    document.getElementById('profileSaveIdBtn').click();
    true;
  `);
  await joiner.evaluate(`
    SETTINGS_Open();
    document.getElementById('profilePlayerId').value = '测试玩家B';
    document.getElementById('profileSaveIdBtn').click();
    true;
  `);
  await Promise.all([
    waitForPageExpression(host, 'PROFILE_GetId() === "测试玩家A"', 5000, 'host ID save'),
    waitForPageExpression(joiner, 'PROFILE_GetId() === "测试玩家B"', 5000, 'joiner ID save'),
  ]);
  await Promise.all([
    host.evaluate('SETTINGS_Close(); true'),
    joiner.evaluate('SETTINGS_Close(); true'),
  ]);

  await host.evaluate(`(() => {
    Armory.open();
    Armory.switchType('knife');
    const item = document.querySelector('#armorySkinsList [data-skin-id="katana"]');
    if (!item) return false;
    item.click();
    return true;
  })()`);
  await waitForPageExpression(
    host,
    'WEAPON_SKIN_GetSelected("knife") === "katana" && PROFILE.info.skins?.knife === "katana"',
    8000,
    'katana skin persistence'
  );
  const katanaSkinTest = await host.evaluate(`(() => {
    Armory.close();
    setWeapon(p1, 'knife');
    const viewmodel = p1.vm.children[0] || null;
    const worldModel = p1.gunHolder.children[0] || null;
    const result = {
      selected: WEAPON_SKIN_GetSelected('knife'),
      viewmodelSkin: viewmodel?.userData?.weaponSkinId || null,
      worldSkin: worldModel?.userData?.weaponSkinId || null,
      viewmodelMeshCount: 0,
      bladeCurve: !!viewmodel?.userData?.bladeTip,
    };
    viewmodel?.traverse(object => { if (object.isMesh) result.viewmodelMeshCount++; });
    setWeapon(p1, 'rifle');
    return result;
  })()`);
  if (katanaSkinTest.selected !== 'katana'
      || katanaSkinTest.viewmodelSkin !== 'katana'
      || katanaSkinTest.worldSkin !== 'katana'
      || katanaSkinTest.viewmodelMeshCount !== 40
      || !katanaSkinTest.bladeCurve) {
    throw new Error(`Katana skin failed: ${JSON.stringify(katanaSkinTest)}`);
  }
  const katanaVisibilityTest = await host.evaluate(`(() => {
    const saved = {
      gameMode,
      running,
      gameState,
      p2Pos: p2.pos.clone(),
      p2DeadUntil: p2.deadUntil,
      p2BaseVisible: p2.baseVisible,
      p2MeshVisible: p2.mesh.visible,
    };
    try {
      gameMode = 'ai';
      running = true;
      gameState = 'combat';
      p2.pos.set(p1.pos.x, p1.pos.y, p1.pos.z - 5);
      p2.mesh.position.copy(p2.pos);
      p2.deadUntil = 0;
      p2.baseVisible = true;
      p2.mesh.visible = true;
      setWeapon(p1, 'knife');
      const viewmodel = p1.vm.children[0] || null;
      const gripAnchor = viewmodel?.userData?.gripAnchor || null;
      const rootPosition = viewmodel?.getWorldPosition(new THREE.Vector3()) || null;
      const gripPosition = gripAnchor?.getWorldPosition(new THREE.Vector3()) || null;
      updateSniperViewmodel(p1, 1 / 60, performance.now());
      render();
      return {
        gripOffset: rootPosition && gripPosition
          ? rootPosition.distanceTo(gripPosition)
          : null,
        viewmodelScale: viewmodel?.scale?.x || null,
        basePos: viewmodel?.userData?.basePos?.toArray() || null,
        baseRot: viewmodel?.userData?.baseRot?.toArray().slice(0, 3) || null,
        opponentVisible: !!p2.baseVisible && p2.mesh.visible,
      };
    } finally {
      setWeapon(p1, 'rifle');
      gameMode = saved.gameMode;
      running = saved.running;
      gameState = saved.gameState;
      p2.pos.copy(saved.p2Pos);
      p2.mesh.position.copy(p2.pos);
      p2.deadUntil = saved.p2DeadUntil;
      p2.baseVisible = saved.p2BaseVisible;
      p2.mesh.visible = saved.p2MeshVisible;
    }
  })()`);
  if (katanaVisibilityTest.gripOffset === null
      || katanaVisibilityTest.gripOffset > 0.2
      || katanaVisibilityTest.viewmodelScale !== 0.82
      || !katanaVisibilityTest.basePos
      || Math.abs(katanaVisibilityTest.basePos[0] - 0.31) > 0.0001
      || Math.abs(katanaVisibilityTest.basePos[1] + 0.29) > 0.0001
      || Math.abs(katanaVisibilityTest.basePos[2] + 0.52) > 0.0001
      || !katanaVisibilityTest.baseRot
      || Math.abs(katanaVisibilityTest.baseRot[0] - 0.08) > 0.0001
      || Math.abs(katanaVisibilityTest.baseRot[1] - (Math.PI / 2 - 0.30)) > 0.0001
      || Math.abs(katanaVisibilityTest.baseRot[2] - 0.18) > 0.0001
      || !katanaVisibilityTest.opponentVisible) {
    throw new Error(`Katana visibility/grip failed: ${JSON.stringify(katanaVisibilityTest)}`);
  }

  const aiKillFeedbackTest = await host.evaluate(`(() => {
    KILL_FEED.reset();
    KILL_FEED.handleKill({
      attackerId: 1,
      targetId: 2,
      attackerName: '测试玩家A',
      targetName: '红色AI',
      attackerTeam: 'blue',
      targetTeam: 'red',
      weapon: 'rifle',
      headshot: false,
    });
    const confirm = document.getElementById('lanKillConfirm');
    const local = {
      rows: document.getElementById('lanKillFeed')?.children.length || 0,
      selfKill: !!document.querySelector('#lanKillFeed .lan-kill-row.self-kill'),
      weaponSvg: !!document.querySelector('#lanKillFeed .lan-kill-weapon svg'),
      confirmVisible: !!confirm?.classList.contains('show'),
      confirmText: confirm?.textContent.trim() || '',
    };

    KILL_FEED.reset();
    KILL_FEED.handleKill({
      attackerId: 2,
      targetId: 1,
      attackerName: '红色AI',
      targetName: '测试玩家A',
      attackerTeam: 'red',
      targetTeam: 'blue',
      weapon: 'sniper',
      headshot: true,
    });
    const remote = {
      selfVictim: !!document.querySelector('#lanKillFeed .lan-kill-row.self-victim'),
      headshot: !!document.querySelector('#lanKillFeed .lan-kill-row.headshot'),
      confirmVisible: !!confirm?.classList.contains('show'),
    };
    KILL_FEED.reset();
    return { local, remote };
  })()`);
  if (aiKillFeedbackTest.local.rows !== 1
      || !aiKillFeedbackTest.local.selfKill
      || !aiKillFeedbackTest.local.weaponSvg
      || !aiKillFeedbackTest.local.confirmVisible
      || aiKillFeedbackTest.local.confirmText !== ''
      || !aiKillFeedbackTest.remote.selfVictim
      || !aiKillFeedbackTest.remote.headshot
      || aiKillFeedbackTest.remote.confirmVisible) {
    throw new Error(`AI kill feedback failed: ${JSON.stringify(aiKillFeedbackTest)}`);
  }

  const deathTransitionTest = await host.evaluate(`(() => {
    const saved = {
      gameMode,
      deadUntil: p1.deadUntil,
      baseVisible: p1.baseVisible,
      position: p1.cam.position.clone(),
      rotation: p1.cam.rotation.clone(),
    };
    try {
      gameMode = 'ai';
      p1.deadUntil = Infinity;
      const now = performance.now();
      const started = DEATH_TRANSITION_start(now);
      const lockedAtStart = DEATH_TRANSITION_isCameraLocked(now);
      DEATH_TRANSITION_update(now + 520);
      const midPosition = p1.cam.position.clone();
      const midPitch = p1.cam.rotation.x;
      const midOpacity = Number(getComputedStyle(
        document.getElementById('deathTransitionFade')
      ).opacity);
      const lockedDuringFall = DEATH_TRANSITION_isCameraLocked(now + 520);
      DEATH_TRANSITION_update(now + 1120);
      const unlockedAfterFall = !DEATH_TRANSITION_isCameraLocked(now + 1120);
      DEATH_TRANSITION_update(now + 1900);
      return {
        started,
        lockedAtStart,
        lockedDuringFall,
        unlockedAfterFall,
        fellLower: midPosition.y < saved.position.y - 0.2,
        tiltedBack: midPitch > saved.rotation.x + 0.2,
        fadeInProgress: midOpacity > 0 && midOpacity < 1,
        autoHidden: !DEATH_TRANSITION_isActive()
          && document.getElementById('deathTransitionFade').style.opacity === '0',
      };
    } finally {
      DEATH_TRANSITION_reset();
      gameMode = saved.gameMode;
      p1.deadUntil = saved.deadUntil;
      p1.baseVisible = saved.baseVisible;
      p1.cam.position.copy(saved.position);
      p1.cam.rotation.copy(saved.rotation);
      p1.cam.updateMatrixWorld(true);
    }
  })()`);
  if (!deathTransitionTest.started
      || !deathTransitionTest.lockedAtStart
      || !deathTransitionTest.lockedDuringFall
      || !deathTransitionTest.unlockedAfterFall
      || !deathTransitionTest.fellLower
      || !deathTransitionTest.tiltedBack
      || !deathTransitionTest.fadeInProgress
      || !deathTransitionTest.autoHidden) {
    throw new Error(`Death transition failed: ${JSON.stringify(deathTransitionTest)}`);
  }

  const hostProfileFile = path.join(dataDirectories.get('host'), 'profile.json');
  const savedProfile = JSON.parse(fs.readFileSync(hostProfileFile, 'utf8'));
  if (savedProfile.playerId !== '测试玩家A'
      || savedProfile.skins?.knife !== 'katana') {
    throw new Error('Profile ID or skin was not persisted to profile.json');
  }

  await Promise.all([
    host.evaluate('lanShowLobby(); true'),
    joiner.evaluate('lanShowLobby(); true'),
  ]);
  await Promise.all([
    waitForPageExpression(host, 'LANNET.connected', 10000, 'host local server connection'),
    waitForPageExpression(joiner, 'LANNET.connected', 10000, 'joiner local server connection'),
  ]);

  const localHost = await host.evaluate('location.host');
  const localJoiner = await joiner.evaluate('location.host');
  if (localHost === localJoiner) throw new Error('Test clients unexpectedly share one local server');

  await host.evaluate("document.getElementById('lanCreateBtn').click(); true");
  await waitForPageExpression(host, 'LAN.room && LAN.room.players.length === 1', 10000, 'room creation');
  const code = await host.evaluate('LAN.room.code');
  await waitForPageExpression(
    host,
    'document.getElementById("lanShareInvite").style.display !== "none" && document.getElementById("lanInviteUrl").value.includes("lanRoom=")',
    5000,
    'LAN invite URL'
  );
  const inviteUrl = await host.evaluate("document.getElementById('lanInviteUrl').value");
  if (!inviteUrl.startsWith('http://') || !inviteUrl.includes(code)) {
    throw new Error(`LAN invite URL is invalid: ${inviteUrl}`);
  }
  launchBrowser('browser-guest', 9333, inviteUrl);
  const browserTarget = await pageTarget(9333);
  const browserGuest = new CdpClient(browserTarget.webSocketDebuggerUrl);
  await browserGuest.open();
  await browserGuest.call('Runtime.enable');
  await waitForPageExpression(
    browserGuest,
    'window.LAN && window.LANNET && !window.electronAPI',
    20000,
    'browser guest scripts'
  );
  await waitForPageExpression(
    browserGuest,
    `document.getElementById('lanIdentityOverlay').style.display === 'flex'
      && document.getElementById('lanIdentityRoomCode').textContent === ${JSON.stringify(code)}`,
    10000,
    'browser guest identity prompt'
  );
  const browserIdentityPrompt = await browserGuest.evaluate(`({
    promptVisible: document.getElementById('lanIdentityOverlay').style.display === 'flex',
    roomCode: document.getElementById('lanIdentityRoomCode').textContent,
    joinedBeforeId: !!LAN.room
  })`);
  if (!browserIdentityPrompt.promptVisible
      || browserIdentityPrompt.roomCode !== code
      || browserIdentityPrompt.joinedBeforeId) {
    throw new Error(`Browser guest joined before choosing an ID: ${JSON.stringify(browserIdentityPrompt)}`);
  }
  await browserGuest.evaluate(`
    document.getElementById('lanIdentityInput').value = '网页玩家C';
    document.getElementById('lanIdentitySubmitBtn').click();
    true;
  `);
  await waitForPageExpression(
    browserGuest,
    `PROFILE_GetId() === '网页玩家C'
      && LAN.room && LAN.room.code === ${JSON.stringify(code)} && LAN.room.players.length === 2`,
    10000,
    'browser guest ID and auto join'
  );
  await browserGuest.call('Browser.close');
  await waitForPageExpression(host, 'LAN.room && LAN.room.players.length === 1', 8000, 'browser guest leave');

  await joiner.evaluate(`
    document.getElementById('lanRoomCodeInput').value = ${JSON.stringify(code)};
    document.getElementById('lanJoinBtn').click();
    true;
  `);
  await waitForPageExpression(
    joiner,
    'LAN.room && LAN.room.players.length === 2',
    20000,
    'room join through discovery'
  );
  await waitForPageExpression(host, 'LAN.room && LAN.room.players.length === 2', 10000, 'host room update');
  const lobbyLayout = await host.evaluate(`({
    playerRowHeights: Array.from(document.querySelectorAll('.lan-player-row')).map(row =>
      Math.round(row.getBoundingClientRect().height)
    ),
    emptySlotHeights: Array.from(document.querySelectorAll('.lan-empty-slot')).map(row =>
      Math.round(row.getBoundingClientRect().height)
    ),
    blueSlots: document.getElementById('lanBlueList').children.length,
    redSlots: document.getElementById('lanRedList').children.length,
    panelWidth: Math.round(document.querySelector('.lan-panel').getBoundingClientRect().width)
  })`);
  if (lobbyLayout.playerRowHeights.some(height => height < 60)
      || lobbyLayout.emptySlotHeights.some(height => height < 60)
      || lobbyLayout.blueSlots !== 5
      || lobbyLayout.redSlots !== 5) {
    throw new Error(`LAN lobby slots are too small: ${JSON.stringify(lobbyLayout)}`);
  }

  const joinConnection = await joiner.evaluate(`({
    currentUrl: LANNET.currentUrl,
    ownOrigin: location.origin,
    connected: LANNET.connected
  })`);
  if (!joinConnection.connected) throw new Error('Joiner lost the host connection');
  if (joinConnection.currentUrl.includes(localJoiner)) {
    throw new Error('Joiner remained connected to its own local server');
  }

  const room = await host.evaluate(`({
    code: LAN.room.code,
    players: LAN.room.players.map(player => ({
      id: player.id,
      name: player.name,
      team: player.team,
      owner: player.owner
    }))
  })`);
  if (new Set(room.players.map(player => player.team)).size !== 2) {
    throw new Error('Players were not split across both teams');
  }
  if (!room.players.some(player => player.name === '测试玩家A')) {
    throw new Error('Saved player ID was not sent to the room');
  }

  await host.evaluate(`(() => {
    const mapSelect = document.getElementById('lanRoomMapSelect');
    mapSelect.value = 'desert';
    mapSelect.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(
      host,
      'LAN.room.mapId === "desert" && document.getElementById("lanRoomMapSelect").value === "desert"',
      6000,
      'host room map update'
    ),
    waitForPageExpression(
      joiner,
      'LAN.room.mapId === "desert" && document.getElementById("lanRoomMapSelect").value === "desert"',
      6000,
      'joiner room map sync'
    ),
  ]);
  const roomMapSync = await Promise.all([
    host.evaluate(`({
      mapId: LAN.room.mapId,
      selectedMapId: document.getElementById('lanRoomMapSelect').value,
      optionCount: document.getElementById('lanRoomMapSelect').options.length,
      canEdit: !document.getElementById('lanRoomMapSelect').disabled
    })`),
    joiner.evaluate(`({
      mapId: LAN.room.mapId,
      selectedMapId: document.getElementById('lanRoomMapSelect').value,
      optionCount: document.getElementById('lanRoomMapSelect').options.length,
      canEdit: !document.getElementById('lanRoomMapSelect').disabled
    })`),
  ]);
  if (!roomMapSync[0].canEdit || roomMapSync[1].canEdit
      || roomMapSync.some(state => state.mapId !== 'desert'
        || state.selectedMapId !== 'desert'
        || state.optionCount !== 3)) {
    throw new Error(`Room map permissions or UI did not sync: ${JSON.stringify(roomMapSync)}`);
  }

  await joiner.evaluate("LANNET.send({ type: 'setMap', mapId: 'indoor_complex' }); true");
  await sleep(300);
  if (await joiner.evaluate('LAN.room.mapId') !== 'desert') {
    throw new Error('A non-owner changed the room map');
  }
  await host.evaluate(`(() => {
    const mapSelect = document.getElementById('lanRoomMapSelect');
    mapSelect.value = 'battlefield';
    mapSelect.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(host, 'LAN.room.mapId === "battlefield"', 6000, 'host room map restore'),
    waitForPageExpression(joiner, 'LAN.room.mapId === "battlefield"', 6000, 'joiner room map restore'),
  ]);

  await Promise.all([
    host.evaluate("document.getElementById('lanReadyBtn').click(); true"),
    joiner.evaluate("document.getElementById('lanReadyBtn').click(); true"),
  ]);
  await waitForPageExpression(host, 'LAN.room.players.every(player => player.ready)', 30000, 'ready state');

  const defaultRoomMode = await Promise.all([
    host.evaluate(`({
      roomMode: LAN.room.mode,
      selectedMode: document.getElementById('lanRoomModeSelect').value,
      ownerLabelRemoved: !document.getElementById('lanRoomOwner')
    })`),
    joiner.evaluate(`({
      roomMode: LAN.room.mode,
      selectedMode: document.getElementById('lanRoomModeSelect').value,
      ownerLabelRemoved: !document.getElementById('lanRoomOwner')
    })`),
  ]);
  if (defaultRoomMode.some(state => state.roomMode !== 'team'
      || state.selectedMode !== 'team'
      || !state.ownerLabelRemoved)) {
    throw new Error(`Default room mode is invalid: ${JSON.stringify(defaultRoomMode)}`);
  }

  await host.evaluate(`(() => {
    const modeSelect = document.getElementById('lanRoomModeSelect');
    modeSelect.value = 'survival';
    modeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(
      host,
      'LAN.room.mode === "survival" && document.getElementById("lanRoomModeSelect").value === "survival"',
      6000,
      'host room mode update'
    ),
    waitForPageExpression(
      joiner,
      'LAN.room.mode === "survival" && document.getElementById("lanRoomModeSelect").value === "survival"',
      6000,
      'joiner room mode sync'
    ),
  ]);
  const roomModeSync = await Promise.all([
    host.evaluate(`({
      mode: LAN.room.mode,
      selectedMode: document.getElementById('lanRoomModeSelect').value,
      optionCount: document.getElementById('lanRoomModeSelect').options.length,
      canEdit: !document.getElementById('lanRoomModeSelect').disabled,
      startDisabled: document.getElementById('lanStartBtn').disabled
    })`),
    joiner.evaluate(`({
      mode: LAN.room.mode,
      selectedMode: document.getElementById('lanRoomModeSelect').value,
      optionCount: document.getElementById('lanRoomModeSelect').options.length,
      canEdit: !document.getElementById('lanRoomModeSelect').disabled
    })`),
  ]);
  if (!roomModeSync[0].canEdit || roomModeSync[1].canEdit
      || roomModeSync.some(state => state.mode !== 'survival'
        || state.selectedMode !== 'survival'
        || state.optionCount !== 2)
      || !roomModeSync[0].startDisabled) {
    throw new Error(`Room mode permissions or UI did not sync: ${JSON.stringify(roomModeSync)}`);
  }
  const survivalMapLock = await Promise.all([
    host.evaluate(`({
      roomMap: LAN.room.mapId,
      selectedMap: document.getElementById('lanRoomMapSelect').value,
      disabled: document.getElementById('lanRoomMapSelect').disabled
    })`),
    joiner.evaluate(`({
      roomMap: LAN.room.mapId,
      selectedMap: document.getElementById('lanRoomMapSelect').value,
      disabled: document.getElementById('lanRoomMapSelect').disabled
    })`),
  ]);
  if (survivalMapLock.some(state => state.roomMap !== 'battlefield'
      || state.selectedMap !== 'battlefield'
      || !state.disabled)) {
    throw new Error(`Survival map was not locked to battlefield: ${JSON.stringify(survivalMapLock)}`);
  }

  await joiner.evaluate("LANNET.send({ type: 'setMode', mode: 'team' }); true");
  await sleep(300);
  if (await joiner.evaluate('LAN.room.mode') !== 'survival') {
    throw new Error('A non-owner changed the room mode');
  }
  await host.evaluate(`(() => {
    const modeSelect = document.getElementById('lanRoomModeSelect');
    modeSelect.value = 'team';
    modeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(host, 'LAN.room.mode === "team"', 6000, 'host room mode restore'),
    waitForPageExpression(joiner, 'LAN.room.mode === "team"', 6000, 'joiner room mode restore'),
  ]);
  await Promise.all([
    host.evaluate("document.getElementById('lanReadyBtn').click(); true"),
    joiner.evaluate("document.getElementById('lanReadyBtn').click(); true"),
  ]);
  await waitForPageExpression(host, 'LAN.room.players.every(player => player.ready)', 30000, 'ready after mode restore');
  await waitForPageExpression(host, '!document.getElementById(\'lanStartBtn\').disabled', 30000, 'start button');
  await host.evaluate("document.getElementById('lanStartBtn').click(); true");
  await Promise.all([
    waitForPageExpression(
      host,
      'LAN.loadingActive && window.LoadingManager.isActive() && document.querySelectorAll(".loading-player-row").length === 2',
      10000,
      'host synced loading UI'
    ),
    waitForPageExpression(
      joiner,
      'LAN.loadingActive && window.LoadingManager.isActive() && document.querySelectorAll(".loading-player-row").length === 2',
      10000,
      'joiner synced loading UI'
    ),
  ]);
  const lanLoadingUi = await Promise.all([
    host.evaluate(`({
      players: document.querySelectorAll('.loading-player-row').length,
      status: document.getElementById('loadingStatus').textContent,
      progress: window.LoadingManager.getProgress()
    })`),
    joiner.evaluate(`({
      players: document.querySelectorAll('.loading-player-row').length,
      status: document.getElementById('loadingStatus').textContent,
      progress: window.LoadingManager.getProgress()
    })`),
  ]);
  await Promise.all([
    waitForPageExpression(host, 'LAN.active && LAN.phase !== "lobby"', 30000, 'host match start'),
    waitForPageExpression(joiner, 'LAN.active && LAN.phase !== "lobby"', 30000, 'joiner match start'),
  ]);
  const lanPreloadTest = await Promise.all([
    host.evaluate(`({
      key: LAN.preloadReadyKey,
      tasks: LAN.preloadTaskCount,
      durationMs: LAN.lastPreloadMs,
      loadingActive: window.LoadingManager.isActive()
    })`),
    joiner.evaluate(`({
      key: LAN.preloadReadyKey,
      tasks: LAN.preloadTaskCount,
      durationMs: LAN.lastPreloadMs,
      loadingActive: window.LoadingManager.isActive()
    })`),
  ]);
  if (lanLoadingUi.some(ui => ui.players !== 2)
      || lanPreloadTest.some(state => !state.key || state.tasks < 10 || state.loadingActive)) {
    throw new Error(`LAN synchronized loading failed: ${JSON.stringify({ lanLoadingUi, lanPreloadTest })}`);
  }
  await waitForPageExpression(host, 'LAN.phase === "prep"', 4000, 'LAN preparation phase');
  const prepTimerText = await host.evaluate("document.getElementById('lanRoundTimer').textContent");
  if (!/^准备 \d{2}:\d{2}$/.test(prepTimerText)) {
    throw new Error(`LAN preparation timer format is invalid: ${prepTimerText}`);
  }
  const hostTargetId = await host.evaluate('LAN.selfId');
  await sleep(120);
  const readSpawnSides = client => client.evaluate(`(() => {
    const rows = [...LAN.playerStates.values()].map(state => {
      const model = state.id === LAN.selfId ? p1 : LAN.models.get(state.id);
      return {
        id: state.id,
        team: state.team,
        x: model?.pos?.x ?? NaN,
        z: model?.pos?.z ?? NaN,
        expectedX: state.spawnX,
        expectedZ: state.spawnZ,
        spawnSlot: state.spawnSlot
      };
    });
    return {
      rows,
      teamsSeparated: rows.every(row => row.team === 'blue'
        ? row.x < 0 && row.z < 0
        : row.x > 0 && row.z > 0),
      serverSpawnMatchesTeam: rows.every(row =>
        Number.isFinite(row.expectedX)
        && Number.isFinite(row.expectedZ)
        && (row.team === 'blue'
          ? row.expectedX < 0 && row.expectedZ < 0
          : row.expectedX > 0 && row.expectedZ > 0)
      )
    };
  })()`);
  const spawnSideInvariant = await Promise.all([
    readSpawnSides(host),
    readSpawnSides(joiner),
  ]);
  if (spawnSideInvariant.some(result =>
    result.rows.length !== 2
    || !result.teamsSeparated
    || !result.serverSpawnMatchesTeam
  )) {
    throw new Error(`LAN team spawn sides are invalid: ${JSON.stringify(spawnSideInvariant)}`);
  }
  const joinerVisionState = await joiner.evaluate(`(() => {
    LAN_VISION.paused = true;
    LANNET.send({ type: 'visionUpdate', targets: [${JSON.stringify(hostTargetId)}] });
    window.__e2eVisionTimer = setInterval(() => {
      LANNET.send({ type: 'visionUpdate', targets: [${JSON.stringify(hostTargetId)}] });
    }, 100);
    return { paused: LAN_VISION.paused };
  })()`);
  await waitForPageExpression(
    host,
    `Array.isArray(LAN.teamVision.red) && LAN.teamVision.red.includes(${JSON.stringify(hostTargetId)})`,
    5000,
    'shared vision server aggregation'
  );
  await waitForPageExpression(
    joiner,
    `Array.isArray(LAN.teamVision.red) && LAN.teamVision.red.includes(${JSON.stringify(hostTargetId)})`,
    5000,
    'shared vision client snapshot'
  );
  const minimapSharedVision = await joiner.evaluate(`({
    visible: MINIMAP_isEnemyVisible(${JSON.stringify(hostTargetId)}),
    shared: MINIMAP_getSharedVisionIds(),
    colors: MINIMAP_getTeamColors(),
    team: p1.team
  })`);
  const hostMinimapState = await host.evaluate(`(() => {
    const colors = MINIMAP_getTeamColors();
    const fakeId = 'test-minimap-teammate';
    const fake = makePlayer(9998, 0x3a7bd5, { x: p1.pos.x + 2, z: p1.pos.z, yaw: 0 }, 'rifle', true);
    fake.netId = fakeId;
    fake.team = p1.team;
    fake.baseVisible = true;
    LAN.models.set(fakeId, fake);
    LAN.playerStates.set(fakeId, {
      id: fakeId, name: fakeId, team: p1.team,
      x: fake.pos.x, y: fake.pos.y, z: fake.pos.z,
      alive: true, connected: true, hp: 100, height: HEIGHT_STAND,
      weapon: 'rifle', downed: false
    });
    const teammates = MINIMAP_collectTeammates();
    LAN.models.delete(fakeId);
    LAN.playerStates.delete(fakeId);
    _lanDisposeRemote(fake);
    return { colors, teammates, team: p1.team };
  })()`);
  await joiner.evaluate(`(() => {
    clearInterval(window.__e2eVisionTimer);
    delete window.__e2eVisionTimer;
    LANNET.send({ type: 'visionUpdate', targets: [] });
    LAN_VISION.paused = false;
    return true;
  })()`);
  if (!minimapSharedVision.visible
      || !minimapSharedVision.shared.includes(hostTargetId)
      || minimapSharedVision.team !== 'red'
      || minimapSharedVision.colors.teammate !== '#ff5040'
      || minimapSharedVision.colors.enemy !== '#6db3ff'
      || hostMinimapState.team !== 'blue'
      || hostMinimapState.colors.teammate !== '#6db3ff'
      || hostMinimapState.colors.enemy !== '#ff5040'
      || !hostMinimapState.teammates.includes('test-minimap-teammate')) {
    throw new Error(`Shared minimap vision failed: ${JSON.stringify({
      minimapSharedVision,
      hostMinimapState,
      joinerVisionState,
    })}`);
  }
  const minimapLargeTest = await host.evaluate(`(() => {
    MINIMAP_ToggleLarge();
    const overlay = document.getElementById('minimapLargeOverlay');
    const map = document.getElementById('minimap');
    const large = {
      open: MINIMAP_IsLarge(),
      overlayVisible: overlay?.style.display === 'flex',
      canvasWidth: map.width,
      parentId: map.parentElement?.id || '',
      title: document.getElementById('minimapLargeTitle')?.textContent || ''
    };
    MINIMAP_ToggleLarge();
    return {
      large,
      closed: !MINIMAP_IsLarge(),
      overlayHidden: overlay?.style.display === 'none',
      returnedToBody: map.parentElement === document.body,
      smallWidth: map.width
    };
  })()`);
  if (!minimapLargeTest.large.open
      || !minimapLargeTest.large.overlayVisible
      || minimapLargeTest.large.parentId !== 'minimapLargeOverlay'
      || minimapLargeTest.large.canvasWidth <= minimapLargeTest.smallWidth
      || !minimapLargeTest.closed
      || !minimapLargeTest.overlayHidden
      || !minimapLargeTest.returnedToBody) {
    throw new Error(`Minimap large map failed: ${JSON.stringify(minimapLargeTest)}`);
  }
  const minimapStructureTest = await host.evaluate(`(() => {
    updateMinimap();
    return MINIMAP_getStructureSummary();
  })()`);
  if (minimapStructureTest.bounds.minX !== -26
      || minimapStructureTest.bounds.maxX !== 26
      || minimapStructureTest.wall <= 0
      || minimapStructureTest.obstacle <= 0
      || minimapStructureTest.lowCover <= 0) {
    throw new Error(`Minimap structure layers failed: ${JSON.stringify(minimapStructureTest)}`);
  }
  const minimapCoverageTest = await host.evaluate(`(() => {
    const minimap = document.getElementById('minimap');
    const pixels = minimap.getContext('2d').getImageData(
      0, 0, minimap.width, minimap.height
    ).data;
    const counts = [0, 0, 0, 0];
    const samples = [0, 0, 0, 0];
    for (let y = 0; y < minimap.height; y += 4) {
      for (let x = 0; x < minimap.width; x += 4) {
        const index = (y * minimap.width + x) * 4;
        const luma = pixels[index] + pixels[index + 1] + pixels[index + 2];
        const quarter = (y >= minimap.height / 2 ? 2 : 0)
          + (x >= minimap.width / 2 ? 1 : 0);
        samples[quarter]++;
        if (luma >= 60) counts[quarter]++;
      }
    }
    return {
      ratios: counts.map((count, index) =>
        Number((count / Math.max(1, samples[index])).toFixed(3)))
    };
  })()`);
  if (minimapCoverageTest.ratios.some(ratio => ratio < 0.7)) {
    throw new Error(`Minimap does not cover the full canvas: ${JSON.stringify(minimapCoverageTest)}`);
  }
  await host.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyB', key: 'b', bubbles: true, cancelable: true
    }));
    window.dispatchEvent(new KeyboardEvent('keyup', {
      code: 'KeyB', key: 'b', bubbles: true, cancelable: true
    }));
    true;
  `);
  await waitForPageExpression(
    host,
    'document.getElementById("weaponPanel").style.display === "flex"',
    3000,
    'LAN preparation weapon panel open'
  );
  const prepStart = await host.evaluate('({ x: p1.pos.x, y: p1.pos.y, z: p1.pos.z })');
  await host.evaluate('keys.KeyW = true; true');
  await sleep(320);
  await host.evaluate('keys.KeyW = false; true');
  const prepMoved = await host.evaluate(`
    Math.hypot(p1.pos.x - ${prepStart.x}, p1.pos.z - ${prepStart.z}) > 0.05
  `);
  const prepJumped = await host.evaluate(`new Promise(resolve => {
    keys.Space = true;
    const startedAt = performance.now();
    function checkJump() {
      const jumped = p1.vy > 0.05 || !p1.onGround;
      if (jumped || performance.now() - startedAt > 400) {
        keys.Space = false;
        resolve(jumped);
        return;
      }
      requestAnimationFrame(checkJump);
    }
    checkJump();
  })`);
  await host.evaluate('mouse.leftDown = true; mouse.aim = true; true');
  await sleep(100);
  const prepFireBlocked = await host.evaluate('p1.input.fire === false && p1.input.aim === false');
  await host.evaluate('mouse.leftDown = false; mouse.aim = false; true');
  if (!prepMoved || !prepJumped || !prepFireBlocked) {
    throw new Error(`LAN preparation movement failed: moved=${prepMoved} jumped=${prepJumped} blocked=${prepFireBlocked}`);
  }
  await waitForPageExpression(host, 'LAN.models.size >= 1', 5000, 'remote player model');
  const lanWeaponModels = await host.evaluate(`
    (() => {
      const remote = Array.from(LAN.models.values())[0];
      return {
        ownUsesSimple: !!p1._lanSimpleWeapon,
        remoteUsesSimple: !!remote?._lanSimpleWeapon,
        remoteWeaponKey: remote?._lanSimpleWeaponKey || null,
        remoteGunPartCount: remote?.gunHolder?.children?.[0]?.children?.length || 0
      };
    })()
  `);
  if (lanWeaponModels.ownUsesSimple
      || !lanWeaponModels.remoteUsesSimple
      || lanWeaponModels.remoteWeaponKey !== 'rifle'
      || lanWeaponModels.remoteGunPartCount < 4) {
    throw new Error(`LAN weapon LOD is incorrect: ${JSON.stringify(lanWeaponModels)}`);
  }
  const weaponRangeTest = await host.evaluate(`({
    rifle: _weaponHitRange(WEAPONS.rifle),
    sniper: _weaponHitRange(WEAPONS.sniper),
    shotgun: _weaponHitRange(WEAPONS.shotgun),
    odin: _weaponHitRange(WEAPONS.odin),
    riflePierce: WEAPONS.rifle.pierce || 0,
    sniperPierce: WEAPONS.sniper.pierce || 0,
    sniperHipSpread: WEAPONS.sniper.hipSpread || 0,
    sniperAdsSpreadReduction: WEAPONS.sniper.adsSpreadReduction || 0,
    shotgunPierce: WEAPONS.shotgun.pierce || 0,
    odinPierce: WEAPONS.odin.pierce || 0
  })`);
  if (weaponRangeTest.rifle !== 150
      || weaponRangeTest.sniper !== 300
      || weaponRangeTest.shotgun !== 150
      || weaponRangeTest.odin !== 150
      || weaponRangeTest.riflePierce !== 0
      || weaponRangeTest.sniperPierce !== 4
      || weaponRangeTest.sniperHipSpread !== 0.012
      || weaponRangeTest.sniperAdsSpreadReduction !== 0.012
      || weaponRangeTest.shotgunPierce !== 0
      || weaponRangeTest.odinPierce !== 0) {
    throw new Error(`Weapon hit ranges are invalid: ${JSON.stringify(weaponRangeTest)}`);
  }
  const weaponSpreadTest = await host.evaluate(`(() => {
    const testPlayer = {
      weapon: WEAPONS.sniper,
      aiming: false,
      onGround: true,
      isMelee: false,
      isSmoke: false,
      isFlash: false,
      input: { forward: 0, right: 0 }
    };
    const hip = _getEffectiveWeaponSpread(testPlayer);
    testPlayer.input.forward = 1;
    const hipMoving = _getEffectiveWeaponSpread(testPlayer);
    testPlayer.aiming = true;
    const adsMoving = _getEffectiveWeaponSpread(testPlayer);
    testPlayer.input.forward = 0;
    const ads = _getEffectiveWeaponSpread(testPlayer);
    testPlayer.aiming = false;
    testPlayer.onGround = false;
    const hipAir = _getEffectiveWeaponSpread(testPlayer);
    testPlayer.aiming = true;
    const adsAir = _getEffectiveWeaponSpread(testPlayer);
    return { hip, hipMoving, ads, adsMoving, hipAir, adsAir };
  })()`);
  if (Math.abs(weaponSpreadTest.hip - 0.012) > 0.000001
      || Math.abs(weaponSpreadTest.hipMoving - 0.037) > 0.000001
      || weaponSpreadTest.ads !== 0
      || Math.abs(weaponSpreadTest.adsMoving - 0.025) > 0.000001
      || Math.abs(weaponSpreadTest.hipAir - 0.122) > 0.000001
      || Math.abs(weaponSpreadTest.adsAir - 0.110) > 0.000001) {
    throw new Error(`Sniper spread rules are invalid: ${JSON.stringify(weaponSpreadTest)}`);
  }
  const lanWeaponDetailTest = await host.evaluate(`(() => {
    const remote = Array.from(LAN.models.values())[0];
    const detailSelect = document.getElementById('gfxLanRemoteWeaponDetail');
    const read = () => {
      const weapon = remote?.gunHolder?.children?.[0];
      let meshes = 0;
      weapon?.traverse(object => {
        if (object.isMesh) meshes++;
      });
      return {
        setting: SETTINGS.graphics.lanRemoteWeaponDetail,
        marker: remote?._lanRemoteWeaponDetail || null,
        parts: weapon?.children?.length || 0,
        meshes,
        hasHdSkinData: !!weapon?.userData?.weaponSkinId,
        ownUsesSimple: !!p1._lanSimpleWeapon
      };
    };
    const choose = value => {
      detailSelect.value = value;
      detailSelect.dispatchEvent(new Event('change', { bubbles: true }));
      return read();
    };
    const simple = choose('simple');
    const detailed = choose('detailed');
    const simpleAgain = choose('simple');
    const detailedFinal = choose('detailed');
    const detailedTaskNames = buildGameLoadTasks('battlefield', 'lan')
      .map(task => task.name);
    const restoredDefault = choose('simple');
    SETTINGS_Save();
    return {
      simple,
      detailed,
      simpleAgain,
      detailedFinal,
      restoredDefault,
      detailedPreload: detailedTaskNames.some(name => name.includes('渲染远端精细枪')),
      simplePreloadRemoved: !detailedTaskNames.some(name => name.includes('渲染远端简易枪'))
    };
  })()`);
  if (lanWeaponDetailTest.simple.marker !== 'simple'
      || lanWeaponDetailTest.simpleAgain.marker !== 'simple'
      || lanWeaponDetailTest.detailed.marker !== 'detailed'
      || lanWeaponDetailTest.detailedFinal.marker !== 'detailed'
      || lanWeaponDetailTest.detailedFinal.setting !== 'detailed'
      || lanWeaponDetailTest.restoredDefault.marker !== 'simple'
      || lanWeaponDetailTest.restoredDefault.setting !== 'simple'
      || !lanWeaponDetailTest.detailedPreload
      || !lanWeaponDetailTest.simplePreloadRemoved
      || lanWeaponDetailTest.detailedFinal.meshes <= lanWeaponDetailTest.simple.meshes
      || !lanWeaponDetailTest.detailedFinal.hasHdSkinData
      || lanWeaponDetailTest.simple.ownUsesSimple
      || lanWeaponDetailTest.detailedFinal.ownUsesSimple) {
    throw new Error(`LAN remote weapon detail setting failed: ${JSON.stringify(lanWeaponDetailTest)}`);
  }
  const lanHostId = await host.evaluate('LAN.selfId');
  const savedLanAmmo = await host.evaluate('({ ammo: p1.ammo, reserve: p1.reserve })');
  await host.evaluate('p1.ammo = 11; p1.reserve = 44; true');
  await waitForPageExpression(
    joiner,
    `LAN.playerStates.get(${JSON.stringify(lanHostId)})?.ammo === 11
      && LAN.playerStates.get(${JSON.stringify(lanHostId)})?.reserve === 44`,
    4000,
    'LAN ammo state sync'
  );
  const lanAmmoStateTest = await joiner.evaluate(`({
    ammo: LAN.playerStates.get(${JSON.stringify(lanHostId)})?.ammo,
    reserve: LAN.playerStates.get(${JSON.stringify(lanHostId)})?.reserve
  })`);
  await host.evaluate(`p1.ammo = ${savedLanAmmo.ammo}; p1.reserve = ${savedLanAmmo.reserve}; true`);
  await host.evaluate("setWeapon(p1, 'knife'); true");
  await waitForPageExpression(
    joiner,
    `LAN.models.get(${JSON.stringify(lanHostId)})?._lanSimpleWeaponSkin === "katana"`,
    5000,
    'LAN katana skin sync'
  );
  const lanKatanaLod = await joiner.evaluate(`(() => {
    const player = LAN.models.get(${JSON.stringify(lanHostId)});
    let remoteMeshCount = 0;
    player?._lanSimpleWeapon?.traverse(object => {
      if (object.isMesh) remoteMeshCount++;
    });
    const spectator = makeViewmodel('knife', p1.mat, { skinId: 'katana' });
    let spectatorMeshCount = 0;
    spectator?.traverse(object => {
      if (object.isMesh) spectatorMeshCount++;
    });
    return {
      skin: player?._lanSimpleWeaponSkin || null,
      modelSkin: player?._lanSimpleWeapon?.userData?.weaponSkinId || null,
      remoteMeshCount,
      spectatorSkin: spectator?.userData?.weaponSkinId || null,
      spectatorMeshCount,
    };
  })()`);
  await host.evaluate("setWeapon(p1, 'rifle'); true");
  if (lanKatanaLod.skin !== 'katana'
      || lanKatanaLod.modelSkin !== null
      || lanKatanaLod.remoteMeshCount >= 20
      || lanKatanaLod.spectatorSkin !== 'katana'
      || lanKatanaLod.spectatorMeshCount !== 40) {
    throw new Error(`LAN katana LOD failed: ${JSON.stringify(lanKatanaLod)}`);
  }
  const lanSpawnSyncTest = await host.evaluate(`(() => {
    const remote = Array.from(LAN.models.values())
      .find(player => player.team !== p1.team);
    if (!remote) return { ok: false, reason: 'missing remote' };
    const state = LAN.playerStates.get(remote.netId);
    const positionBefore = remote.pos.clone();
    _lanSyncRemote({
      ...state,
      x: 0,
      y: 0,
      z: 0,
      positionReady: false,
      yaw: 0,
      pitch: 0,
    });
    const held = remote._netTargetPos.distanceTo(positionBefore) < 0.001;
    _lanSyncRemote(state);
    return {
      ok: held,
      held,
      spawnSlot: state?.spawnSlot,
      positionReady: state?.positionReady,
    };
  })()`);
  if (!lanSpawnSyncTest.ok) {
    throw new Error(`LAN spawn sync failed: ${JSON.stringify(lanSpawnSyncTest)}`);
  }
  const mapPingOpenTest = await host.evaluate(`(() => {
    MINIMAP_CloseLarge();
    MINIMAP_ClearTeamPings();
    const keyDown = new KeyboardEvent('keydown', {
      code: 'KeyM',
      key: 'm',
      bubbles: true,
      cancelable: true,
    });
    const keyUp = new KeyboardEvent('keyup', {
      code: 'KeyM',
      key: 'm',
      bubbles: true,
      cancelable: true,
    });
    document.dispatchEvent(keyDown);
    document.dispatchEvent(keyUp);
    const opened = MINIMAP_IsLarge();
    const pointerUnlockedWhileOpen = document.pointerLockElement === null;
    const map = document.getElementById('minimap');
    const rect = map.getBoundingClientRect();
    map.dispatchEvent(new MouseEvent('click', {
      button: 0,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
      bubbles: true,
      cancelable: true,
    }));
    const pingsWhileOpen = MINIMAP_GetTeamPings();
    document.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyM',
      key: 'm',
      bubbles: true,
      cancelable: true,
    }));
    document.dispatchEvent(keyUp);
    updateMinimap();
    const minimapPixels = map.getContext('2d').getImageData(
      0, 0, map.width, map.height
    ).data;
    let yellowPixels = 0;
    for (let index = 0; index < minimapPixels.length; index += 4) {
      if (minimapPixels[index] > 220
          && minimapPixels[index + 1] > 150
          && minimapPixels[index + 2] < 145) {
        yellowPixels++;
      }
    }
    return {
      opened,
      closedAgain: !MINIMAP_IsLarge(),
      pointerUnlocked: pointerUnlockedWhileOpen,
      pingsWhileOpen,
      yellowPixels,
    };
  })()`);
  await sleep(350);
  const mapPingTargets = await Promise.all([
    host.evaluate('MINIMAP_GetTeamPings()'),
    joiner.evaluate('MINIMAP_GetTeamPings()'),
  ]);
  const mapPingTest = {
    ...mapPingOpenTest,
    hostPings: mapPingTargets[0],
    enemyPings: mapPingTargets[1],
  };
  if (!mapPingTest.opened
      || !mapPingTest.closedAgain
      || !mapPingTest.pointerUnlocked
      || mapPingTest.pingsWhileOpen.length !== 1
      || Math.abs(mapPingTest.pingsWhileOpen[0].x) > 0.25
      || Math.abs(mapPingTest.pingsWhileOpen[0].z) > 0.25
      || mapPingTest.yellowPixels < 20
      || mapPingTest.hostPings.length !== 1
      || mapPingTest.enemyPings.length !== 0) {
    throw new Error(`Map ping failed: ${JSON.stringify(mapPingTest)}`);
  }
  const mapPingCapacityTest = await host.evaluate(`(() => {
    MINIMAP_ClearTeamPings();
    for (let index = 0; index <= 10; index++) {
      MINIMAP_SendTeamPing(index, index / 10);
    }
    const pings = MINIMAP_GetTeamPings();
    return {
      count: pings.length,
      hasOldest: pings.some(ping => Math.abs(ping.x) < 0.001),
      hasNewest: pings.some(ping => Math.abs(ping.x - 10) < 0.001),
      ttlValues: [...new Set(pings.map(ping => ping.expiresAt - ping.createdAt))],
    };
  })()`);
  await sleep(700);
  const mapPingCapacitySynced = await host.evaluate('MINIMAP_GetTeamPings()');
  const mapPingExpiryTest = await host.evaluate(`(() => {
    const pings = MINIMAP_GetTeamPings();
    const first = pings[0];
    if (!first) return { remaining: 0 };
    MINIMAP_ApplyTeamPing({ ...first, expiresAt: Date.now() - 1 });
    return {
      before: pings.length,
      remaining: MINIMAP_GetTeamPings().length,
    };
  })()`);
  if (mapPingCapacityTest.count !== 10
      || mapPingCapacityTest.hasOldest
      || !mapPingCapacityTest.hasNewest
      || mapPingCapacityTest.ttlValues.length !== 1
      || mapPingCapacityTest.ttlValues[0] !== 5000
      || mapPingCapacitySynced.length !== 10
      || mapPingExpiryTest.remaining !== mapPingExpiryTest.before - 1) {
    throw new Error(`Map ping lifetime failed: ${JSON.stringify({
      mapPingCapacityTest,
      mapPingCapacitySynced,
      mapPingExpiryTest,
    })}`);
  }
  const lanKillFeedbackTest = await host.evaluate(`(() => {
    const savedKillConfirm = window.sKillConfirm;
    const killConfirmCalls = [];
    window.sKillConfirm = options => killConfirmCalls.push(options);
    LAN_KILL_FEED.reset();
    LAN_KILL_FEED.handleKill({
      attackerId: LAN.selfId,
      targetId: 'kill-feed-target-1',
      attackerName: '测试玩家A',
      targetName: '测试玩家B',
      attackerTeam: p1.team,
      targetTeam: p1.team === 'blue' ? 'red' : 'blue',
      weapon: 'sniper',
      headshot: true,
    });
    LAN_KILL_FEED.handleKill({
      attackerId: LAN.selfId,
      targetId: 'kill-feed-target-2',
      attackerName: '测试玩家A',
      targetName: '测试玩家C',
      attackerTeam: p1.team,
      targetTeam: p1.team === 'blue' ? 'red' : 'blue',
      weapon: 'knife',
      headshot: false,
    });
    const selfName = document.querySelector('#lanKillFeed .lan-kill-name')?.textContent || 'test-player-a';
    const selfVictimName = document.querySelector('#lanKillFeed .lan-kill-row')
      ?.querySelectorAll('.lan-kill-name')[1]?.textContent || 'target';
    for (let index = 3; index <= 5; index++) {
      LAN_KILL_FEED.handleKill({
        attackerId: LAN.selfId,
        targetId: 'kill-feed-target-' + index,
        attackerName: selfName,
        targetName: selfVictimName,
        attackerTeam: p1.team,
        targetTeam: p1.team === 'blue' ? 'red' : 'blue',
        weapon: 'rifle',
        headshot: false,
      });
    }

    const feed = document.getElementById('lanKillFeed');
    const confirm = document.getElementById('lanKillConfirm');
    const first = feed?.querySelector('.lan-kill-row');
    const localResult = {
      rows: feed?.children.length || 0,
      firstKiller: first?.querySelector('.lan-kill-name')?.textContent || '',
      firstVictim: first?.querySelectorAll('.lan-kill-name')[1]?.textContent || '',
      streakBadges: [...(feed?.querySelectorAll('.lan-kill-streak') || [])]
        .map(badge => badge.textContent),
      weaponSvg: first?.querySelector('.lan-kill-weapon svg') !== null,
      hasHeadshotRow: !!feed?.querySelector('.lan-kill-row.headshot'),
      confirmVisible: !!confirm?.classList.contains('show'),
      confirmWeaponSvg: !!confirm?.querySelector('.lan-kill-confirm-weapon svg'),
      confirmPips: confirm?.querySelectorAll('.lan-kill-confirm-pips i').length || 0,
      soundCalls: killConfirmCalls.map(call => ({ ...call })),
      feedRight: feed?.getBoundingClientRect().right || 0,
      viewportWidth: innerWidth,
    };

    LAN_KILL_FEED.reset();
    LAN_KILL_FEED.handleKill({
      attackerId: 'remote-killer',
      targetId: 'remote-victim',
      attackerName: '测试玩家B',
      targetName: '测试玩家C',
      attackerTeam: 'red',
      targetTeam: 'blue',
      weapon: 'rifle',
      headshot: false,
    });
    const remoteResult = {
      rows: feed?.children.length || 0,
      confirmVisible: !!confirm?.classList.contains('show'),
      hasWeaponSvg: !!feed?.querySelector('.lan-kill-weapon svg'),
      soundCount: killConfirmCalls.length,
    };
    const savedLAN_isSpectating = window.LAN_isSpectating;
    const savedSpectateNetId = LAN.spectateNetId;
    const soundsBeforeSpectatedKill = killConfirmCalls.length;
    window.LAN_isSpectating = () => true;
    LAN.spectateNetId = 'remote-killer';
    LAN_KILL_FEED.handleKill({
      attackerId: 'remote-killer',
      targetId: 'spectated-target',
      attackerName: 'spectated-teammate',
      targetName: 'spectated-victim',
      attackerTeam: p1.team,
      targetTeam: p1.team === 'blue' ? 'red' : 'blue',
      weapon: 'sniper',
      headshot: true,
    });
    const spectatedResult = {
      confirmVisible: !!confirm?.classList.contains('show'),
      confirmWeaponSvg: !!confirm?.querySelector('.lan-kill-confirm-weapon svg'),
      soundCount: killConfirmCalls.length - soundsBeforeSpectatedKill,
    };
    window.LAN_isSpectating = savedLAN_isSpectating;
    LAN.spectateNetId = savedSpectateNetId;
    const iconCoverage = {};
    for (const weapon of ['rifle', 'sniper', 'shotgun', 'odin', 'knife', 'barrel', 'smoke', 'flash', 'medkit']) {
      LAN_KILL_FEED.reset();
      LAN_KILL_FEED.handleKill({
        attackerId: LAN.selfId,
        targetId: 'icon-target-' + weapon,
        attackerName: 'icon-test',
        targetName: 'icon-victim',
        attackerTeam: p1.team,
        targetTeam: p1.team === 'blue' ? 'red' : 'blue',
        weapon,
        headshot: false,
      });
      const svg = document.querySelector('#lanKillFeed .lan-kill-weapon svg');
      const rect = svg?.getBoundingClientRect();
      iconCoverage[weapon] = {
        paths: svg?.querySelectorAll('path').length || 0,
        width: rect?.width || 0,
        height: rect?.height || 0,
      };
    }
    window.sKillConfirm = savedKillConfirm;
    LAN_KILL_FEED.reset();
    return { localResult, remoteResult, spectatedResult, iconCoverage };
  })()`);
  if (lanKillFeedbackTest.localResult.rows !== 5
      || lanKillFeedbackTest.localResult.streakBadges.join(',') !== 'V,IV,III'
      || lanKillFeedbackTest.localResult.firstKiller !== '测试玩家A'
      || lanKillFeedbackTest.localResult.firstVictim !== '测试玩家C'
      || !lanKillFeedbackTest.localResult.weaponSvg
      || !lanKillFeedbackTest.localResult.hasHeadshotRow
      || !lanKillFeedbackTest.localResult.confirmVisible
      || !lanKillFeedbackTest.localResult.confirmWeaponSvg
      || lanKillFeedbackTest.localResult.confirmPips !== 5
      || lanKillFeedbackTest.localResult.soundCalls.length !== 5
      || !lanKillFeedbackTest.localResult.soundCalls[0].headshot
      || lanKillFeedbackTest.localResult.soundCalls[0].streak !== 1
      || lanKillFeedbackTest.localResult.soundCalls[1].streak !== 2
      || lanKillFeedbackTest.localResult.soundCalls[4].streak !== 5
      || lanKillFeedbackTest.localResult.feedRight > lanKillFeedbackTest.localResult.viewportWidth - 12
      || lanKillFeedbackTest.remoteResult.rows !== 1
      || lanKillFeedbackTest.remoteResult.soundCount !== 5
      || lanKillFeedbackTest.remoteResult.confirmVisible
      || !lanKillFeedbackTest.remoteResult.hasWeaponSvg
      || !lanKillFeedbackTest.spectatedResult.confirmVisible
      || !lanKillFeedbackTest.spectatedResult.confirmWeaponSvg
      || lanKillFeedbackTest.spectatedResult.soundCount !== 1
      || Object.values(lanKillFeedbackTest.iconCoverage)
        .some(icon => icon.paths < 2 || icon.width <= 0 || icon.height <= 0)) {
    throw new Error(`LAN kill feedback failed: ${JSON.stringify(lanKillFeedbackTest)}`);
  }
  const killConfirmAudioTest = await host.evaluate(`(() => {
    const ac = audio();
    const silent = ac.createGain();
    silent.gain.value = 0.0001;
    silent.connect(ac.destination);
    sKillConfirm({ weapon: 'rifle', headshot: false, streak: 1, destination: silent });
    sKillConfirm({ weapon: 'sniper', headshot: true, streak: 3, destination: silent });
    return true;
  })()`);
  if (!killConfirmAudioTest) throw new Error('Kill confirmation audio failed');
  await waitForPageExpression(
    host,
    'LAN.playerStates.size === 2 && [...LAN.playerStates.values()].every(player => Number.isFinite(player.kills))',
    5000,
    'match stat snapshot'
  );

  await sleep(1500);
  const performanceSample = await samplePerformance(host);

  await host.evaluate(`
    LAN.active = false;
    LAN_foreachRemote(player => { player.baseVisible = false; player.mesh.visible = false; });
    true;
  `);
  const performanceWithoutRemotes = await samplePerformance(host, 2000);
  await host.evaluate(`
    LAN_foreachRemote((player, state) => {
      player.baseVisible = !!state.alive;
      player.mesh.visible = !!state.alive;
    });
    LAN.active = true;
    true;
  `);

  await host.evaluate(`
    SETTINGS.performance.autoOptimization = false;
    SETTINGS_ApplyGraphics(true);
    true;
  `);
  const performanceUnoptimized = await samplePerformance(host, 2000);
  await host.evaluate(`
    SETTINGS.performance.autoOptimization = true;
    SETTINGS_ApplyGraphics(true);
    true;
  `);

  const hostSelfId = await host.evaluate('LAN.selfId');
  const targetId = room.players.find(player => player.id !== hostSelfId).id;
  await waitForPageExpression(host, 'LAN.phase === "round"', 8000, 'round combat start');
  const combatTimerText = await host.evaluate("document.getElementById('lanRoundTimer').textContent");
  if (!/^战斗 \d{2}:\d{2}$/.test(combatTimerText) || !combatTimerText.startsWith('战斗 03:') && !combatTimerText.startsWith('战斗 02:')) {
    throw new Error(`LAN combat timer format is invalid: ${combatTimerText}`);
  }
  const panelClosedAtCombat = await host.evaluate(
    'document.getElementById("weaponPanel").style.display === "none"'
  );
  const panelClosedByFallback = await host.evaluate(`(() => {
    const panel = document.getElementById('weaponPanel');
    panel.style.display = 'flex';
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyB', key: 'b', bubbles: true, cancelable: true
    }));
    window.dispatchEvent(new KeyboardEvent('keyup', {
      code: 'KeyB', key: 'b', bubbles: true, cancelable: true
    }));
    return panel.style.display === 'none';
  })()`);
  if (!panelClosedAtCombat || !panelClosedByFallback) {
    throw new Error(`LAN weapon panel lifecycle failed: ${JSON.stringify({
      panelClosedAtCombat,
      panelClosedByFallback
    })}`);
  }
  const weaponPanelLifecycleTest = {
    openedInPrep: true,
    closedAtCombat: panelClosedAtCombat,
    bFallbackClose: panelClosedByFallback
  };
  const flashIndicatorId = `e2e-flash-indicator-${Date.now()}`;
  await host.evaluate(`(async () => {
    const target = LAN.models.get(${JSON.stringify(targetId)});
    if (!target) return false;
    const now = performance.now();
    const pos = new THREE.Vector3(
      target.pos.x,
      target.pos.y + 1.7,
      target.pos.z - 0.8
    );
    applyLANFlashResult(
      pos,
      now,
      [${JSON.stringify(targetId)}],
      FLASH.flashDurationMs
    );
    LAN_broadcastFx('flashDetonate', {
      id: ${JSON.stringify(flashIndicatorId)},
      px: pos.x, py: pos.y, pz: pos.z,
      targets: [${JSON.stringify(targetId)}],
      durationMs: FLASH.flashDurationMs
    });
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(
      host,
      `LAN.models.get(${JSON.stringify(targetId)})?.flashIndicator?.visible === true`,
      4000,
      'remote flash indicator'
    ),
    waitForPageExpression(
      joiner,
      'p1.flashUntil > performance.now() && parseFloat(document.getElementById("flashOverlay").style.opacity || "0") > 0',
      4000,
      'flashed player screen overlay'
    ),
  ]);
  const flashIndicatorTest = {
    remoteIndicator: await host.evaluate(`(() => {
      const player = LAN.models.get(${JSON.stringify(targetId)});
      const indicator = player?.flashIndicator;
      return {
        visible: !!indicator?.visible,
        aboveHead: !!indicator && indicator.position.y > 1.4,
        white: indicator?.userData?.sphere?.material?.color?.getHexString?.() === 'ffffff'
      };
    })()`),
    localFlashRemain: await joiner.evaluate('p1.flashUntil - performance.now()'),
  };
  if (!flashIndicatorTest.remoteIndicator.visible
      || !flashIndicatorTest.remoteIndicator.aboveHead
      || !flashIndicatorTest.remoteIndicator.white
      || flashIndicatorTest.localFlashRemain <= 0
      || flashIndicatorTest.localFlashRemain > 3100) {
    throw new Error(`LAN flash indicator failed: ${JSON.stringify(flashIndicatorTest)}`);
  }
  await Promise.all([
    host.evaluate(`(() => {
      const player = LAN.models.get(${JSON.stringify(targetId)});
      if (player) player.flashUntil = 0;
      return true;
    })()`),
    joiner.evaluate('p1.flashUntil = 0; true'),
  ]);
  const minimapEnemyTest = await host.evaluate(`(() => {
    const remote = LAN.models.get(${JSON.stringify(targetId)});
    const state = LAN.playerStates.get(${JSON.stringify(targetId)});
    if (!remote || !state) return { ok: false, reason: 'remote missing' };
    const saved = {
      team: p1.team,
      camQuaternion: p1.cam.quaternion.clone(),
      remotePosition: remote.pos.clone(),
      remoteMeshPosition: remote.mesh.position.clone(),
      remoteTarget: remote._netTargetPos?.clone() || null,
      state
    };
    try {
      p1.team = 'blue';
      LAN.playerStates.set(${JSON.stringify(targetId)}, {
        ...state,
        team: 'red',
        alive: true,
        downed: false,
        connected: true
      });
      remote.team = 'red';
      remote.baseVisible = true;
      remote.mesh.visible = true;
      const cameraPosition = p1.cam.getWorldPosition(new THREE.Vector3());
      let visible = false;
      for (const distance of [0.65, 0.9, 1.2, 1.8]) {
        for (let i = 0; i < 8 && !visible; i++) {
          const angle = -Math.PI / 2 + i * Math.PI / 4;
          const x = cameraPosition.x + Math.cos(angle) * distance;
          const z = cameraPosition.z + Math.sin(angle) * distance;
          remote.pos.set(x, terrainGroundAt(x, z), z);
          remote.mesh.position.copy(remote.pos);
          p1.cam.lookAt(
            remote.pos.x,
            remote.pos.y + 1.0,
            remote.pos.z
          );
          p1.cam.updateMatrixWorld(true);
          visible = MINIMAP_isEnemyVisible(${JSON.stringify(targetId)});
        }
        if (visible) break;
      }
      return {
        ok: true,
        enemies: MINIMAP_collectEnemies(),
        visible
      };
    } finally {
      p1.team = saved.team;
      p1.cam.quaternion.copy(saved.camQuaternion);
      p1.cam.updateMatrixWorld(true);
      remote.pos.copy(saved.remotePosition);
      remote.mesh.position.copy(saved.remoteMeshPosition);
      if (saved.remoteTarget && remote._netTargetPos) {
        remote._netTargetPos.copy(saved.remoteTarget);
      }
      LAN.playerStates.set(${JSON.stringify(targetId)}, saved.state);
    }
  })()`);
  if (!minimapEnemyTest.ok
      || !minimapEnemyTest.enemies.includes(targetId)
      || !minimapEnemyTest.visible) {
    throw new Error(`LAN minimap enemy visibility failed: ${JSON.stringify(minimapEnemyTest)}`);
  }
  const lanXrayTest = await host.evaluate(`(() => {
    const remote = LAN.models.get(${JSON.stringify(targetId)});
    const state = LAN.playerStates.get(${JSON.stringify(targetId)});
    const wall = colliders
      .filter(c => Number.isFinite(c.x0) && Number.isFinite(c.x1)
        && Number.isFinite(c.z0) && Number.isFinite(c.z1)
        && c.top >= 1.5
        && Math.abs(c.x1 - c.x0) >= 1
        && Math.abs(c.z1 - c.z0) >= 1)
      .sort((a, b) => {
        const aw = (a.x1 - a.x0) * (a.z1 - a.z0);
        const bw = (b.x1 - b.x0) * (b.z1 - b.z0);
        return bw - aw;
      })[0];
    if (!remote || !state || !wall) {
      return { ok: false, reason: 'missing target or wall' };
    }
    const saved = {
      team: p1.team,
      pos: p1.pos.clone(),
      camPosition: p1.cam.position.clone(),
      camQuaternion: p1.cam.quaternion.clone(),
      remotePosition: remote.pos.clone(),
      remoteMeshPosition: remote.mesh.position.clone(),
      remoteTarget: remote._netTargetPos?.clone() || null,
      state,
      xrayWasOn: isXrayOn()
    };
    try {
      p1.team = 'blue';
      LAN.playerStates.set(${JSON.stringify(targetId)}, {
        ...state,
        team: 'red',
        alive: true,
        downed: false,
        connected: true
      });
      remote.team = 'red';
      remote.baseVisible = true;
      remote.mesh.visible = true;
      const cx = (wall.x0 + wall.x1) / 2;
      const minZ = Math.min(wall.z0, wall.z1);
      const maxZ = Math.max(wall.z0, wall.z1);
      p1.pos.set(cx, terrainGroundAt(cx, minZ - 2.5), minZ - 2.5);
      p1.cam.position.set(
        p1.pos.x,
        p1.pos.y + p1.eyeH,
        p1.pos.z
      );
      remote.pos.set(cx, terrainGroundAt(cx, maxZ + 2.5), maxZ + 2.5);
      remote.mesh.position.copy(remote.pos);
      p1.cam.lookAt(
        remote.pos.x,
        remote.pos.y + 1.1,
        remote.pos.z
      );
      p1.cam.updateMatrixWorld(true);
      handleSpecialCommand('xray on');
      updateXrayVisibility();
      let xrayMaterial = false;
      remote.mesh.traverse(o => {
        if (!o.isMesh) return;
        if (o.material === o.userData._xrayMat
            && o.material.depthTest === false
            && o.material.color?.getHexString?.() === 'ff3355') {
          xrayMaterial = true;
        }
      });
      const applied = !!remote._xrayApplied && xrayMaterial;
      handleSpecialCommand('xray off');
      const restored = !remote._xrayApplied;
      return { ok: applied && restored, applied, restored };
    } finally {
      if (saved.xrayWasOn) handleSpecialCommand('xray on');
      else handleSpecialCommand('xray off');
      p1.team = saved.team;
      p1.pos.copy(saved.pos);
      p1.cam.position.copy(saved.camPosition);
      p1.cam.quaternion.copy(saved.camQuaternion);
      p1.cam.updateMatrixWorld(true);
      remote.pos.copy(saved.remotePosition);
      remote.mesh.position.copy(saved.remoteMeshPosition);
      if (saved.remoteTarget && remote._netTargetPos) {
        remote._netTargetPos.copy(saved.remoteTarget);
      }
      LAN.playerStates.set(${JSON.stringify(targetId)}, saved.state);
    }
  })()`);
  if (!lanXrayTest.ok) {
    throw new Error(`LAN xray failed: ${JSON.stringify(lanXrayTest)}`);
  }
  const xrayCommandFilterTest = await host.evaluate(`(() => {
    const wasOn = isXrayOn();
    const chineseAliasHandled = handleSpecialCommand('打开透视');
    const shortAliasHandled = handleSpecialCommand('xray');
    const onHandled = handleSpecialCommand('XRAY ON');
    const enabled = isXrayOn();
    const offHandled = handleSpecialCommand('xray off');
    if (wasOn) handleSpecialCommand('xray on');
    return {
      chineseAliasHandled,
      shortAliasHandled,
      onHandled,
      enabled,
      offHandled,
      disabled: !isXrayOn()
    };
  })()`);
  if (xrayCommandFilterTest.chineseAliasHandled
      || xrayCommandFilterTest.shortAliasHandled
      || !xrayCommandFilterTest.onHandled
      || !xrayCommandFilterTest.enabled
      || !xrayCommandFilterTest.offHandled
      || !xrayCommandFilterTest.disabled) {
    throw new Error(`Xray command filter failed: ${JSON.stringify(xrayCommandFilterTest)}`);
  }
  const trajectoryPreviewTest = await host.evaluate(`
    (() => {
      const wall = colliders
        .filter(c => Number.isFinite(c.x0) && Number.isFinite(c.x1)
          && Number.isFinite(c.z0) && Number.isFinite(c.z1)
          && c.top >= 1.2
          && Math.abs(c.x1 - c.x0) >= 0.8
          && Math.abs(c.z1 - c.z0) >= 0.8)
        .sort((a, b) => {
          const ad = Math.hypot((a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2);
          const bd = Math.hypot((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
          return ad - bd;
        })[0];
      if (!wall) return { ok: false, reason: 'wall missing' };

      const origin = new THREE.Vector3(
        (wall.x0 + wall.x1) / 2,
        Math.min(1.0, wall.top - 0.1),
        Math.min(wall.z0, wall.z1) - 0.5
      );
      const path = simulateThrowTrajectory(
        origin,
        new THREE.Vector3(0, 0, 1),
        20, 0.35, GRAV, 0.35, 0.55,
        SMOKE_TRAJ_STEPS, SMOKE_TRAJ_DT, 5
      );
      return {
        ok: true,
        pathLength: path.length,
        visibleCount: path.visibleCount,
        firstImpact: path.impacts[0] || null,
        bounced: path.bounceLevels.includes(1),
        visualReady: !!(smokeTrajLine?.userData?.points
          && smokeTrajLine?.userData?.marker),
        warmupReady: warmupTrajectoryPreview()
      };
    })()
  `);
  if (!trajectoryPreviewTest.ok
      || trajectoryPreviewTest.firstImpact?.kind !== 'world'
      || !trajectoryPreviewTest.bounced
      || !trajectoryPreviewTest.visualReady
      || !trajectoryPreviewTest.warmupReady) {
    throw new Error(`Trajectory preview regression: ${JSON.stringify(trajectoryPreviewTest)}`);
  }
  const smokeResultId = `e2e-smoke-${Date.now()}`;
  await host.evaluate(`
    (() => {
      const id = ${JSON.stringify(smokeResultId)};
      const origin = new THREE.Vector3(0, 2.2, 0);
      const velocity = new THREE.Vector3(0, 0, 0);
      spawnSmokeProjectile(
        origin,
        velocity,
        180,
        performance.now(),
        id,
        'blue'
      );
      LAN_broadcastFx('smoke', {
        id,
        px: origin.x, py: origin.y, pz: origin.z,
        vx: 0, vy: 0, vz: 0,
        fuseMs: 180,
        team: 'blue'
      });
      return true;
    })()
  `);
  await Promise.all([
    waitForPageExpression(
      host,
      `activeSmokes.some(s => s.id === ${JSON.stringify(smokeResultId)} && !!s.cloudMesh)`,
      6000,
      'host authoritative smoke result'
    ),
    waitForPageExpression(
      joiner,
      `activeSmokes.some(s => s.id === ${JSON.stringify(smokeResultId)} && !!s.cloudMesh)`,
      6000,
      'joiner authoritative smoke result'
    ),
  ]);
  await sleep(1400);
  const smokeResultTest = await Promise.all([
    host.evaluate(`(() => {
      const entries = activeSmokes.filter(s => s.id === ${JSON.stringify(smokeResultId)});
      const smoke = entries[0];
      return smoke ? {
        count: entries.length,
        state: smoke.state,
        waitingForLanResult: !!smoke._waitForLanResult,
        x: smoke.pos.x,
        y: smoke.pos.y,
        z: smoke.pos.z
      } : null;
    })()`),
    joiner.evaluate(`(() => {
      const entries = activeSmokes.filter(s => s.id === ${JSON.stringify(smokeResultId)});
      const smoke = entries[0];
      return smoke ? {
        count: entries.length,
        state: smoke.state,
        waitingForLanResult: !!smoke._waitForLanResult,
        x: smoke.pos.x,
        y: smoke.pos.y,
        z: smoke.pos.z
      } : null;
    })()`),
  ]);
  const [hostSmokeResult, joinerSmokeResult] = smokeResultTest;
  const smokeResultPositionError = Math.hypot(
    hostSmokeResult.x - joinerSmokeResult.x,
    hostSmokeResult.y - joinerSmokeResult.y,
    hostSmokeResult.z - joinerSmokeResult.z
  );
  if (hostSmokeResult.count !== 1
      || joinerSmokeResult.count !== 1
      || hostSmokeResult.waitingForLanResult
      || joinerSmokeResult.waitingForLanResult
      || smokeResultPositionError > 0.001) {
    throw new Error(`LAN smoke result mismatch: ${JSON.stringify({
      hostSmokeResult,
      joinerSmokeResult,
      smokeResultPositionError,
    })}`);
  }
  await Promise.all([
    host.evaluate('clearAllSmokes(); true'),
    joiner.evaluate('clearAllSmokes(); true'),
  ]);
  const shotVisualTest = await host.evaluate(`
    (() => {
      const savedQuaternion = p1.cam.quaternion.clone();
      const savedHandler = LAN_onLocalShot;
      const cameraPosition = p1.cam.getWorldPosition(new THREE.Vector3());
      const muzzlePosition = muzzleWorld(p1, new THREE.Vector3());
      let visual = null;
      LAN_onLocalShot = (hits, weapon, nextVisual) => { visual = nextVisual; };
      try {
        LAN_tryFire(p1, performance.now() + 5000, WEAPONS.rifle);
      } finally {
        LAN_onLocalShot = savedHandler;
        p1.cam.quaternion.copy(savedQuaternion);
        p1.cam.updateMatrixWorld(true);
      }
      if (!visual) return { ok: false };
      return {
        ok: true,
        distanceToMuzzle: Math.hypot(
          visual.sx - muzzlePosition.x,
          visual.sy - muzzlePosition.y,
          visual.sz - muzzlePosition.z
        ),
        distanceToCamera: Math.hypot(
          visual.sx - cameraPosition.x,
          visual.sy - cameraPosition.y,
          visual.sz - cameraPosition.z
        )
      };
    })()
  `);
  if (!shotVisualTest.ok
      || shotVisualTest.distanceToMuzzle > 0.02
      || shotVisualTest.distanceToCamera < 0.1) {
    throw new Error(`LAN shot visual did not start at the muzzle: ${JSON.stringify(shotVisualTest)}`);
  }
  const lanAiEnabledBeforeImpactTrace = await host.evaluate('LAN_AI.enabled');
  await Promise.all([
    host.evaluate('clearAllBulletHoles(); LAN_AI.enabled = false; true'),
    joiner.evaluate('clearAllBulletHoles(); true'),
  ]);
  await sleep(150);
  await host.evaluate(`LANNET.send({
    type: 'shot',
    weapon: 'rifle',
    hits: [],
    visual: {
      sx: 12, sy: 1.4, sz: 12,
      ex: 12, ey: 1.4, ez: 8
    },
    impacts: [{
      x: 12, y: 1.4, z: 8,
      nx: 0, ny: 0, nz: -1
    }]
  }); true`);
  await waitForPageExpression(
    joiner,
    'dumpTracePool().active === 1',
    4000,
    'remote bullet hole sync'
  );
  const remoteBulletHoleTrace = await Promise.all([
    host.evaluate('dumpTracePool().active'),
    joiner.evaluate('dumpTracePool().active'),
  ]);
  await sleep(300);
  await host.evaluate(`LANNET.send({
    type: 'melee',
    targets: [],
    impact: {
      x: 13, y: 1.2, z: 8,
      nx: 0, ny: 0, nz: -1,
      yaw: 0.4,
      isVertical: true
    }
  }); true`);
  await waitForPageExpression(
    joiner,
    'dumpTracePool().active === 2',
    4000,
    'remote slash mark sync'
  );
  const remoteImpactTrace = {
    bulletHole: remoteBulletHoleTrace,
    slashMark: await Promise.all([
      host.evaluate('dumpTracePool().active'),
      joiner.evaluate('dumpTracePool().active'),
    ])
  };
  if (remoteImpactTrace.bulletHole[0] !== 0
      || remoteImpactTrace.bulletHole[1] !== 1
      || remoteImpactTrace.slashMark[0] !== 0
      || remoteImpactTrace.slashMark[1] !== 2) {
    throw new Error(`Remote impact traces did not sync correctly: ${JSON.stringify(remoteImpactTrace)}`);
  }
  await host.evaluate(`LAN_AI.enabled = ${lanAiEnabledBeforeImpactTrace ? 'true' : 'false'}; true`);
  const spectatorTest = await host.evaluate(`
    (() => {
      const savedDeadUntil = p1.deadUntil;
      const savedBaseVisible = p1.baseVisible;
      const savedPosition = p1.cam.position.clone();
      const savedQuaternion = p1.cam.quaternion.clone();
      const savedPitch = p1.cam.rotation.x;
      const savedFov = p1.cam.fov;
      const savedAiming = p1.aiming;
      const savedAimStage = p1.aimStage;
      const savedWeaponKey = p1.weaponKey;
      const makeTeammate = (id, offsetX) => {
        const player = makePlayer(
          900 + offsetX,
          0x3a7bd5,
          { x: p1.pos.x + offsetX, z: p1.pos.z - 2, yaw: 0.3 },
          'rifle',
          true
        );
        player.netId = id;
        player.name = id;
        player.team = p1.team;
        player.baseVisible = true;
        player.hp = 100;
        player.eyeH = 1.6;
        player.yaw = 0.3;
        player.pitch = 0.1;
        player.pos.set(p1.pos.x + offsetX, p1.pos.y, p1.pos.z - 2);
        LAN.models.set(id, player);
        LAN.playerStates.set(id, {
          id,
          name: id,
          team: p1.team,
          x: player.pos.x,
          y: player.pos.y,
          z: player.pos.z,
          yaw: player.yaw,
          pitch: 0.1,
          alive: true,
          connected: true,
          hp: 100,
          height: 1.84,
          weapon: 'rifle',
          aiming: false,
          aimStage: 0,
          reloadRemain: 0,
          boltRemain: 0,
          meleeRemain: 0,
        });
        return player;
      };

      DEATH_TRANSITION_reset();
      const transitionNow = performance.now();
      const deathTransitionStarted = DEATH_TRANSITION_start(transitionNow);
      const deathLockedAtStart = DEATH_TRANSITION_isCameraLocked(transitionNow);
      DEATH_TRANSITION_update(transitionNow + 520);
      const deathFallY = p1.cam.position.y;
      const deathPitch = p1.cam.rotation.x;
      DEATH_TRANSITION_update(transitionNow + 1120);
      const deathUnlocked = !DEATH_TRANSITION_isCameraLocked();

      p1.deadUntil = Infinity;
      LAN.spectateNetId = null;
      LAN.spectateWeaponKey = null;
      const teammateA = makeTeammate('spectateA', 1);
      const teammateB = makeTeammate('spectateB', 2);
      const first = _lanEnsureSpectateTarget().netId;
      LAN_cycleSpectateTarget();
      const second = LAN.spectateNetId;
      const selected = LAN.models.get(second);
      const selectedState = LAN.playerStates.get(second);
      selectedState.hp = 73;
      selectedState.armor = 21;
      selectedState.maxHp = 100;
      selectedState.ammo = 7;
      selectedState.reserve = 22;
      selectedState.medkits = 2;
      selectedState.smokeCharges = 1;
      selectedState.flashCharges = 3;
      selected.pitch = 0.1;
      selected._netTargetPitch = 0.1;
      selectedState.pitch = 0.9;
      _lanSyncRemote(selectedState);
      const pitchImmediately = selected.pitch;
      interpolateRemotePlayer(selected, 1 / 60);
      const pitchAfterInterpolation = selected.pitch;
      LAN_updateSpectatorCamera(0.016, performance.now());
      updateMinimap();
      const minimapMarker = MINIMAP_getViewMarker();
      updateHUD(performance.now());
      const spectatedHp = document.getElementById('hpText')?.textContent;
      const spectatedArmor = document.getElementById('armorText')?.textContent;
      const spectatedAmmoInitially = document.querySelector('#hud1 .ammo')?.textContent.trim();
      selectedState.ammo = 3;
      selectedState.reserve = 18;
      LAN_updateSpectatorCamera(0.016, performance.now());
      updateHUD(performance.now());
      const spectatedAmmoUpdated = document.querySelector('#hud1 .ammo')?.textContent.trim();
      const spectatedAmmoState = {
        ammo: p1.ammo,
        reserve: p1.reserve,
        medkits: p1.medkits,
        smokeCharges: p1.smokeCharges,
        flashCharges: p1.flashCharges,
      };
      const deathTransitionRevealed = !DEATH_TRANSITION_isActive();
      selectedState.aiming = true;
      LAN_updateSpectatorCamera(0.016, performance.now());
      updateScopePip();
      const scopedLens = p1.vm.children[0]?.userData?.lensMeshF;
      const pipActive = _pipActive === true;
      const pipUsesScopeTexture = scopedLens && scopedLens.material === _scopeMat;

      selectedState.weapon = 'sniper';
      selectedState.aiming = true;
      selectedState.aimStage = 0;
      for (let i = 0; i < 40; i++) {
        LAN_updateSpectatorCamera(0.05, performance.now());
      }
      updateHUD(performance.now());
      const sniperFov = p1.cam.fov;
      const scopeHudVisible = document.querySelector('#hud1 .scope').style.display === 'block';
      render();
      const sniperVmHidden = !p1.vm.visible;

      const cameraMatches = Math.abs(p1.cam.position.x - selected.pos.x) < 0.001
        && Math.abs(p1.cam.position.y - (selected.pos.y + selected.eyeH)) < 0.001
        && Math.abs(p1.cam.position.z - selected.pos.z) < 0.001;
      const vmHasGun = p1.vm.children.length > 0;
      render();
      const observedBodyHidden = !selected.mesh.visible;

      LAN.models.delete('spectateA');
      LAN.models.delete('spectateB');
      LAN.playerStates.delete('spectateA');
      LAN.playerStates.delete('spectateB');
      _lanDisposeRemote(teammateA);
      _lanDisposeRemote(teammateB);
      LAN.spectateNetId = null;
      _lanClearSpectatorViewModel();
      DEATH_TRANSITION_reset();
      setWeapon(p1, savedWeaponKey || p1.primaryWeaponKey || 'rifle');
      p1.aiming = savedAiming;
      p1.aimStage = savedAimStage;
      p1.deadUntil = savedDeadUntil;
      p1.baseVisible = savedBaseVisible;
      p1.cam.position.copy(savedPosition);
      p1.cam.quaternion.copy(savedQuaternion);
      p1.cam.fov = savedFov;
      p1.cam.updateProjectionMatrix();
      updateScopePip();
      updateHUD(performance.now());
      return {
        first,
        second,
        deathTransitionStarted,
        deathLockedAtStart,
        deathLowered: deathFallY < savedPosition.y - 0.2,
        deathTilted: deathPitch > savedPitch + 0.2,
        deathUnlocked,
        deathTransitionRevealed,
        spectatedHp,
        spectatedArmor,
        spectatedAmmoInitially,
        spectatedAmmoUpdated,
        spectatedAmmoState,
        switched: first !== second,
        cameraMatches,
        vmHasGun,
        minimapMarker,
        minimapMarkerMatches: minimapMarker?.source === 'spectate'
          && minimapMarker?.targetId === second
          && Math.abs(minimapMarker?.x - selected.pos.x) < 0.001
          && Math.abs(minimapMarker?.z - selected.pos.z) < 0.001
          && Math.abs(minimapMarker?.yaw - selected.yaw) < 0.001,
        observedBodyHidden,
        pipActive,
        pipUsesScopeTexture,
        sniperFov,
        scopeHudVisible,
        sniperVmHidden,
        pitchSmoothed: pitchImmediately === 0.1
          && pitchAfterInterpolation > pitchImmediately
          && pitchAfterInterpolation < 0.9
      };
    })()
  `);
  if (!spectatorTest.switched
      || !spectatorTest.deathTransitionStarted
      || !spectatorTest.deathLockedAtStart
      || !spectatorTest.deathLowered
      || !spectatorTest.deathTilted
      || !spectatorTest.deathUnlocked
      || !spectatorTest.deathTransitionRevealed
      || spectatorTest.spectatedHp !== '73'
      || spectatorTest.spectatedArmor !== '21'
      || !spectatorTest.spectatedAmmoInitially?.includes('7')
      || !spectatorTest.spectatedAmmoInitially?.includes('22')
      || !spectatorTest.spectatedAmmoUpdated?.includes('3')
      || !spectatorTest.spectatedAmmoUpdated?.includes('18')
      || spectatorTest.spectatedAmmoState?.ammo !== 3
      || spectatorTest.spectatedAmmoState?.reserve !== 18
      || spectatorTest.spectatedAmmoState?.medkits !== 2
      || spectatorTest.spectatedAmmoState?.smokeCharges !== 1
      || spectatorTest.spectatedAmmoState?.flashCharges !== 3
      || !spectatorTest.cameraMatches
      || !spectatorTest.vmHasGun
      || !spectatorTest.minimapMarkerMatches
      || !spectatorTest.observedBodyHidden
      || !spectatorTest.pipActive
      || !spectatorTest.pipUsesScopeTexture
      || !spectatorTest.scopeHudVisible
      || !spectatorTest.sniperVmHidden
      || !spectatorTest.pitchSmoothed
      || spectatorTest.sniperFov >= 20) {
    throw new Error(`LAN spectator test failed: ${JSON.stringify(spectatorTest)}`);
  }
  await host.evaluate(
    "LANNET.send({ type: 'vulnerabilityStart', stunMs: 1000, vulnMs: 3000 }); true"
  );
  await waitForPageExpression(
    joiner,
    `LAN.playerStates.get(${JSON.stringify(hostSelfId)})?.vulnerableRemain > 0`,
    5000,
    'LAN vulnerability state sync'
  );
  const lanVulnerabilityVisual = await joiner.evaluate(`(() => {
    updateVulnIndicators(performance.now());
    const target = LAN.models.get(${JSON.stringify(hostSelfId)});
    return {
      visible: !!target?.vulnIndicator?.visible,
      remaining: target?.vulnerableUntil - performance.now()
    };
  })()`);
  const damagedBefore = await host.evaluate(`(() => {
    const state = LAN.playerStates.get(LAN.selfId);
    return { hp: state.hp, armor: state.armor, total: state.hp + state.armor };
  })()`);
  await sleep(120);
  await joiner.evaluate(`LANNET.send({
    type: 'shot',
    weapon: 'rifle',
    hits: [{
      targetId: ${JSON.stringify(hostSelfId)},
      part: 'body',
      distance: 5
    }]
  }); true`);
  await waitFor(
    () => host.evaluate(`(() => {
      const state = LAN.playerStates.get(LAN.selfId);
      return state.hp + state.armor <= ${damagedBefore.total - 60};
    })()`),
    5000,
    'LAN vulnerable damage bonus'
  );
  const damagedAfter = await host.evaluate(`(() => {
    const state = LAN.playerStates.get(LAN.selfId);
    return { hp: state.hp, armor: state.armor, total: state.hp + state.armor };
  })()`);
  const vulnerabilityDamage = damagedBefore.total - damagedAfter.total;
  if (!lanVulnerabilityVisual.visible
      || lanVulnerabilityVisual.remaining <= 0
      || vulnerabilityDamage < 60) {
    throw new Error(`LAN vulnerability failed: ${JSON.stringify({
      lanVulnerabilityVisual,
      damagedBefore,
      damagedAfter,
      vulnerabilityDamage,
    })}`);
  }
  const lanVerticalFallTest = await host.evaluate(`(async () => {
    const savedRunning = running;
    const savedPosition = p1.pos.clone();
    const sendHeight = y => LANNET.send({
      type: 'state',
      x: savedPosition.x,
      y,
      z: savedPosition.z,
      yaw: p1.yaw,
      pitch: p1.pitch,
      height: p1.height,
      weapon: 'rifle',
      aiming: false,
      crouching: false,
      spawnReady: true
    });
    running = false;
    await new Promise(resolve => setTimeout(resolve, 350));
    sendHeight(savedPosition.y + 10);
    await new Promise(resolve => setTimeout(resolve, 180));
    sendHeight(savedPosition.y + 6);
    await new Promise(resolve => setTimeout(resolve, 180));
    const acceptedAirY = LAN.playerStates.get(LAN.selfId)?.y;
    sendHeight(savedPosition.y);
    await new Promise(resolve => setTimeout(resolve, 180));
    const acceptedLandY = LAN.playerStates.get(LAN.selfId)?.y;
    running = savedRunning;
    p1.pos.copy(savedPosition);
    p1.mesh.position.copy(p1.pos);
    return {
      expectedAirY: savedPosition.y + 6,
      acceptedAirY,
      acceptedLandY,
      groundY: savedPosition.y
    };
  })()`);
  if (Math.abs(lanVerticalFallTest.acceptedAirY - lanVerticalFallTest.expectedAirY) > 0.2
      || Math.abs(lanVerticalFallTest.acceptedLandY - lanVerticalFallTest.groundY) > 0.2) {
    throw new Error(`LAN vertical fall sync failed: ${JSON.stringify(lanVerticalFallTest)}`);
  }
  const barrelTest = await host.evaluate(`
    (() => {
      const occupied = [p1.pos, ...Array.from(LAN.models.values()).map(player => player.pos)];
      const barrel = activeBarrels.find(item => !item.exploded && occupied.every(pos =>
        Math.hypot(pos.x - item.x, pos.z - item.z) > 8
      )) || activeBarrels.find(item => !item.exploded);
      if (!barrel) return { ok: false, reason: 'no active barrel' };
      p1.cam.position.set(barrel.x, barrel.y + 0.7, barrel.z + 4);
      p1.cam.lookAt(new THREE.Vector3(barrel.x, barrel.y, barrel.z));
      p1.cam.updateMatrixWorld(true);
      const sniper = getWeaponConfig('sniper');
      const originalBroadcast = window.LAN_broadcastBarrel;
      let broadcast = null;
      window.LAN_broadcastBarrel = (x, y, z) => { broadcast = { x, y, z }; };
      LAN_tryFire(p1, performance.now(), sniper);
      LAN_tryFire(p1, performance.now() + 1000, sniper);
      window.LAN_broadcastBarrel = originalBroadcast;
      return {
        ok: barrel.exploded && !!broadcast,
        broadcast,
        x: barrel.x,
        z: barrel.z,
        hp: barrel.hp
      };
    })()
  `);
  if (!barrelTest.ok) throw new Error(`LAN barrel did not explode: ${JSON.stringify(barrelTest)}`);
  await sleep(1000);
  await host.evaluate(`
    LANNET.send({
      type: 'shot',
      weapon: 'sniper',
      hits: [{ targetId: ${JSON.stringify(targetId)}, part: 'body', distance: 1 }],
      visual: null
    });
    true;
  `);
  await waitForPageExpression(
    host,
    `LAN.playerStates.get(LAN.selfId).kills === 1 && LAN.playerStates.get(${JSON.stringify(targetId)}).deaths === 1`,
    5000,
    'server-authoritative kill stats'
  );
  await waitForPageExpression(joiner, '!!LAN.roundReportCache && LAN.phase === "roundEnd"', 4000, 'death report');
  const deathReportUi = await joiner.evaluate(`({
    visible: !!document.getElementById('roundReport'),
    text: document.getElementById('roundReport')?.textContent || '',
    cachedInteractions: LAN.roundReportCache?.interactions?.length || 0,
    hasPartRows: ['头 部', '身 体', '腿 部'].every(label =>
      (document.getElementById('roundReport')?.textContent || '').includes(label)),
    hasAISections: ['人物伤害', '输出总伤害', '承受总伤害'].every(label =>
      (document.getElementById('roundReport')?.textContent || '').includes(label)),
    hasRemovedSummary: ['本回合总输出', '本回合总承受', '回合状态', '交火报告'].some(label =>
      (document.getElementById('roundReport')?.textContent || '').includes(label))
  })`);
  if (!deathReportUi.visible
      || !deathReportUi.text.includes('伤害报告')
      || !deathReportUi.text.includes('150')
      || !deathReportUi.hasPartRows
      || !deathReportUi.hasAISections
      || deathReportUi.hasRemovedSummary) {
    throw new Error('Death round report did not include the fatal interaction');
  }
  await waitForPageExpression(host, 'LAN.phase === "prep"', 5000, 'next preparation');
  const survivorReportUi = await host.evaluate(`({
    visible: !!document.getElementById('roundReport'),
    text: document.getElementById('roundReport')?.textContent || '',
    cachedInteractions: LAN.roundReportCache?.interactions?.length || 0,
    hasPartRows: ['头 部', '身 体', '腿 部'].every(label =>
      (document.getElementById('roundReport')?.textContent || '').includes(label)),
    hasAISections: ['人物伤害', '输出总伤害', '承受总伤害'].every(label =>
      (document.getElementById('roundReport')?.textContent || '').includes(label)),
    hasRemovedSummary: ['本回合总输出', '本回合总承受', '回合状态', '交火报告'].some(label =>
      (document.getElementById('roundReport')?.textContent || '').includes(label))
  })`);
  if (!survivorReportUi.visible
      || !survivorReportUi.text.includes('伤害报告')
      || !survivorReportUi.text.includes('150')
      || !survivorReportUi.hasPartRows
      || !survivorReportUi.hasAISections
      || survivorReportUi.hasRemovedSummary) {
    throw new Error('Survivor round report was not shown during preparation');
  }
  const assistReportUi = await host.evaluate(`(() => {
    closeCombatReport();
    showLANRoundReport({
      round: 99,
      interactions: [
        {
          name: '击杀目标',
          outgoing: { head: 0, body: 20, leg: 0, barrel: 0 },
          incoming: { head: 0, body: 0, leg: 0, barrel: 0 },
          killed: true,
          assisted: false
        },
        {
          name: '助攻目标',
          outgoing: { head: 0, body: 15, leg: 0, barrel: 0 },
          incoming: { head: 0, body: 0, leg: 0, barrel: 0 },
          killed: false,
          assisted: true
        },
        {
          name: '存活目标',
          outgoing: { head: 0, body: 10, leg: 0, barrel: 0 },
          incoming: { head: 0, body: 0, leg: 0, barrel: 0 },
          killed: false,
          assisted: false
        }
      ]
    });
    const report = document.getElementById('roundReport');
    const tags = [...report.querySelectorAll('span')]
      .map(span => span.textContent.trim())
      .filter(text => text === '击杀' || text === '助攻');
    const result = {
      visible: !!report,
      killTags: tags.filter(text => text === '击杀').length,
      assistTags: tags.filter(text => text === '助攻').length,
    };
    closeCombatReport();
    return result;
  })()`);
  if (!assistReportUi.visible
      || assistReportUi.killTags !== 1
      || assistReportUi.assistTags !== 1) {
    throw new Error(`LAN assist report labels failed: ${JSON.stringify(assistReportUi)}`);
  }
  await host.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'Tab',
      bubbles: true,
      cancelable: true
    }));
    true;
  `);
  const scoreboardUi = await host.evaluate(`(() => {
    const selfState = LAN.playerStates.get(LAN.selfId);
    const otherState = Array.from(LAN.playerStates.values())
      .find(state => state.id !== LAN.selfId);
    if (selfState) selfState.assists = 2;
    if (otherState) otherState.assists = 1;
    _updateScorePanelContent();
    return {
      rows: Array.from(document.querySelectorAll('#spPlayerRows .sp-player-row')).map(row => ({
        name: row.querySelector('.sp-player-name')?.textContent || '',
        kills: row.querySelector('.sp-kills')?.textContent || '',
        deaths: row.querySelector('.sp-deaths')?.textContent || '',
        assists: row.querySelector('.sp-assists')?.textContent || ''
      })),
      headers: [...document.querySelectorAll('#scorePanel .sp-table-head span')]
        .map(el => el.textContent.trim()),
      containsHealth: document.getElementById('scorePanel').textContent.includes('HP')
    };
  })()`);
  if (scoreboardUi.rows.length !== 2 || scoreboardUi.containsHealth) {
    throw new Error('TAB scoreboard rows are incomplete or still contain health');
  }
  if (scoreboardUi.headers.join('|') !== '玩家|击杀|死亡|助攻'
      || scoreboardUi.rows.some(row => !row.assists)) {
    throw new Error(`TAB assist column failed: ${JSON.stringify(scoreboardUi)}`);
  }
  const scoreOrderTest = await host.evaluate(`(() => {
    const data = _finishScoreboardData(0, 0, [
      { id: 'a', name: 'A', team: 'blue', kills: 5, deaths: 2, assists: 8, alive: true },
      { id: 'b', name: 'B', team: 'blue', kills: 5, deaths: 1, assists: 1, alive: true },
      { id: 'c', name: 'C', team: 'red', kills: 5, deaths: 1, assists: 4, alive: true },
      { id: 'd', name: 'D', team: 'red', kills: 6, deaths: 9, assists: 0, alive: true }
    ]);
    return data.rows.map(row => row.name);
  })()`);
  if (scoreOrderTest.join('') !== 'DCBA') {
    throw new Error(`Scoreboard assist ordering failed: ${JSON.stringify(scoreOrderTest)}`);
  }
  await host.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keyup', {
      code: 'Tab',
      bubbles: true,
      cancelable: true
    }));
    true;
  `);

  const statsPlayers = await host.evaluate(`
    (() => {
      const rows = Array.from(LAN.playerStates.values()).map(player => ({
        id: player.id,
        name: player.name,
        team: player.team,
        kills: player.kills,
        deaths: player.deaths,
        assists: player.assists || 0,
        damage: player.damage
      }));
      const self = rows.find(player => player.id === LAN.selfId);
      const other = rows.find(player => player.id !== LAN.selfId);
      if (self) self.assists = 2;
      if (other) other.assists = 1;
      return rows;
    })()
  `);
  const hostTeam = statsPlayers.find(player => player.id === hostSelfId).team;
  const matchId = `e2e-${Date.now()}`;
  const matchEndPayload = {
    type: 'matchEnd',
    matchId,
    winnerTeam: hostTeam,
    blueScore: 10,
    redScore: 4,
    mapId: 'battlefield',
    rounds: 14,
    playedAt: new Date().toISOString(),
    durationMs: 90000,
    players: statsPlayers,
  };
  await Promise.all([
    host.evaluate(`LAN_handleMessage(${JSON.stringify(matchEndPayload)}); true`),
    joiner.evaluate(`LAN_handleMessage(${JSON.stringify(matchEndPayload)}); true`),
  ]);
  const outcomeUi = await Promise.all([
    host.evaluate(`(() => {
      const overlay = document.getElementById('lanOutcomeOverlay');
      return {
        visible: overlay.style.display === 'flex',
        victory: overlay.classList.contains('victory'),
        defeat: overlay.classList.contains('defeat'),
        summaryVisible: document.getElementById('lanEndOverlay').style.display !== 'none'
      };
    })()`),
    joiner.evaluate(`(() => {
      const overlay = document.getElementById('lanOutcomeOverlay');
      return {
        visible: overlay.style.display === 'flex',
        victory: overlay.classList.contains('victory'),
        defeat: overlay.classList.contains('defeat'),
        summaryVisible: document.getElementById('lanEndOverlay').style.display !== 'none'
      };
    })()`),
  ]);
  if (!outcomeUi[0].visible || !outcomeUi[0].victory || outcomeUi[0].defeat
      || !outcomeUi[1].visible || outcomeUi[1].victory || !outcomeUi[1].defeat
      || outcomeUi[0].summaryVisible || outcomeUi[1].summaryVisible) {
    throw new Error(`LAN match outcome animation is invalid: ${JSON.stringify(outcomeUi)}`);
  }
  await Promise.all([
    waitForPageExpression(
      host,
      'document.getElementById("lanEndOverlay").style.display === "flex" && !document.getElementById("lanReturnRoomBtn").disabled',
      6000,
      'host match summary'
    ),
    waitForPageExpression(
      joiner,
      'document.getElementById("lanEndOverlay").style.display === "flex" && !document.getElementById("lanReturnRoomBtn").disabled',
      6000,
      'joiner match summary'
    ),
  ]);
  const summaryUi = await Promise.all([
    host.evaluate(`(() => {
      const overlay = document.getElementById('lanEndOverlay');
      const rect = overlay.getBoundingClientRect();
      const card = overlay.querySelector('.lan-end-card');
      const cardRect = card.getBoundingClientRect();
      const backgroundImage = getComputedStyle(overlay).backgroundImage;
      const rows = [...document.querySelectorAll('#lanSummaryList .lan-summary-row')].map(row => ({
        team: row.classList.contains('red') ? 'red' : 'blue',
        name: row.querySelector('.lan-summary-name')?.textContent || '',
        kills: Number(row.querySelectorAll('.lan-summary-stat b')[0]?.textContent || 0),
        deaths: Number(row.querySelectorAll('.lan-summary-stat b')[1]?.textContent || 0),
        assists: Number(row.querySelectorAll('.lan-summary-stat b')[2]?.textContent || 0),
        color: getComputedStyle(row).color,
        border: getComputedStyle(row).borderLeftColor
      }));
      return {
        title: document.getElementById('lanEndTitle').textContent,
        score: document.getElementById('lanEndScore').textContent,
        rows,
        fullscreen: rect.width >= innerWidth - 2 && rect.height >= innerHeight - 2,
        cardFullscreen: cardRect.width >= innerWidth * 0.98
          && cardRect.height >= innerHeight * 0.98,
        cardRect: {
          width: cardRect.width,
          height: cardRect.height,
          viewportWidth: innerWidth,
          viewportHeight: innerHeight
        },
        cardBorderless: getComputedStyle(card).borderTopWidth === '0px',
        layeredBackground: backgroundImage.includes('radial-gradient')
          && backgroundImage.includes('linear-gradient'),
        outcomeHidden: document.getElementById('lanOutcomeOverlay').style.display === 'none'
      };
    })()`),
    joiner.evaluate(`(() => {
      const rows = [...document.querySelectorAll('#lanSummaryList .lan-summary-row')];
      return {
        rowCount: rows.length,
        title: document.getElementById('lanEndTitle').textContent,
        score: document.getElementById('lanEndScore').textContent
      };
    })()`),
  ]);
  const summarySorted = summaryUi[0].rows.every((row, index, rows) => {
    if (index === 0) return true;
    const previous = rows[index - 1];
    return previous.kills > row.kills
      || (previous.kills === row.kills && previous.deaths < row.deaths)
      || (previous.kills === row.kills
        && previous.deaths === row.deaths
        && previous.assists >= row.assists);
  });
  const expectedWinnerText = hostTeam === 'blue' ? '蓝队获胜' : '红队获胜';
  if (!summaryUi[0].fullscreen || !summaryUi[0].cardFullscreen
      || !summaryUi[0].cardBorderless || !summaryUi[0].layeredBackground
      || !summaryUi[0].outcomeHidden
      || summaryUi[0].title !== expectedWinnerText
      || summaryUi[0].score !== '10 : 4'
      || summaryUi[0].rows.length !== statsPlayers.length
      || summaryUi[0].rows.reduce((sum, row) => sum + row.assists, 0) !== 3
      || !summarySorted
      || summaryUi[1].rowCount !== statsPlayers.length
      || summaryUi[1].title !== expectedWinnerText
      || summaryUi[1].score !== '10 : 4'
      || summaryUi[0].rows.some(row => row.team === 'blue'
        ? row.color !== 'rgb(109, 179, 255)' || row.border !== 'rgb(109, 179, 255)'
        : row.color !== 'rgb(255, 117, 104)' || row.border !== 'rgb(255, 117, 104)')) {
    throw new Error(`LAN match summary is invalid: ${JSON.stringify(summaryUi)}`);
  }
  const returnButtonUi = await Promise.all([
    host.evaluate(`({
      text: document.getElementById('lanReturnRoomBtn').textContent,
      disabled: document.getElementById('lanReturnRoomBtn').disabled
    })`),
    joiner.evaluate(`({
      text: document.getElementById('lanReturnRoomBtn').textContent,
      disabled: document.getElementById('lanReturnRoomBtn').disabled
    })`),
  ]);
  if (returnButtonUi.some(ui => ui.text !== '返回房间' || ui.disabled)) {
    throw new Error(`Return-to-room button is not available for every player: ${JSON.stringify(returnButtonUi)}`);
  }
  await joiner.evaluate(`
    _lanHandleReturnedToLobby({
      room: { ...LAN.room, phase: 'lobby' }
    });
    true;
  `);
  const returnedRoomUi = await joiner.evaluate(`({
    endVisible: document.getElementById('lanEndOverlay').style.display !== 'none',
    roomVisible: document.getElementById('lanRoomSection').style.display !== 'none',
    readyDisabled: document.getElementById('lanReadyBtn').disabled,
    teamSwitchDisabled: document.getElementById('lanSwitchBlue').disabled
  })`);
  if (returnedRoomUi.endVisible || !returnedRoomUi.roomVisible
      || returnedRoomUi.readyDisabled || returnedRoomUi.teamSwitchDisabled) {
    throw new Error(`Player did not return to an actionable room: ${JSON.stringify(returnedRoomUi)}`);
  }

  await Promise.all([
    host.evaluate('running = false; gameState = "idle"; true'),
    joiner.evaluate('running = false; gameState = "idle"; true'),
  ]);
  await host.evaluate("LANNET.send({ type: 'returnLobby' }); true");
  await Promise.all([
    waitForPageExpression(host, 'LAN.room && LAN.room.phase === "lobby"', 8000, 'security test host lobby'),
    waitForPageExpression(joiner, 'LAN.room && LAN.room.phase === "lobby"', 8000, 'security test joiner lobby'),
  ]);
  await host.evaluate(`
    _lanHandleReturnedToLobby({ room: { ...LAN.room, phase: 'lobby' } });
    true;
  `);

  await host.evaluate(`(() => {
    const mapSelect = document.getElementById('lanRoomMapSelect');
    mapSelect.value = 'indoor_complex';
    mapSelect.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(host, 'LAN.room.mapId === "indoor_complex"', 6000, 'host security map'),
    waitForPageExpression(joiner, 'LAN.room.mapId === "indoor_complex"', 6000, 'joiner security map'),
  ]);
  await Promise.all([
    host.evaluate("document.getElementById('lanReadyBtn').click(); true"),
    joiner.evaluate("document.getElementById('lanReadyBtn').click(); true"),
  ]);
  await waitForPageExpression(
    host,
    'LAN.room.players.every(player => player.ready)',
    12000,
    'security test ready'
  );
  await waitForPageExpression(host, '!document.getElementById("lanStartBtn").disabled', 12000, 'security start button');
  await host.evaluate("document.getElementById('lanStartBtn').click(); true");
  await Promise.all([
    waitForPageExpression(
      host,
      'LAN.active && LAN.phase === "prep" && getCurrentMapId() === "indoor_complex"',
      30000,
      'host security match start'
    ),
    waitForPageExpression(
      joiner,
      'LAN.active && LAN.phase === "prep" && getCurrentMapId() === "indoor_complex"',
      30000,
      'joiner security match start'
    ),
  ]);

  const lanProjectileCollisionTest = await host.evaluate(`(() => {
    const scenarios = [
      { name: 'wall', x: 0, y: 1.5, z: 11.8, vz: 30, blockedAt: 12.51 },
      { name: 'cover', x: -40, y: 1.0, z: 28.8, vz: 30, blockedAt: 29.91 },
      { name: 'door', x: 6, y: 1.5, z: 11.8, vz: 30, mustPass: 14.0 },
    ];

    function runScenario(kind, scenario) {
      const id = 'e2e-' + kind + '-' + scenario.name + '-' + Date.now();
      const origin = new THREE.Vector3(scenario.x, scenario.y, scenario.z);
      const velocity = new THREE.Vector3(0, 0, scenario.vz);
      const proj = kind === 'smoke'
        ? spawnSmokeProjectile(origin, velocity, 10000, performance.now(), id, 'blue', true)
        : spawnFlashProjectile(origin, velocity, 10000, performance.now(), id, true);
      const startedAt = performance.now();
      for (let i = 0; i < 24; i++) {
        PHYSICS.stepPhysics(1 / 60);
        const now = startedAt + i * 16.67;
        if (kind === 'smoke') updateSmokes(1 / 60, now);
        else updateFlashes(1 / 60, now);
      }

      const result = {
        x: proj.pos.x,
        y: proj.pos.y,
        z: proj.pos.z,
      };
      if (proj.body) PHYSICS.removeProjectileBody(proj.body);
      if (proj.mesh) scene.remove(proj.mesh);
      const list = kind === 'smoke' ? activeSmokes : activeFlashes;
      const index = list.indexOf(proj);
      if (index >= 0) list.splice(index, 1);
      return result;
    }

    const results = {};
    for (const kind of ['smoke', 'flash']) {
      results[kind] = {};
      for (const scenario of scenarios) {
        results[kind][scenario.name] = runScenario(kind, scenario);
      }
    }

    const wallSweep = sweepProjectileWorld(
      new THREE.Vector3(0, 1.5, 11.8),
      new THREE.Vector3(0, 1.5, 14),
      0.09
    );
    const doorSweep = sweepProjectileWorld(
      new THREE.Vector3(6, 1.5, 11.8),
      new THREE.Vector3(6, 1.5, 14),
      0.09
    );
    return {
      results,
      wallSweep,
      doorSweep,
      ok: ['smoke', 'flash'].every(kind => {
        const rows = results[kind];
        return rows.wall.z < 12.6
          && rows.cover.z < 30.0
          && rows.door.z > 14.0;
      }) && !!wallSweep && !doorSweep,
    };
  })()`);
  if (!lanProjectileCollisionTest.ok) {
    throw new Error(
      `Indoor projectile collision failed: ${JSON.stringify(lanProjectileCollisionTest)}`
    );
  }

  await Promise.all([
    host.evaluate('running = false; true'),
    joiner.evaluate('running = false; true'),
  ]);
  await sleep(80);
  await Promise.all([
    host.evaluate(`(() => {
      p1.pos.set(-35, 0, 24.75);
      p1.mesh.position.copy(p1.pos);
      LANNET.send({
        type: 'state',
        x: p1.pos.x, y: p1.pos.y, z: p1.pos.z,
        yaw: p1.yaw, pitch: p1.pitch, height: p1.height,
        weapon: 'rifle', aiming: false, crouching: false,
        spawnReady: true
      });
      return true;
    })()`),
    joiner.evaluate(`(() => {
      p1.pos.set(35, 0, -24.7);
      p1.mesh.position.copy(p1.pos);
      LANNET.send({
        type: 'state',
        x: p1.pos.x, y: p1.pos.y, z: p1.pos.z,
        yaw: p1.yaw, pitch: p1.pitch, height: p1.height,
        weapon: 'rifle', aiming: false, crouching: false,
        spawnReady: true
      });
      return true;
    })()`),
  ]);
  await Promise.all([
    waitForPageExpression(
      host,
      'Math.hypot(LAN.playerStates.get(LAN.selfId)?.x + 35, LAN.playerStates.get(LAN.selfId)?.z - 24.75) < 0.2',
      5000,
      'host security position'
    ),
    waitForPageExpression(
      joiner,
      'Math.hypot(LAN.playerStates.get(LAN.selfId)?.x - 35, LAN.playerStates.get(LAN.selfId)?.z + 24.7) < 0.2',
      5000,
      'joiner power position'
    ),
  ]);
  await Promise.all([
    host.evaluate('running = true; true'),
    joiner.evaluate('running = true; true'),
  ]);

  await host.evaluate(`SECURITY_HandleKeyDown({
    code: 'KeyF', repeat: false, preventDefault() {}
  }); true`);
  await Promise.all([
    waitForPageExpression(host, 'SECURITY_IsActive() && !p1.vm.visible', 5000, 'host camera view'),
    waitForPageExpression(
      joiner,
      `SECURITY_GetState().controllerId === ${JSON.stringify(hostSelfId)}`,
      5000,
      'joiner sees camera controller'
    ),
  ]);
  const securityHostTeam = await host.evaluate('p1.team');
  await joiner.evaluate(`
    window._e2eOriginalSpectatorTeam = p1.team;
    window._e2eSavedLanSyncSelf = _lanSyncSelf;
    _lanSyncSelf = () => {};
    p1.team = ${JSON.stringify(securityHostTeam)};
    p1.deadUntil = Infinity;
    p1.baseVisible = false;
    LAN.spectateNetId = ${JSON.stringify(hostSelfId)};
    SECURITY_SetSpectateController(${JSON.stringify(hostSelfId)});
    true;
  `);
  await waitForPageExpression(joiner, 'SECURITY_IsActive()', 5000, 'joiner follows camera controller');
  const lanSecurityEnter = await Promise.all([
    host.evaluate(`({
      active: SECURITY_IsActive(),
      camera: SECURITY_GetState().cameraIndex,
      hud: document.body.classList.contains('security-camera-active'),
      weaponVisible: p1.vm.visible
    })`),
    joiner.evaluate(`({
      controllerId: SECURITY_GetState().controllerId,
      powered: SECURITY_GetState().powered,
      active: SECURITY_IsActive(),
      hud: document.body.classList.contains('security-camera-active')
    })`),
  ]);
  await host.evaluate('SECURITY_HandleMouseDown({ button: 0 }); true');
  await Promise.all([
    waitForPageExpression(host, 'SECURITY_GetState().cameraIndex === 1', 5000, 'host camera cycle'),
    waitForPageExpression(joiner, 'SECURITY_GetState().cameraIndex === 1', 5000, 'joiner camera cycle'),
  ]);
  await host.evaluate("LANNET.send({ type: 'securityLook', yaw: 2.72, pitch: 0.23 }); true");
  await waitForPageExpression(
    joiner,
    'Math.abs(SECURITY_GetState().yaw - 2.72) < 0.05 && Math.abs(SECURITY_GetState().pitch - 0.23) < 0.05',
    5000,
    'joiner camera look sync'
  );
  await waitForPageExpression(
    joiner,
    'Math.abs((SECURITY_GetRenderCamera()?.position.z ?? 999) + 12) < 0.02',
    5000,
    'joiner camera render sync'
  );
  const lanSecurityCamera = {
    cameraIndex: await host.evaluate('SECURITY_GetState().cameraIndex'),
    yawAtJoiner: await joiner.evaluate('SECURITY_GetState().yaw'),
    pitchAtJoiner: await joiner.evaluate('SECURITY_GetState().pitch'),
    followedCameraZ: await joiner.evaluate('SECURITY_GetRenderCamera()?.position.z ?? null'),
    followedCameraActive: await joiner.evaluate('SECURITY_IsActive()'),
  };
  await joiner.evaluate(`
    SECURITY_SetSpectateController(null);
    LAN.spectateNetId = null;
    p1.team = window._e2eOriginalSpectatorTeam;
    delete window._e2eOriginalSpectatorTeam;
    p1.deadUntil = 0;
    p1.baseVisible = true;
    _lanSyncSelf = window._e2eSavedLanSyncSelf;
    delete window._e2eSavedLanSyncSelf;
    true;
  `);
  await waitForPageExpression(joiner, '!SECURITY_IsActive()', 3000, 'joiner camera follow release');
  const securityCameraVision = await host.evaluate(`(() => {
    const entry = Array.from(LAN.models.entries()).find(([id]) =>
      LAN.playerStates.get(id)?.team !== p1.team
    );
    if (!entry) return { ok: false, targets: [] };
    const [id, player] = entry;
    const savedPos = player.pos.clone();
    player.pos.set(0, 0, -7);
    player.mesh.position.copy(player.pos);
    player.mesh.updateMatrixWorld(true);
    const targets = SECURITY_GetVisibleEnemyIds();
    player.pos.copy(savedPos);
    player.mesh.position.copy(savedPos);
    player.mesh.updateMatrixWorld(true);
    return { ok: targets.includes(id), targetId: id, targets };
  })()`);

  await joiner.evaluate(`SECURITY_HandleKeyDown({
    code: 'KeyF', repeat: false, preventDefault() {}
  }); true`);
  await Promise.all([
    waitForPageExpression(
      host,
      'SECURITY_GetState().powered === false && !SECURITY_IsActive()',
      6000,
      'host forced camera exit on power cut'
    ),
    waitForPageExpression(joiner, 'SECURITY_GetState().powered === false', 6000, 'joiner power cut'),
  ]);
  const forcedExitByPower = {
    active: await host.evaluate('SECURITY_IsActive()'),
    controllerId: await joiner.evaluate('SECURITY_GetState().controllerId'),
  };
  await joiner.evaluate('SECURITY_HandleKeyUp({ code: "KeyF" }); true');
  await sleep(120);
  await joiner.evaluate(`SECURITY_HandleKeyDown({
    code: 'KeyF', repeat: false, preventDefault() {}
  }); true`);
  await Promise.all([
    waitForPageExpression(host, 'SECURITY_GetState().powered === true', 6000, 'host power restore sync'),
    waitForPageExpression(joiner, 'SECURITY_GetState().powered === true', 6000, 'joiner power restore'),
  ]);
  await joiner.evaluate('SECURITY_HandleKeyUp({ code: "KeyF" }); true');
  await host.evaluate(`SECURITY_HandleKeyDown({
    code: 'KeyF', repeat: false, preventDefault() {}
  }); true`);
  await waitForPageExpression(host, 'SECURITY_IsActive()', 5000, 'host camera re-enter');
  await joiner.evaluate(`
    window._e2eOriginalSpectatorTeam = p1.team;
    window._e2eSavedLanSyncSelf = _lanSyncSelf;
    _lanSyncSelf = () => {};
    p1.team = ${JSON.stringify(securityHostTeam)};
    p1.deadUntil = Infinity;
    p1.baseVisible = false;
    LAN.spectateNetId = ${JSON.stringify(hostSelfId)};
    SECURITY_SetSpectateController(${JSON.stringify(hostSelfId)});
    true;
  `);
  await waitForPageExpression(joiner, 'SECURITY_IsActive()', 5000, 'joiner camera follow re-enter');
  await host.evaluate(`SECURITY_HandleKeyDown({
    code: 'KeyF', repeat: false, preventDefault() {}
  }); true`);
  await Promise.all([
    waitForPageExpression(host, '!SECURITY_IsActive()', 5000, 'host F camera exit'),
    waitForPageExpression(joiner, 'SECURITY_GetState().controllerId === null', 5000, 'joiner camera release'),
    waitForPageExpression(joiner, '!SECURITY_IsActive()', 5000, 'joiner followed camera exit'),
  ]);
  const spectatorCameraFollow = {
    activeWhileControlled: lanSecurityCamera.followedCameraActive,
    followedCameraZ: lanSecurityCamera.followedCameraZ,
    releasedAfterExit: !(await joiner.evaluate('SECURITY_IsActive()')),
  };
  await joiner.evaluate(`
    SECURITY_SetSpectateController(null);
    LAN.spectateNetId = null;
    p1.team = window._e2eOriginalSpectatorTeam;
    delete window._e2eOriginalSpectatorTeam;
    p1.deadUntil = 0;
    p1.baseVisible = true;
    _lanSyncSelf = window._e2eSavedLanSyncSelf;
    delete window._e2eSavedLanSyncSelf;
    true;
  `);
  const lanSecurityTest = {
    enter: lanSecurityEnter,
    cameraIndex: lanSecurityCamera.cameraIndex,
    yawAtJoiner: lanSecurityCamera.yawAtJoiner,
    pitchAtJoiner: lanSecurityCamera.pitchAtJoiner,
    forcedExitByPower,
    spectatorCameraFollow,
    exitedWithF: !(await host.evaluate('SECURITY_IsActive()')),
    powerRestored: await joiner.evaluate('SECURITY_GetState().powered'),
  };
  if (!lanSecurityTest.enter[0].active
      || !lanSecurityTest.enter[0].hud
      || lanSecurityTest.enter[0].weaponVisible
      || lanSecurityTest.enter[1].controllerId !== hostSelfId
      || !lanSecurityTest.enter[1].powered
      || !lanSecurityTest.enter[1].active
      || !lanSecurityTest.enter[1].hud
      || lanSecurityTest.cameraIndex !== 1
      || Math.abs(lanSecurityTest.yawAtJoiner - 2.72) >= 0.05
      || Math.abs(lanSecurityTest.pitchAtJoiner - 0.23) >= 0.05
      || !lanSecurityTest.spectatorCameraFollow.activeWhileControlled
      || Math.abs(lanSecurityTest.spectatorCameraFollow.followedCameraZ + 12) >= 0.02
      || !lanSecurityTest.spectatorCameraFollow.releasedAfterExit
      || !securityCameraVision.ok
      || lanSecurityTest.forcedExitByPower.active
      || lanSecurityTest.forcedExitByPower.controllerId !== null
      || !lanSecurityTest.exitedWithF
      || !lanSecurityTest.powerRestored) {
    throw new Error(`LAN security system failed: ${JSON.stringify(lanSecurityTest)}`);
  }

  await Promise.all([
    host.evaluate('running = false; gameState = "idle"; true'),
    joiner.evaluate('running = false; gameState = "idle"; true'),
  ]);
  await host.evaluate("LANNET.send({ type: 'returnLobby' }); true");
  await Promise.all([
    waitForPageExpression(host, 'LAN.room && LAN.room.phase === "lobby"', 8000, 'AI test lobby'),
    waitForPageExpression(joiner, 'LAN.room && LAN.room.phase === "lobby"', 8000, 'AI test joiner lobby'),
  ]);
  await host.evaluate(`
    _lanHandleReturnedToLobby({ room: { ...LAN.room, phase: 'lobby' } });
    true;
  `);

  await host.evaluate(`
    document.querySelector('#lanRedList .lan-add-ai-btn')?.click();
    true;
  `);
  await waitForPageExpression(
    host,
    'LAN.room.players.some(player => player.isAI && player.team === "red")',
    5000,
    'host AI seat'
  );
  await waitForPageExpression(
    joiner,
    'LAN.room.players.some(player => player.isAI && player.team === "red")',
    5000,
    'joiner AI seat'
  );
  const aiSeatTest = await Promise.all([
    host.evaluate(`(() => ({
      name: LAN.room.players.find(player => player.isAI)?.name || '',
      addButtons: document.querySelectorAll('.lan-add-ai-btn').length,
      removeButtons: document.querySelectorAll('.lan-ai-remove-btn').length,
      aiRows: document.querySelectorAll('.lan-player-row.is-ai').length
    }))()`),
    joiner.evaluate(`(() => ({
      name: LAN.room.players.find(player => player.isAI)?.name || '',
      addButtons: document.querySelectorAll('.lan-add-ai-btn').length,
      removeButtons: document.querySelectorAll('.lan-ai-remove-btn').length,
      aiRows: document.querySelectorAll('.lan-player-row.is-ai').length
    }))()`),
  ]);
  if (!aiSeatTest[0].name.startsWith('电脑')
      || aiSeatTest[0].addButtons < 1
      || aiSeatTest[0].removeButtons !== 1
      || aiSeatTest[0].aiRows !== 1
      || aiSeatTest[1].addButtons !== 0
      || aiSeatTest[1].removeButtons !== 0
      || aiSeatTest[1].aiRows !== 1) {
    throw new Error(`LAN AI lobby seat UI is invalid: ${JSON.stringify(aiSeatTest)}`);
  }

  const aiBehaviorTest = await host.evaluate(`
    (() => {
      const aiId = LAN.room.players.find(player => player.isAI)?.id;
      if (!aiId) return { ok: false, reason: 'missing AI seat' };
      const saved = {
        active: LAN.active,
        mode: LAN.mode,
        phase: LAN.phase,
        round: LAN.round,
        running,
        gameState,
        team: p1.team,
        pos: p1.pos.clone(),
        meshPos: p1.mesh.position.clone(),
        yaw: p1.yaw,
        deadUntil: p1.deadUntil,
        baseVisible: p1.baseVisible,
        send: LANNET.send,
        prepare: prepareShotTargets
      };
      const fake = makePlayer(
        9999,
        0xd54a3a,
        { x: 0, z: 4, yaw: 0 },
        'rifle',
        true
      );
      fake.netId = aiId;
      fake.team = 'red';
      fake.baseVisible = true;
      fake._lanRemote = true;
      fake._shadowDisabled = true;
      fake.setWeapon = undefined;
      _lanInstallSimpleWeapon(fake, 'rifle');
      fake.mesh.position.set(0, 0, 4);
      fake.mesh.updateMatrixWorld(true);
      LAN.models.set(aiId, fake);
      LAN.playerStates.set(aiId, {
        id: aiId,
        name: '电脑1',
        team: 'red',
        isAI: true,
        x: 0, y: 0, z: 4,
        yaw: 0, pitch: 0,
        height: HEIGHT_STAND,
        weapon: 'rifle',
        alive: true,
        connected: true,
        hp: 100,
        maxHp: 100,
        armor: 50,
        spawnSlot: 0
      });
      LAN.active = true;
      LAN.mode = 'team';
      LAN.phase = 'round';
      LAN.round = 99;
      running = true;
      gameState = 'combat';
      p1.team = 'blue';
      p1.pos.set(0, 0, 0);
      p1.mesh.position.copy(p1.pos);
      p1.mesh.rotation.y = 0;
      p1.mesh.updateMatrixWorld(true);
      p1.yaw = 0;
      p1.pitch = 0;
      p1.deadUntil = 0;
      p1.baseVisible = true;
      const packets = [];
      LANNET.send = packet => {
        packets.push(packet);
        return true;
      };
      prepareShotTargets = () => [];

      let statePacket = false;
      let shotPacket = null;
      let targetIsEnemy = false;
      let prepMoved = false;
      let prepNoAimOrTarget = false;
      let prepNoShot = false;
      let enemyInference = false;
      let widePatrol = false;
      try {
        const now = performance.now();
        LAN.phase = 'prep';
        gameState = 'prep';
        LAN_AI_reset();
        LAN_AI_tick(1 / 30, now - 100);
        const prepUnit = LAN_AI.units.get(aiId);
        const prepStart = {
          x: prepUnit?.player.pos.x || 0,
          z: prepUnit?.player.pos.z || 0,
        };
        for (let i = 0; i < 24; i++) {
          LAN_AI_tick(1 / 30, now + i * 34);
        }
        prepMoved = !!prepUnit && Math.hypot(
          prepUnit.player.pos.x - prepStart.x,
          prepUnit.player.pos.z - prepStart.z
        ) > 0.08;
        prepNoAimOrTarget = !!prepUnit
          && !prepUnit.target
          && !prepUnit.player.aiming
          && prepUnit.memory.size === 0;
        prepNoShot = !packets.some(packet => packet.type === 'lanAIShot');

        LAN.phase = 'round';
        gameState = 'combat';
        LAN_AI_reset();
        packets.length = 0;
        LAN_AI_tick(1 / 30, now);
        const unit = LAN_AI.units.get(aiId);
        statePacket = packets.some(packet => packet.type === 'lanAIStates');
        if (!unit) return { ok: false, reason: 'AI unit missing', statePacket };

        const savedVisibilityCheck = _lanAICanSee;
        try {
          _lanAICanSee = () => true;
          unit.memory.clear();
          unit.lastPerceptionAt = 0;
          unit.targetId = null;
          const visibleContact = _lanAISelectTarget(unit, now + 100);
          const knownX = visibleContact?.lastKnownPos?.x;
          const knownZ = visibleContact?.lastKnownPos?.z;
          p1.lastShotTime = 0;
          p1.pos.set(14, 0, 14);
          p1.mesh.position.copy(p1.pos);
          _lanAICanSee = () => false;
          unit.lastPerceptionAt = 0;
          const memoryContact = _lanAISelectTarget(unit, now + 220);
          enemyInference = !!memoryContact
            && !memoryContact.visible
            && Math.abs(memoryContact.lastKnownPos?.x - knownX) < 0.05
            && Math.abs(memoryContact.lastKnownPos?.z - knownZ) < 0.05;
          unit.patrolGoal = null;
          unit.nextPatrolGoalAt = 0;
          const patrol = _lanAIPatrolGoal(unit, now + 300);
          widePatrol = !!patrol
            && Math.hypot(patrol.x - unit.player.pos.x, patrol.z - unit.player.pos.z) >= 12;
        } finally {
          _lanAICanSee = savedVisibilityCheck;
          p1.pos.set(0, 0, 0);
          p1.mesh.position.copy(p1.pos);
        }

        unit.player.pos.set(0, 0, 4);
        unit.player.mesh.position.copy(unit.player.pos);
        unit.player.yaw = 0;
        unit.player.pitch = 0;
        unit.player.mesh.rotation.y = 0;
        unit.player.mesh.updateMatrixWorld(true);
        unit.targetId = LAN.selfId;
        unit.target = {
          id: LAN.selfId,
          player: p1,
          state: { alive: true, connected: true },
          visible: true,
          lastKnownPos: { x: p1.pos.x, y: p1.pos.y, z: p1.pos.z }
        };
        targetIsEnemy = unit.player.team !== p1.team;
        unit.player.nextShot = 0;
        unit.player.reloadEnd = 0;
        unit.player.ammo = unit.player.weapon.mag;
        _lanAIFire(unit, now + 1000);
        shotPacket = packets.find(packet => packet.type === 'lanAIShot') || null;
      } finally {
        LAN_AI_reset();
        LAN.models.delete(aiId);
        LAN.playerStates.delete(aiId);
        _lanDisposeRemote(fake);
        LAN.active = saved.active;
        LAN.mode = saved.mode;
        LAN.phase = saved.phase;
        LAN.round = saved.round;
        running = saved.running;
        gameState = saved.gameState;
        p1.team = saved.team;
        p1.pos.copy(saved.pos);
        p1.mesh.position.copy(saved.meshPos);
        p1.yaw = saved.yaw;
        p1.deadUntil = saved.deadUntil;
        p1.baseVisible = saved.baseVisible;
        p1.mesh.position.copy(p1.pos);
        p1.mesh.rotation.y = p1.yaw;
        p1.mesh.updateMatrixWorld(true);
        LANNET.send = saved.send;
        prepareShotTargets = saved.prepare;
      }
      return {
        ok: !!statePacket && !!shotPacket && targetIsEnemy,
        statePacket,
        targetIsEnemy,
        prepMoved,
        prepNoAimOrTarget,
        prepNoShot,
        enemyInference,
        widePatrol,
        shotWeapon: shotPacket?.weapon || null,
        hitCount: shotPacket?.hits?.length || 0
      };
    })()
  `);
  if (!aiBehaviorTest.ok
      || !aiBehaviorTest.targetIsEnemy
      || !aiBehaviorTest.prepMoved
      || !aiBehaviorTest.prepNoAimOrTarget
      || !aiBehaviorTest.prepNoShot
      || !aiBehaviorTest.enemyInference
      || !aiBehaviorTest.widePatrol
      || aiBehaviorTest.hitCount < 1) {
    throw new Error(`LAN AI behavior test failed: ${JSON.stringify(aiBehaviorTest)}`);
  }

  const matchesFile = path.join(dataDirectories.get('host'), 'matches.json');
  const storedMatch = await waitFor(() => {
    const stored = JSON.parse(fs.readFileSync(matchesFile, 'utf8'));
    return stored.matches.find(match => match.matchId === matchId);
  }, 5000, 'match history persistence');
  if (!Array.isArray(storedMatch.players)
      || storedMatch.players.length < 2
      || typeof storedMatch.assists !== 'number'
      || storedMatch.players.some(player => typeof player.assists !== 'number')
      || !['blue', 'red'].includes(storedMatch.winnerTeam)) {
    throw new Error(`Match history summary data is incomplete: ${JSON.stringify(storedMatch)}`);
  }
  await host.evaluate('SETTINGS_Open(); true');
  await waitForPageExpression(
    host,
    'document.getElementById("profileTotalGames").textContent === "1"',
    5000,
    'profile summary UI'
  );
  const profileUi = await host.evaluate(`({
    games: document.getElementById('profileTotalGames').textContent,
    kd: document.getElementById('profileKd').textContent,
    dataPath: document.getElementById('profileDataPath').textContent,
    recentRows: document.querySelectorAll('#profileMatchList .profile-match-row').length
  })`);
  const historySummaryTest = await host.evaluate(`(() => {
    const row = document.querySelector('#profileMatchList .profile-match-row');
    if (!row) return { opened: false };
    row.click();
    const overlay = document.getElementById('lanEndOverlay');
    const button = document.getElementById('lanReturnRoomBtn');
    const result = {
      opened: overlay.style.display === 'flex',
      zIndex: overlay.style.zIndex,
      title: document.getElementById('lanEndTitle').textContent,
      score: document.getElementById('lanEndScore').textContent,
      rows: document.querySelectorAll('#lanSummaryList .lan-summary-row').length,
      buttonText: button.textContent,
      settingsStillOpen: document.getElementById('settingsOverlay').style.display !== 'none',
    };
    button.click();
    result.closed = overlay.style.display === 'none';
    result.buttonRestored = button.textContent === '返回房间';
    return result;
  })()`);
  if (!historySummaryTest.opened
      || Number(historySummaryTest.zIndex) <= 70
      || historySummaryTest.rows < 2
      || historySummaryTest.score !== '10 : 4'
      || historySummaryTest.buttonText !== '返回战绩'
      || !historySummaryTest.settingsStillOpen
      || !historySummaryTest.closed
      || !historySummaryTest.buttonRestored) {
    throw new Error(`Historical match summary failed: ${JSON.stringify(historySummaryTest)}`);
  }
  await host.evaluate('SETTINGS.sensitivity.mouse = 37; SETTINGS_Save(); true');
  const settingsFile = path.join(dataDirectories.get('host'), 'settings.json');
  const storedSettings = await waitFor(() => {
    if (!fs.existsSync(settingsFile)) return null;
    const record = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    return record?.settings?.sensitivity?.mouse === 37
      && record?.settings?.graphics?.lanRemoteWeaponDetail === 'simple'
      ? record : null;
  }, 5000, 'settings file persistence');
  await host.evaluate('SETTINGS_Close(); true');
  const settingsPersistence = {
    fileSettings: storedSettings.settings,
    directory: dataDirectories.get('host'),
  };

  await Promise.all([
    host.evaluate('running = false; gameState = "idle"; true'),
    joiner.evaluate('running = false; gameState = "idle"; true'),
  ]);
  await host.evaluate("LANNET.send({ type: 'returnLobby' }); true");
  await Promise.all([
    waitForPageExpression(host, 'LAN.room && LAN.room.phase === "lobby"', 8000, 'host return to survival lobby'),
    waitForPageExpression(joiner, 'LAN.room && LAN.room.phase === "lobby"', 8000, 'joiner return to survival lobby'),
  ]);

  await Promise.all([
    host.evaluate(`
      setWeapon(p1, 'sniper');
      setWeapon(p1, 'knife');
      p1.pos.set(4, 0, 7);
      p1.mesh.position.copy(p1.pos);
      p1.medkits = 3;
      true;
    `),
    joiner.evaluate(`
      setWeapon(p1, 'sniper');
      setWeapon(p1, 'knife');
      p1.pos.set(4, 0, 7);
      p1.mesh.position.copy(p1.pos);
      p1.medkits = 3;
      true;
    `),
  ]);

  await host.evaluate(`(() => {
    const select = document.getElementById('lanRoomModeSelect');
    select.value = 'survival';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(host, 'LAN.room.mode === "survival"', 6000, 'host survival mode'),
    waitForPageExpression(joiner, 'LAN.room.mode === "survival"', 6000, 'joiner survival mode'),
  ]);
  await host.evaluate("LANNET.send({ type: 'addAI', team: 'blue' }); true");
  await waitForPageExpression(
    host,
    'LAN.room.players.filter(player => player.isAI && player.team === "blue").length === 2',
    5000,
    'second survival AI'
  );
  const survivalAiIds = await host.evaluate(
    'LAN.room.players.filter(player => player.isAI && player.team === "blue").map(player => player.id)'
  );
  if (survivalAiIds.length !== 2) {
    throw new Error(`Survival AI squad is invalid: ${JSON.stringify(survivalAiIds)}`);
  }
  const survivalAiId = survivalAiIds[0];
  const survivalLobbyUi = await joiner.evaluate(`({
    blueSlots: document.getElementById('lanBlueList').children.length,
    redVisible: getComputedStyle(document.querySelector('.lan-team.red')).display !== 'none',
    teamSwitchVisible: getComputedStyle(document.getElementById('lanSwitchBlue')).display !== 'none',
    title: document.querySelector('.lan-team.blue .lan-team-title span:first-child').textContent,
    aiRows: document.querySelectorAll('#lanBlueList .lan-player-row.is-ai').length
  })`);
  if (survivalLobbyUi.blueSlots !== 10
      || survivalLobbyUi.redVisible
      || survivalLobbyUi.teamSwitchVisible
      || !survivalLobbyUi.title.includes('生 存')
      || survivalLobbyUi.aiRows !== 2) {
    throw new Error(`Survival lobby UI is invalid: ${JSON.stringify(survivalLobbyUi)}`);
  }

  await Promise.all([
    host.evaluate("document.getElementById('lanReadyBtn').click(); true"),
    joiner.evaluate("document.getElementById('lanReadyBtn').click(); true"),
  ]);
  await waitForPageExpression(
    host,
    'LAN.room.players.every(player => player.ready)',
    10000,
    'survival players ready'
  );
  await waitForPageExpression(host, '!document.getElementById("lanStartBtn").disabled', 30000, 'survival start button');
  await host.evaluate("document.getElementById('lanStartBtn').click(); true");
  await Promise.all([
    waitForPageExpression(
      host,
      'LAN.loadingActive && window.LoadingManager.isActive() && document.querySelectorAll(".loading-player-row").length === 2',
      10000,
      'host survival synced loading'
    ),
    waitForPageExpression(
      joiner,
      'LAN.loadingActive && window.LoadingManager.isActive() && document.querySelectorAll(".loading-player-row").length === 2',
      10000,
      'joiner survival synced loading'
    ),
  ]);
  await waitForPageExpression(
    joiner,
    'LAN.mode === "survival" && LAN_SURVIVAL_STATE.active && SurvivalState.active',
    60000,
    'joiner survival match start after loading'
  );
  const survivalStartDebug = await joiner.evaluate(`({
    lanMode: LAN.mode,
    lanActive: LAN.active,
    roomPhase: LAN.room?.phase,
    roomMode: LAN.room?.mode,
    survivalActive: SurvivalState.active,
    survivalPhase: SurvivalState.phase,
    clientSurvivalActive: LAN_SURVIVAL_STATE.active,
    running,
    gameState,
    connected: LANNET.connected,
    loadingActive: window.LoadingManager?.isActive?.() || false,
    preloadKey: LAN.preloadReadyKey
  })`);
  if (!(survivalStartDebug.lanMode === 'survival'
      && survivalStartDebug.survivalActive
      && survivalStartDebug.clientSurvivalActive)) {
    throw new Error(`Joiner did not enter survival after host start: ${JSON.stringify(survivalStartDebug)}`);
  }
  await Promise.all([
    waitForPageExpression(
      host,
      'LAN.mode === "survival" && LAN_SURVIVAL_STATE.active && SurvivalState.active',
      30000,
      'host survival start'
    ),
    waitForPageExpression(
      joiner,
      'LAN.mode === "survival" && LAN_SURVIVAL_STATE.active && SurvivalState.active',
      30000,
      'joiner survival start'
    ),
  ]);
  await Promise.all([
    waitForPageExpression(
      host,
      'LAN_SURVIVAL_STATE.playersPlaced === true',
      5000,
      'host survival players placed'
    ),
    waitForPageExpression(
      joiner,
      'LAN_SURVIVAL_STATE.playersPlaced === true',
      5000,
      'joiner survival players placed'
    ),
  ]);
  await Promise.all([
    waitForPageExpression(host, `(() => {
      const state = LAN.playerStates.get(LAN.selfId);
      const spawn = _lanGetSpawn('blue', state?.spawnSlot || 0);
      return Math.hypot(p1.pos.x - spawn.x, p1.pos.z - spawn.z) < 0.05;
    })()`, 5000, 'host survival spawn position'),
    waitForPageExpression(joiner, `(() => {
      const state = LAN.playerStates.get(LAN.selfId);
      const spawn = _lanGetSpawn('blue', state?.spawnSlot || 0);
      return Math.hypot(p1.pos.x - spawn.x, p1.pos.z - spawn.z) < 0.05;
    })()`, 5000, 'joiner survival spawn position'),
  ]);
  const survivalScoreboardUi = await host.evaluate(`(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'Tab',
      bubbles: true,
      cancelable: true
    }));
    const states = Array.from(LAN.playerStates.values()).sort((a, b) => (
      ((Number(a.spawnSlot) || 0) - (Number(b.spawnSlot) || 0))
      || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN')
    ));
    const expected = states.map(state => ({
      hp: String(Math.max(0, Math.round(Number(state.hp) || 0)))
        + ' / '
        + String(Math.max(1, Math.round(Number(state.maxHp) || 100))),
      armor: String(Math.max(0, Math.round(Number(state.armor) || 0))),
      coins: String(Math.max(0, Math.round(Number(state.survivalCoins) || 0)))
    }));
    const rows = Array.from(document.querySelectorAll('#spPlayerRows .sp-player-row')).map(row => ({
      hp: row.querySelector('.sp-hp')?.textContent || '',
      armor: row.querySelector('.sp-armor')?.textContent || '',
      coins: row.querySelector('.sp-coins')?.textContent || ''
    }));
    return {
      visible: document.getElementById('scorePanel').classList.contains('visible'),
      title: document.getElementById('spTitle').textContent,
      headers: Array.from(document.querySelectorAll('#scorePanel .sp-table-head span'))
        .map(el => el.textContent.trim()),
      scoreLineHidden: document.getElementById('spScoreLine').style.display === 'none',
      expected,
      rows
    };
  })()`);
  if (!survivalScoreboardUi.visible
      || survivalScoreboardUi.title !== '生存小队'
      || survivalScoreboardUi.headers.join('|') !== '玩家|血量|护甲|金币'
      || !survivalScoreboardUi.scoreLineHidden
      || JSON.stringify(survivalScoreboardUi.rows)
        !== JSON.stringify(survivalScoreboardUi.expected)) {
    throw new Error(`Survival TAB scoreboard failed: ${JSON.stringify(survivalScoreboardUi)}`);
  }
  await host.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keyup', {
      code: 'Tab',
      bubbles: true,
      cancelable: true
    }));
    true;
  `);
  const lanNewMatchReset = await Promise.all([
    host.evaluate(`(() => {
      const state = LAN.playerStates.get(LAN.selfId);
      const spawn = _lanGetSpawn('blue', state?.spawnSlot || 0);
      return {
        weaponKey: p1.weaponKey,
        primaryWeaponKey: p1.primaryWeaponKey,
        ammo: p1.ammo,
        reserve: p1.reserve,
        medkits: p1.medkits,
        atSpawn: Math.hypot(p1.pos.x - spawn.x, p1.pos.z - spawn.z) < 0.05,
        pitch: p1.pitch,
        cameraRoll: p1.cam.rotation.z
      };
    })()`),
    joiner.evaluate(`(() => {
      const state = LAN.playerStates.get(LAN.selfId);
      const spawn = _lanGetSpawn('blue', state?.spawnSlot || 0);
      return {
        weaponKey: p1.weaponKey,
        primaryWeaponKey: p1.primaryWeaponKey,
        ammo: p1.ammo,
        reserve: p1.reserve,
        medkits: p1.medkits,
        atSpawn: Math.hypot(p1.pos.x - spawn.x, p1.pos.z - spawn.z) < 0.05,
        pitch: p1.pitch,
        cameraRoll: p1.cam.rotation.z
      };
    })()`),
  ]);
  if (lanNewMatchReset.some(state =>
    state.weaponKey !== 'rifle'
    || state.primaryWeaponKey !== 'rifle'
    || state.ammo !== 40
    || state.reserve !== 100
    || state.medkits !== 0
    || !state.atSpawn
    || state.pitch !== 0
    || Math.abs(state.cameraRoll) > 0.001
  )) {
    throw new Error(`LAN new match state leaked: ${JSON.stringify(lanNewMatchReset)}`);
  }
  await waitForPageExpression(
    host,
    `LAN_AI.units.has(${JSON.stringify(survivalAiId)})`,
    5000,
    'survival AI ammo unit'
  );
  const survivalAmmoTest = await host.evaluate(`(() => {
    const unit = LAN_AI.units.get(${JSON.stringify(survivalAiId)});
    if (!unit) return { ok: false };
    const now = performance.now();
    const mag = unit.player.weapon.mag;
    unit.player.ammo = 0;
    unit.player.reloadEnd = 0;
    _lanAIReload(unit, now);
    const reloadStarted = unit.player.reloadEnd > now;
    unit.player.reloadEnd = now - 1;
    _lanAICompleteReload(unit, now);
    return {
      ok: unit.player.reserve === Infinity && reloadStarted,
      infiniteReserve: unit.player.reserve === Infinity,
      reloadStarted,
      reloadedAmmo: unit.player.ammo,
      magazineSize: mag
    };
  })()`);
  if (!survivalAmmoTest.ok
      || survivalAmmoTest.reloadedAmmo !== survivalAmmoTest.magazineSize) {
    throw new Error(`Survival AI ammo rules failed: ${JSON.stringify(survivalAmmoTest)}`);
  }
  await host.evaluate('LAN_AI.enabled = false; true');
  const hostDamageFlashVisual = await host.evaluate(`new Promise(resolve => {
    const flash = document.querySelector('#hud1 .dmgflash');
    const oldSend = LANNET.send;
    let peak = 0;
    let frames = 0;
    const sample = () => {
      peak = Math.max(peak, Number(flash.style.opacity) || 0);
      frames++;
      if (frames < 30) {
        requestAnimationFrame(sample);
        return;
      }
      LANNET.send = oldSend;
      resolve({ peak, opacity: Number(flash.style.opacity) || 0 });
    };
    LANNET.send = () => true;
    LAN_SURVIVAL_handleZombieAttack(p1, 10);
    requestAnimationFrame(sample);
  })`);
  if (hostDamageFlashVisual.peak < 0.5) {
    throw new Error(`Host zombie damage flash missing: ${JSON.stringify(hostDamageFlashVisual)}`);
  }
  await waitForPageExpression(
    host,
    '!document.querySelector("#hud1 .centermsg").textContent.includes("回合")',
    4000,
    'survival center text'
  );
  await host.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyB',
      bubbles: true,
      cancelable: true
    }));
    true;
  `);
  await waitForPageExpression(
    host,
    'document.getElementById("survivalShop").style.display === "flex" && document.getElementById("weaponPanel").style.display !== "flex"',
    3000,
    'survival shop B key'
  );
  await host.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyB',
      bubbles: true,
      cancelable: true
    }));
    true;
  `);
  await waitForPageExpression(
    host,
    'document.getElementById("survivalShop").style.display === "none"',
    3000,
    'survival shop close'
  );
  const prepActionTest = await host.evaluate(`(async () => {
    setWeapon(p1, 'rifle');
    p1.ammo = 5;
    p1.reserve = 40;
    p1.reloadEnd = 0;
    p1.nextShot = 0;
    p1.boltEnd = 0;
    p1.input.aim = false;
    mouse.aim = false;
    const beforeAmmo = p1.ammo;
    p1.input.fire = true;
    tryFire(p1, performance.now());
    p1.input.fire = false;
    const fired = p1.ammo < beforeAmmo;

    p1.reloadEnd = 0;
    p1.ammo = 1;
    p1.reserve = 40;
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyR', bubbles: true, cancelable: true
    }));
    const reloadStarted = p1.reloadEnd > performance.now();

    p1.reloadEnd = 0;
    p1.boltEnd = 0;
    p1.aiming = false;
    p1.input.aim = false;
    mouse.aim = false;
    toggleAim();
    const aimed = !!(p1.aiming || p1.input.aim || mouse.aim);
    return {
      gameState,
      fired,
      reloadStarted,
      aimed
    };
  })()`);
  if (prepActionTest.gameState !== 'combat'
      || !prepActionTest.fired
      || !prepActionTest.reloadStarted
      || !prepActionTest.aimed) {
    throw new Error(`Survival preparation actions are blocked: ${JSON.stringify(prepActionTest)}`);
  }

  await Promise.all([
    waitForPageExpression(host, 'SurvivalState.phase === "wave" && SurvivalState.wave === 1', 20000, 'survival wave 1'),
    waitForPageExpression(joiner, 'SurvivalState.phase === "wave" && SurvivalState.wave === 1', 20000, 'joiner wave 1'),
  ]);
  await Promise.all([
    waitForPageExpression(host, 'getZombiesAliveCount() > 0', 8000, 'host zombies'),
    waitForPageExpression(joiner, 'getZombiesAliveCount() > 0', 8000, 'joiner zombies'),
  ]);
  await sleep(500);
  const survivalZombieSync = await Promise.all([
    host.evaluate(`getAllZombies().filter(z => z.alive).map(z => ({
      netId: z.netId,
      x: Number(z.pos.x.toFixed(1)),
      z: Number(z.pos.z.toFixed(1))
    }))`),
    joiner.evaluate(`getAllZombies().filter(z => z.alive).map(z => ({
      netId: z.netId,
      x: Number(z.pos.x.toFixed(1)),
      z: Number(z.pos.z.toFixed(1))
    }))`),
  ]);
  const hostIds = new Set(survivalZombieSync[0].map(z => z.netId));
  if (hostIds.size === 0 || !survivalZombieSync[1].some(z => hostIds.has(z.netId))) {
    throw new Error(`Survival zombie snapshots did not sync: ${JSON.stringify(survivalZombieSync)}`);
  }
  const musicianWaveComposition = await host.evaluate(`(() => {
    const savedEndless = SurvivalState.endlessMode;
    try {
      SurvivalState.endlessMode = true;
      let types = [];
      let includesMusician = false;
      for (let attempt = 0; attempt < 200; attempt++) {
        PlayerZombie.resetWaveFlag();
        types = LAN_SURVIVAL_debugWaveComposition(3);
        if (types.includes('musician')) {
          includesMusician = true;
          break;
        }
      }
      return {
        includesMusician,
        types
      };
    } finally {
      PlayerZombie.resetWaveFlag();
      SurvivalState.endlessMode = savedEndless;
    }
  })()`);
  if (!musicianWaveComposition.includesMusician) {
    throw new Error(`LAN wave composition lost musician: ${JSON.stringify(musicianWaveComposition)}`);
  }
  const lanMusicianSpawned = await host.evaluate(`(() => {
    const source = LAN.models.get(LAN.selfId)?.pos || p1.pos;
    PlayerZombie.resetWaveFlag();
    const musician = PlayerZombie.spawn(source.x + 3, source.z + 3);
    if (!musician) return false;
    PlayerZombie.slowStartTime = performance.now() - 26000;
    musician.netId = 'musician-lan-test';
    musician.mesh.visible = true;
    return true;
  })()`);
  if (!lanMusicianSpawned) {
    throw new Error('Could not spawn the LAN musician test zombie');
  }
  await waitForPageExpression(
    joiner,
    'PlayerZombie.active?.netId === "musician-lan-test" && !PlayerZombie.active.dead',
    6000,
    'LAN musician snapshot'
  );
  await waitForPageExpression(
    joiner,
    'PlayerZombie.slowAmount >= 0.1',
    5000,
    'LAN musician authoritative slow sync'
  );
  const musicianSlowSync = await Promise.all([
    host.evaluate('PlayerZombie.slowAmount'),
    joiner.evaluate('PlayerZombie.slowAmount'),
  ]);
  await joiner.evaluate(`(async () => {
    for (let i = 0; i < 2; i++) {
      const shotId = 'e2e-musician-' + i + '-' + Date.now();
      LANNET.send({
        type: 'survivalShot',
        shotId,
        weapon: 'rifle',
        damageKind: 'light'
      });
      await new Promise(resolve => setTimeout(resolve, 110));
      LANNET.send({
        type: 'survivalZombieHit',
        zombieId: 'musician-lan-test',
        part: 'head',
        distance: 2,
        shotId,
        weapon: 'rifle'
      });
      await new Promise(resolve => setTimeout(resolve, 120));
    }
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(host, '!PlayerZombie.active || PlayerZombie.active.dead', 5000, 'host musician death'),
    waitForPageExpression(joiner, '!PlayerZombie.active || PlayerZombie.active.dead', 5000, 'joiner musician death'),
  ]);
  const survivalMusicZombieTest = {
    compositionIncludesMusician: musicianWaveComposition.includesMusician,
    syncedToJoiner: true,
    killedOnBothClients: true,
    hostSlowAmount: musicianSlowSync[0],
    joinerSlowAmount: musicianSlowSync[1]
  };
  const survivalAiKillsBefore = await host.evaluate(
    `LAN.playerStates.get(${JSON.stringify(survivalAiId)})?.survivalWaveKills || 0`
  );
  const aiZombieSpawned = await host.evaluate(`(() => {
    const ai = LAN.models.get(${JSON.stringify(survivalAiId)});
    if (!ai || typeof spawnZombieByType !== 'function') return false;
    const x = ai.pos.x - Math.sin(ai.yaw) * 2.2;
    const z = ai.pos.z - Math.cos(ai.yaw) * 2.2;
    const zombie = spawnZombieByType(x, z, SurvivalState.wave, 'normal');
    if (!zombie) return false;
    zombie.netId = 'ai-survival-test';
    zombie.hp = 20;
    zombie.maxHp = 20;
    zombie.mesh.visible = true;
    return true;
  })()`);
  if (!aiZombieSpawned) {
    throw new Error('Could not spawn the survival AI test zombie');
  }
  await sleep(350);
  await host.evaluate('LAN_AI.enabled = true; true');
  await waitForPageExpression(
    host,
    `(LAN.playerStates.get(${JSON.stringify(survivalAiId)})?.survivalWaveKills || 0) > ${survivalAiKillsBefore}`,
    10000,
    'survival AI zombie kill'
  );
  const survivalAiKillsAfter = await host.evaluate(
    `LAN.playerStates.get(${JSON.stringify(survivalAiId)})?.survivalWaveKills || 0`
  );
  await host.evaluate('LAN_AI.enabled = false; true');
  const aiDownedPoseTest = await host.evaluate(`(() => {
    const ai = LAN.models.get(${JSON.stringify(survivalAiId)});
    const unit = LAN_AI.units.get(${JSON.stringify(survivalAiId)}) || { player: ai };
    if (!ai) return null;
    _lanAIUpdateUnit(unit, {
      alive: false,
      downed: true,
      connected: true,
      hp: 0,
      armor: 0
    }, performance.now(), 1 / 60);
    const state = {
      downed: !!ai.downed,
      visible: !!ai.mesh.visible,
      baseVisible: !!ai.baseVisible,
      lying: Math.abs(ai.mesh.rotation.x + Math.PI / 2) < 0.05,
      gunHidden: ai.gunHolder?.visible === false
    };
    const live = LAN.playerStates.get(${JSON.stringify(survivalAiId)});
    if (live) {
      ai.downed = false;
      ai.deadUntil = 0;
      ai.baseVisible = true;
      ai.mesh.visible = true;
      ai.mesh.rotation.x = 0;
      ai.mesh.rotation.z = 0;
      ai.mesh.position.y = ai.pos.y;
      if (ai.gunHolder) ai.gunHolder.visible = true;
    }
    return state;
  })()`);
  if (!aiDownedPoseTest
      || !aiDownedPoseTest.downed
      || !aiDownedPoseTest.visible
      || !aiDownedPoseTest.baseVisible
      || !aiDownedPoseTest.lying
      || !aiDownedPoseTest.gunHidden) {
    throw new Error(`AI downed pose failed: ${JSON.stringify(aiDownedPoseTest)}`);
  }
  let survivalKillZombieId = await joiner.evaluate(
    'getAllZombies().find(z => z.alive)?.netId || null'
  );
  if (!survivalKillZombieId) {
    const fallbackZombieSpawned = await host.evaluate(`(() => {
      const zombie = spawnZombieByType(0, 0, SurvivalState.wave, 'normal');
      if (!zombie) return false;
      zombie.netId = 'survival-kill-reward-test';
      zombie.hp = 120;
      zombie.maxHp = 120;
      zombie.mesh.visible = true;
      return true;
    })()`);
    if (!fallbackZombieSpawned) {
      throw new Error('Could not spawn the survival reward test zombie');
    }
    await waitForPageExpression(
      joiner,
      'getAllZombies().some(z => z.alive && z.netId === "survival-kill-reward-test")',
      6000,
      'survival reward zombie sync'
    );
    survivalKillZombieId = 'survival-kill-reward-test';
  }
  await joiner.evaluate(`(async () => {
    const shotId = 'e2e-reward-' + Date.now();
    LANNET.send({
      type: 'survivalShot',
      shotId,
      weapon: 'rifle',
      damageKind: 'light'
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    LANNET.send({
      type: 'survivalZombieHit',
      zombieId: ${JSON.stringify(survivalKillZombieId)},
      part: 'head',
      distance: 2,
      shotId,
      weapon: 'rifle'
    });
    return true;
  })()`);
  await waitForPageExpression(
    joiner,
    'SurvivalState.coins > 0 && p1.survivalKills > 0',
    5000,
    'survival zombie kill reward'
  );
  await joiner.evaluate(
    "LANNET.send({ type: 'survivalTestGrant', coins: 100 }); true"
  );
  await waitForPageExpression(
    joiner,
    'SurvivalState.coins >= 100',
    3000,
    'survival test coins'
  );
  const survivalAuthorityBefore = await joiner.evaluate(`({
    hp: p1.hp,
    maxHp: p1.maxHp,
    ammo: p1.ammo,
    coins: SurvivalState.coins,
    medkits: p1.medkits
  })`);
  await joiner.evaluate("SurvivalStats.upgrade('hp'); true");
  await waitForPageExpression(
    joiner,
    'p1.maxHp === 120 && LAN.playerStates.get(LAN.selfId)?.maxHp === 120',
    4000,
    'server authoritative hp upgrade'
  );
  await joiner.evaluate(
    "LANNET.send({ type: 'survivalShopBuy', kind: 'medkit', key: '' }); true"
  );
  await waitForPageExpression(
    joiner,
    'p1.medkits === 1',
    3000,
    'server authoritative medkit purchase'
  );
  await sleep(150);
  await joiner.evaluate(`(() => {
    LANNET.send({
      type: 'survivalShot',
      shotId: 'e2e-ammo-authority-' + Date.now(),
      weapon: 'rifle',
      damageKind: 'light'
    });
    return true;
  })()`);
  await waitForPageExpression(
    joiner,
    `p1.ammo === ${survivalAuthorityBefore.ammo - 1}`,
    3000,
    'server authoritative ammo consumption'
  );
  const survivalAuthorityTest = await joiner.evaluate(`({
    hpBefore: ${survivalAuthorityBefore.hp},
    maxHpBefore: ${survivalAuthorityBefore.maxHp},
    maxHpAfter: p1.maxHp,
    ammoBefore: ${survivalAuthorityBefore.ammo},
    ammoAfter: p1.ammo,
    medkits: p1.medkits,
    coins: SurvivalState.coins
  })`);
  if (survivalAuthorityTest.maxHpAfter !== 120
      || survivalAuthorityTest.ammoAfter !== survivalAuthorityTest.ammoBefore - 1
      || survivalAuthorityTest.medkits !== 1
      || survivalAuthorityTest.coins >= survivalAuthorityBefore.coins + 100) {
    throw new Error(`Survival server authority failed: ${JSON.stringify(
      survivalAuthorityTest
    )}`);
  }
  await host.evaluate(`(() => {
    clearAllZombies();
    LAN_SURVIVAL_STATE.waveQueue = [];
    SurvivalState.waveQueue = [];
    LAN_SURVIVAL_STATE.lastWaveClearSent = SurvivalState.wave;
    return true;
  })()`);
  await joiner.evaluate(`
    if (typeof clearDamageNumbers === 'function') clearDamageNumbers();
    true;
  `);
  const damageNumberTest = await host.evaluate(`(() => {
    if (typeof clearDamageNumbers === 'function') clearDamageNumbers();
    p1.yaw = 0;
    p1.pitch = 0;
    p1.cam.rotation.y = 0;
    p1.cam.rotation.x = 0;
    p1.cam.position.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
    p1.cam.updateMatrixWorld(true);
    const zombie = spawnZombie(p1.pos.x, p1.pos.z - 2, SurvivalState.wave, 'normal');
    if (!zombie) return { spawned: false, numbers: 0 };
    zombie.netId = 'local-damage-test';
    zombie.pos.set(p1.pos.x, p1.pos.y, p1.pos.z - 2);
    zombie.mesh.position.copy(zombie.pos);
    zombie.mesh.updateMatrixWorld(true);
    return {
      spawned: true,
      numbers: 0
    };
  })()`);
  if (!damageNumberTest.spawned) {
    throw new Error(`Local zombie damage number missing: ${JSON.stringify(damageNumberTest)}`);
  }
  await waitForPageExpression(
    joiner,
    'getAllZombies().some(z => z.alive && z.netId === "local-damage-test")',
    4000,
    'local damage zombie server sync'
  );
  await host.evaluate(
    'LAN_tryFire(p1, performance.now() + 5000, WEAPONS.rifle); true'
  );
  await waitForPageExpression(
    host,
    'document.querySelectorAll("#damageNumbers .dmg-number").length >= 1',
    3000,
    'local zombie damage number'
  );
  damageNumberTest.numbers = await host.evaluate(
    'document.querySelectorAll("#damageNumbers .dmg-number").length'
  );
  const remoteDamageNumbers = await joiner.evaluate(
    'document.querySelectorAll("#damageNumbers .dmg-number").length'
  );
  if (remoteDamageNumbers !== 0) {
    throw new Error(`Remote zombie damage numbers leaked to another player: ${remoteDamageNumbers}`);
  }
  await host.evaluate(`
    if (typeof clearDamageNumbers === 'function') clearDamageNumbers();
    clearAllZombies();
    true;
  `);

  const joinerRoomId = await host.evaluate(
    "LAN.room.players.find(player => player.name === '测试玩家B').id"
  );
  await joiner.evaluate(`(() => {
    const flash = document.querySelector('#hud1 .dmgflash');
    window.__dmgFlashPeak = 0;
    window.__dmgFlashObserver?.disconnect();
    window.__dmgFlashObserver = new MutationObserver(() => {
      window.__dmgFlashPeak = Math.max(
        window.__dmgFlashPeak,
        Number(flash.style.opacity) || 0
      );
    });
    window.__dmgFlashObserver.observe(flash, {
      attributes: true,
      attributeFilter: ['style']
    });
    return true;
  })()`);
  await host.evaluate(`(() => {
    window.__remoteDamageAudioCount = 0;
    window.__originalSHit = sHit;
    window.sHit = (...args) => {
      window.__remoteDamageAudioCount++;
      return window.__originalSHit(...args);
    };
    return true;
  })()`);
  await host.evaluate(`(async () => {
    LANNET.send({
      type: 'survivalZombieAttack',
      targetId: ${JSON.stringify(joinerRoomId)},
      damage: 100
    });
    await new Promise(resolve => setTimeout(resolve, 120));
    LANNET.send({
      type: 'survivalZombieAttack',
      targetId: ${JSON.stringify(joinerRoomId)},
      damage: 20
    });
    return true;
  })()`);
  await waitForPageExpression(
    joiner,
    'LAN.playerStates.get(LAN.selfId).hp <= 52',
    4000,
    'joiner wounded for heal'
  );
  await waitForPageExpression(
    joiner,
    'LAN_SURVIVAL_STATE.lastDamageFlashAt > 0',
    3000,
    'survival incoming damage flash'
  );
  await sleep(50);
  const joinerDamageFlashVisual = await joiner.evaluate(`(() => {
    const result = {
      peak: window.__dmgFlashPeak || 0,
      opacity: Number(document.querySelector('#hud1 .dmgflash').style.opacity) || 0
    };
    window.__dmgFlashObserver?.disconnect();
    window.__dmgFlashObserver = null;
    return result;
  })()`);
  if (joinerDamageFlashVisual.peak < 0.5) {
    throw new Error(`Joiner zombie damage flash missing: ${JSON.stringify(joinerDamageFlashVisual)}`);
  }
  const remoteDamageAudioCount = await host.evaluate(`(() => {
    const count = window.__remoteDamageAudioCount || 0;
    if (window.__originalSHit) window.sHit = window.__originalSHit;
    window.__originalSHit = null;
    return count;
  })()`);
  if (remoteDamageAudioCount !== 0) {
    throw new Error(`Remote players heard another player's zombie hit: ${remoteDamageAudioCount}`);
  }
  await host.evaluate(`(() => {
    const target = LAN.playerStates.get(LAN.selfId);
    const damage = Math.max(1, Math.min(100, target.armor + target.hp - 50));
    LANNET.send({
      type: 'survivalZombieAttack',
      targetId: LAN.selfId,
      damage
    });
    return true;
  })()`);
  await waitForPageExpression(
    host,
    'Math.abs(LAN.playerStates.get(LAN.selfId).hp - 50) <= 2',
    4000,
    'host wounded for self heal'
  );
  await host.evaluate("LANNET.send({ type: 'survivalTestGrant', medkits: 1 }); true");
  await waitForPageExpression(host, 'p1.medkits === 1', 3000, 'host test medkit');
  await host.evaluate(`
    setWeapon(p1, 'medkit');
    mouse.leftDown = true;
    true;
  `);
  await waitForPageExpression(
    host,
    'p1.healing === true',
    3000,
    'LAN self heal start'
  );
  await waitForPageExpression(
    host,
    'LAN.playerStates.get(LAN.selfId).hp >= 98 && p1.medkits === 0 && !p1.healing',
    5000,
    'LAN self heal complete'
  );
  await host.evaluate('mouse.leftDown = false; true');
  const lanSelfHealTest = await host.evaluate(`({
    hp: LAN.playerStates.get(LAN.selfId).hp,
    medkits: p1.medkits,
    healing: p1.healing
  })`);
  if (lanSelfHealTest.hp < 98 || lanSelfHealTest.medkits !== 0 || lanSelfHealTest.healing) {
    throw new Error(`LAN self heal failed: ${JSON.stringify(lanSelfHealTest)}`);
  }
  await host.evaluate(`(() => {
    const target = LAN.playerStates.get(${JSON.stringify(joinerRoomId)});
    LANNET.send({ type: 'survivalTestGrant', medkits: 1 });
    setWeapon(p1, 'medkit');
    p1.pos.set(target.x + 1.4, target.y, target.z);
    const dx = target.x - p1.pos.x;
    const dz = target.z - p1.pos.z;
    p1.yaw = Math.atan2(-dx, -dz);
    p1.pitch = 0;
    p1.vy = 0;
    p1.onGround = true;
    p1.cam.position.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
    p1.cam.rotation.y = p1.yaw;
    p1.cam.rotation.x = p1.pitch;
    return true;
  })()`);
  await sleep(350);
  await host.evaluate('mouse.rightDown = true; keys.KeyW = true; true');
  await sleep(500);
  const healStartDebug = await host.evaluate(`({
    isMedkit: p1.isMedkit,
    medkits: p1.medkits,
    rightDown: mouse.rightDown,
    healingTeammate: p1.healingTeammate,
    targetId: LAN_SURVIVAL_debugHealTarget()?.netId || null,
    target: LAN.playerStates.get(${JSON.stringify(joinerRoomId)}),
    healer: LAN.playerStates.get(LAN.selfId),
    camera: {
      x: p1.cam.position.x,
      y: p1.cam.position.y,
      z: p1.cam.position.z
    }
  })`);
  if (!healStartDebug.healingTeammate) {
    throw new Error(`Teammate heal did not start: ${JSON.stringify(healStartDebug)}`);
  }
  const healerStartPosition = await host.evaluate('({ x: p1.pos.x, z: p1.pos.z })');
  await waitForPageExpression(
    host,
    'p1.healingTeammate === true && document.getElementById("medkitProgress").style.display === "flex"',
    3000,
    'healer progress UI'
  );
  await waitForPageExpression(
    joiner,
    'p1.beingHealed === true && document.getElementById("medkitProgress").style.display === "flex"',
    3000,
    'patient progress UI'
  );
  await sleep(300);
  await joiner.evaluate('p1.pos.x += 0.5; true');
  await sleep(350);
  const healerPositionDuring = await host.evaluate('({ x: p1.pos.x, z: p1.pos.z })');
  await host.evaluate('keys.KeyW = false; true');
  await waitForPageExpression(
    joiner,
    'p1.hp >= 99 && p1.beingHealed === false',
    5000,
    'teammate heal complete'
  );
  await host.evaluate('mouse.rightDown = false; true');
  const teammateHealTest = await host.evaluate(`({
    medkits: p1.medkits,
    healedTeammate: !p1.healingTeammate,
    moved: Math.hypot(${healerPositionDuring.x} - ${healerStartPosition.x}, ${healerPositionDuring.z} - ${healerStartPosition.z})
  })`);
  if (teammateHealTest.medkits !== 0
      || !teammateHealTest.healedTeammate
      || teammateHealTest.moved > 0.08) {
    throw new Error(`Teammate heal failed: ${JSON.stringify(teammateHealTest)}`);
  }

  await host.evaluate(`(() => {
    const target = LAN.playerStates.get(${JSON.stringify(joinerRoomId)});
    const damage = Math.max(1, Math.min(100, target.armor + target.hp - 50));
    LANNET.send({
      type: 'survivalZombieAttack',
      targetId: ${JSON.stringify(joinerRoomId)},
      damage
    });
    return true;
  })()`);
  await waitForPageExpression(
    joiner,
    'Math.abs(LAN.playerStates.get(LAN.selfId).hp - 50) <= 2',
    4000,
    'joiner wounded for range interrupt'
  );
  await host.evaluate(`(() => {
    const target = LAN.playerStates.get(${JSON.stringify(joinerRoomId)});
    LANNET.send({ type: 'survivalTestGrant', medkits: 1 });
    setWeapon(p1, 'medkit');
    p1.pos.set(target.x + 1.4, target.y, target.z);
    const dx = target.x - p1.pos.x;
    const dz = target.z - p1.pos.z;
    p1.yaw = Math.atan2(-dx, -dz);
    p1.pitch = 0;
    p1.cam.position.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
    p1.cam.rotation.y = p1.yaw;
    p1.cam.rotation.x = p1.pitch;
    mouse.rightDown = true;
    return true;
  })()`);
  await waitForPageExpression(
    host,
    'p1.healingTeammate === true',
    3000,
    'range interrupt heal start'
  );
  await joiner.evaluate(`(() => {
    const anchor = getSurvivalMapAnchor();
    p1.pos.set(anchor.x, anchor.y, anchor.z);
    return true;
  })()`);
  await sleep(500);
  const healRangeDebug = await host.evaluate(`({
    healer: LAN.playerStates.get(LAN.selfId),
    target: LAN.playerStates.get(${JSON.stringify(joinerRoomId)}),
    healing: p1.healingTeammate,
    cancelReason: LAN_SURVIVAL_STATE.lastHealCancelReason
  })`);
  if (healRangeDebug.cancelReason !== 'out-of-range') {
    throw new Error(`Range heal did not cancel on server: ${JSON.stringify(healRangeDebug)}`);
  }
  await waitForPageExpression(
    host,
    'p1.healingTeammate === false && LAN_SURVIVAL_STATE.lastHealCancelReason === "out-of-range"',
    5000,
    'heal interrupted by range'
  );
  await host.evaluate('mouse.rightDown = false; true');
  const healRangeInterrupt = await joiner.evaluate(
    'p1.beingHealed === false && p1.hp < 99'
  );
  if (!healRangeInterrupt) {
    throw new Error('Out-of-range healing did not interrupt on both clients');
  }
  await host.evaluate(`LANNET.send({
    type: 'survivalZombieAttack',
    targetId: ${JSON.stringify(joinerRoomId)},
    damage: 500
  });
  LANNET.send({
    type: 'survivalZombieAttack',
    targetId: ${JSON.stringify(joinerRoomId)},
    damage: 500
  }); true`);
  await sleep(1000);
  const downedDebug = {
    host: await host.evaluate(`({
      mode: LAN.mode,
      survivalPhase: SurvivalState.phase,
      connected: LANNET.connected,
      target: LAN.playerStates.get(${JSON.stringify(joinerRoomId)})
    })`),
    joiner: await joiner.evaluate(`({
      mode: LAN.mode,
      survivalPhase: SurvivalState.phase,
      connected: LANNET.connected,
      selfId: LAN.selfId,
      state: LAN.playerStates.get(LAN.selfId),
      downed: p1.downed,
      hp: p1.hp
    })`),
  };
  if (!downedDebug.joiner.state?.downed) {
    throw new Error(`Survival downed state did not sync: ${JSON.stringify(downedDebug)}`);
  }
  await waitForPageExpression(
    joiner,
    'LAN.playerStates.get(LAN.selfId).downed === true && p1.downed === true',
    6000,
    'joiner downed'
  );
  await waitForPageExpression(
    host,
    `LAN.models.get(${JSON.stringify(joinerRoomId)})?.mesh.rotation.x < -0.5`,
    4000,
    'downed body pose'
  );
  await joiner.evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyB',
      bubbles: true,
      cancelable: true
    }));
    true;
  `);
  const downedBKeyUi = await joiner.evaluate(`({
    shop: document.getElementById('survivalShop').style.display,
    weaponPanel: document.getElementById('weaponPanel').style.display
  })`);
  if (downedBKeyUi.shop === 'flex' || downedBKeyUi.weaponPanel === 'flex') {
    throw new Error(`Downed B key opened an invalid panel: ${JSON.stringify(downedBKeyUi)}`);
  }

  await host.evaluate(`(() => {
    const target = LAN.models.get(${JSON.stringify(joinerRoomId)});
    p1.pos.set(target.pos.x + 0.6, target.pos.y, target.pos.z);
    p1.cam.position.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
    return true;
  })()`);
  await sleep(300);
  await host.evaluate('keys.KeyE = true; true');
  await sleep(1000);
  const rescueNotInstant = await joiner.evaluate(
    'LAN.playerStates.get(LAN.selfId).downed === true'
  );
  if (!rescueNotInstant) {
    throw new Error('Rescue completed before the five-second timer');
  }
  await waitForPageExpression(
    joiner,
    'LAN.playerStates.get(LAN.selfId).downed === false && LAN.playerStates.get(LAN.selfId).hp === 30',
    8000,
    'five second revive'
  );
  await host.evaluate('keys.KeyE = false; true');

  await host.evaluate(`LANNET.send({
    type: 'survivalZombieAttack',
    targetId: ${JSON.stringify(joinerRoomId)},
    damage: 500
  });
  LANNET.send({
    type: 'survivalZombieAttack',
    targetId: ${JSON.stringify(joinerRoomId)},
    damage: 500
  }); true`);
  await waitForPageExpression(
    joiner,
    'LAN.playerStates.get(LAN.selfId).downed === true',
    5000,
    'joiner downed for repeat rescue'
  );
  await host.evaluate('keys.KeyE = true; true');
  await sleep(1000);
  if (!(await joiner.evaluate('LAN.playerStates.get(LAN.selfId).downed === true'))) {
    throw new Error('Repeated rescue completed too early');
  }
  await waitForPageExpression(
    joiner,
    'LAN.playerStates.get(LAN.selfId).downed === false && LAN.playerStates.get(LAN.selfId).hp === 30',
    8000,
    'repeat rescue completed'
  );
  await host.evaluate('keys.KeyE = false; true');

  await host.evaluate(`(() => {
    LANNET.send({
      type: 'survivalZombieAttack',
      targetId: LAN.selfId,
      damage: 500
    });
    LANNET.send({
      type: 'survivalZombieAttack',
      targetId: ${JSON.stringify(joinerRoomId)},
      damage: 500
    });
    return true;
  })()`);
  await Promise.all([
    waitForPageExpression(
      host,
      'LAN.playerStates.get(LAN.selfId)?.downed === true',
      5000,
      'host downed for concurrent AI rescue'
    ),
    waitForPageExpression(
      joiner,
      'LAN.playerStates.get(LAN.selfId)?.downed === true',
      5000,
      'joiner downed for concurrent AI rescue'
    ),
  ]);
  await host.evaluate("LANNET.send({ type: 'survivalWaveClear', wave: 3 }); true");
  await Promise.all([
    waitForPageExpression(host, 'SurvivalState.phase === "prep" && SurvivalState.wave === 1', 6000, 'host wave summary'),
    waitForPageExpression(joiner, 'document.getElementById("survivalWaveSummary").style.display === "block"', 6000, 'joiner wave summary'),
  ]);
  const survivalSummaryUi = await host.evaluate(`({
    visible: document.getElementById('survivalWaveSummary').style.display === 'block',
    rows: Array.from(document.querySelectorAll('#svSummaryList .sv-summary-row')).map(row => ({
      text: row.textContent,
      tag: row.querySelector('.sv-summary-tag')?.textContent || ''
    }))
  })`);
  if (!survivalSummaryUi.visible
      || survivalSummaryUi.rows.length !== 4
      || !survivalSummaryUi.rows.some(row => row.text.includes('电脑'))) {
    throw new Error(`Survival summary UI is invalid: ${JSON.stringify(survivalSummaryUi)}`);
  }
  await waitForPageExpression(
    host,
    `${JSON.stringify(survivalAiIds)}.every(id => LAN_AI.units.has(id))`,
    5000,
    'concurrent rescue AI units'
  );
  await host.evaluate('LAN_AI.enabled = true; true');
  await sleep(350);
  const concurrentRescuePlacement = await host.evaluate(`(() => {
    const aiIds = ${JSON.stringify(survivalAiIds)};
    LAN_AI.rescueAssignmentsAt = 0;
    _lanAIRefreshRescueAssignments(performance.now());
    const assignedPairs = Array.from(LAN_AI.rescueAssignments.entries());
    if (assignedPairs.length !== aiIds.length) {
      return { ok: false, reason: 'missing-assignment', assignedPairs };
    }
    clearInterval(window.__e2eRescuePin);
    const pinned = [];
    for (let i = 0; i < assignedPairs.length; i++) {
      const [aiId, targetId] = assignedPairs[i];
      const unit = LAN_AI.units.get(aiId);
      const target = LAN.playerStates.get(targetId);
      if (!unit || !target) return { ok: false, aiId, targetId };
      const offset = i === 0 ? 1.5 : -1.5;
      const position = { x: target.x + offset, y: target.y, z: target.z };
      pinned.push({ id: aiId, ...position });
      unit.player.pos.set(position.x, position.y, position.z);
      unit.player.prevY = target.y;
      unit.player.vy = 0;
      unit.player.onGround = true;
      unit.player.height = HEIGHT_STAND;
      unit.player.eyeH = EYE_STAND;
      unit.player.mesh.position.copy(unit.player.pos);
      unit.round = LAN.round;
      unit.navGoal = null;
      unit.navPath = [];
      unit.navPathIndex = 0;
      unit.nextPathRefreshAt = 0;
    }
    window.__e2eRescuePin = setInterval(() => {
      for (const position of pinned) {
        const unit = LAN_AI.units.get(position.id);
        if (!unit) continue;
        unit.round = LAN.round;
        unit.player.pos.set(position.x, position.y, position.z);
        unit.player.prevY = position.y;
        unit.player.vy = 0;
        unit.player.onGround = true;
        unit.player.mesh.position.copy(unit.player.pos);
      }
    }, 16);
    _lanAISendStates(performance.now(), true);
    return {
      ok: true,
      assignments: assignedPairs,
      positions: aiIds.map(id => {
        const unit = LAN_AI.units.get(id);
        return { id, x: unit.player.pos.x, y: unit.player.pos.y, z: unit.player.pos.z };
      })
    };
  })()`);
  if (!concurrentRescuePlacement.ok) {
    throw new Error(`Could not position concurrent rescue AIs: ${JSON.stringify(concurrentRescuePlacement)}`);
  }
  const concurrentRescueDriver = await host.evaluate(`(() => {
    const now = performance.now();
    LAN_AI.rescueAssignments.clear();
    LAN_AI.rescueAssignmentsAt = now;
    const assignments = ${JSON.stringify(concurrentRescuePlacement.assignments)};
    for (const [aiId, targetId] of assignments) {
      LAN_AI.rescueAssignments.set(aiId, targetId);
    }
    for (const id of ${JSON.stringify(survivalAiIds)}) {
      const unit = LAN_AI.units.get(id);
      if (unit) _lanAIPrepTick(unit, 1 / 60, now);
    }
    return {
      assignments,
      committed: Array.from(LAN_AI.units.values()).map(unit => ({
        id: unit.id,
        targetId: unit.rescueTargetId,
        committed: unit.rescueCommitted
      }))
    };
  })()`);
  if (concurrentRescueDriver.assignments.length !== 2
      || concurrentRescueDriver.committed.some(unit => !unit.committed || !unit.targetId)) {
    throw new Error(`Two AI rescues did not start in one tick: ${JSON.stringify(concurrentRescueDriver)}`);
  }
  try {
    await waitForPageExpression(
      host,
      'LAN_SURVIVAL_STATE.remoteRescues.size === 2',
      5000,
      'two concurrent AI rescues'
    );
  } catch (error) {
    await host.evaluate('clearInterval(window.__e2eRescuePin); true');
    const rescueDebug = await host.evaluate(`({
      phase: LAN_SURVIVAL_STATE.phase,
      selfId: LAN.selfId,
      assignments: Array.from(LAN_AI.rescueAssignments.entries()),
      rescues: Array.from(LAN_SURVIVAL_STATE.remoteRescues.values()),
      units: Array.from(LAN_AI.units.values()).map(unit => {
        const localTarget = unit.rescueTargetId === LAN.selfId
          ? p1
          : LAN.models.get(unit.rescueTargetId);
        return {
          id: unit.id,
          x: unit.player.pos.x,
          y: unit.player.pos.y,
          z: unit.player.pos.z,
          height: unit.player.height,
          committed: unit.rescueCommitted,
          rescueTargetId: unit.rescueTargetId,
          nextStartAt: unit.rescueNextStartAt,
          serverState: LAN.playerStates.get(unit.id),
          targetLocal: localTarget ? {
            x: localTarget.pos.x,
            y: localTarget.pos.y,
            z: localTarget.pos.z
          } : null,
          distance: localTarget
            ? Math.hypot(localTarget.pos.x - unit.player.pos.x, localTarget.pos.z - unit.player.pos.z)
            : null
        };
      }),
      targets: [LAN.selfId, ${JSON.stringify(joinerRoomId)}].map(id => ({
        id,
        state: LAN.playerStates.get(id)
      }))
    })`);
    throw new Error(`${error.message}: ${JSON.stringify(rescueDebug)}`);
  }
  await host.evaluate('clearInterval(window.__e2eRescuePin); true');
  await waitForPageExpression(
    host,
    'Array.from(LAN_AI.units.values()).every(unit => unit.player.height < HEIGHT_STAND - 0.1)',
    3000,
    'AI rescue crouch pose'
  );
  const concurrentRescueStarted = await host.evaluate(`({
    assignments: Array.from(LAN_AI.rescueAssignments.entries()),
    rescues: Array.from(LAN_SURVIVAL_STATE.remoteRescues.values()),
    crouched: Array.from(LAN_AI.units.values()).map(unit => ({
      id: unit.id,
      crouching: unit.player.height < HEIGHT_STAND - 0.1,
      rescuingTargetId: unit.rescueTargetId
    }))
  })`);
  const expectedTargets = [await host.evaluate('LAN.selfId'), joinerRoomId].sort();
  const rescuedTargets = concurrentRescueStarted.rescues
    .map(rescue => rescue.targetId)
    .sort();
  const rescuerIds = concurrentRescueStarted.rescues
    .map(rescue => rescue.rescuerId)
    .sort();
  if (concurrentRescueStarted.assignments.length !== 2
      || concurrentRescueStarted.rescues.length !== 2
      || JSON.stringify(rescuedTargets) !== JSON.stringify(expectedTargets)
      || JSON.stringify(rescuerIds) !== JSON.stringify([...survivalAiIds].sort())
      || concurrentRescueStarted.crouched.some(unit => !unit.crouching || !unit.rescuingTargetId)) {
    throw new Error(`Concurrent AI rescue start failed: ${JSON.stringify(concurrentRescueStarted)}`);
  }
  await Promise.all([
    waitForPageExpression(
      host,
      `LAN.playerStates.get(LAN.selfId)?.downed === false
        && LAN.playerStates.get(LAN.selfId)?.hp === 30
        && LAN.playerStates.get(${JSON.stringify(joinerRoomId)})?.downed === false
        && LAN.playerStates.get(${JSON.stringify(joinerRoomId)})?.hp === 30`,
      12000,
      'host concurrent AI revives'
    ),
    waitForPageExpression(
      joiner,
      `LAN.playerStates.get(LAN.selfId)?.downed === false
        && LAN.playerStates.get(LAN.selfId)?.hp === 30`,
      12000,
      'joiner concurrent AI revive'
    ),
  ]);
  const concurrentAiRescue = {
    ...concurrentRescueStarted,
    revivedTargets: rescuedTargets,
  };
  await host.evaluate('LAN_AI.enabled = false; true');
  await Promise.all([
    waitForPageExpression(host, 'isAmmoDropActive()', 5000, 'host ammo drop'),
    waitForPageExpression(joiner, 'isAmmoDropActive()', 5000, 'joiner ammo drop'),
  ]);
  const ammoDropUi = await Promise.all([
    host.evaluate('({ active: isAmmoDropActive(), hasMesh: !!_ammoDropMesh?.visible })'),
    joiner.evaluate('({ active: isAmmoDropActive(), hasMesh: !!_ammoDropMesh?.visible })'),
  ]);
  if (ammoDropUi.some(drop => !drop.active || !drop.hasMesh)) {
    throw new Error(`LAN ammo drop did not sync: ${JSON.stringify(ammoDropUi)}`);
  }
  for (let wave = 2; wave <= 5; wave++) {
    await waitForPageExpression(
      host,
      `SurvivalState.phase === "wave" && SurvivalState.wave === ${wave}`,
      20000,
      `survival wave ${wave}`
    );
    if (wave === 5) {
      await host.evaluate(`LANNET.send({
        type: 'survivalZombieAttack',
        targetId: ${JSON.stringify(joinerRoomId)},
        damage: 500
      });
      LANNET.send({
        type: 'survivalZombieAttack',
        targetId: ${JSON.stringify(joinerRoomId)},
        damage: 500
      }); true`);
      await waitForPageExpression(
        joiner,
        'LAN.playerStates.get(LAN.selfId).downed === true',
        5000,
        'joiner downed before wave five clear'
      );
    }
    await host.evaluate(`LANNET.send({ type: 'survivalWaveClear', wave: ${wave} }); true`);
  }
  await Promise.all([
    waitForPageExpression(host, 'SurvivalState.phase === "portal"', 10000, 'host portal phase'),
    waitForPageExpression(joiner, 'SurvivalState.phase === "portal"', 10000, 'joiner portal phase'),
  ]);
  await waitForPageExpression(
    joiner,
    'LAN.playerStates.get(LAN.selfId).downed === false && LAN.playerStates.get(LAN.selfId).hp === 30',
    5000,
    'wave five automatic revive'
  );

  await Promise.all([
    host.evaluate(`(() => {
      const anchor = getSurvivalMapAnchor();
      p1.pos.set(anchor.x, anchor.y, anchor.z);
      p1.vy = 0;
      p1.prevY = anchor.y;
      p1.onGround = true;
      return true;
    })()`),
    joiner.evaluate(`(() => {
      const anchor = getSurvivalMapAnchor();
      p1.pos.set(anchor.x, anchor.y, anchor.z);
      p1.vy = 0;
      p1.prevY = anchor.y;
      p1.onGround = true;
      return true;
    })()`),
  ]);
  await sleep(350);
  const portalConfirmResults = await Promise.all([
    host.evaluate('LAN_SURVIVAL_tryPortalConfirm(); true'),
    joiner.evaluate('LAN_SURVIVAL_tryPortalConfirm(); true'),
  ]);
  await sleep(1000);
  const portalDebug = {
    confirmResults: portalConfirmResults,
    host: await host.evaluate(`({
      phase: LAN_SURVIVAL_STATE.phase,
      ready: Array.from(LAN_SURVIVAL_STATE.portalReady),
      required: LAN_SURVIVAL_STATE.portalRequired,
      pos: { x: p1.pos.x, z: p1.pos.z },
      state: LAN.playerStates.get(LAN.selfId)
    })`),
    joiner: await joiner.evaluate(`({
      phase: LAN_SURVIVAL_STATE.phase,
      ready: Array.from(LAN_SURVIVAL_STATE.portalReady),
      required: LAN_SURVIVAL_STATE.portalRequired,
      pos: { x: p1.pos.x, z: p1.pos.z },
      state: LAN.playerStates.get(LAN.selfId)
    })`),
  };
  if (portalDebug.host.phase !== 'mapLoading') {
    throw new Error(`Portal confirmation did not complete: ${JSON.stringify(portalDebug)}`);
  }
  await waitForPageExpression(host, 'LAN_SURVIVAL_STATE.phase === "mapLoading"', 8000, 'portal map loading');
  await Promise.all([
    waitForPageExpression(
      host,
      'getCurrentMapId() === "desert" && SurvivalState.phase === "prep" && running && document.getElementById("timer").style.display === "block" && document.getElementById("timer").textContent.includes("沙漠")',
      25000,
      'host loaded desert'
    ),
    waitForPageExpression(
      joiner,
      'getCurrentMapId() === "desert" && SurvivalState.phase === "prep" && running && document.getElementById("timer").style.display === "block" && document.getElementById("timer").textContent.includes("沙漠")',
      25000,
      'joiner loaded desert'
    ),
  ]);
  const secondMapHud = await Promise.all([
    host.evaluate(`({
      running,
      gameState,
      text: document.getElementById('timer').textContent,
      display: document.getElementById('timer').style.display
    })`),
    joiner.evaluate(`({
      running,
      gameState,
      text: document.getElementById('timer').textContent,
      display: document.getElementById('timer').style.display
    })`),
  ]);
  const desertMinimapStructure = await host.evaluate(`(() => {
    updateMinimap();
    const summary = MINIMAP_getStructureSummary();
    const minimap = document.getElementById('minimap');
    const pixels = minimap.getContext('2d').getImageData(
      0, 0, minimap.width, minimap.height
    ).data;
    let goldPixels = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] > 215
          && pixels[index + 1] > 150
          && pixels[index + 2] < 145) {
        goldPixels++;
      }
    }
    return { ...summary, goldPixels };
  })()`);
  if (desertMinimapStructure.bounds.minX !== -80
      || desertMinimapStructure.bounds.maxX !== 80
      || desertMinimapStructure.ziplines !== 4
      || desertMinimapStructure.goldPixels < 100) {
    throw new Error(`Desert minimap structure failed: ${JSON.stringify(desertMinimapStructure)}`);
  }
  const survivalTest = {
    zombieNetIds: Array.from(hostIds),
    damageNumberTest,
    remoteDamageNumbers,
    damageFlashAt: await joiner.evaluate('LAN_SURVIVAL_STATE.lastDamageFlashAt'),
    teammateHealTest,
    selfHealTest: lanSelfHealTest,
    healRangeInterrupt,
    summary: survivalSummaryUi,
    ammoDropUi,
    musician: survivalMusicZombieTest,
    aiZombieKillsBefore: survivalAiKillsBefore,
    aiZombieKillsAfter: survivalAiKillsAfter,
    aiDownedPose: aiDownedPoseTest,
    minimapStructure: desertMinimapStructure,
    mapAfterPortal: await host.evaluate('getCurrentMapId()'),
    autoReviveHp: await joiner.evaluate('LAN.playerStates.get(LAN.selfId).hp'),
    aiState: await host.evaluate(`(() => {
      const state = LAN.playerStates.get(${JSON.stringify(survivalAiId)});
      return state ? {
        name: state.name,
        isAI: state.isAI,
        team: state.team,
        alive: state.alive,
        downed: state.downed
      } : null;
    })()`),
    prepActionTest,
    secondMapHud,
  };
  if (!survivalTest.aiState?.isAI
      || survivalTest.aiState.team !== 'blue'
      || !survivalTest.aiState.name.startsWith('电脑')) {
    throw new Error(`Survival AI state is invalid: ${JSON.stringify(survivalTest.aiState)}`);
  }
  await Promise.all([
    host.evaluate(`
      LAN_handleMessage({
        type: 'survivalEndlessChoice',
        hostId: LAN.room.ownerId
      });
      true;
    `),
    joiner.evaluate(`
      LAN_handleMessage({
        type: 'survivalEndlessChoice',
        hostId: LAN.room.ownerId
      });
      true;
    `),
  ]);
  const endlessChoiceUi = await Promise.all([
    host.evaluate(`({
      visible: document.getElementById('lanEndlessChoiceOverlay').style.display === 'flex',
      finishEnabled: !document.getElementById('lanEndlessFinishBtn').disabled,
      continueEnabled: !document.getElementById('lanEndlessContinueBtn').disabled,
      waitVisible: document.querySelector('#lanEndlessChoiceOverlay .lan-endless-wait').style.display === 'block'
    })`),
    joiner.evaluate(`({
      visible: document.getElementById('lanEndlessChoiceOverlay').style.display === 'flex',
      actionsVisible: document.querySelector('#lanEndlessChoiceOverlay .lan-endless-actions').style.display !== 'none',
      waitVisible: document.querySelector('#lanEndlessChoiceOverlay .lan-endless-wait').style.display === 'block'
    })`),
  ]);
  if (!endlessChoiceUi[0].visible || !endlessChoiceUi[0].finishEnabled
      || !endlessChoiceUi[0].continueEnabled || endlessChoiceUi[0].waitVisible
      || !endlessChoiceUi[1].visible || endlessChoiceUi[1].actionsVisible
      || !endlessChoiceUi[1].waitVisible) {
    throw new Error(`Host endless choice UI is invalid: ${JSON.stringify(endlessChoiceUi)}`);
  }
  await host.evaluate("LAN_handleMessage({ type: 'survivalEnd', victory: true }); true");
  await waitForPageExpression(
    host,
    'document.getElementById("survivalEndOverlay").classList.contains("victory") && LAN_SURVIVAL_STATE.lastEndAnimation === "victory"',
    3000,
    'victory animation'
  );
  const victoryAnimation = await host.evaluate(`({
    visible: document.getElementById('survivalEndOverlay').style.display === 'flex',
    className: document.getElementById('survivalEndOverlay').className,
    choiceHidden: document.getElementById('lanEndlessChoiceOverlay').style.display === 'none'
  })`);
  await host.evaluate("LAN_handleMessage({ type: 'survivalEnd', victory: false }); true");
  const defeatAnimation = await host.evaluate(`({
    visible: document.getElementById('survivalEndOverlay').style.display === 'flex',
    className: document.getElementById('survivalEndOverlay').className,
    marker: LAN_SURVIVAL_STATE.lastEndAnimation
  })`);
  if (!victoryAnimation.visible || !victoryAnimation.className.includes('victory')
      || !victoryAnimation.choiceHidden
      || !defeatAnimation.visible || !defeatAnimation.className.includes('defeat')
      || defeatAnimation.marker !== 'defeat') {
    throw new Error(`Survival end animations failed: ${JSON.stringify({ victoryAnimation, defeatAnimation })}`);
  }

  const result = {
    code,
    inviteUrl,
    browserIdentityPrompt,
    localHost,
    localJoiner,
    joinerServer: joinConnection.currentUrl,
    room,
    roomMapSync,
    roomModeSync,
    lanPreloadTest,
    lanLoadingUi,
    lobbyLayout,
    prepTimerText,
    spawnSideInvariant,
    minimapSharedVision,
    hostMinimapState,
    minimapLargeTest,
    minimapStructureTest,
    minimapCoverageTest,
    prepMoved,
    prepJumped,
    prepFireBlocked,
    combatTimerText,
    weaponPanelLifecycleTest,
    flashIndicatorTest,
    minimapEnemyTest,
    lanXrayTest,
    xrayCommandFilterTest,
    trajectoryPreviewTest,
    smokeResultTest,
    smokeResultPositionError,
    lanWeaponModels,
    weaponRangeTest,
    weaponSpreadTest,
    lanWeaponDetailTest,
    lanAmmoStateTest,
    lanKatanaLod,
    lanSpawnSyncTest,
    mapPingTest,
    mapPingCapacityTest,
    mapPingExpiryTest,
    lanKillFeedbackTest,
    profileId: savedProfile.playerId,
    dataFolder: dataDirectories.get('host'),
    profileUi,
    historySummaryTest,
    settingsPersistence,
    aiScoreboardUi,
    aiUsesHdWeapon,
    aiCharacterPartCount,
    musicianAmmoDropTest,
    meleeConeTargetCount,
    meleeTimingTest,
    katanaSkinTest,
    katanaVisibilityTest,
    aiKillFeedbackTest,
    deathTransitionTest,
    aiPerformanceBase,
    aiPerformanceAfterWeaponSwitch,
    singleNewMatchReset,
    securityLocalTest,
    securityPeerTest,
    deathReportUi,
    survivorReportUi,
    barrelTest,
    scoreboardUi,
    spectatorTest,
    lanVulnerabilityVisual,
    lanVerticalFallTest,
    shotVisualTest,
    remoteImpactTrace,
    performanceSample,
    performanceWithoutRemotes,
    performanceUnoptimized,
    storedMatch,
    outcomeUi,
    summaryUi,
    returnButtonUi,
    returnedRoomUi,
    lanSecurityTest,
    lanProjectileCollisionTest,
    securityCameraVision,
    aiSeatTest,
    aiBehaviorTest,
    lanNewMatchReset,
    survivalAmmoTest,
    survivalAuthorityTest,
    concurrentAiRescue,
    hostDamageFlashVisual,
    joinerDamageFlashVisual,
    remoteDamageAudioCount,
    survivalTest,
    endlessChoiceUi,
    victoryAnimation,
    defeatAnimation,
    matchStarted: true,
    latency: await joiner.evaluate('LANNET.latency'),
  };
  console.log(JSON.stringify(result, null, 2));
}

main()
  .then(async () => {
    await closeAll();
    process.exit(0);
  })
  .catch(async error => {
    console.error(error.stack || error.message);
    await closeAll();
    process.exit(1);
  });

async function closeAll() {
  for (const client of clients) {
    try { await Promise.race([client.call('Browser.close'), sleep(1000)]); } catch {}
  }
  for (const socket of sockets) {
    try { socket.close(); } catch {}
  }
  await sleep(1200);
  for (const child of processes) {
    if (child.exitCode === null) {
      try { child.kill(); } catch {}
    }
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    if (processes.every(child => child.exitCode !== null)) break;
    await sleep(100);
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
