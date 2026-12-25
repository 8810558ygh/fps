// LAN flash illusion. The client keeps receiving authoritative state while
// opponent models remain visually frozen at the instant the flash connected.
(function () {
    'use strict';

    const EYE_REVEAL_MS = 1000;
    const ILLUSION_MODES = new Set(['team', 'ffa', 'mutation']);
    const illusion = {
        active: false,
        startedAt: 0,
        endAt: 0,
        eyeRevealed: false,
        snapshots: new Map(),
        overlay: null,
    };

    function _key(id) {
        return String(id);
    }

    function _now(value) {
        const n = Number(value);
        return Number.isFinite(n) ? n : performance.now();
    }

    function _supportsCurrentMode() {
        return typeof LAN !== 'undefined'
            && !!LAN.active
            && typeof gameMode !== 'undefined'
            && gameMode === 'lan'
            && ILLUSION_MODES.has(LAN.mode);
    }

    function _combatPhaseAllowsFreeze() {
        if (LAN.mode === 'team') return LAN.phase === 'round';
        if (LAN.mode === 'ffa') return LAN.phase === 'ffa';
        if (LAN.mode === 'mutation') return LAN.phase === 'mutation_duel';
        return false;
    }

    function _allowsIllusionStart() {
        if (LAN.mode === 'team') return LAN.phase === 'round';
        if (LAN.mode === 'ffa') return LAN.phase === 'ffa';
        if (LAN.mode === 'mutation') {
            return LAN.phase === 'mutation_hub' || LAN.phase === 'mutation_duel';
        }
        return false;
    }

    function _isOpponent(id, player, state, subject) {
        if (id === subject.id
            || !player
            || !state
            || !player.mesh
            || player.baseVisible === false) {
            return false;
        }
        if (LAN.mode === 'team') {
            return state.team !== subject.team;
        }
        return true;
    }

    function _captureTransform(id, player) {
        const mesh = player.mesh;
        const gun = player.gunHolder || null;
        return {
            id,
            player,
            position: mesh.position.clone(),
            quaternion: mesh.quaternion.clone(),
            scale: mesh.scale.clone(),
            visible: mesh.visible,
            scaleY: mesh.scale.y,
            gun: gun ? {
                object: gun,
                position: gun.position.clone(),
                quaternion: gun.quaternion.clone(),
                scale: gun.scale.clone(),
                visible: gun.visible,
            } : null,
        };
    }

    function _restoreSnapshot(snapshot) {
        const mesh = snapshot?.player?.mesh;
        if (!mesh) return;
        mesh.position.copy(snapshot.position);
        mesh.quaternion.copy(snapshot.quaternion);
        mesh.scale.copy(snapshot.scale);
        mesh.visible = snapshot.visible;
        if (snapshot.gun?.object) {
            const gun = snapshot.gun.object;
            gun.position.copy(snapshot.gun.position);
            gun.quaternion.copy(snapshot.gun.quaternion);
            gun.scale.copy(snapshot.gun.scale);
            gun.visible = snapshot.gun.visible;
        }
        mesh.updateMatrixWorld(true);
    }

    function _ensureOverlay() {
        if (illusion.overlay) return illusion.overlay;
        let overlay = document.getElementById('lanSharinganIllusion');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'lanSharinganIllusion';
            overlay.setAttribute('aria-hidden', 'true');
            overlay.innerHTML = `
                <div class="sharingan-vignette"></div>
                <div class="sharingan-eye-glow"></div>
                <div class="sharingan-eye-socket">
                    <div class="sharingan-eye-open">
                        <svg viewBox="0 0 1000 570" aria-hidden="true">
                            <defs>
                                <path id="sharinganEyeOutline" d="M70 285 C220 95 378 40 500 40 C642 40 803 105 930 285 C788 464 638 530 500 530 C358 530 205 463 70 285 Z"/>
                                <clipPath id="sharinganEyeClip">
                                    <use href="#sharinganEyeOutline"/>
                                </clipPath>
                                <radialGradient id="sharinganSclera" cx="50%" cy="47%" r="61%">
                                    <stop offset="0%" stop-color="#f1eee8"/>
                                    <stop offset="47%" stop-color="#d9d5ce"/>
                                    <stop offset="77%" stop-color="#a9a39e"/>
                                    <stop offset="100%" stop-color="#5d5756"/>
                                </radialGradient>
                                <radialGradient id="sharinganIrisBase" cx="44%" cy="42%" r="64%">
                                    <stop offset="0%" stop-color="#ff3842"/>
                                    <stop offset="22%" stop-color="#e21322"/>
                                    <stop offset="54%" stop-color="#b70818"/>
                                    <stop offset="79%" stop-color="#78030e"/>
                                    <stop offset="93%" stop-color="#3b0006"/>
                                    <stop offset="100%" stop-color="#110003"/>
                                </radialGradient>
                                <radialGradient id="sharinganIrisInner" cx="50%" cy="50%" r="52%">
                                    <stop offset="0%" stop-color="#240006" stop-opacity="0.95"/>
                                    <stop offset="35%" stop-color="#68000d" stop-opacity="0.72"/>
                                    <stop offset="65%" stop-color="#ef1928" stop-opacity="0"/>
                                    <stop offset="100%" stop-color="#000" stop-opacity="0.62"/>
                                </radialGradient>
                                <radialGradient id="sharinganPupil" cx="43%" cy="40%" r="68%">
                                    <stop offset="0%" stop-color="#080001"/>
                                    <stop offset="58%" stop-color="#030001"/>
                                    <stop offset="83%" stop-color="#180004"/>
                                    <stop offset="100%" stop-color="#360008"/>
                                </radialGradient>
                                <linearGradient id="sharinganUpperShadow" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stop-color="#2a1517" stop-opacity="0.72"/>
                                    <stop offset="48%" stop-color="#1e0c0e" stop-opacity="0.13"/>
                                    <stop offset="100%" stop-color="#000" stop-opacity="0"/>
                                </linearGradient>
                                <linearGradient id="sharinganCornealHi" x1="0" y1="0" x2="1" y2="1">
                                    <stop offset="0%" stop-color="#fff" stop-opacity="0.9"/>
                                    <stop offset="45%" stop-color="#fff" stop-opacity="0.1"/>
                                    <stop offset="100%" stop-color="#fff" stop-opacity="0"/>
                                </linearGradient>
                                <filter id="sharinganSoftBlur" x="-40%" y="-40%" width="180%" height="180%">
                                    <feGaussianBlur stdDeviation="6"/>
                                </filter>
                                <filter id="sharinganIrisTexture" x="-20%" y="-20%" width="140%" height="140%">
                                    <feTurbulence type="fractalNoise" baseFrequency="0.035 0.22" numOctaves="2" seed="17" result="noise"/>
                                    <feColorMatrix
                                        in="noise"
                                        type="matrix"
                                        values="0.28 0 0 0 0
                                                0 0 0 0 0
                                                0 0 0 0 0
                                                0.5 0 0 0 0"
                                        result="coloredNoise"/>
                                    <feBlend in="SourceGraphic" in2="coloredNoise" mode="multiply"/>
                                </filter>
                            </defs>
                            <use href="#sharinganEyeOutline" fill="url(#sharinganSclera)"/>
                            <g clip-path="url(#sharinganEyeClip)">
                                <ellipse cx="500" cy="102" rx="470" ry="168" fill="url(#sharinganUpperShadow)"/>
                                <g fill="none" stroke-linecap="round">
                                    <path d="M142 287 C206 269 236 282 281 263 C304 253 322 260 338 270" stroke="#a43c43" stroke-width="2.1" opacity="0.26"/>
                                    <path d="M177 346 C235 331 267 342 302 326 C326 315 343 317 358 322" stroke="#7c2830" stroke-width="1.6" opacity="0.24"/>
                                    <path d="M846 278 C791 266 757 278 719 259 C692 247 672 252 653 262" stroke="#a43c43" stroke-width="2.1" opacity="0.24"/>
                                    <path d="M811 353 C753 338 719 347 688 329 C666 317 642 319 629 324" stroke="#7c2830" stroke-width="1.6" opacity="0.2"/>
                                    <path d="M190 245 C223 224 244 228 271 214" stroke="#8e3038" stroke-width="1.2" opacity="0.18"/>
                                    <path d="M802 248 C767 226 748 228 720 216" stroke="#8e3038" stroke-width="1.2" opacity="0.18"/>
                                </g>
                                <g transform="translate(500 285)" filter="url(#sharinganIrisTexture)">
                                    <circle r="145" fill="url(#sharinganIrisBase)" stroke="#180004" stroke-width="13"/>
                                    <circle r="136" fill="none" stroke="#ff4d56" stroke-width="2.2" opacity="0.42"/>
                                    <circle r="132" fill="url(#sharinganIrisInner)"/>
                                    <g id="sharinganIrisFibers" fill="none" stroke-linecap="round"></g>
                                </g>
                                <g class="sharingan-tomoe-group">
                                    <g transform="rotate(0 500 285)">
                                        <path d="M500 192 C527 190 545 210 540 238 C524 220 505 220 489 236 C483 211 488 197 500 192 Z" fill="#080003"/>
                                    </g>
                                    <g transform="rotate(120 500 285)">
                                        <path d="M500 192 C527 190 545 210 540 238 C524 220 505 220 489 236 C483 211 488 197 500 192 Z" fill="#080003"/>
                                    </g>
                                    <g transform="rotate(240 500 285)">
                                        <path d="M500 192 C527 190 545 210 540 238 C524 220 505 220 489 236 C483 211 488 197 500 192 Z" fill="#080003"/>
                                    </g>
                                </g>
                                <g class="sharingan-pupil">
                                    <circle cx="500" cy="285" r="52" fill="url(#sharinganPupil)" stroke="#4d0009" stroke-width="5"/>
                                    <circle cx="500" cy="285" r="35" fill="#000"/>
                                </g>
                                <ellipse cx="423" cy="186" rx="66" ry="30" fill="url(#sharinganCornealHi)" transform="rotate(-24 423 186)" opacity="0.72"/>
                                <ellipse cx="589" cy="373" rx="44" ry="18" fill="#ffc4c7" opacity="0.12" transform="rotate(-24 589 373)"/>
                                <path d="M195 156 C326 76 666 72 810 162" fill="none" stroke="#fff" stroke-width="8" opacity="0.08" filter="url(#sharinganSoftBlur)"/>
                            </g>
                            <use href="#sharinganEyeOutline" fill="none" stroke="#120005" stroke-width="16" stroke-linejoin="round"/>
                            <path d="M74 280 C226 96 385 44 500 44 C642 44 797 108 926 280" fill="none" stroke="#050002" stroke-width="28" stroke-linecap="round"/>
                            <path d="M84 301 C224 468 368 523 500 523 C644 523 797 457 918 300" fill="none" stroke="#050002" stroke-width="19" stroke-linecap="round"/>
                        </svg>
                    </div>
                    <div class="sharingan-lids">
                        <svg viewBox="0 0 1000 570" aria-hidden="true">
                            <path d="M54 277 C207 78 374 17 500 17 C653 17 820 87 946 277" fill="none" stroke="#19090b" stroke-width="34" stroke-linecap="round" opacity="0.82"/>
                            <path d="M63 304 C207 483 370 550 500 550 C647 550 812 474 938 305" fill="none" stroke="#18080a" stroke-width="25" stroke-linecap="round" opacity="0.82"/>
                            <path d="M104 243 C117 207 137 176 164 148" fill="none" stroke="#030001" stroke-width="8" stroke-linecap="round"/>
                            <path d="M135 216 C150 180 172 151 199 128" fill="none" stroke="#030001" stroke-width="6" stroke-linecap="round"/>
                            <path d="M896 243 C883 207 863 176 836 148" fill="none" stroke="#030001" stroke-width="8" stroke-linecap="round"/>
                            <path d="M865 216 C850 180 828 151 801 128" fill="none" stroke="#030001" stroke-width="6" stroke-linecap="round"/>
                        </svg>
                    </div>
                </div>`;
            document.body.appendChild(overlay);
        }

        const fibers = overlay.querySelector('#sharinganIrisFibers');
        if (fibers && fibers.childElementCount === 0) {
            const ns = 'http://www.w3.org/2000/svg';
            for (let index = 0; index < 96; index++) {
                const angle = (index / 96) * Math.PI * 2;
                const startRadius = 47 + (index % 5) * 2.2;
                const endRadius = 132 - (index % 7) * 1.4;
                const line = document.createElementNS(ns, 'line');
                line.setAttribute('x1', (Math.cos(angle) * startRadius).toFixed(2));
                line.setAttribute('y1', (Math.sin(angle) * startRadius).toFixed(2));
                line.setAttribute('x2', (Math.cos(angle) * endRadius).toFixed(2));
                line.setAttribute('y2', (Math.sin(angle) * endRadius).toFixed(2));
                line.setAttribute('stroke', index % 3 === 0 ? '#ff6670' : '#4b0009');
                line.setAttribute('stroke-width', index % 4 === 0 ? '1.7' : '1.05');
                line.setAttribute('opacity', index % 3 === 0 ? '0.43' : '0.38');
                fibers.appendChild(line);
            }
        }

        illusion.overlay = overlay;
        return overlay;
    }

    function _disarmEye() {
        illusion.eyeRevealed = false;
        if (illusion.overlay) {
            illusion.overlay.classList.remove('is-opening');
        }
    }

    function _armEye() {
        const overlay = _ensureOverlay();
        illusion.eyeRevealed = true;
        overlay.classList.remove('is-opening');
        void overlay.offsetWidth;
        overlay.classList.add('is-opening');
    }

    function _restoreFrozenModels() {
        for (const snapshot of illusion.snapshots.values()) {
            _restoreSnapshot(snapshot);
        }
    }

    function _cleanupVisualState() {
        if (illusion.overlay) {
            illusion.overlay.classList.remove('is-active', 'is-opening');
        }
        illusion.snapshots.clear();
        illusion.active = false;
        illusion.startedAt = 0;
        illusion.endAt = 0;
        illusion.eyeRevealed = false;
        illusion.subjectId = null;
        illusion.subjectSpectating = false;
    }

    function reset(reason = '') {
        if (!illusion.active) return false;
        const wasActive = illusion.active;
        _cleanupVisualState();
        if (reason) illusion.lastResetReason = reason;
        return wasActive;
    }

    function _finish() {
        const releasedIds = Array.from(
            illusion.snapshots.values(),
            snapshot => snapshot.id
        );
        _cleanupVisualState();
        if (releasedIds.length > 0
            && typeof window.LAN_SharinganResyncRemotes === 'function') {
            window.LAN_SharinganResyncRemotes(releasedIds);
        }
    }

    function start(nowValue, durationMs) {
        if (!_supportsCurrentMode() || !_allowsIllusionStart()) return false;
        const now = _now(nowValue);
        const duration = Math.max(100, Number(durationMs) || 3000);
        const until = now + duration;
        const subject = typeof window.LAN_getFlashViewSubject === 'function'
            ? window.LAN_getFlashViewSubject(now)
            : null;
        if (!subject?.valid || subject.effectSkin !== 'sharingan') return false;

        if (illusion.active
            && String(illusion.subjectId) !== String(subject.id)) {
            _finish();
        }

        if (!illusion.active) {
            illusion.active = true;
            illusion.startedAt = now;
            illusion.endAt = until;
            illusion.eyeRevealed = false;
            illusion.snapshots.clear();
            illusion.subjectId = subject.id;
            illusion.subjectSpectating = !!subject.spectating;

            if (_combatPhaseAllowsFreeze()) {
                for (const [id, player] of LAN.models) {
                    const state = LAN.playerStates.get(id);
                    if (!_isOpponent(id, player, state, subject)) continue;
                    illusion.snapshots.set(_key(id), _captureTransform(id, player));
                }
            }

            const overlay = _ensureOverlay();
            overlay.classList.remove('is-opening');
            overlay.classList.add('is-active');
        } else {
            const extended = Math.max(illusion.endAt, until);
            if (extended > illusion.endAt && illusion.eyeRevealed) {
                _disarmEye();
            }
            illusion.endAt = extended;
        }

        for (const snapshot of illusion.snapshots.values()) {
            _restoreSnapshot(snapshot);
        }
        return true;
    }

    function tick(nowValue) {
        if (!illusion.active) return false;
        const now = _now(nowValue);
        const subject = typeof window.LAN_getFlashViewSubject === 'function'
            ? window.LAN_getFlashViewSubject(now)
            : null;
        const flashUntil = Number(subject?.flashUntil) || 0;
        if (flashUntil > illusion.endAt) {
            if (illusion.eyeRevealed) _disarmEye();
            illusion.endAt = flashUntil;
        }

        const observerActive = typeof window.LAN_OBSERVER_isActive === 'function'
            && window.LAN_OBSERVER_isActive();
        if (!_supportsCurrentMode()
            || typeof running === 'undefined'
            || !running
            || !p1
            || observerActive) {
            reset('scene-inactive');
            return false;
        }
        if (!subject?.valid
            || subject.effectSkin !== 'sharingan'
            || String(subject.id) !== String(illusion.subjectId)) {
            _finish();
            return false;
        }

        if (now >= illusion.endAt) {
            _finish();
            return false;
        }

        _restoreFrozenModels();
        if (!illusion.eyeRevealed && now >= illusion.endAt - EYE_REVEAL_MS) {
            _armEye();
        }
        return true;
    }

    function isRemoteFrozen(id) {
        return illusion.active && illusion.snapshots.has(_key(id));
    }

    function getRemoteVisualPosition(remote) {
        if (!remote) return null;
        const snapshot = illusion.active && remote.netId != null
            ? illusion.snapshots.get(_key(remote.netId))
            : null;
        return snapshot?.player?.mesh?.position || remote.pos;
    }

    function getRemoteVisualScaleY(remote) {
        if (!remote) return 1;
        const snapshot = illusion.active && remote.netId != null
            ? illusion.snapshots.get(_key(remote.netId))
            : null;
        if (snapshot && Number.isFinite(snapshot.scaleY)) return snapshot.scaleY;
        return (Number(remote.height) || (typeof HEIGHT_STAND !== 'undefined' ? HEIGHT_STAND : 1))
            / (typeof HEIGHT_STAND !== 'undefined' ? HEIGHT_STAND : 1);
    }

    function getFrozenVisibility(id) {
        const snapshot = illusion.active ? illusion.snapshots.get(_key(id)) : null;
        return snapshot ? snapshot.visible : null;
    }

    function shouldSuppressActor(id) {
        return id != null && isRemoteFrozen(id);
    }

    function shouldSuppressEvent(msg) {
        if (!illusion.active || !msg) return false;
        if (msg.type === 'shotVisual' || msg.type === 'shotImpacts') {
            return shouldSuppressActor(msg.shooterId);
        }
        if (msg.type === 'barrel') {
            return shouldSuppressActor(msg.fromId);
        }
        if (msg.type === 'slashMark') {
            if (msg.shooterId != null) return shouldSuppressActor(msg.shooterId);
            return true;
        }
        if (msg.type === 'fx') {
            const kind = msg.kind;
            if (kind === 'smoke' || kind === 'smokePop' || kind === 'flash') {
                return shouldSuppressActor(msg.fromId);
            }
        }
        return false;
    }

    window.LAN_SHARINGAN_start = start;
    window.LAN_SHARINGAN_tick = tick;
    window.LAN_SHARINGAN_reset = reset;
    window.LAN_SHARINGAN_finish = function (reason = '') {
        if (!illusion.active) return false;
        _finish();
        if (reason) illusion.lastResetReason = reason;
        return true;
    };
    window.LAN_SHARINGAN_supportsMode = _supportsCurrentMode;
    window.LAN_SHARINGAN_isActive = () => illusion.active;
    window.LAN_SHARINGAN_isRemoteFrozen = isRemoteFrozen;
    window.LAN_SHARINGAN_GetRemoteVisualPosition = getRemoteVisualPosition;
    window.LAN_SHARINGAN_GetRemoteVisualScaleY = getRemoteVisualScaleY;
    window.LAN_SHARINGAN_GetFrozenVisibility = getFrozenVisibility;
    window.LAN_SHARINGAN_ShouldSuppressActor = shouldSuppressActor;
    window.LAN_SHARINGAN_ShouldSuppressEvent = shouldSuppressEvent;
})();
