// ===== js/ui/death_transition.js – 非生存模式本地死亡倒地过渡 =====
(function () {
    'use strict';

    const FALL_MS = 920;
    const CAMERA_UNLOCK_MS = 1080;
    const AUTO_REVEAL_MS = 1780;
    const REVEAL_MS = 240;
    let state = null;
    let overlay = null;
    let hideTimer = 0;

    function _enabled() {
        if (typeof gameMode === 'undefined') return false;
        if (gameMode === 'survival') return false;
        if (gameMode !== 'ai' && gameMode !== 'lan' && gameMode !== 'online') return false;
        return !(gameMode === 'lan' && window.LAN?.mode === 'survival');
    }

    function _ensureOverlay() {
        if (overlay || !document.body) return overlay;
        overlay = document.createElement('div');
        overlay.id = 'deathTransitionFade';
        document.body.appendChild(overlay);
        return overlay;
    }

    function start(now = performance.now()) {
        if (!_enabled() || state || typeof p1 === 'undefined' || !p1?.cam) return false;
        const fade = _ensureOverlay();
        if (!fade) return false;

        const cam = p1.cam;
        state = {
            startedAt: now,
            fromX: cam.position.x,
            fromY: cam.position.y,
            fromZ: cam.position.z,
            fromRotX: cam.rotation.x,
            fromRotY: cam.rotation.y,
            fromRotZ: cam.rotation.z,
            yaw: p1.yaw,
            groundY: p1.pos.y + 0.2,
            cameraUnlocked: false,
        };

        clearTimeout(hideTimer);
        hideTimer = 0;
        fade.style.transition = 'none';
        fade.style.display = 'block';
        fade.style.opacity = '0';
        document.body.classList.add('death-transition-active');
        p1.baseVisible = false;
        p1.aiming = false;
        p1.aimStage = 0;
        if (p1.input) {
            p1.input.fire = false;
            p1.input.aim = false;
            p1.input.forward = 0;
            p1.input.right = 0;
        }
        if (p1.vm) p1.vm.visible = false;
        return true;
    }

    function _smoothstep(t) {
        const x = Math.max(0, Math.min(1, t));
        return x * x * (3 - 2 * x);
    }

    function _reveal() {
        if (!state || !overlay) return;
        state = null;
        document.body.classList.remove('death-transition-active');
        overlay.style.transition = `opacity ${REVEAL_MS}ms ease`;
        overlay.style.opacity = '0';
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
            hideTimer = 0;
            if (!state && overlay) overlay.style.display = 'none';
        }, REVEAL_MS + 40);
    }

    function update(now) {
        if (!state) return false;
        if (typeof p1 === 'undefined' || !p1?.cam) {
            _reveal();
            return false;
        }

        const elapsed = Math.max(0, now - state.startedAt);
        const fall = _smoothstep(elapsed / FALL_MS);
        const back = 0.34 * fall;
        const cam = p1.cam;
        cam.position.set(
            state.fromX + Math.sin(state.yaw) * back,
            state.fromY + (state.groundY - state.fromY) * fall,
            state.fromZ + Math.cos(state.yaw) * back
        );
        cam.rotation.x = state.fromRotX + (1.08 - state.fromRotX) * fall;
        cam.rotation.y = state.fromRotY + 0.07 * fall;
        cam.rotation.z = state.fromRotZ + 0.3 * fall;

        if (overlay) {
            const fade = _smoothstep((elapsed - 240) / 760);
            overlay.style.opacity = String(fade);
        }
        if (elapsed >= CAMERA_UNLOCK_MS) state.cameraUnlocked = true;
        if (elapsed >= AUTO_REVEAL_MS) _reveal();
        return true;
    }

    function isActive() {
        return !!state;
    }

    function isCameraLocked(now = performance.now()) {
        if (!state) return false;
        if (state.cameraUnlocked) return false;
        return now - state.startedAt < CAMERA_UNLOCK_MS;
    }

    function onSpectateReady() {
        if (state) _reveal();
    }

    function reset() {
        state = null;
        clearTimeout(hideTimer);
        hideTimer = 0;
        if (typeof p1 !== 'undefined' && p1?.cam) p1.cam.rotation.z = 0;
        document.body.classList.remove('death-transition-active');
        if (overlay) {
            overlay.style.transition = 'none';
            overlay.style.opacity = '0';
            overlay.style.display = 'none';
        }
    }

    window.DEATH_TRANSITION_start = start;
    window.DEATH_TRANSITION_update = update;
    window.DEATH_TRANSITION_isActive = isActive;
    window.DEATH_TRANSITION_isCameraLocked = isCameraLocked;
    window.DEATH_TRANSITION_onSpectateReady = onSpectateReady;
    window.DEATH_TRANSITION_reset = reset;
})();
