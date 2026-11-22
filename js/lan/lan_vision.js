// ===== js/lan/lan_vision.js – 局域网队伍共享视野上报 =====
(function () {
    'use strict';

    const LAN_VISION = {
        lastSentAt: 0,
        intervalMs: 110,
        lastTargets: '',
        currentTargets: [],
        paused: false,
    };
    window.LAN_VISION = LAN_VISION;

    function _localPlayerTargets() {
        const collect = window.MINIMAP_collectLocalVisibleEnemies
            || window.MINIMAP_collectVisibleEnemies;
        if (typeof collect !== 'function') return [];
        try {
            return collect();
        } catch {
            return [];
        }
    }

    function _securityCameraTargets() {
        if (typeof window.SECURITY_GetVisibleEnemyIds !== 'function') return [];
        try {
            return window.SECURITY_GetVisibleEnemyIds();
        } catch {
            return [];
        }
    }

    function _tick(now) {
        if (LAN_VISION.paused) return;
        if (typeof LAN === 'undefined' || !LAN.active
            || typeof LANNET === 'undefined' || !LANNET.connected) {
            LAN_VISION.lastTargets = '';
            LAN_VISION.currentTargets = [];
            return;
        }
        if (LAN.phase !== 'prep' && LAN.phase !== 'round') {
            LAN_VISION.currentTargets = [];
            return;
        }
        if (now - LAN_VISION.lastSentAt < LAN_VISION.intervalMs) return;
        LAN_VISION.lastSentAt = now;

        const targets = [...new Set([
            ..._localPlayerTargets(),
            ..._securityCameraTargets(),
        ])].filter(Boolean).sort();
        const signature = targets.join(',');
        LAN_VISION.lastTargets = signature;
        LAN_VISION.currentTargets = targets;
        LANNET.send({
            type: 'visionUpdate',
            targets,
        });
    }

    window.LAN_VISION_tick = _tick;
})();
