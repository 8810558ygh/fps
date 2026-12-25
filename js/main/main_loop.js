// ===== js/main/main_loop.js – 主循环 / FPS / render / 远端插值 / 小地图 =====
// 从 main.js 拆出，不改变任何对外接口
// 依赖：
//   · main.js       的 renderer / isTouchDevice / getShadowUpdateInterval / _shadowFrameCounter / LAMP_CULL_DIST_SQ
//   · main_pip.js   的 updateScopePip

// ============================================================
// 小地图可见性
// ============================================================
const minimapEl = document.getElementById('minimap');
let minimapVisible = false;

function syncMinimapVisibility() {
    if (!minimapEl) return;
    const shouldShow = running && !isOver();
    if (!shouldShow && typeof window.MINIMAP_CloseLarge === 'function') {
        window.MINIMAP_CloseLarge();
    }
    if (shouldShow !== minimapVisible) {
        minimapVisible = shouldShow;
        minimapEl.style.display = shouldShow ? 'block' : 'none';
    }
}
window.syncMinimapVisibility = syncMinimapVisibility;
window.isMinimapVisible = () => minimapVisible;

// ============================================================
// 主时钟
// ============================================================
const clock = new THREE.Clock();

// ============================================================
// 实时帧率计数器
// ============================================================
const _fpsEl = document.getElementById('fpsCounter');
const _fpsState = {
    frames: 0,
    lastUpdate: performance.now(),
    lastText: ''
};
const FPS_UPDATE_INTERVAL = 500;

function updateFpsCounter(now) {
    if (!_fpsEl) return;

    _fpsState.frames++;

    const elapsed = now - _fpsState.lastUpdate;
    if (elapsed < FPS_UPDATE_INTERVAL) return;

    const fps     = Math.round(_fpsState.frames * 1000 / elapsed);
    const frameMs = (elapsed / _fpsState.frames).toFixed(2);
    const calls   = (renderer.info && renderer.info.render)
                  ? renderer.info.render.calls : 0;

    _fpsState.frames = 0;
    _fpsState.lastUpdate = now;

    let cls = '';
    if (fps < 30) cls = 'bad';
    else if (fps < 55) cls = 'warn';

    const html =
        `<span class="fps-value ${cls}">${fps} FPS</span><br>` +
        `<span class="fps-sub">${frameMs} ms · ${calls} calls</span>`;

    if (html !== _fpsState.lastText) {
        _fpsEl.innerHTML = html;
        _fpsState.lastText = html;
    }
}

// ============================================================
// P2 阴影状态（联机时禁用 P2 阴影，节省性能）
// ============================================================
function updateP2ShadowState() {
    if (typeof p2 === 'undefined' || !p2 || !p2.mesh) return;

    const shouldDisable = (typeof gameMode !== 'undefined'
        && (gameMode === 'online' || gameMode === 'lan'));
    if (!!p2._shadowDisabled === shouldDisable) return;

    p2._shadowDisabled = shouldDisable;
    const cast = !shouldDisable;
    p2.mesh.traverse(o => { if (o.isMesh) o.castShadow = cast; });
}

let _lanRemotePhysicsFrame = 0;

