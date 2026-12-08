// ===== js/main_input.js – 全屏 / 锁定 / 鼠标 / weaponPanel / resize =====

async function lockLandscape() {
    if (!isTouchDevice) return;
    try {
        if (screen.orientation && screen.orientation.lock) {
            await screen.orientation.lock('landscape');
        }
    } catch (err) {}
}

let _lastLockAttempt = 0;
let _pointerLockRetryCount = 0;
let _nativeCaptureTimer = 0;

function gameMenuBlocksPointerLock() {
    return (typeof window.PAUSE_MENU_IsOpen === 'function'
            && window.PAUSE_MENU_IsOpen())
        || document.body.classList.contains('settings-open')
        || (typeof isChatOpen === 'function' && isChatOpen());
}

function requestGamePointerLock() {
    if (typeof window.MINIMAP_IsLarge === 'function'
        && window.MINIMAP_IsLarge()) return;
    if (gameMenuBlocksPointerLock()) return Promise.resolve(false);
    if (!renderer || !renderer.domElement) return;
    if (document.pointerLockElement === renderer.domElement) return Promise.resolve(true);
    try {
        const req = renderer.domElement.requestPointerLock();
        return Promise.resolve(req)
            .then(() => true)
            .catch(error => {
                window.__GAME_POINTER_LOCK_ERROR = error?.message || String(error || '');
                return false;
            });
    } catch (error) {
        window.__GAME_POINTER_LOCK_ERROR = error?.message || String(error || '');
        return Promise.resolve(false);
    }
}
window.requestGamePointerLock = requestGamePointerLock;

function requestedDisplayMode() {
    return typeof window.SETTINGS_IsWindowed === 'function'
        && window.SETTINGS_IsWindowed()
        ? 'windowed'
        : 'fullscreen';
}

function syncElectronDisplayMode() {
    if (!window.electronAPI) return Promise.resolve(false);
    const mode = requestedDisplayMode();
    if (typeof window.electronAPI.setDisplayMode === 'function') {
        return window.electronAPI.setDisplayMode(mode).catch(() => false);
    }
    if (typeof window.electronAPI.setFullscreen === 'function') {
        return window.electronAPI.setFullscreen(mode !== 'windowed').catch(() => false);
    }
    return Promise.resolve(false);
}

function requestElectronNativeCapture() {
    if (!window.electronAPI || typeof window.electronAPI.captureGame !== 'function') {
        return Promise.resolve(false);
    }
    clearTimeout(_nativeCaptureTimer);
    window.__CAPTURE_CLICK_ACTIVE__ = true;
    _nativeCaptureTimer = setTimeout(() => {
        window.__CAPTURE_CLICK_ACTIVE__ = false;
    }, 1200);
    return syncElectronDisplayMode().then(() => window.electronAPI.captureGame());
}

async function tryLockOnInteract() {
    if (!isTouchDevice) return;
    const now = Date.now();
    if (now - _lastLockAttempt < 1000) return;
    _lastLockAttempt = now;
    try {
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            const el = document.documentElement;
            const p = el.requestFullscreen
                ? el.requestFullscreen()
                : (el.webkitRequestFullscreen ? Promise.resolve(el.webkitRequestFullscreen()) : Promise.resolve());
            await Promise.resolve(p).catch(() => {});
        }
    } catch (e) {}
    await lockLandscape();
}
document.addEventListener('touchstart', tryLockOnInteract, { passive: true });
document.addEventListener('click', tryLockOnInteract);
document.addEventListener('visibilitychange', () => { if (!document.hidden && isTouchDevice) lockLandscape(); });
window.addEventListener('orientationchange', () => { if (isTouchDevice) lockLandscape(); });

renderer.domElement.addEventListener('click', () => {
    if (window.__CAPTURE_CLICK_ACTIVE__) {
        window.__CAPTURE_CLICK_ACTIVE__ = false;
        clearTimeout(_nativeCaptureTimer);
        requestGamePointerLock();
        return;
    }
    if (typeof isChatOpen === 'function' && isChatOpen()) return;
    if (typeof window.PAUSE_MENU_IsOpen === 'function'
        && window.PAUSE_MENU_IsOpen()) return;
    if (document.body.classList.contains('settings-open')) return;
    if (typeof window.MINIMAP_IsLarge === 'function'
        && window.MINIMAP_IsLarge()) return;
    if (NET.isSpectator()) return;
    if (running && document.pointerLockElement !== renderer.domElement && !isTouchDevice) {
        requestGamePointerLock();
    }
});

document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === renderer.domElement;
    if (locked) {
        _pointerLockRetryCount = 0;
    }
});

