// ===== js/projectiles/projectiles_flash.js – 闪光爆炸池 + 闪光投掷物 + 判定 + 覆盖层 =====
// 从 game_projectiles.js 拆出，不改变任何对外接口
//
// ★ 投掷物同步改造：与 smoke 相同

// ============================================================
// 闪光弹爆炸特效池
// ============================================================
const FLASH_BURST_POOL_SIZE = 3;
const FLASH_BURST_LIFE_MS = 380;
const _flashBurstPool = [];
let _flashBurstPoolInited = false;

let _flashIdCounter = 0;

function initFlashBurstPool() {
    if (_flashBurstPoolInited) return;
    if (typeof scene === 'undefined' || !scene) return;
    _flashBurstPoolInited = true;

    const sharedGeo = new THREE.SphereGeometry(0.5, 20, 14);

    for (let i = 0; i < FLASH_BURST_POOL_SIZE; i++) {
        const mat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        const shell = new THREE.Mesh(sharedGeo, mat);
        shell.visible = false;
        shell.renderOrder = 90;
        shell.frustumCulled = false;
        scene.add(shell);

        const light = new THREE.PointLight(0xffffff, 0, 40);
        light.position.set(0, -1000, 0);
        light.visible = false;
        scene.add(light);

        _flashBurstPool.push({
            shell,
            light,
            active: false,
            born: 0,
        });
    }
}

function _acquireFlashBurstSlot() {
    let slot = null;
    for (let i = 0; i < _flashBurstPool.length; i++) {
        if (!_flashBurstPool[i].active) { slot = _flashBurstPool[i]; break; }
    }
    if (!slot) {
        slot = _flashBurstPool[0];
        for (let i = 1; i < _flashBurstPool.length; i++) {
            if (_flashBurstPool[i].born < slot.born) slot = _flashBurstPool[i];
        }
    }
    return slot;
}

function updateFlashBursts(dt, now) {
    for (let i = 0; i < _flashBurstPool.length; i++) {
        const b = _flashBurstPool[i];
        if (!b.active) continue;

        const age = now - b.born;
        const t = age / FLASH_BURST_LIFE_MS;

        if (t >= 1) {
            b.active = false;
            b.shell.visible = false;
            b.shell.material.opacity = 0;
            b.light.intensity = 0;
            b.light.position.set(0, -1000, 0);
            b.light.visible = false;
            continue;
        }

        const scale = 1 + t * 8;
        b.shell.scale.setScalar(scale);
        b.shell.material.opacity = 1 - t;
        const useLight = typeof window.SETTINGS_ShouldUseDynamicLights === 'function'
            ? window.SETTINGS_ShouldUseDynamicLights()
            : true;
        b.light.visible = useLight;
        b.light.intensity = useLight ? 12 * (1 - t) : 0;
    }
}

// ============================================================
// 工具：是否是联机客户端（含观战）
// ============================================================
function _isOnlineNonHostFlash() {
    return typeof gameMode !== 'undefined'
        && gameMode === 'online'
        && typeof NET !== 'undefined'
        && !NET.isHost;
}

function _findFlashById(id) {
    if (id == null) return null;
    for (let i = 0; i < activeFlashes.length; i++) {
        if (activeFlashes[i].id === id) return activeFlashes[i];
    }
    return null;
}

function _normalizeFlashEffectSkinId(value) {
    return value === 'sharingan' ? 'sharingan' : 'default';
}

function _flashEffectSkinForPlayer(player) {
    const skinId = typeof window.WEAPON_SKIN_GetPlayerSkinId === 'function'
        ? window.WEAPON_SKIN_GetPlayerSkinId(player, 'flash')
        : 'default';
    return _normalizeFlashEffectSkinId(skinId);
}

