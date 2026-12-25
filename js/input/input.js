// ===== js/input.js – 键盘/鼠标输入 =====
const keys = {};
const mouse = { aim: false, leftDown: false, rightDown: false };

function _isBoundAction(action, event) {
    return typeof window.KEYBINDS?.matches === 'function'
        && window.KEYBINDS.matches(action, event);
}

function _isAnyBoundAction(actions, event) {
    return actions.some(action => _isBoundAction(action, event));
}

function _isSpectatorSafe() {
    return typeof NET !== 'undefined'
        && typeof NET.isSpectator === 'function'
        && NET.isSpectator();
}

function _isOnlineClient() {
    return typeof gameMode !== 'undefined' && gameMode === 'online'
        && typeof NET !== 'undefined' && NET.role === 'player' && !NET.isHost;
}

function _isSurvivalMode() {
    return (typeof window.IS_SURVIVAL_CONTEXT === 'function' && window.IS_SURVIVAL_CONTEXT())
        || (typeof gameMode !== 'undefined' && gameMode === 'lan'
            && typeof window.LAN !== 'undefined' && window.LAN.mode === 'survival');
}

// ============================================================
// 引信（客户端 mousedown 进入，mouseup 上报）
// ============================================================
function _isFfaRespawnWaiting() {
    return typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && typeof window.LAN !== 'undefined'
        && window.LAN.mode === 'ffa'
        && window.LAN.phase === 'ffa'
        && typeof p1 !== 'undefined'
        && !!p1
        && p1.deadUntil === Infinity;
}
window.isFfaRespawnWaiting = _isFfaRespawnWaiting;

function _isMutationPlatformMode() {
    return typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && typeof window.LAN_isMutationPlatformMode === 'function'
        && window.LAN_isMutationPlatformMode();
}

function _canSwitchWeaponsDuringFfa() {
    return typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && typeof window.LAN !== 'undefined'
        && window.LAN.active
        && window.LAN.mode === 'ffa'
        && window.LAN.phase === 'ffa'
        && typeof p1 !== 'undefined'
        && !!p1
        && !p1.downed
        && !(typeof window.LAN_OBSERVER_isActive === 'function'
            && window.LAN_OBSERVER_isActive());
}

function _canSelectWeaponFromPanel() {
    if (!running || (typeof isOver === 'function' && isOver())) return false;
    if (gameState === 'prep') return true;
    return _isFfaRespawnWaiting() || _canSwitchWeaponsDuringFfa();
}
window.canSelectWeaponFromPanel = _canSelectWeaponFromPanel;

function _requestFuseStart(type) {
    if (_isOnlineClient()) {
        if (typeof NET !== 'undefined') NET.pendingFuseStart = type;

        if (typeof p1 !== 'undefined' && p1) {
            const now = performance.now();
            if (now < p1.deadUntil || now < p1.equipEnd) return;

            if (type === 'smoke') {
                if (!p1.isSmoke) return;
                if (p1.smokeCharges <= 0) return;
                if (now < p1.smokeCooldownEnd) return;

                p1.throwFuseActive = true;
                p1.throwFuseType = 'smoke';
                p1.throwFuseStart = now;
                p1.throwFuseEnd = now + SMOKE.fuseMs;
                p1.throwFuseInHand = true;

            } else if (type === 'flash') {
                if (!p1.isFlash) return;
                if (p1.flashCharges <= 0) return;
                if (now < p1.flashCooldownEnd) return;

                p1.throwFuseActive = true;
                p1.throwFuseType = 'flash';
                p1.throwFuseStart = now;
                p1.throwFuseEnd = now + FLASH.fuseMs;
                p1.throwFuseInHand = true;
            }
        }
    } else {
        if (typeof startThrowFuse === 'function' && typeof p1 !== 'undefined' && p1) {
            startThrowFuse(p1, type);
        }
    }
}

