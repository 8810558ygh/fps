// ===== js/combat/combat_aim_lock.js – 小范围联机强锁辅助 =====
(function () {
    'use strict';

    const ACQUIRE_ANGLE = 58 * Math.PI / 180;
    const KEEP_ANGLE = 80 * Math.PI / 180;
    const VISIBILITY_INTERVAL_MS = 35;
    const TARGET_RECHECK_MS = 70;
    const TURN_SMOOTHING = 52;

    let enabled = false;
    let selectedTarget = null;
    let nextTargetCheckAt = -Infinity;

    const _raycaster = new THREE.Raycaster();
    const _eye = new THREE.Vector3();
    const _targetPoint = new THREE.Vector3();
    const _direction = new THREE.Vector3();
    const _viewDirection = new THREE.Vector3();
    const _occluders = [];
    const _visibilityCache = new WeakMap();

    function _supportedMode() {
        return typeof gameMode !== 'undefined'
            && (gameMode === 'ai' || gameMode === 'online' || gameMode === 'lan')
            && typeof running !== 'undefined'
            && running
            && typeof isOver === 'function'
            && !isOver();
    }

    function _shooterAvailable(now) {
        return typeof p1 !== 'undefined'
            && p1
            && p1.hp > 0
            && now >= p1.deadUntil
            && !p1.downed
            && !p1.isMelee
            && !p1.isSmoke
            && !p1.isFlash
            && !p1.isMedkit;
    }

    function _targetState(target) {
        if (typeof gameMode === 'undefined' || gameMode !== 'lan' || !target?.netId) {
            return null;
        }
        return window.LAN?.playerStates?.get(target.netId) || null;
    }

    function _availableTarget(target, now) {
        if (!target || !target.pos || target.baseVisible === false) return false;
        const state = _targetState(target);
        const freeForAll = window.LAN_isFreeForAllMode?.() === true;
        if (state) {
            return state.alive
                && !state.downed
                && state.connected !== false
                && (freeForAll || state.team !== p1.team);
        }
        return target.hp > 0
            && now >= target.deadUntil
            && (freeForAll || !target.team || !p1.team || target.team !== p1.team);
    }

    function _getCandidates(now) {
        if (typeof gameMode === 'undefined' || gameMode !== 'lan') {
            if (!_availableTarget(p2, now)) return [];
            return [p2];
        }

        const models = window.LAN?.models;
        const states = window.LAN?.playerStates;
        if (!models || !states) return [];
        const freeForAll = window.LAN_isFreeForAllMode?.() === true;
        if (window.LAN.mode === 'mutation'
            && !['mutation_prep', 'mutation_duel'].includes(window.LAN.phase)) {
            return [];
        }

        const result = [];
        for (const [id, target] of models) {
            const state = states.get(id);
            if (!state
                || state.alive !== true
                || state.downed
                || state.connected === false
                || (!freeForAll && state.team === p1.team)
                || !target?.baseVisible
                || target.hp <= 0) {
                continue;
            }
            result.push(target);
        }
        return result;
    }

    function _collectOccluders() {
        _occluders.length = 0;
        if (typeof wallMeshes !== 'undefined' && Array.isArray(wallMeshes)) {
            _occluders.push(...wallMeshes);
        }
        if (typeof crateMeshes !== 'undefined' && Array.isArray(crateMeshes)) {
            _occluders.push(...crateMeshes);
        }
        if (typeof window.collectSmokeOccluders === 'function') {
            window.collectSmokeOccluders(_occluders);
        }
    }

    function _targetDirection(target, destination) {
        const displayPosition = typeof window.LAN_SHARINGAN_GetRemoteVisualPosition === 'function'
            ? (window.LAN_SHARINGAN_GetRemoteVisualPosition(target) || target.pos)
            : target.pos;
        const scaleY = typeof window.LAN_SHARINGAN_GetRemoteVisualScaleY === 'function'
            ? window.LAN_SHARINGAN_GetRemoteVisualScaleY(target)
            : (Number(target.height) || HEIGHT_STAND) / HEIGHT_STAND;
        _eye.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
        _targetPoint.set(
            displayPosition.x,
            displayPosition.y + 1.69 * scaleY,
            displayPosition.z
        );
        destination.copy(_targetPoint).sub(_eye);
        const distance = destination.length();
        if (distance < 0.35) return 0;
        destination.multiplyScalar(1 / distance);
        return distance;
    }

    function _checkVisibility(target, direction, distance, now) {
        const cached = _visibilityCache.get(target);
        if (cached && now - cached.at < VISIBILITY_INTERVAL_MS) {
            return cached.visible;
        }

        _collectOccluders();
        _raycaster.set(_eye, direction);
        _raycaster.near = 0.05;
        _raycaster.far = Math.max(0, distance - 0.12);
        const visible = _raycaster.intersectObjects(_occluders, false).length === 0;
        _visibilityCache.set(target, { at: now, visible });
        return visible;
    }

    function _viewAngle(direction) {
        const cosPitch = Math.cos(p1.pitch);
        _viewDirection.set(
            -Math.sin(p1.yaw) * cosPitch,
            Math.sin(p1.pitch),
            -Math.cos(p1.yaw) * cosPitch
        );
        return Math.acos(Math.max(-1, Math.min(1,
            _viewDirection.dot(direction)
        )));
    }

    function _selectTarget(now) {
        const candidates = _getCandidates(now);
        const ranked = [];

        for (const target of candidates) {
            const direction = new THREE.Vector3();
            const distance = _targetDirection(target, direction);
            if (distance <= 0) continue;
            const angle = _viewAngle(direction);
            const limit = target === selectedTarget ? KEEP_ANGLE : ACQUIRE_ANGLE;
            if (angle > limit) continue;
            ranked.push({ target, direction, distance, angle });
        }

        ranked.sort((a, b) => a.angle - b.angle);
        for (const candidate of ranked) {
            if (_checkVisibility(
                candidate.target,
                candidate.direction,
                candidate.distance,
                now
            )) {
                selectedTarget = candidate.target;
                nextTargetCheckAt = now + TARGET_RECHECK_MS;
                return selectedTarget;
            }
        }

        selectedTarget = null;
        nextTargetCheckAt = now + TARGET_RECHECK_MS;
        return null;
    }

    function _wrapAngle(value) {
        while (value > Math.PI) value -= Math.PI * 2;
        while (value < -Math.PI) value += Math.PI * 2;
        return value;
    }

    function setEnabled(value) {
        const next = !!value;
        if (next && !_supportedMode()) {
            enabled = false;
            selectedTarget = null;
            return false;
        }
        enabled = next;
        selectedTarget = null;
        nextTargetCheckAt = -Infinity;
        return true;
    }

    function reset() {
        enabled = false;
        selectedTarget = null;
        nextTargetCheckAt = -Infinity;
    }

    function update(p, dt, now) {
        if (!enabled) return false;
        if (!_supportedMode() || p !== p1 || !_shooterAvailable(now)) {
            selectedTarget = null;
            return false;
        }

        if (!selectedTarget
            || !_availableTarget(selectedTarget, now)
            || now >= nextTargetCheckAt) {
            _selectTarget(now);
        }
        if (!selectedTarget) return false;

        const distance = _targetDirection(selectedTarget, _direction);
        if (distance <= 0) {
            selectedTarget = null;
            return false;
        }
        if (_viewAngle(_direction) > KEEP_ANGLE
            || !_checkVisibility(selectedTarget, _direction, distance, now)) {
            selectedTarget = null;
            return false;
        }

        const horizontal = Math.hypot(_direction.x, _direction.z);
        const targetYaw = Math.atan2(-_direction.x, -_direction.z);
        const targetPitch = Math.atan2(_direction.y, Math.max(horizontal, 0.001));
        const recoil = p.recoil || { offsetYaw: 0, offsetPitch: 0 };
        const desiredYaw = targetYaw - (recoil.offsetYaw || 0);
        const desiredPitch = targetPitch - (recoil.offsetPitch || 0);

        const blend = 1 - Math.exp(-TURN_SMOOTHING * Math.max(0, dt));
        p.yaw += _wrapAngle(desiredYaw - p.yaw) * blend;
        p.pitch += (desiredPitch - p.pitch) * blend;
        p.pitch = Math.max(-1.35, Math.min(1.35, p.pitch));
        return true;
    }

    window.AIM_LOCK_Update = update;
    window.AIM_LOCK_SetEnabled = setEnabled;
    window.AIM_LOCK_IsEnabled = () => enabled;
    window.AIM_LOCK_Reset = reset;
})();