// ============================================================
// 闪光投掷物生成
// ============================================================
function spawnFlashProjectile(
    pos,
    vel,
    fuseMs,
    now,
    serverId,
    waitForLanResult = false,
    ownerId = null,
    effectSkinId = 'default'
) {
    const nextLocalId = ++_flashIdCounter;
    const id = (serverId != null)
        ? serverId
        : (gameMode === 'lan' && typeof LAN !== 'undefined' && LAN.selfId
            ? `${LAN.selfId}:flash:${nextLocalId}`
            : nextLocalId);
    const isClientSide = _isOnlineNonHostFlash();
    const waitForResult = gameMode === 'lan' && !!waitForLanResult;

    const mesh = createThrownProjectileMesh('flash');
    mesh.position.copy(pos);
    scene.add(mesh);

    let body = null;
    if (!isClientSide && window.PHYSICS && window.PHYSICS.isReady()) {
        body = window.PHYSICS.createProjectileBody(pos, vel, 'flash');
    }

    const proj = {
        id,
        mesh,
        pos: pos.clone(),
        vel: vel.clone(),
        fuseEnd: now + fuseMs,
        state: 'flying',
        body,
        _sweepPrevX: pos.x,
        _sweepPrevY: pos.y,
        _sweepPrevZ: pos.z,
        _waitUntil: 0,
        _clientSide: isClientSide,
        _waitForLanResult: waitForResult,
        _ownerId: ownerId,
        _effectSkinId: _normalizeFlashEffectSkinId(effectSkinId),
        _targetX: 0, _targetY: 0, _targetZ: 0,
        _hasTarget: false,
    };

    activeFlashes.push(proj);
    return proj;
}
window.spawnFlashProjectile = spawnFlashProjectile;

// ============================================================
// 闪光爆发
// ============================================================
function spawnFlashBurst(pos) {
    initFlashBurstPool();
    const slot = _acquireFlashBurstSlot();
    if (!slot) return;

    slot.active = true;
    slot.born = performance.now();

    slot.shell.position.copy(pos);
    slot.shell.scale.setScalar(1);
    slot.shell.material.opacity = 1;
    slot.shell.visible = true;

    slot.light.position.copy(pos);
    const useLight = typeof window.SETTINGS_ShouldUseDynamicLights === 'function'
        ? window.SETTINGS_ShouldUseDynamicLights()
        : true;
    slot.light.visible = useLight;
    slot.light.intensity = useLight ? 12 : 0;
}

// ============================================================
// 闪光判定
// ============================================================
function checkFlashHit(target, flashPos, now) {
    if (!target) return false;
    if (target.hp <= 0) return false;
    if (target.flashUntil > now) return false;
    if (typeof running !== 'undefined' && !running) return false;
    if (typeof gameState !== 'undefined' && gameState !== 'combat') return false;
    if (target.deadUntil > now) return false;

    const eye = new THREE.Vector3(target.pos.x, target.pos.y + target.eyeH, target.pos.z);
    const toFlash = flashPos.clone().sub(eye);
    const dist = toFlash.length();

    if (dist < 0.6) return true;
    if (dist > FLASH.maxDistance) return false;

    toFlash.normalize();

    let lookDir;
    if (target.id === 1 && target.cam) {
        lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(target.cam.quaternion);
    } else {
        const e = new THREE.Euler(target.pitch || 0, target.yaw || 0, 0, 'YXZ');
        lookDir = new THREE.Vector3(0, 0, -1).applyEuler(e);
    }

    const vFov = (target.id === 1 && target.cam ? target.cam.fov : BASE_FOV) * Math.PI / 180;
    const aspect = (target.id === 1 && target.cam ? target.cam.aspect : 1.6);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const maxHalfAngle = hFov / 2 + FLASH.minFovMargin;
    const cosAngle = toFlash.dot(lookDir);
    if (cosAngle < Math.cos(maxHalfAngle)) return false;

    const ray = new THREE.Raycaster(eye, toFlash, 0, dist - 0.3);
    const targets = wallMeshes.concat(crateMeshes);
    if (typeof activeSmokes !== 'undefined') {
        for (const s of activeSmokes) {
            if (!s.cloudMesh) continue;
            const layers = s.cloudMesh.userData.layers;
            let maxOp = 0;
            for (const m of layers) if (m.material.opacity > maxOp) maxOp = m.material.opacity;
            if (maxOp < 0.5) continue;
            s.cloudMesh.traverse(o => { if (o.isMesh) targets.push(o); });
        }
    }
    const hits = ray.intersectObjects(targets, false);
    if (hits.length > 0) return false;

    return true;
}

