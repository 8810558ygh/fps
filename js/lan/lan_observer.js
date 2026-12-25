// ===== js/lan/lan_observer.js – 局域网自由旁观 =====
(function () {
    'use strict';

    const OBSERVER_SPEED = 9;
    const OBSERVER_BOUNDS = Object.freeze({
        battlefield: { halfX: 26, halfZ: 26, maxY: 18 },
        desert: { halfX: 80, halfZ: 80, maxY: 20 },
        indoor_complex: { halfX: 44, halfZ: 36, maxY: 12 },
        medieval_manor: { halfX: 48, halfZ: 38, maxY: 18 },
        abandoned_factory: { halfX: 37.6, halfZ: 33.6, maxY: 13.8 },
        mutation_hub: { halfX: 12.2, halfZ: 12.2, maxY: 8 },
    });
    const OBS = {
        active: false,
        pending: false,
        pendingTimer: 0,
    };
    function notify(text, duration = 1800) {
        if (typeof lanNotify === 'function') lanNotify(text, duration);
    }

    function isObserverActive() {
        return !!(OBS.active
            && typeof gameMode !== 'undefined'
            && gameMode === 'lan'
            && typeof LAN !== 'undefined'
            && LAN.active);
    }

    function currentBounds() {
        const mapId = typeof getCurrentMapId === 'function'
            ? getCurrentMapId()
            : 'battlefield';
        return OBSERVER_BOUNDS[mapId] || OBSERVER_BOUNDS.battlefield;
    }

    function clearPlayerActions() {
        if (typeof p1 === 'undefined' || !p1) return;
        p1.aiming = false;
        p1.aimStage = 0;
        p1.reloadEnd = 0;
        p1.boltEnd = 0;
        p1.meleeEnd = 0;
        p1.meleeHitPending = false;
        p1.healing = false;
        p1.healingTeammate = false;
        if (p1.input) {
            p1.input.forward = 0;
            p1.input.right = 0;
            p1.input.jump = false;
            p1.input.crouch = false;
            p1.input.fire = false;
            p1.input.aim = false;
            p1.input.triggerPressed = false;
        }
        if (typeof mouse !== 'undefined') {
            mouse.leftDown = false;
            mouse.rightDown = false;
            mouse.aim = false;
        }
        if (typeof cancelPendingMelee === 'function') cancelPendingMelee(p1);
    }

    function applyServerState(msg) {
        if (!msg || typeof gameMode === 'undefined' || gameMode !== 'lan') return;
        const wasActive = OBS.active;
        OBS.active = !!msg.enabled;
        OBS.pending = false;
        clearTimeout(OBS.pendingTimer);
        OBS.pendingTimer = 0;
        LAN.freeObserver.active = OBS.active;
        LAN.freeObserver.pending = false;
        document.body.classList.toggle('lan-free-observer', OBS.active);

        const x = Number(msg.x);
        const y = Number(msg.y);
        const z = Number(msg.z);
        if ([x, y, z].every(Number.isFinite) && typeof p1 !== 'undefined' && p1) {
            p1.pos.set(x, y, z);
            p1.prevY = y;
            p1.vy = 0;
            p1.onGround = false;
            p1.yaw = Number(msg.yaw) || 0;
            p1.pitch = Number(msg.pitch) || 0;
            p1.height = HEIGHT_STAND;
            p1.eyeH = EYE_STAND;
            p1.mesh.position.copy(p1.pos);
            p1.mesh.rotation.y = p1.yaw;
            p1.cam.position.set(x, y + p1.eyeH, z);
            p1.cam.rotation.set(p1.pitch, p1.yaw, 0, 'YXZ');
            if (window.PHYSICS?.isReady?.()) {
                try { window.PHYSICS.teleportPlayerBody(p1); } catch {}
            }
        }

        clearPlayerActions();
        if (OBS.active) {
            window.LAN_SHARINGAN_reset?.('free-observer');
            p1.baseVisible = false;
            p1.deadUntil = 0;
            p1.downed = false;
            LAN.spectateNetId = null;
            window.SECURITY_Exit?.('进入自由旁观');
            if (p1.vm) p1.vm.visible = false;
            if (!wasActive) {
                const up = window.KEYBINDS_Label?.('observerUp') || 'Shift';
                const down = window.KEYBINDS_Label?.('observerDown') || 'Ctrl';
                const exit = window.KEYBINDS_Label?.('freeObserver') || 'F4';
                notify(`自由旁观：${up} 上升 · ${down} 下降 · ${exit} 退出`, 3000);
            }
        } else {
            p1.baseVisible = true;
            p1.deadUntil = 0;
            p1.downed = false;
            p1.hp = Math.max(0, Number(msg.hp) || p1.hp);
            p1.armor = Math.max(0, Number(msg.armor) || p1.armor);
            LAN.spectateNetId = null;
            if (wasActive) {
                notify('已退出自由旁观', 1600);
            }
        }
    }

    function syncState(state) {
        if (!state || typeof LAN === 'undefined') return;
        const enabled = !!state.observer;
        if (enabled !== OBS.active) {
            applyServerState({
                enabled,
                x: state.x,
                y: state.y,
                z: state.z,
                yaw: state.yaw,
                pitch: state.pitch,
                hp: state.hp,
                armor: state.armor,
            });
        }
    }

    function requestToggle() {
        if (typeof gameMode === 'undefined'
            || gameMode !== 'lan'
            || typeof LAN === 'undefined'
            || !LAN.active
            || typeof LANNET === 'undefined'
            || !LANNET.connected
            || OBS.pending) {
            return;
        }
        if (!OBS.active && (typeof running === 'undefined'
            || !running
            || p1.deadUntil === Infinity
            || p1.downed)) {
            notify('当前状态无法进入自由旁观');
            return;
        }
        OBS.pending = true;
        LAN.freeObserver.pending = true;
        LANNET.send({ type: 'toggleFreeObserver', enabled: !OBS.active });
        OBS.pendingTimer = setTimeout(() => {
            OBS.pending = false;
            LAN.freeObserver.pending = false;
        }, 2500);
    }

    function applyCamera() {
        if (!isObserverActive() || typeof p1 === 'undefined' || !p1) return;
        p1.cam.position.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
        p1.cam.rotation.set(p1.pitch, p1.yaw, 0, 'YXZ');
    }

    function tick(dt, now) {
        if (!isObserverActive() || typeof p1 === 'undefined' || !p1) return;
        const forward = (window.KEYBINDS_IsDown('moveForward', keys, mouse) ? 1 : 0)
            - (window.KEYBINDS_IsDown('moveBack', keys, mouse) ? 1 : 0);
        const right = (window.KEYBINDS_IsDown('moveRight', keys, mouse) ? 1 : 0)
            - (window.KEYBINDS_IsDown('moveLeft', keys, mouse) ? 1 : 0);
        const vertical = (window.KEYBINDS_IsDown('observerUp', keys, mouse) ? 1 : 0)
            - (window.KEYBINDS_IsDown('observerDown', keys, mouse) ? 1 : 0);
        let dx = -Math.sin(p1.yaw) * forward + Math.cos(p1.yaw) * right;
        let dz = -Math.cos(p1.yaw) * forward - Math.sin(p1.yaw) * right;
        const horizontalLength = Math.hypot(dx, dz);
        if (horizontalLength > 1) {
            dx /= horizontalLength;
            dz /= horizontalLength;
        }
        const step = OBSERVER_SPEED * Math.max(0, Math.min(0.05, dt));
        p1.pos.x += dx * step;
        p1.pos.z += dz * step;
        p1.pos.y += vertical * step;

        const bounds = currentBounds();
        p1.pos.x = Math.max(-bounds.halfX + 0.8, Math.min(bounds.halfX - 0.8, p1.pos.x));
        p1.pos.z = Math.max(-bounds.halfZ + 0.8, Math.min(bounds.halfZ - 0.8, p1.pos.z));
        const ground = terrainGroundAt(p1.pos.x, p1.pos.z);
        p1.pos.y = Math.max(ground + 0.25, Math.min(bounds.maxY, p1.pos.y));
        p1.prevY = p1.pos.y;
        p1.vy = 0;
        p1.onGround = false;
        p1.height = HEIGHT_STAND;
        p1.eyeH = EYE_STAND;
        p1.baseVisible = false;
        p1.aiming = false;
        p1.aimStage = 0;
        p1.mesh.position.copy(p1.pos);
        p1.mesh.rotation.y = p1.yaw;
        applyCamera();
    }

    function reset() {
        OBS.active = false;
        OBS.pending = false;
        clearTimeout(OBS.pendingTimer);
        OBS.pendingTimer = 0;
        LAN.freeObserver.active = false;
        LAN.freeObserver.pending = false;
        document.body.classList.remove('lan-free-observer');
    }

    window.LAN_OBSERVER_toggle = requestToggle;
    window.LAN_OBSERVER_isActive = isObserverActive;
    window.LAN_OBSERVER_applyServerState = applyServerState;
    window.LAN_OBSERVER_syncState = syncState;
    window.LAN_OBSERVER_tick = tick;
    window.LAN_OBSERVER_reset = reset;
})();