function _requestFuseRelease() {
    if (_isOnlineClient()) {
        if (typeof p1 !== 'undefined' && p1
            && p1.throwFuseActive && p1.throwFuseInHand
            && p1.throwFuseType
            && typeof NET !== 'undefined') {

            const type   = p1.throwFuseType;
            const camPos = p1.cam.getWorldPosition(new THREE.Vector3()).clone();
            const dir    = new THREE.Vector3(0, 0, -1).applyQuaternion(p1.cam.quaternion);
            const cfg    = (type === 'smoke') ? SMOKE : FLASH;
            const vel    = dir.clone().multiplyScalar(cfg.throwSpeed);
            vel.y += cfg.throwUpBias * cfg.throwSpeed;

            const remainMs = Math.max(0, p1.throwFuseEnd - performance.now());

            NET.pendingFuseRelease = {
                type: type,
                px: camPos.x, py: camPos.y, pz: camPos.z,
                vx: vel.x, vy: vel.y, vz: vel.z,
                fuseMs: remainMs,
            };

            p1.throwFuseActive = false;
            p1.throwFuseType = null;
            p1.throwFuseInHand = false;

            const backKey = p1.primaryWeaponKey || 'rifle';
            if (typeof setWeapon === 'function') setWeapon(p1, backKey);

        } else {
            if (typeof NET !== 'undefined') NET.pendingFuseRelease = true;
        }
    } else {
        if (typeof p1 !== 'undefined' && p1
            && p1.throwFuseActive && p1.throwFuseInHand
            && typeof releaseThrowFuse === 'function') {
            releaseThrowFuse(p1);
        }
    }
}

function _cyclePlayerWeapon() {
    if (!running || isOver() || typeof p1 === 'undefined' || !p1) return;
    if (!canPerformCombatAction()) return;
    const survival = _isSurvivalMode();
    const slots = survival
        ? [
            p1.primaryWeaponKey || 'rifle',
            p1.secondaryWeaponKey || 'revolver',
            'knife',
            'medkit',
        ]
        : [
            p1.primaryWeaponKey || 'rifle',
            p1.secondaryWeaponKey || 'revolver',
            'knife',
            'smoke',
            'flash',
        ];
    const index = Math.max(0, slots.indexOf(p1.weaponKey));
    const newKey = slots[(index + 1) % slots.length];
    setWeapon(p1, newKey);
    if (_isOnlineClient()) NET.pendingWeaponSwitch = newKey;
}

function _canOpenWeaponPanel() {
    return _canSelectWeaponFromPanel();
}

function closeWeaponPanel(restorePointerLock = true) {
    const panel = document.getElementById('weaponPanel');
    if (panel) panel.style.display = 'none';
    if (restorePointerLock
        && typeof isTouchDevice !== 'undefined' && !isTouchDevice
        && typeof running !== 'undefined' && running
        && typeof isChatOpen === 'function' && !isChatOpen()
        && !(typeof window.PAUSE_MENU_IsOpen === 'function'
            && window.PAUSE_MENU_IsOpen())
        && !document.body.classList.contains('settings-open')
        && (typeof NET === 'undefined' || NET.role !== 'spectator')
        && document.pointerLockElement !== renderer.domElement
        && typeof window.requestGamePointerLock === 'function') {
        window.requestGamePointerLock();
    }
}
window.closeWeaponPanel = closeWeaponPanel;

// ============================================================
// 面板是否拦截输入
// ============================================================
function _isAnyPanelOpen() {
    if (document.body.classList.contains('settings-open')) return true;
    if (typeof window.PAUSE_MENU_IsOpen === 'function'
        && window.PAUSE_MENU_IsOpen()) return true;
    if (typeof window.MINIMAP_IsLarge === 'function'
        && window.MINIMAP_IsLarge()) return true;
    if (typeof window.Shop !== 'undefined'
        && typeof window.Shop.isOpen === 'function'
        && window.Shop.isOpen()) return true;
    if (typeof window.StatsPanel !== 'undefined'
        && typeof window.StatsPanel.isOpen === 'function'
        && window.StatsPanel.isOpen()) return true;
    return false;
}