function _playFlashDetonationEffects(pos) {
    spawnFlashBurst(pos);
    if (typeof emitWorldSound === 'function') {
        emitWorldSound('flashDetonate', pos.x, pos.y, pos.z, false);
    } else if (typeof sFlashDetonate === 'function') {
        sFlashDetonate();
    }
}

function detonateFlash(pos, now) {
    _playFlashDetonationEffects(pos);

    if (checkFlashHit(p1, pos, now)) {
        p1.flashUntil = now + FLASH.flashDurationMs;
        p1.flashEffectSkin = 'default';
    }
    if (checkFlashHit(p2, pos, now)) {
        p2.flashUntil = now + FLASH.flashDurationMs;
        p2.flashEffectSkin = 'default';
        if (gameMode === 'online' && typeof NET !== 'undefined' && NET.isHost) {
            if (typeof NET_broadcast === 'function') {
                NET_broadcast({ type: 'flashEvent', durationMs: FLASH.flashDurationMs });
            }
        }
    }
}

function buildLANFlashResult(pos, now) {
    const targets = [];
    if (typeof p1 !== 'undefined' && p1 && checkFlashHit(p1, pos, now)) {
        targets.push(LAN.selfId);
    }
    if (typeof LAN !== 'undefined' && LAN.models) {
        for (const [id, player] of LAN.models) {
            const state = LAN.playerStates.get(id);
            if (!player
                || !state?.alive
                || state.downed
                || state.connected === false
                || !player.baseVisible) {
                continue;
            }
            if (checkFlashHit(player, pos, now)) targets.push(id);
        }
    }
    return {
        targets: [...new Set(targets)].slice(0, 10),
        durationMs: FLASH.flashDurationMs,
    };
}

function applyLANFlashResult(pos, now, targetIds, durationMs, options = {}) {
    if (options.playEffects !== false) {
        _playFlashDetonationEffects(pos);
    }
    const until = now + Math.max(100, Number(durationMs) || FLASH.flashDurationMs);
    const ids = new Set(Array.isArray(targetIds) ? targetIds : []);
    const effectSkinId = _normalizeFlashEffectSkinId(options.effectSkinId);
    const useIllusion = effectSkinId === 'sharingan';
    if (ids.has(LAN.selfId) && typeof p1 !== 'undefined' && p1) {
        p1.flashUntil = until;
        p1.flashEffectSkin = effectSkinId;
    }
    for (const id of ids) {
        if (typeof window.LAN_recordFlashViewState === 'function') {
            window.LAN_recordFlashViewState(id, {
                flashUntil: until,
                effectSkin: effectSkinId,
            });
        }
        const player = LAN.models?.get(id);
        if (player) {
            player.flashUntil = until;
            player.flashEffectSkin = effectSkinId;
        }
    }
    const subject = typeof window.LAN_getFlashViewSubject === 'function'
        ? window.LAN_getFlashViewSubject(now)
        : { id: LAN.selfId };
    const viewingTarget = subject?.id != null
        && [...ids].some(id => String(id) === String(subject.id));
    if (viewingTarget && useIllusion && typeof window.LAN_SHARINGAN_start === 'function') {
        const illusionStarted = window.LAN_SHARINGAN_start(now, until - now);
        if (illusionStarted && flashOverlayEl) {
            flashOverlayEl.style.opacity = '0';
        }
    } else if (viewingTarget) {
        if (typeof window.LAN_SHARINGAN_finish === 'function') {
            window.LAN_SHARINGAN_finish('default-flash-skin');
        } else if (typeof window.LAN_SHARINGAN_reset === 'function') {
            window.LAN_SHARINGAN_reset('default-flash-skin');
        }
    }
}