// ============================================================
// ★ 远端玩家插值（固定时间常数 · 帧率无关 · 抗抖动）
// ============================================================
function interpolateRemotePlayer(p, dt) {
    if (!p || !p._netTargetPos) return;

    const k    = 1 - Math.exp(-24 * dt);
    const kYaw = 1 - Math.exp(-28 * dt);
    const kPitch = 1 - Math.exp(-28 * dt);

    // 远端位置只做很短的前瞻，用来抵消插值本身带来的视觉滞后。
    // 上限 0.28m，避免停步/撞墙时产生明显过冲。
    let targetX = p._netTargetPos.x;
    let targetY = p._netTargetPos.y;
    let targetZ = p._netTargetPos.z;
    if (!(p.zipline && p.zipline.active) && p._netVelocity) {
        const forecast = 0.03;
        let fx = p._netVelocity.x * forecast;
        let fy = p._netVelocity.y * forecast;
        let fz = p._netVelocity.z * forecast;
        const len = Math.hypot(fx, fy, fz);
        if (len > 0.28) {
            const s = 0.28 / len;
            fx *= s; fy *= s; fz *= s;
        }
        targetX += fx;
        targetY += fy;
        targetZ += fz;
    }

    p.pos.x += (targetX - p.pos.x) * k;
    p.pos.y += (targetY - p.pos.y) * k;
    p.pos.z += (targetZ - p.pos.z) * k;

    let dyaw = p._netTargetYaw - p.yaw;
    while (dyaw >  Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    p.yaw += dyaw * kYaw;
    if (p._netTargetPitch !== undefined) {
        p.pitch += (p._netTargetPitch - p.pitch) * kPitch;
    }

    // ============================================================
    // ★ 蹲起平滑
    //   房主端 updatePlayer 用 `p.height += (target - p.height) * dt * 12`
    //   客户端之前是 handleHostState 里直接赋值 → 瞬间跳变
    //   现在改为：handleHostState 只写 _netTargetHeight，
    //   由这里每帧平滑逼近
    //
    //   eyeH 用 stanceEye(目标高度) 而不是 stanceEye(p.height)，
    //   因为 stanceEye 只返回两个离散值，传当前高度会跳。
    // ============================================================
    if (p._netTargetHeight !== undefined) {
        const kH = 1 - Math.exp(-12 * dt);
        p.height += (p._netTargetHeight - p.height) * kH;
        p.eyeH += (stanceEye(p._netTargetHeight) - p.eyeH) * kH;
    }

    p.mesh.position.copy(p.pos);
    p.mesh.rotation.y = p.yaw;
    p.mesh.scale.y = p.height / HEIGHT_STAND;
}

// ============================================================
// 渲染一帧
// ============================================================
function render() {
    // ============================================================
    // ★ 军械库优先：打开时用主 renderer 渲染军械库的 scene/camera
    // ============================================================
    if (typeof window.Armory !== 'undefined'
        && typeof window.Armory.isOpen === 'function'
        && window.Armory.isOpen()) {
        if (typeof hideScopePipLayers === 'function') hideScopePipLayers();
        window.Armory.render();
        return;
    }

    updateP2ShadowState();

    const lanObserverActive = typeof window.LAN_OBSERVER_isActive === 'function'
        && window.LAN_OBSERVER_isActive();
    p1.mesh.visible = false;
    if (gameMode === 'lan') {
        p2.mesh.visible = false;
        const spectateId = (p1.deadUntil === Infinity && window.LAN?.active)
            ? window.LAN.spectateNetId
            : null;
        if (typeof LAN_foreachRemote === 'function') {
            LAN_foreachRemote(remote => {
                const frozenVisible = typeof window.LAN_SHARINGAN_GetFrozenVisibility === 'function'
                    ? window.LAN_SHARINGAN_GetFrozenVisibility(remote.netId)
                    : null;
                remote.mesh.visible = (frozenVisible === null
                        ? !!remote.baseVisible
                        : !!frozenVisible)
                    && remote.netId !== spectateId;
            });
        }
    } else {
        p2.mesh.visible = p2.baseVisible;
    }
    const isLanSpectating = gameMode === 'lan'
        && p1.deadUntil === Infinity
        && window.LAN?.active
        && window.LAN.spectateNetId;
    const showMutationHiddenView = window.LAN_MUTATION_SKILLS_isFirstPersonHidden?.() === true;
    const showMutationGhostView = window.LAN_MUTATION_SKILLS_isFirstPersonGhost?.() === true
        && !lanObserverActive;
    const showVm = !lanObserverActive
        && !showMutationHiddenView
        && !showMutationGhostView
        && (isLanSpectating || p1.baseVisible);
    const securityActive = typeof window.SECURITY_IsActive === 'function'
        && window.SECURITY_IsActive();
    if (securityActive
        && !lanObserverActive
        && p1.baseVisible
        && !showMutationHiddenView
        && !showMutationGhostView
        && p1.deadUntil !== Infinity) {
        p1.mesh.visible = true;
    }
    p1.vm.visible = !lanObserverActive
        && !securityActive
        && !!showVm
        && !showMutationGhostView
        && !(p1.aiming && p1.weapon && p1.weapon.scope);
    if (p1.mutationGhostVm) {
        p1.mutationGhostVm.visible = !securityActive && showMutationGhostView;
    }
    window.LAN_MUTATION_SKILLS_applyCamera?.(p1, securityActive);
    if (p2.vm) p2.vm.visible = false;

    _shadowFrameCounter++;
    if (_shadowFrameCounter >= getShadowUpdateInterval()) {
        _shadowFrameCounter = 0;
        renderer.shadowMap.needsUpdate = true;
    }

    if (!securityActive) updateScopePip();
    else if (typeof hideScopePipLayers === 'function') hideScopePipLayers();

    const securityCamera = typeof window.SECURITY_GetRenderCamera === 'function'
        ? window.SECURITY_GetRenderCamera()
        : null;
    const splitScopeViewModel = !securityActive
        && !securityCamera
        && typeof shouldRenderScopeViewModelSeparately === 'function'
        && shouldRenderScopeViewModelSeparately();
    if (splitScopeViewModel) {
        const vmWasVisible = p1.vm.visible;
        p1.vm.visible = false;
        renderer.render(scene, p1.cam);
        if (typeof captureScopeLensOverlay === 'function') {
            captureScopeLensOverlay();
        }
        p1.vm.visible = vmWasVisible;
        renderScopeViewModelPass(p1.cam);
    } else {
        renderer.render(scene, securityCamera || p1.cam);
    }
}

// ============================================================
// 收集本地输入
// ============================================================
function collectLocalInput(p) {
    if (!p) return;
    if (typeof _isAnyPanelOpen === 'function' && _isAnyPanelOpen()) {
        p.input.forward = 0;
        p.input.right = 0;
        p.input.jump = false;
        p.input.crouch = false;
        p.input.fire = false;
        p.input.aim = false;
        return;
    }
    if (window.LAN_MUTATION_SKILLS_blocksMovement?.()) {
        p.input.forward = 0;
        p.input.right = 0;
        p.input.jump = false;
        p.input.crouch = false;
        p.input.fire = false;
        p.input.aim = false;
        p.input.triggerPressed = false;
        return;
    }
    let f = 0, s = 0;
    if (window.KEYBINDS_IsDown('moveForward', keys, mouse)) f += 1;
    if (window.KEYBINDS_IsDown('moveBack', keys, mouse)) f -= 1;
    if (window.KEYBINDS_IsDown('moveRight', keys, mouse)) s += 1;
    if (window.KEYBINDS_IsDown('moveLeft', keys, mouse)) s -= 1;
    const len = Math.hypot(f, s);
    if (len > 0) { f /= len; s /= len; }
    p.input.forward = f;
    p.input.right = s;
    p.input.jump = window.KEYBINDS_IsDown('jump', keys, mouse);
    p.input.crouch = window.KEYBINDS_IsDown('crouch', keys, mouse);
    p.input.fire = window.KEYBINDS_IsDown('fire', keys, mouse);
    if (window.LAN_MUTATION_SKILLS_blocksCombat?.()) {
        p.input.fire = false;
        p.input.aim = false;
        p.input.triggerPressed = false;
    }
}

// ============================================================
// 客户端上报节流
// ============================================================
let _lastClientReportTime = 0;
const CLIENT_REPORT_INTERVAL = 16;

// ============================================================
// 主循环
// ============================================================
function loop() {
    requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    const now = performance.now();
    if (typeof window.DEATH_TRANSITION_update === 'function') {
        window.DEATH_TRANSITION_update(now);
    }

    if (typeof updateAudioListener === 'function') updateAudioListener();

    if (typeof desertGrassTime !== 'undefined') desertGrassTime.value = now / 1000;

    const isLan       = (gameMode === 'lan');
    const isHost      = !isLan && ((gameMode !== 'online') || (typeof NET !== 'undefined' && NET.isHost));
    const isClient    = NET.isClientPlayer();
    const isSpectator = NET.isSpectator();
    const securityActive = typeof window.SECURITY_IsActive === 'function'
        && window.SECURITY_IsActive();
    const lanSpectateId = isLan && p1.deadUntil === Infinity
        ? window.LAN?.spectateNetId || null
        : null;
    const locallyPaused = typeof window.PAUSE_MENU_ShouldFreezeGame === 'function'
        && window.PAUSE_MENU_ShouldFreezeGame();

    if (running && !locallyPaused) {
        if (isLan) {
            const prevPX = p1.pos.x;
            const prevPY = p1.pos.y;
            const prevPZ = p1.pos.z;
            const lanObserverActive = typeof window.LAN_OBSERVER_isActive === 'function'
                && window.LAN_OBSERVER_isActive();
            if (lanObserverActive) {
                window.LAN_OBSERVER_tick?.(dt, now);
            } else if (p1.deadUntil !== Infinity && !p1.downed) {
                if (typeof LAN_SURVIVAL_preUpdate === 'function') {
                    LAN_SURVIVAL_preUpdate(now);
                }
                if (!securityActive) {
                    collectLocalInput(p1);
                    if (gameState === 'prep' && !isMutationHubPracticeActive()) {
                        p1.input.fire = false;
                        p1.input.aim = false;
                    }
                    updatePlayer(p1, dt, now);
                }
                if (dt > 0.0001) {
                    if (!p1._netVelocity) p1._netVelocity = new THREE.Vector3();
                    p1._netVelocity.set(
                        (p1.pos.x - prevPX) / dt,
                        (p1.pos.y - prevPY) / dt,
                        (p1.pos.z - prevPZ) / dt
                    );
                }
            }

            if (typeof LAN_foreachRemote === 'function') {
                LAN_foreachRemote(remote => {
                    if (typeof window.LAN_SHARINGAN_isRemoteFrozen === 'function'
                        && window.LAN_SHARINGAN_isRemoteFrozen(remote.netId)) {
                        return;
                    }
                    interpolateRemotePlayer(remote, dt);
                    updateFootsteps(remote, dt, now, true);
                    if (remote.netId !== lanSpectateId
                        && typeof updateThirdPersonWeapon === 'function') {
                        updateThirdPersonWeapon(remote, dt, now);
                    }
                });
            }

            if (typeof LAN_mainTick === 'function') LAN_mainTick(dt, now);
            if (typeof LAN_VISION_tick === 'function') LAN_VISION_tick(now);
            if (typeof LAN_SURVIVAL_tick === 'function') LAN_SURVIVAL_tick(dt, now);
        } else if (isHost) {
            if (!securityActive) {
                collectLocalInput(p1);
                updatePlayer(p1, dt, now);
            }

            if (gameMode === 'online' && NET.isHost) {
                updatePlayer(p2, dt, now);
            }

            if (gameState === 'prep' && now >= stateEndTime) endPrep(now);
            else if (gameState === 'roundEnd' && now >= stateEndTime) startRound(now);
        } else if (isClient) {
            const prevPX = p1.pos.x;
            const prevPY = p1.pos.y;
            const prevPZ = p1.pos.z;
            if (!securityActive) {
                collectLocalInput(p1);
                updatePlayer(p1, dt, now);
            }

            if (dt > 0.0001) {
                if (!p1._netVelocity) p1._netVelocity = new THREE.Vector3();
                p1._netVelocity.set(
                    (p1.pos.x - prevPX) / dt,
                    (p1.pos.y - prevPY) / dt,
                    (p1.pos.z - prevPZ) / dt
                );
            }

            if (typeof p2 !== 'undefined' && p2) {
                interpolateRemotePlayer(p2, dt);
                updateFootsteps(p2, dt, now, true);
            }

            if (typeof updateThirdPersonWeapon === 'function'
                && typeof p2 !== 'undefined' && p2) {
                updateThirdPersonWeapon(p2, dt, now);
            }

            if (now - _lastClientReportTime >= CLIENT_REPORT_INTERVAL) {
                _lastClientReportTime = now;
                if (typeof NET_sendClientInput === 'function') NET_sendClientInput();
            }
        } else if (isSpectator) {
            if (typeof NET_updateSpectatorView === 'function') NET_updateSpectatorView(dt);
        }

        // ★ 只处理 AI 模式
        if (gameMode === 'ai' && typeof aiUpdate === 'function') {
            aiUpdate(dt, now);
        }

        // ★ 生存模式 tick
        // ★ 传送门动画（仅生存模式）
        if ((gameMode === 'lan' && typeof LAN !== 'undefined' && LAN.mode === 'survival')
            && typeof updateSurvivalPortal === 'function') {
            updateSurvivalPortal(dt, now);
        }

        // 物理步进 + 同步
        if (window.PHYSICS && window.PHYSICS.isReady()) {
            window.PHYSICS.stepPhysics(dt);

            if (typeof p1 !== 'undefined'
                && p1
                && !(typeof window.LAN_OBSERVER_isActive === 'function'
                    && window.LAN_OBSERVER_isActive())) {
                window.PHYSICS.syncPlayerToBody(p1, dt);
            }

            if (typeof p2 !== 'undefined' && p2) {
                if (isClient || isSpectator) {
                    window.PHYSICS.syncPlayerToBody(p2, dt);
                }
            }
            if (isLan && typeof LAN_foreachRemote === 'function') {
                // 远端位置只以 30Hz 到达；物理影子体无需每个渲染帧重复同步。
                _lanRemotePhysicsFrame = (_lanRemotePhysicsFrame + 1) % 2;
                if (_lanRemotePhysicsFrame === 0) {
                    LAN_foreachRemote(remote => {
                        if (typeof window.LAN_SHARINGAN_isRemoteFrozen === 'function'
                            && window.LAN_SHARINGAN_isRemoteFrozen(remote.netId)) {
                            return;
                        }
                        if (remote.netId !== lanSpectateId) {
                            window.PHYSICS.syncPlayerToBody(remote, dt * 2);
                        }
                    });
                }
            }
        }

        if (!isSpectator) {
            if (isHost) {
                updateFootsteps(p1, dt, now);
                if (gameMode === 'ai' || (gameMode === 'online' && NET.isHost)) updateFootsteps(p2, dt, now);
            } else if (isClient) {
                updateFootsteps(p1, dt, now);
            } else if (isLan
                && p1.deadUntil !== Infinity
                && !(typeof window.LAN_OBSERVER_isActive === 'function'
                    && window.LAN_OBSERVER_isActive())) {
                updateFootsteps(p1, dt, now);
            }
            if (typeof updateXrayVisibility === 'function') updateXrayVisibility();
        }
    }

    if (typeof window.LAN_SHARINGAN_tick === 'function') {
        window.LAN_SHARINGAN_tick(now);
    }

    if (typeof window.SECURITY_Tick === 'function') window.SECURITY_Tick(dt, now);
    if (typeof updateDamageNumbers === 'function') updateDamageNumbers();

    updateEffects(dt, now);
    updateHUD(now);
    syncMinimapVisibility();
    if (minimapVisible && typeof updateMinimap === 'function') updateMinimap();

    render();

    updateFpsCounter(performance.now());
}
loop();

// ============================================================
// ★ 网络诊断接口（控制台调用 dumpNetStats()）
// ============================================================
window.dumpNetStats = function () {
    const s = {
        ping: NET.ping,
        connType: NET.connType || 'unknown',
        role: NET.role || '-',
        isHost: NET.isHost,
        reportInterval: (typeof CLIENT_REPORT_INTERVAL !== 'undefined') ? CLIENT_REPORT_INTERVAL : '-',
        broadcastInterval: (typeof HOST_BROADCAST_INTERVAL !== 'undefined') ? HOST_BROADCAST_INTERVAL : '-',
        clientDrift: NET._lastDrift ? NET._lastDrift.toFixed(3) + 'm' : '-',
        connCount: NET.connections.size
    };
    console.table(s);
    if (s.connType === 'relay') {
        console.warn('%c⚠️ 当前使用 TURN 中继，延迟高的主要原因是走了中转服务器', 'color:#ffd24a;font-weight:bold;');
    } else if (s.connType === 'p2p') {
        console.log('%c✅ P2P 直连，网络条件良好', 'color:#6ee7b7;font-weight:bold;');
    }
    return s;
};
