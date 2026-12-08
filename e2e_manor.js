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
  try {
    await waitFor(
      () => evaluate(`(async () => {
        const overlay = document.getElementById('pauseMenuOverlay');
        return !document.pointerLockElement
          && overlay.classList.contains('pause-menu-open')
          && overlay.getAttribute('aria-hidden') === 'false'
          && await window.electronAPI.isFullscreen();
      })()`),
      5000,
      'Escape pause menu'
    );
  } catch (error) {
    const debug = await evaluate(`(async () => ({
      pauseOpen: window.PAUSE_MENU_IsOpen?.(),
      overlayClass: document.getElementById('pauseMenuOverlay')?.className,
      overlayDisplay: document.getElementById('pauseMenuOverlay')?.style.display,
      pointerLocked: document.pointerLockElement === renderer.domElement,
      fullscreen: await window.electronAPI.isFullscreen(),
      electron: Boolean(window.electronAPI?.isElectron)
    }))()`);
    throw new Error(`${error.message}: ${JSON.stringify(debug)}`);
  }

  const pauseMenu = await evaluate(`(async () => {
    const savedMatches = window.PROFILE.matches;
    window.PROFILE.matches = [{
      matchId: 'e2e-manor-profile-label',
      playedAt: new Date().toISOString(),
      playerId: window.PROFILE.info?.id || 'test',
      mapId: 'medieval_manor',
      team: 'blue',
      result: 'win',
      blueScore: 1,
      redScore: 0,
      kills: 1,
      deaths: 0,
      assists: 0,
      durationSeconds: 60
    }];
    document.getElementById('pauseMenuSettingsBtn').click();
    const settings = document.getElementById('settingsOverlay');
    const pause = document.getElementById('pauseMenuOverlay');
    const manorLabel = document.querySelector(
      '#profileMatchList .profile-match-detail strong'
    )?.textContent || '';
    const playerIdInput = document.getElementById('profilePlayerId');
    const playerIdSave = document.getElementById('profileSaveIdBtn');
    const playerIdBefore = window.PROFILE_GetId();
    const inGameIdLocked = playerIdInput.disabled && playerIdSave.disabled;
    const idLockHint = document.getElementById('profileSaveStatus')
      ?.textContent.includes('只能在大厅修改') || false;
    playerIdInput.value = '局内不应保存';
    playerIdSave.click();
    const idUnchanged = window.PROFILE_GetId() === playerIdBefore;
    playerIdInput.value = playerIdBefore;
    const displaySelect = document.getElementById('gfxDisplayMode');
    displaySelect.value = 'windowed';
    displaySelect.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 180));
    const windowedInfo = await window.electronAPI.getDisplayInfo();
    const windowedSaved = SETTINGS.display.mode === 'windowed';
    displaySelect.value = 'fullscreen';
    displaySelect.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 180));
    const restoredDisplayInfo = await window.electronAPI.getDisplayInfo();
    const settingsOpened = settings.style.display === 'block'
      && document.body.classList.contains('settings-open')
      && pause.classList.contains('pause-menu-open');
    document.getElementById('settingsCloseBtn').click();
    const settingsClosed = settings.style.display === 'none'
      && !document.body.classList.contains('settings-open')
      && pause.classList.contains('pause-menu-open');
    window.PROFILE.matches = savedMatches;
    return {
      settingsOpened,
      settingsClosed,
      manorLabel,
      inGameIdLocked,
      idLockHint,
      idUnchanged,
      windowedInfo,
      windowedSaved,
      restoredDisplayInfo,
      fullscreen: await window.electronAPI.isFullscreen(),
      quitButton: Boolean(document.getElementById('pauseMenuQuitBtn')),
      quitApi: typeof window.electronAPI.quitGame === 'function'
    };
  })()`);
  if (!pauseMenu.settingsOpened
      || !pauseMenu.settingsClosed
      || !pauseMenu.manorLabel.startsWith('庄园')
      || !pauseMenu.inGameIdLocked
      || !pauseMenu.idLockHint
      || !pauseMenu.idUnchanged
      || !pauseMenu.windowedSaved
      || pauseMenu.windowedInfo.mode !== 'windowed'
      || pauseMenu.windowedInfo.fullscreen
      || pauseMenu.windowedInfo.width > 1200
      || pauseMenu.windowedInfo.height > 800
      || !pauseMenu.restoredDisplayInfo.fullscreen
      || !pauseMenu.fullscreen
      || !pauseMenu.quitButton
      || !pauseMenu.quitApi) {
    throw new Error(`Pause menu settings or quit action failed: ${JSON.stringify(pauseMenu)}`);
  }

  await evaluate(`
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true
    }));
    true;
  `);
  try {
    await waitFor(
      () => evaluate(`(async () => (
        !document.getElementById('pauseMenuOverlay').classList.contains('pause-menu-open')
        && document.pointerLockElement === renderer.domElement
        && await window.electronAPI.isFullscreen()
      ))()`),
      5000,
      'Escape resume game'
    );
  } catch (error) {
    const debug = await evaluate(`(async () => ({
      pauseOpen: window.PAUSE_MENU_IsOpen?.(),
      pointerLocked: document.pointerLockElement === renderer.domElement,
      pointerLockError: window.__GAME_POINTER_LOCK_ERROR || '',
      fullscreen: await window.electronAPI.isFullscreen(),
      captureAvailable: typeof window.requestElectronNativeCapture === 'function',
      settingsOpen: document.body.classList.contains('settings-open'),
      chatOpen: window.isChatOpen?.()
    }))()`);
    throw new Error(`${error.message}: ${JSON.stringify(debug)}`);
  }

  const windowedResume = await evaluate(`(async () => {
    SETTINGS.display.mode = 'windowed';
    await SETTINGS_ApplyDisplayMode();
    await new Promise(resolve => setTimeout(resolve, 180));
    window.PAUSE_MENU_Open();
    window.PAUSE_MENU_Close();
    await new Promise(resolve => setTimeout(resolve, 300));
    const info = await window.electronAPI.getDisplayInfo();
    const locked = document.pointerLockElement === renderer.domElement;
    SETTINGS.display.mode = 'fullscreen';
    await SETTINGS_ApplyDisplayMode();
    await new Promise(resolve => setTimeout(resolve, 180));
    return { info, locked };
  })()`);
  if (!windowedResume.locked
      || windowedResume.info.mode !== 'windowed'
      || windowedResume.info.fullscreen) {
    throw new Error(`Windowed resume failed: ${JSON.stringify(windowedResume)}`);
  }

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

  const aiSmokeVisibility = await evaluate(`(() => {
    const saved = {
      p1Pos: p1.pos.clone(),
      p2Pos: p2.pos.clone(),
      p1DeadUntil: p1.deadUntil,
      p2DeadUntil: p2.deadUntil,
      p1Visible: p1.baseVisible,
      p2Visible: p2.baseVisible,
      lastVisibilityCheck: ai.lastVisibilityCheck,
      lastVisibilityResult: ai.lastVisibilityResult,
      smokes: activeSmokes.slice(),
    };
    const group = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 2.4, 0.35),
      material
    );
    group.add(mesh);
    group.position.set(0, 1.2, 4);
    group.userData.layers = [mesh];
    group.updateMatrixWorld(true);

    try {
      activeSmokes.length = 0;
      p1.pos.set(0, 0, 0);
      p2.pos.set(0, 0, 8);
      p1.deadUntil = 0;
      p2.deadUntil = 0;
      p1.baseVisible = true;
      p2.baseVisible = true;
      ai.lastVisibilityCheck = 0;
      const now = performance.now() + 500;
      const withoutSmoke = aiCanSeePlayer(now);

      activeSmokes.push({ cloudMesh: group });
      ai.lastVisibilityCheck = 0;
      const withSmoke = aiCanSeePlayer(now + 100);
      return { withoutSmoke, withSmoke };
    } finally {
      activeSmokes.length = 0;
      for (const smoke of saved.smokes) activeSmokes.push(smoke);
      mesh.geometry.dispose();
      material.dispose();
      p1.pos.copy(saved.p1Pos);
      p2.pos.copy(saved.p2Pos);
      p1.deadUntil = saved.p1DeadUntil;
      p2.deadUntil = saved.p2DeadUntil;
      p1.baseVisible = saved.p1Visible;
      p2.baseVisible = saved.p2Visible;
      ai.lastVisibilityCheck = saved.lastVisibilityCheck;
      ai.lastVisibilityResult = saved.lastVisibilityResult;
    }
  })()`);
  if (!aiSmokeVisibility.withoutSmoke || aiSmokeVisibility.withSmoke) {
    throw new Error(`AI smoke visibility failed: ${JSON.stringify(aiSmokeVisibility)}`);
  }

  const aimLock = await evaluate(`(() => {
    const saved = {
      gameMode,
      gameState,
      aiEnabled,
      p1Pos: p1.pos.clone(),
      p1Yaw: p1.yaw,
      p1Pitch: p1.pitch,
      p1DeadUntil: p1.deadUntil,
      p1Hp: p1.hp,
      p2Pos: p2.pos.clone(),
      p2Yaw: p2.yaw,
      p2Pitch: p2.pitch,
      p2DeadUntil: p2.deadUntil,
      p2Hp: p2.hp,
      p2Height: p2.height,
      p2EyeH: p2.eyeH,
      p2Visible: p2.baseVisible,
      p2Team: p2.team,
      p2NetId: p2.netId,
      p1Team: p1.team,
      recoilYaw: p1.recoil.offsetYaw,
      recoilPitch: p1.recoil.offsetPitch,
    };

    gameMode = 'ai';
    gameState = 'combat';
    aiEnabled = true;
    p1.deadUntil = 0;
    p1.hp = 100;
    p1.pos.set(0, 0, 8);
    p1.yaw = 0;
    p1.pitch = 0.2;
    p1.recoil.offsetYaw = 0;
    p1.recoil.offsetPitch = 0;
    p2.deadUntil = 0;
    p2.hp = 100;
    p2.pos.set(0, 0, 0);
    p2.height = HEIGHT_STAND;
    p2.eyeH = EYE_STAND;
    p2.baseVisible = true;

    window.AIM_LOCK_Reset();
    const commandOn = typeof handleSpecialCommand === 'function'
      && handleSpecialCommand('lock on') === true
      && window.AIM_LOCK_IsEnabled();
    handleSpecialCommand('lock off');
    const commandOff = !window.AIM_LOCK_IsEnabled();

    const enabled = window.AIM_LOCK_SetEnabled(true);
    let now = performance.now();
    for (let i = 0; i < 30; i++) {
      window.AIM_LOCK_Update(p1, 1 / 60, now + i * 16.67);
    }
    const targetDirection = new THREE.Vector3(
      p2.pos.x - p1.pos.x,
      (p2.pos.y + 1.69 * p2.height / HEIGHT_STAND) - (p1.pos.y + p1.eyeH),
      p2.pos.z - p1.pos.z
    ).normalize();
    const viewDirection = new THREE.Vector3(
      -Math.sin(p1.yaw) * Math.cos(p1.pitch),
      Math.sin(p1.pitch),
      -Math.cos(p1.yaw) * Math.cos(p1.pitch)
    );
    const aimedDot = viewDirection.dot(targetDirection);

    p1.pos.set(-5, 0, 0);
    p2.pos.set(-15, 0, 0);
    p1.yaw = Math.PI / 2;
    p1.pitch = 0;
    window.AIM_LOCK_SetEnabled(true);
    const blockedStartYaw = p1.yaw;
    now = performance.now() + 100;
    for (let i = 0; i < 30; i++) {
      window.AIM_LOCK_Update(p1, 1 / 60, now + i * 16.67);
    }
    const blockedYawShift = Math.abs(p1.yaw - blockedStartYaw);

    window.AIM_LOCK_Reset();
    gameMode = 'online';
    const onlineEnabled = window.AIM_LOCK_SetEnabled(true);
    window.AIM_LOCK_Reset();
    gameMode = 'lan';
    const savedLanModels = new Map(LAN.models);
    const savedLanStates = new Map(LAN.playerStates);
    LAN.models.clear();
    LAN.playerStates.clear();
    p1.team = 'blue';
    p2.team = 'red';
    p2.netId = 'aim-lock-lan-target';
    p1.pos.set(0, 0, 8);
    p2.pos.set(0, 0, 0);
    p1.yaw = 0;
    p1.pitch = 0.2;
    p1.hp = 100;
    p1.deadUntil = 0;
    p2.hp = 100;
    p2.deadUntil = 0;
    p2.baseVisible = true;
    p2.height = HEIGHT_STAND;
    LAN.models.set(p2.netId, p2);
    LAN.playerStates.set(p2.netId, {
      alive: true,
      downed: false,
      connected: true,
      team: 'red',
      hp: 100,
    });
    const lanEnabled = window.AIM_LOCK_SetEnabled(true);
    now = performance.now() + 200;
    for (let i = 0; i < 30; i++) {
      window.AIM_LOCK_Update(p1, 1 / 60, now + i * 16.67);
    }
    const lanTargetDirection = new THREE.Vector3(
      p2.pos.x - p1.pos.x,
      (p2.pos.y + 1.69 * p2.height / HEIGHT_STAND) - (p1.pos.y + p1.eyeH),
      p2.pos.z - p1.pos.z
    ).normalize();
    const lanViewDirection = new THREE.Vector3(
      -Math.sin(p1.yaw) * Math.cos(p1.pitch),
      Math.sin(p1.pitch),
      -Math.cos(p1.yaw) * Math.cos(p1.pitch)
    );
    const lanAimedDot = lanViewDirection.dot(lanTargetDirection);
    LAN.models.clear();
    LAN.playerStates.clear();
    for (const [id, target] of savedLanModels) LAN.models.set(id, target);
    for (const [id, state] of savedLanStates) LAN.playerStates.set(id, state);

    gameMode = saved.gameMode;
    gameState = saved.gameState;
    aiEnabled = saved.aiEnabled;
    p1.pos.copy(saved.p1Pos);
    p1.yaw = saved.p1Yaw;
    p1.pitch = saved.p1Pitch;
    p1.deadUntil = saved.p1DeadUntil;
    p1.hp = saved.p1Hp;
    p1.recoil.offsetYaw = saved.recoilYaw;
    p1.recoil.offsetPitch = saved.recoilPitch;
    p2.pos.copy(saved.p2Pos);
    p2.yaw = saved.p2Yaw;
    p2.pitch = saved.p2Pitch;
    p2.deadUntil = saved.p2DeadUntil;
    p2.hp = saved.p2Hp;
    p2.height = saved.p2Height;
    p2.eyeH = saved.p2EyeH;
    p2.baseVisible = saved.p2Visible;
    p2.team = saved.p2Team;
    p2.netId = saved.p2NetId;
    p1.team = saved.p1Team;
    window.AIM_LOCK_Reset();

    return {
      commandOn,
      commandOff,
      enabled,
      aimedDot,
      blockedYawShift,
      onlineEnabled,
      lanEnabled,
      lanAimedDot,
    };
  })()`);
  if (!aimLock.commandOn
      || !aimLock.commandOff
      || !aimLock.enabled
      || aimLock.aimedDot < 0.999
      || aimLock.blockedYawShift > 0.0001
      || !aimLock.onlineEnabled
      || !aimLock.lanEnabled
      || aimLock.lanAimedDot < 0.999) {
    throw new Error(`Aim lock validation failed: ${JSON.stringify(aimLock)}`);
  }

  const revolverTest = await evaluate(`(() => {
    const saved = {
      gameMode,
      running,
      gameState,
      weaponKey: p1.weaponKey,
      primaryWeaponKey: p1.primaryWeaponKey,
      secondaryWeaponKey: p1.secondaryWeaponKey,
      ammo: p1.ammo,
      reserve: p1.reserve,
      nextShot: p1.nextShot,
      aimStage: p1.aimStage,
      aiming: p1.aiming,
      inputAim: p1.input.aim,
      inputFire: p1.input.fire,
      triggerPressed: p1.input.triggerPressed,
      weaponAmmo: JSON.parse(JSON.stringify(p1.weaponAmmo || {})),
      p2DeadUntil: p2.deadUntil,
      p2BaseVisible: p2.baseVisible,
      p2WeaponKey: p2.weaponKey,
    };
    try {
      gameMode = 'ai';
      running = true;
      gameState = 'combat';
      p1.deadUntil = 0;
      p2.deadUntil = Infinity;
      p2.baseVisible = false;
      setWeapon(p1, 'sniper');
      const primaryBefore = p1.primaryWeaponKey;
      setWeapon(p1, 'revolver');

      const cfg = getWeaponConfig('revolver');
      const worldModel = makeWeaponModel('revolver', p1.mat, { useHd: true });
      const viewModel = makeViewmodel('revolver', p1.mat, { useHd: true });
      let worldMeshes = 0;
      let viewMeshes = 0;
      worldModel?.traverse(object => { if (object.isMesh) worldMeshes++; });
      viewModel?.traverse(object => { if (object.isMesh) viewMeshes++; });

      p1.ammo = cfg.mag;
      p1.reserve = cfg.startReserve;
      p1.nextShot = 0;
      p1.reloadEnd = 0;
      p1.boltEnd = 0;
      p1.input.fire = true;
      p1.input.triggerPressed = false;
      tryFire(p1, performance.now() + 1000);
      const heldAmmo = p1.ammo;
      p1.input.triggerPressed = true;
      p1.nextShot = 0;
      tryFire(p1, performance.now() + 1100);
      const clickedAmmo = p1.ammo;

      p1.input.aim = true;
      p1.aimStage = 0;
      p1.aiming = false;
      toggleAim();
      const rightClickDoesNotAim = p1.aimStage === 0 && !p1.aiming;
      const pressSlot = code => window.dispatchEvent(new KeyboardEvent('keydown', {
        code,
        key: code,
        bubbles: true,
        cancelable: true,
      }));
      pressSlot('Digit2');
      const slot2 = p1.weaponKey;
      pressSlot('Digit3');
      const slot3 = p1.weaponKey;
      pressSlot('Digit4');
      const slot4 = p1.weaponKey;
      pressSlot('Digit5');
      const slot5 = p1.weaponKey;
      pressSlot('Digit1');
      const returnedPrimary = p1.weaponKey === primaryBefore
        && p1.primaryWeaponKey === primaryBefore;

      return {
        primaryPreservedAfterPistol: primaryBefore === 'sniper',
        secondaryKey: p1.secondaryWeaponKey,
        slotPrimary: primaryBefore,
        heldAmmo,
        clickedAmmo,
        rightClickDoesNotAim,
        slot2,
        slot3,
        slot4,
        slot5,
        returnedPrimary,
        canAim: cfg.canAim,
        semiAuto: cfg.semiAuto,
        mag: cfg.mag,
        reserve: cfg.startReserve,
        fireMs: cfg.fireMs,
        reloadMs: cfg.reloadMs,
        equipMs: cfg.equipMs,
        headNear: _resolveDamage(cfg, 'head', 10),
        bodyNear: _resolveDamage(cfg, 'body', 10),
        legNear: _resolveDamage(cfg, 'leg', 10),
        headFar: _resolveDamage(cfg, 'head', 40),
        bodyFar: _resolveDamage(cfg, 'body', 40),
        legFar: _resolveDamage(cfg, 'leg', 40),
        worldMeshes,
        viewMeshes,
        aiStillPrimary: p2.weaponKey !== 'revolver',
      };
    } finally {
      setWeapon(p1, saved.weaponKey);
      p1.primaryWeaponKey = saved.primaryWeaponKey;
      p1.secondaryWeaponKey = saved.secondaryWeaponKey;
      p1.weaponAmmo = saved.weaponAmmo;
      p1.ammo = saved.ammo;
      p1.reserve = saved.reserve;
      p1.nextShot = saved.nextShot;
      p1.aimStage = saved.aimStage;
      p1.aiming = saved.aiming;
      p1.input.aim = saved.inputAim;
      p1.input.fire = saved.inputFire;
      p1.input.triggerPressed = saved.triggerPressed;
      gameMode = saved.gameMode;
      running = saved.running;
      gameState = saved.gameState;
      p2.deadUntil = saved.p2DeadUntil;
      p2.baseVisible = saved.p2BaseVisible;
      p2.weaponKey = saved.p2WeaponKey;
    }
  })()`);
  if (!revolverTest.primaryPreservedAfterPistol
      || revolverTest.secondaryKey !== 'revolver'
      || revolverTest.heldAmmo !== 6
      || revolverTest.clickedAmmo !== 5
      || !revolverTest.rightClickDoesNotAim
      || revolverTest.slot2 !== 'revolver'
      || revolverTest.slot3 !== 'knife'
      || revolverTest.slot4 !== 'smoke'
      || revolverTest.slot5 !== 'flash'
      || !revolverTest.returnedPrimary
      || revolverTest.canAim !== false
      || revolverTest.semiAuto !== true
      || revolverTest.mag !== 6
      || revolverTest.reserve !== 24
      || revolverTest.fireMs !== 250
      || revolverTest.reloadMs !== 2250
      || revolverTest.equipMs !== 1000
      || revolverTest.headNear !== 159
      || revolverTest.bodyNear !== 55
      || revolverTest.legNear !== 46
      || revolverTest.headFar !== 145
      || revolverTest.bodyFar !== 50
      || revolverTest.legFar !== 42
      || revolverTest.worldMeshes < 20
      || revolverTest.viewMeshes < 20
      || !revolverTest.aiStillPrimary) {
    throw new Error(`Revolver validation failed: ${JSON.stringify(revolverTest)}`);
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
      central12: walk(4.9, 0, 0, 0.08),
      east12: walk(17.5, 0, 10, -0.08),
      west23: walk(-18.5, 4.3, 8, -0.08),
      east23: walk(21, 4.3, 2, -0.08),
    };
    const eastStairBlockedSteps = [];
    const rise = 4.3 / 14;
    for (let i = 0; i < 14; i++) {
      const top = rise * (i + 1);
      const z = 10 - 0.56 * (i + 0.5);
      p1.pos.set(17.5, top, z);
      p1.height = HEIGHT_STAND;
      p1.prevY = top;
      p1.vy = 0;
      const blockers = colliders.filter(c => (
          p1.pos.x + 0.42 > c.x0
          && p1.pos.x - 0.42 < c.x1
          && p1.pos.z + 0.42 > c.z0
          && p1.pos.z - 0.42 < c.z1
          && (c.bottom || 0) > p1.pos.y + 0.1
          && (c.bottom || 0) < p1.pos.y + HEIGHT_STAND
        )).slice(0, 8);
      if (blockers.length) {
        eastStairBlockedSteps.push({
          step: i + 1,
          y: Number(top.toFixed(3)),
          z: Number(z.toFixed(3)),
          blockers: blockers.map(c => ({
            x: [Number(c.x0.toFixed(3)), Number(c.x1.toFixed(3))],
            y: [Number((c.bottom || 0).toFixed(3)), Number((c.top ?? 0).toFixed(3))],
            z: [Number(c.z0.toFixed(3)), Number(c.z1.toFixed(3))],
            kind: c.minimapKind || '',
          })),
        });
      }
    }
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
      eastStairBlockedSteps,
      thirdFloorCeiling: Math.max(...colliders
        .filter(c => (c.bottom || 0) >= 13)
        .map(c => c.bottom || 0)),
    };
  })()`);
  const aiNavigation = await evaluate(`(() => {
    const paths = {
      blueToSecond: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: 32 },
        { x: 5.1, y: 4.3, z: 7.8 }
      ),
      redToSecond: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: -26 },
        { x: 5.1, y: 4.3, z: 7.8 }
      ),
      blueToThird: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: 32 },
        { x: 14, y: 8.6, z: 1 }
      ),
      redToThird: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: -26 },
        { x: -17, y: 8.6, z: 1 }
      ),
      redToThirdEast: LAN_AI_NAV.findPath(
        { x: 0, y: 0, z: -26 },
        { x: 14, y: 8.6, z: 1 }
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
      blueToSecondLength: length(paths.blueToSecond),
      redToSecondLength: length(paths.redToSecond),
      redToThirdEastLength: length(paths.redToThirdEast),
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
    ['central12', 4.9, 4.3],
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
  if (result.routes.east12.z > 1.8 || result.eastStairBlockedSteps.length) {
    throw new Error(`East manor stair is obstructed: ${JSON.stringify({
      route: result.routes.east12,
      blockedSteps: result.eastStairBlockedSteps,
    })}`);
  }
  if (!result.listed || result.mapId !== 'medieval_manor') {
    throw new Error('Manor is not available in the map selector');
  }
  if (result.thirdFloorCeiling < 13.4) {
    throw new Error(`Third floor height is too low: ${result.thirdFloorCeiling}`);
  }
  if (aiNavigation.blueToSecondLength <= 0
      || aiNavigation.redToSecondLength <= 0
      || Math.abs(aiNavigation.blueToSecondLength - aiNavigation.redToSecondLength) > 6.5
      || Math.abs(aiNavigation.blueToThirdLength - aiNavigation.redToThirdEastLength) > 6.5
      || aiNavigation.blueToThirdMaxY < 8.5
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
    pauseMenu,
    windowedResume,
    aiFireVisual,
    aiSmokeVisibility,
    aimLock,
    revolverTest,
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