// ============================================================
// 更新闪光投掷物
// ============================================================
function updateFlashes(dt, now) {
    for (let i = activeFlashes.length - 1; i >= 0; i--) {
        const s = activeFlashes[i];
        const hiddenByIllusion = s._ownerId != null
            && typeof window.LAN_SHARINGAN_isRemoteFrozen === 'function'
            && window.LAN_SHARINGAN_isRemoteFrozen(s._ownerId);
        if (s.mesh) s.mesh.visible = !hiddenByIllusion;

        if (s.state === 'flying') {
            if (s._clientSide) {
                // ★ 客户端：完全信任房主广播
                //   · 位置：指数插值
                //   · 旋转：由 handleProjectilesUpdateFlashes 直接写入
                if (s._hasTarget) {
                    const k = 1 - Math.exp(-25 * dt);
                    const m = s.mesh.position;
                    m.x += (s._targetX - m.x) * k;
                    m.y += (s._targetY - m.y) * k;
                    m.z += (s._targetZ - m.z) * k;
                    s.pos.copy(m);
                }
            } else if (s.body) {
                if (typeof resolveProjectileWorld === 'function') {
                    resolveProjectileWorld(s);
                }
                s.pos.set(s.body.position.x, s.body.position.y, s.body.position.z);
                s.mesh.position.copy(s.pos);
                _projQuat.set(
                    s.body.quaternion.x, s.body.quaternion.y,
                    s.body.quaternion.z, s.body.quaternion.w
                );
                s.mesh.quaternion.copy(_projQuat);
            
                 // ★ 新增：地形穿模修正
                if (typeof resolveProjectileTerrain === 'function') {
                    resolveProjectileTerrain(s);
                    s.pos.set(s.body.position.x, s.body.position.y, s.body.position.z);
                    s.mesh.position.copy(s.pos);
                }
            }

            if (now >= s.fuseEnd) {
                if (s.body) {
                    window.PHYSICS.removeProjectileBody(s.body);
                    s.body = null;
                }

                // ★ 客户端：不 detonate，进入 waiting
                if (s._clientSide || s._waitForLanResult) {
                    s.state = 'waiting';
                    s._waitUntil = now + (s._waitForLanResult ? 8000 : 5000);
                    continue;
                }

                // ---- 房主 / 单机：正常 detonate ----
                scene.remove(s.mesh);
                s.mesh = null;

                const flashPos = s.pos.clone();
                if (gameMode === 'lan') {
                    const effectSkinId = _normalizeFlashEffectSkinId(s._effectSkinId);
                    const result = buildLANFlashResult(flashPos, now);
                    applyLANFlashResult(
                        flashPos, now,
                        result.targets, result.durationMs,
                        { effectSkinId }
                    );
                    if (typeof LAN_broadcastFx === 'function') {
                        LAN_broadcastFx('flashDetonate', {
                            id: s.id,
                            px: flashPos.x, py: flashPos.y, pz: flashPos.z,
                            targets: result.targets,
                            durationMs: result.durationMs,
                            skinId: effectSkinId,
                        });
                    }
                } else {
                    detonateFlash(flashPos, now);
                }

                if (typeof gameMode !== 'undefined' && gameMode === 'online'
                    && typeof NET !== 'undefined' && NET.isHost
                    && typeof NET_broadcast === 'function') {
                    NET_broadcast({
                        type: 'flashDetonate',
                        id: s.id,
                        px: s.pos.x, py: s.pos.y, pz: s.pos.z,
                    });
                }
                activeFlashes.splice(i, 1);
            }
        } else if (s.state === 'waiting') {
            if (now > s._waitUntil) {
                if (s.mesh) {
                    scene.remove(s.mesh);
                    s.mesh = null;
                }
                activeFlashes.splice(i, 1);
            }
        }
    }
}