window.addEventListener('keydown', e => {
    if (typeof isChatOpen === 'function' && isChatOpen()) return;
    if (typeof window.SECURITY_HandleKeyDown === 'function'
        && window.SECURITY_HandleKeyDown(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
    }

    if (typeof window.Shop !== 'undefined'
        && typeof window.Shop.isOpen === 'function'
        && window.Shop.isOpen()) {
        if (_isBoundAction('weaponPanel', e)) {
            e.preventDefault();
            window.Shop.close();
        }
        return;
    }

    if (typeof window.StatsPanel !== 'undefined'
        && typeof window.StatsPanel.isOpen === 'function'
        && window.StatsPanel.isOpen()) {
        if (_isBoundAction('weaponPanel', e)) {
            e.preventDefault();
            window.StatsPanel.close();
        }
        return;
    }

    if (_isAnyPanelOpen()) return;
    if (window.LAN_HUB_HandleKeyDown?.(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }

    if (typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && typeof running !== 'undefined'
        && running
        && !(typeof isOver === 'function' && isOver())) {
        if (_isBoundAction('freeObserver', e)) {
            e.preventDefault();
            e.stopPropagation();
            if (e.repeat) return;
            if (typeof window.LAN_OBSERVER_toggle === 'function') {
                window.LAN_OBSERVER_toggle();
            }
            return;
        }
        const freeObserver = typeof window.LAN_OBSERVER_isActive === 'function'
            && window.LAN_OBSERVER_isActive();
        if (freeObserver) {
            const allowed = _isAnyBoundAction([
                'moveForward', 'moveBack', 'moveLeft', 'moveRight',
                'observerUp', 'observerDown', 'chat', 'freeObserver',
            ], e) || e.code === 'Escape';
            if (!allowed) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
        }
    }

    if (_isSpectatorSafe()) {
        if (_isBoundAction('chat', e)) {
            if (running && !isOver() && typeof openChat === 'function') {
                e.preventDefault(); openChat(); return;
            }
        }
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
        return;
    }

    if (_isBoundAction('chat', e)) {
        if (running && !isOver() && typeof openChat === 'function') {
            e.preventDefault(); openChat(); return;
        }
    }

    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if ((e.ctrlKey || e.metaKey) && (e.key === 'w' || e.key === 'W' || e.key === 't' || e.key === 'T')) {
        e.preventDefault(); e.stopPropagation();
    }
    if ((e.ctrlKey || e.metaKey) && ['f','F','s','S','p','P'].includes(e.key)) {
        e.preventDefault(); e.stopPropagation();
    }

    if (!e.repeat) {
        const isOC = _isOnlineClient();
        const isSV = _isSurvivalMode();
        const mutationCombatBlocked = window.LAN_MUTATION_SKILLS_blocksCombat?.() === true;

        for (let choice = 0; choice < 3; choice++) {
            if (_isBoundAction(`skillChoice${choice + 1}`, e)
                && window.LAN_MUTATION_SKILLS_chooseIndex?.(choice)) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
        }

        if (_isBoundAction('skill', e)
            && window.LAN_MUTATION_SKILLS_use?.()) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        if (_isBoundAction('fire', e)) {
            if (window.LAN_HUB_HandleMouseDown?.(e)) {
                e.preventDefault();
                return;
            }
            if (typeof gameMode !== 'undefined' && gameMode === 'lan'
                && typeof p1 !== 'undefined' && p1 && p1.deadUntil === Infinity
                && typeof window.LAN !== 'undefined' && window.LAN.active) {
                if (typeof LAN_cycleSpectateTarget === 'function') {
                    LAN_cycleSpectateTarget();
                }
            } else if (running && !isOver() && canPerformCombatAction()
                && typeof p1 !== 'undefined' && p1) {
                p1.input.triggerPressed = true;
                if (p1.isSmoke) _requestFuseStart('smoke');
                else if (p1.isFlash) _requestFuseStart('flash');
                else if (p1.weapon?.semiAuto && typeof tryFire === 'function') {
                    tryFire(p1, performance.now());
                    p1.input.triggerPressed = false;
                }
            }
        }
        if (_isBoundAction('aim', e)) {
            if (running && !isOver() && canPerformCombatAction()) {
                toggleAim();
            }
            e.preventDefault();
            return;
        }
        if (_isBoundAction('nextWeapon', e)) {
            if (mutationCombatBlocked) {
                e.preventDefault();
                return;
            }
            _cyclePlayerWeapon();
            e.preventDefault();
            return;
        }

        if (_isBoundAction('primaryWeapon', e)) {
            if (mutationCombatBlocked) return;
            if (running && !isOver() && typeof p1 !== 'undefined' && p1) {
                const key = p1.primaryWeaponKey || 'rifle';
                setWeapon(p1, key);
                if (isOC) NET.pendingWeaponSwitch = key;
            }
            return;
        }
        if (_isBoundAction('secondaryWeapon', e)) {
            if (mutationCombatBlocked) return;
            if (running && !isOver() && typeof p1 !== 'undefined' && p1) {
                const key = p1.secondaryWeaponKey || 'revolver';
                setWeapon(p1, key);
                if (isOC) NET.pendingWeaponSwitch = key;
            }
            return;
        }

        if (_isBoundAction('meleeWeapon', e)) {
            if (mutationCombatBlocked) return;
            if (running && !isOver() && typeof p1 !== 'undefined' && p1) {
                setWeapon(p1, 'knife');
                if (isOC) NET.pendingWeaponSwitch = 'knife';
            }
            return;
        }
        if (_isBoundAction('utility', e)) {
            if (mutationCombatBlocked) return;
            if (running && !isOver() && typeof p1 !== 'undefined' && p1) {
                const key = isSV ? 'medkit' : 'smoke';
                setWeapon(p1, key);
                if (isOC) NET.pendingWeaponSwitch = key;
            }
            return;
        }
        if (_isBoundAction('flash', e)) {
            if (mutationCombatBlocked) return;
            if (isSV) return;
            if (running && !isOver() && typeof p1 !== 'undefined' && p1) {
                setWeapon(p1, 'flash');
                if (isOC) NET.pendingWeaponSwitch = 'flash';
            }
            return;
        }

        if (_isBoundAction('reload', e)) {
            if (mutationCombatBlocked) return;
            if (typeof p1 !== 'undefined' && p1 && p1.isMedkit) return;
            startReload(p1, performance.now());
            if (_isOnlineClient()) NET.pendingReload = true;
        }

        if (_isBoundAction('weaponPanel', e)) {
            if (mutationCombatBlocked) {
                e.preventDefault();
                return;
            }
            const panel = document.getElementById('weaponPanel');
            if (panel && panel.style.display === 'flex') {
                e.preventDefault();
                closeWeaponPanel(true);
                return;
            }
            if (isSV) {
                if (typeof window.Shop !== 'undefined'
                    && typeof window.Shop.canOpen === 'function'
                    && window.Shop.canOpen()) {
                    window.Shop.toggle();
                } else if (running && !isOver()) {
                    if (typeof toast === 'function') toast('当前无法打开生存商店');
                }
                return;
            }
            if (_canOpenWeaponPanel()) {
                if (panel) {
                    if (typeof window.updateWeaponPanelLocks === 'function') {
                        window.updateWeaponPanelLocks();
                    }
                    panel.style.display = 'flex';
                    if (document.pointerLockElement) document.exitPointerLock();
                }
            }
        }

        if (_isBoundAction('toggleAI', e)) {
            if (typeof gameMode !== 'undefined' && gameMode === 'ai'
                && running && !isOver()) {
                if (typeof window.toggleAiEnabled === 'function') {
                    window.toggleAiEnabled();
                }
            }
            return;
        }

        if (_isBoundAction('specialAction', e)) {
            if (typeof window.LAN_SURVIVAL_tryPortalConfirm === 'function'
                && window.LAN_SURVIVAL_tryPortalConfirm()) {
                return;
            }
            if (typeof tryEnterPortal === 'function' && tryEnterPortal()) {
                return;
            }

            // ★ 修改：只有在不靠近弹药箱时，才尝试滑索
            if (!(typeof isPlayerNearAmmoDrop === 'function' && isPlayerNearAmmoDrop())) {
                if (running && !isOver() && gameState === 'combat') {
                    if (typeof p1 !== 'undefined' && p1
                        && typeof window.tryMountZipline === 'function') {
                        const mounted = window.tryMountZipline(p1);
                        if (mounted && isOC && p1.zipline) {
                            NET.pendingZiplineMount = {
                                lineIdx: p1.zipline.lineIdx,
                                t: p1.zipline.t,
                                dir: p1.zipline.dir,
                            };
                        }
                    }
                }
            }
            // 注意：这里不要 return，让底部的 keys[e.code] = true 生效
        }

        if (_isBoundAction('jump', e)) {
            if (typeof p1 !== 'undefined' && p1
                && p1.zipline && p1.zipline.active) {
                if (typeof window.dismountZipline === 'function') {
                    window.dismountZipline(p1);
                    if (isOC) NET.pendingZiplineDismount = true;
                }
                e.preventDefault();
                return;
            }
        }
    }
    keys[e.code] = true;
});
window.addEventListener('keyup', e => {
    if (typeof isChatOpen === 'function' && isChatOpen()) return;
    if (typeof window.SECURITY_HandleKeyUp === 'function'
        && window.SECURITY_HandleKeyUp(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (_isBoundAction('fire', e)) {
        if (window.LAN_HUB_HandleMouseUp?.(e)) {
            keys[e.code] = false;
            return;
        }
        if (typeof p1 !== 'undefined' && p1?.input) {
            p1.input.triggerPressed = false;
        }
        _requestFuseRelease();
    }
    keys[e.code] = false;
});
window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    mouse.rightDown = false;
});

document.addEventListener('mousedown', e => {
    if (window.__CAPTURE_CLICK_ACTIVE__) {
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (typeof isChatOpen === 'function' && isChatOpen()) return;
    if (_isAnyPanelOpen()) return;
    if (window.LAN_HUB_HandleMouseDown?.(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }
    if (typeof window.LAN_OBSERVER_isActive === 'function'
        && window.LAN_OBSERVER_isActive()) {
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (typeof window.SECURITY_HandleMouseDown === 'function'
        && window.SECURITY_HandleMouseDown(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
    }

    if (typeof gameMode !== 'undefined' && gameMode === 'lan'
        && typeof p1 !== 'undefined' && p1 && p1.deadUntil === Infinity
        && typeof window.LAN !== 'undefined' && window.LAN.active) {
        e.preventDefault();
        e.stopPropagation();
        if (_isBoundAction('fire', e) && typeof LAN_cycleSpectateTarget === 'function') {
            LAN_cycleSpectateTarget();
        }
        return;
    }

    if (_isSpectatorSafe()) {
        if (_isBoundAction('fire', e)) {
            e.preventDefault(); e.stopPropagation();
            if (typeof NET_spectatorToggle === 'function') NET_spectatorToggle();
        } else { e.preventDefault(); e.stopPropagation(); }
        return;
    }

    if (_isBoundAction('fire', e)) {
        if (window.LAN_MUTATION_SKILLS_blocksCombat?.() === true) {
            if (typeof p1 !== 'undefined' && p1?.input) {
                p1.input.fire = false;
                p1.input.aim = false;
                p1.input.triggerPressed = false;
            }
            mouse.leftDown = false;
            mouse.rightDown = false;
            mouse.aim = false;
            e.preventDefault();
            return;
        }
        if (typeof p1 !== 'undefined' && p1 && p1.input) {
            p1.input.triggerPressed = true;
        }
        if (_isMutationPlatformMode() && p1 && p1.isMedkit) {
            e.preventDefault();
            return;
        }
        if (typeof p1 !== 'undefined' && p1 && p1.isMedkit) {
            if (running && !isOver() && canPerformCombatAction()) {
                p1.input.fire = true;
                mouse.leftDown = true;
            }
            e.preventDefault();
            return;
        }

        if (typeof p1 !== 'undefined' && p1 && p1.isSmoke) {
            if (running && !isOver() && canPerformCombatAction()) _requestFuseStart('smoke');
            e.preventDefault(); return;
        }
        if (typeof p1 !== 'undefined' && p1 && p1.isFlash) {
            if (running && !isOver() && canPerformCombatAction()) _requestFuseStart('flash');
            e.preventDefault(); return;
        }
        if (typeof p1 !== 'undefined' && p1 && p1.weapon?.semiAuto) {
            if (running && !isOver() && canPerformCombatAction()
                && typeof tryFire === 'function') {
                p1.input.triggerPressed = true;
                tryFire(p1, performance.now());
                p1.input.triggerPressed = false;
            }
        }
        mouse.leftDown = true;
    } else if (_isBoundAction('aim', e)) {
        e.preventDefault(); e.stopPropagation();
        if (typeof window.IS_SURVIVAL_CONTEXT === 'function'
            && window.IS_SURVIVAL_CONTEXT()
            && typeof p1 !== 'undefined' && p1 && p1.isMedkit) {
            mouse.rightDown = true;
            return;
        }
        if (running && !isOver() && canPerformCombatAction()) {
            if (typeof p1 !== 'undefined' && p1 && p1.isMelee) {
                tryMelee(p1, performance.now(), true);
                if (_isOnlineClient()) {
                    NET.pendingMelee = true;
                    NET.pendingMeleeHeavy = true;
                }
            } else if (typeof p1 !== 'undefined' && p1 && (p1.isSmoke || p1.isFlash || p1.isMedkit)) { /* 无 */ }
            else toggleAim();
        }
    } else { e.preventDefault(); e.stopPropagation(); }
});

document.addEventListener('mouseup', e => {
    if (window.__CAPTURE_CLICK_ACTIVE__) {
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (typeof isChatOpen === 'function' && isChatOpen()) return;
    if (typeof window.SECURITY_HandleMouseUp === 'function'
        && window.SECURITY_HandleMouseUp(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (_isSpectatorSafe()) { e.preventDefault(); e.stopPropagation(); return; }
    if (_isAnyPanelOpen()) return;

    if (window.LAN_HUB_HandleMouseUp?.(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
    }
    if (e.button === 0) mouse.leftDown = false;
    if (e.button === 2) mouse.rightDown = false;

    if (_isBoundAction('fire', e)) {
        if (typeof p1 !== 'undefined' && p1 && p1.input) {
            p1.input.triggerPressed = false;
        }
        if (typeof p1 !== 'undefined' && p1 && p1.isMedkit) {
            p1.input.fire = false;
            return;
        }
        _requestFuseRelease();
    } else if (e.button === 2) {
        e.preventDefault();
        e.stopPropagation();
    }
});

document.addEventListener('wheel', e => {
    if (typeof isChatOpen === 'function' && isChatOpen()) return;
    if (typeof window.SECURITY_HandleWheel === 'function'
        && window.SECURITY_HandleWheel(e)) {
        e.preventDefault();
        e.stopPropagation();
        return;
    }
    if (_isSpectatorSafe()) return;
    if (_isAnyPanelOpen()) return;

    e.preventDefault(); e.stopPropagation();
    if (!_isBoundAction('nextWeapon', e)) return;
    _cyclePlayerWeapon();
}, { passive: false });