document.addEventListener('mousemove', e => {
    if (document.pointerLockElement === renderer.domElement && running && !isOver()) {
        if (NET.isSpectator()) return;
        if (typeof window.SECURITY_HandleMouseMove === 'function'
            && window.SECURITY_HandleMouseMove(e)) {
            return;
        }

        const S  = (window.SETTINGS && window.SETTINGS.sensitivity) ? window.SETTINGS.sensitivity : null;
        const RT = window.SETTINGS_RT || {};

        const baseSens = (RT.mouseSens !== undefined) ? RT.mouseSens : 0.0022;
        const adsMul   = (S && p1.aiming) ? S.adsMul   : 1.0;
        const vertMul  = (S && S.vertMul) ? S.vertMul  : 1.0;
        const invertY  = !!(S && S.invertY);

        const sens = baseSens * (p1.cam.fov / BASE_FOV) * adsMul;
        p1.yaw -= e.movementX * sens;

        const ySign = invertY ? 1 : -1;
        p1.pitch += ySign * e.movementY * sens * vertMul;
        p1.pitch = Math.max(-1.35, Math.min(1.35, p1.pitch));
    }
});

function enterFullscreenAndLock() {
    if (isTouchDevice) {
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            const el = document.documentElement;
            const fsPromise = el.requestFullscreen
                ? el.requestFullscreen()
                : (el.webkitRequestFullscreen ? Promise.resolve(el.webkitRequestFullscreen()) : Promise.resolve());
            Promise.resolve(fsPromise).then(() => lockLandscape()).catch(() => {});
        } else {
            lockLandscape();
        }
        return;
    }
    if (NET.isSpectator()) return;
    _pointerLockRetryCount = 0;
    if (document.pointerLockElement === renderer.domElement) {
        syncElectronDisplayMode();
        return;
    }
    if (window.electronAPI?.setFullscreen || window.electronAPI?.captureGame) {
        const hasActivation = !navigator.userActivation
            || navigator.userActivation.isActive;
        if (hasActivation) {
            syncElectronDisplayMode();
            requestGamePointerLock().finally(() => {
                syncElectronDisplayMode();
            });
        } else {
            requestElectronNativeCapture();
        }
        return;
    }
    const windowed = requestedDisplayMode() === 'windowed';
    if (windowed && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
    } else if (!windowed && !document.fullscreenElement && !document.webkitFullscreenElement) {
        const el = document.documentElement;
        if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    }
    requestGamePointerLock();
}
window.enterFullscreenAndLock = enterFullscreenAndLock;

document.addEventListener('pointerlockerror', () => {
    window.__GAME_POINTER_LOCK_ERROR = 'pointerlockerror';
    console.warn('[input] 鼠标锁定请求失败，点击游戏画面可再次尝试');
});

document.addEventListener('fullscreenchange', () => {
    if (isTouchDevice) lockLandscape();
    if (running && document.pointerLockElement !== renderer.domElement && !isTouchDevice) {
        if (gameMenuBlocksPointerLock()) return;
        if (typeof window.MINIMAP_IsLarge === 'function'
            && window.MINIMAP_IsLarge()) return;
        if (typeof isChatOpen === 'function' && isChatOpen()) return;
        if (NET.isSpectator()) return;
        requestGamePointerLock();
    }
});
document.addEventListener('webkitfullscreenchange', () => {
    if (isTouchDevice) lockLandscape();
    if (running && document.pointerLockElement !== renderer.domElement && !isTouchDevice) {
        if (gameMenuBlocksPointerLock()) return;
        if (typeof window.MINIMAP_IsLarge === 'function'
            && window.MINIMAP_IsLarge()) return;
        if (typeof isChatOpen === 'function' && isChatOpen()) return;
        if (NET.isSpectator()) return;
        requestGamePointerLock();
    }
});

// ============================================================
// ★ 武器面板选择（准备阶段）
//   · 战斗模式：gameState === 'prep'
//   · 生存模式：SurvivalState.phase === 'prep'
//   · 点击锁定的武器不生效
// ============================================================
document.getElementById('weaponPanel').addEventListener('click', function(e) {
    const btn = e.target.closest('.weapon-btn');
    if (!btn) return;

    // ★ 锁定检查
    if (btn.classList.contains('locked') || btn.disabled) return;

    let canSelect = false;
    if (running && !isOver()) {
        if (gameState === 'prep') canSelect = true;
        else if (typeof gameMode !== 'undefined' && gameMode === 'survival'
                 && typeof SurvivalState !== 'undefined'
                 && SurvivalState.phase === 'prep') canSelect = true;
    }
    if (!canSelect) return;
    if (NET.isSpectator()) return;

    const key = btn.dataset.weapon;
    if (key && WEAPONS[key]) {
        setWeapon(p1, key);
        sPickup(1);
        if (typeof gameMode !== 'undefined' && gameMode === 'online'
            && NET.role === 'player' && !NET.isHost) {
            NET.pendingWeaponSwitch = key;
        }
        document.getElementById('weaponPanel').style.display = 'none';
        if (document.pointerLockElement !== renderer.domElement && !isTouchDevice) {
            if (typeof isChatOpen === 'function' && isChatOpen()) return;
            requestGamePointerLock();
        }
    }
});

window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (typeof p1 !== 'undefined' && p1 && p1.cam) {
        p1.cam.aspect = window.innerWidth / window.innerHeight;
        p1.cam.updateProjectionMatrix();
    }
});