// ============================================================
// ★ 客户端：处理房主广播的投掷物位置 + 旋转更新
// ============================================================
function handleProjectilesUpdateFlashes(list) {
    if (!list || list.length === 0) return;
    for (let i = 0; i < list.length; i++) {
        const d = list[i];
        const s = _findFlashById(d.id);
        if (!s) continue;

        // ---- 位置：写入插值目标 ----
        s._targetX = d.x;
        s._targetY = d.y;
        s._targetZ = d.z;
        s._hasTarget = true;

        // ★ 新增旋转同步：直接赋值
        if (d.qw !== undefined && s.mesh) {
            s.mesh.quaternion.set(d.qx, d.qy, d.qz, d.qw);
        }
    }
}
window.handleProjectilesUpdateFlashes = handleProjectilesUpdateFlashes;

// ============================================================
// ★ 客户端：收到房主 flashDetonate 广播
// ============================================================
function _removeFlashForFinalResult(data) {
    let target = null;
    if (data.id != null) target = _findFlashById(data.id);
    if (!target) {
        for (let i = 0; i < activeFlashes.length; i++) {
            if (activeFlashes[i].state === 'waiting') {
                target = activeFlashes[i];
                break;
            }
        }
    }
    if (target) {
        if (target.body && typeof window.PHYSICS?.removeProjectileBody === 'function') {
            window.PHYSICS.removeProjectileBody(target.body);
            target.body = null;
        }
        if (target.mesh) {
            scene.remove(target.mesh);
            target.mesh = null;
        }
        const idx = activeFlashes.indexOf(target);
        if (idx >= 0) activeFlashes.splice(idx, 1);
    }
}

function handleRemoteFlashDetonate(data) {
    if (typeof scene === 'undefined' || !scene) return;

    const pos = new THREE.Vector3(data.px, data.py, data.pz);
    _removeFlashForFinalResult(data);

    // 显示爆闪特效（是否被闪由 flashEvent 决定）
    spawnFlashBurst(pos);
    if (typeof emitWorldSound === 'function') {
        emitWorldSound('flashDetonate', pos.x, pos.y, pos.z, false);
    } else if (typeof sFlashDetonate === 'function') {
        sFlashDetonate();
    }
}
window.handleRemoteFlashDetonate = handleRemoteFlashDetonate;

function handleLANFlashDetonate(data, options = {}) {
    if (typeof scene === 'undefined' || !scene) return;
    const pos = new THREE.Vector3(data.px, data.py, data.pz);
    _removeFlashForFinalResult(data);
    const now = performance.now();
    const fallback = Array.isArray(data.targets)
        ? null
        : buildLANFlashResult(pos, now);
    applyLANFlashResult(
        pos,
        now,
        Array.isArray(data.targets) ? data.targets : fallback.targets,
        data.durationMs || fallback?.durationMs || FLASH.flashDurationMs,
        {
            ...options,
            effectSkinId: _normalizeFlashEffectSkinId(data.skinId),
        }
    );
}
window.handleLANFlashDetonate = handleLANFlashDetonate;

// ============================================================
// 闪光覆盖层
// ============================================================
let flashOverlayEl = null;
function ensureFlashOverlay() {
    if (flashOverlayEl) return flashOverlayEl;
    const el = document.createElement('div');
    el.id = 'flashOverlay';
    el.style.cssText = `
        position: fixed; inset: 0; z-index: 45;
        background: #ffffff;
        pointer-events: none;
        opacity: 0;
        transition: none;
        will-change: opacity;
    `;
    document.body.appendChild(el);
    flashOverlayEl = el;
    return el;
}

function updateFlashOverlay(now) {
    const el = ensureFlashOverlay();
    if (typeof p1 === 'undefined' || !p1) { el.style.opacity = '0'; return; }
    const subject = typeof window.LAN_getFlashViewSubject === 'function'
        ? window.LAN_getFlashViewSubject(now)
        : {
            flashUntil: Math.max(0, Number(p1.flashUntil) || 0),
            effectSkin: p1.flashEffectSkin === 'sharingan' ? 'sharingan' : 'default',
            valid: p1.deadUntil !== Infinity && !p1.downed,
        };
    const remain = subject?.valid
        ? Math.max(0, Number(subject.flashUntil) - now)
        : 0;
    const sharinganEffect = subject?.effectSkin === 'sharingan'
        && remain > 0
        && typeof window.LAN_SHARINGAN_supportsMode === 'function'
        && window.LAN_SHARINGAN_supportsMode();
    if (sharinganEffect) {
        if (typeof window.LAN_SHARINGAN_isActive === 'function'
            && !window.LAN_SHARINGAN_isActive()
            && typeof window.LAN_SHARINGAN_start === 'function') {
            window.LAN_SHARINGAN_start(now, remain);
        }
        if (typeof window.LAN_SHARINGAN_tick === 'function') {
            window.LAN_SHARINGAN_tick(now);
        }
        if (el.style.opacity !== '0') el.style.opacity = '0';
        return;
    }
    if (typeof window.LAN_SHARINGAN_isActive === 'function'
        && window.LAN_SHARINGAN_isActive()
        && typeof window.LAN_SHARINGAN_finish === 'function') {
        window.LAN_SHARINGAN_finish('flash-effect-ended');
    }
    if (remain <= 0) {
        if (el.style.opacity !== '0') el.style.opacity = '0';
        return;
    }
    if (remain > FLASH.flashFadeMs) {
        if (el.style.opacity !== '1') el.style.opacity = '1';
    } else {
        el.style.opacity = String(remain / FLASH.flashFadeMs);
    }
}

// ============================================================
// 投掷闪光弹（房主 / 单机调用）
// ============================================================
function throwFlash(p, now, fuseMs) {
    if (gameState !== 'combat') return;
    if (!p.isFlash) return;
    if (now < p.deadUntil || now < p.equipEnd) return;

    const effectiveFuseMs = (fuseMs !== undefined && fuseMs !== null) ? fuseMs : FLASH.fuseMs;

    const origin = p.cam.getWorldPosition(new THREE.Vector3()).clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(p.cam.quaternion);
    const vel = dir.clone().multiplyScalar(FLASH.throwSpeed);
    vel.y += FLASH.throwUpBias * FLASH.throwSpeed;
    const effectSkinId = _flashEffectSkinForPlayer(p);

    const proj = spawnFlashProjectile(
        origin, vel, effectiveFuseMs, now,
        undefined, false, null, effectSkinId
    );

    if (gameMode === 'lan' && typeof LAN_broadcastFx === 'function') {
        LAN_broadcastFx('flash', {
            id: proj ? proj.id : null,
            px: origin.x, py: origin.y, pz: origin.z,
            vx: vel.x, vy: vel.y, vz: vel.z,
            fuseMs: effectiveFuseMs,
            skinId: effectSkinId,
        });
    }

    if (typeof emitWorldSound === 'function') {
        emitWorldSound('flashThrow', p.pos.x, p.pos.y + p.eyeH, p.pos.z, p.id === 1);
    } else if (typeof sFlashThrow === 'function') {
        sFlashThrow();
    }

    if (gameMode === 'online'
        && typeof NET !== 'undefined'
        && NET.isHost
        && typeof NET_broadcast === 'function') {
        NET_broadcast({
            type: 'flashSpawn',
            id: proj ? proj.id : null,
            px: origin.x, py: origin.y, pz: origin.z,
            vx: vel.x, vy: vel.y, vz: vel.z,
            fuseMs: effectiveFuseMs
        });
    }

    setWeapon(p, p.primaryWeaponKey || 'rifle');
}

// ============================================================
// 启动时初始化
// ============================================================
if (typeof scene !== 'undefined' && scene) {
    initFlashBurstPool();
}
