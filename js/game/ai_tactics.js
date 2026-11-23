// ===== js/game/ai_tactics.js – 单机与局域网 AI 共用的地图战术数据 =====
(function () {
    'use strict';

    const MAP_PROFILES = Object.freeze({
        battlefield: Object.freeze({
            lanes: [
                {
                    role: 'entry',
                    weapon: 'rifle',
                    points: [
                        { x: -18, z: -17 },
                        { x: -20, z: -10 },
                        { x: -17, z: -3 },
                        { x: -14, z: 6 },
                        { x: -10, z: 14 },
                        { x: 0, z: 17 },
                    ],
                },
                {
                    role: 'support',
                    weapon: 'odin',
                    points: [
                        { x: -16, z: -18 },
                        { x: -8, z: -13 },
                        { x: -7, z: -7 },
                        { x: -6, z: 1 },
                        { x: -1, z: 7 },
                        { x: 9, z: 10 },
                        { x: 16, z: 15 },
                    ],
                },
                {
                    role: 'marksman',
                    weapon: 'sniper',
                    points: [
                        { x: -19, z: -16 },
                        { x: -11, z: -20 },
                        { x: -4, z: -16 },
                        { x: 4, z: -11 },
                        { x: 12, z: -7 },
                        { x: 18, z: 0 },
                        { x: 17, z: 11 },
                    ],
                },
            ],
        }),
        desert: Object.freeze({
            lanes: [
                {
                    role: 'entry',
                    weapon: 'rifle',
                    points: [
                        { x: -19, z: -18 },
                        { x: -29, z: -9 },
                        { x: -25, z: 3 },
                        { x: -30, z: 14 },
                        { x: -18, z: 23 },
                        { x: -2, z: 24 },
                    ],
                },
                {
                    role: 'support',
                    weapon: 'odin',
                    points: [
                        { x: -17, z: -17 },
                        { x: -8, z: -11 },
                        { x: -1, z: -6 },
                        { x: 8, z: 0 },
                        { x: 16, z: 8 },
                        { x: 24, z: 17 },
                    ],
                },
                {
                    role: 'marksman',
                    weapon: 'sniper',
                    points: [
                        { x: -20, z: -16 },
                        { x: -13, z: -27 },
                        { x: -2, z: -23 },
                        { x: 9, z: -17 },
                        { x: 21, z: -9 },
                        { x: 30, z: 2 },
                        { x: 27, z: 16 },
                    ],
                },
            ],
        }),
        indoor_complex: Object.freeze({
            lanes: [
                {
                    role: 'entry',
                    weapon: 'rifle',
                    points: [
                        { x: -34, z: -25 },
                        { x: -25, z: -27 },
                        { x: -12, z: -26 },
                        { x: -6, z: -20 },
                        { x: -7, z: -10 },
                        { x: -4, z: 4 },
                        { x: 4, z: 6 },
                        { x: 11, z: 14 },
                        { x: 23, z: 19 },
                        { x: 31, z: 24 },
                    ],
                },
                {
                    role: 'support',
                    weapon: 'odin',
                    points: [
                        { x: -34, z: -25 },
                        { x: -31, z: -14 },
                        { x: -35, z: -4 },
                        { x: -34, z: 10 },
                        { x: -30, z: 24 },
                        { x: -18, z: 29 },
                        { x: -8, z: 24 },
                        { x: 4, z: 16 },
                        { x: 18, z: 14 },
                        { x: 30, z: 23 },
                        { x: 34, z: 25 },
                    ],
                },
                {
                    role: 'breacher',
                    weapon: 'shotgun',
                    points: [
                        { x: -34, z: -25 },
                        { x: -24, z: -30 },
                        { x: -10, z: -25 },
                        { x: 7, z: -16 },
                        { x: 16, z: -8 },
                        { x: 20, z: 8 },
                        { x: 27, z: 19 },
                        { x: 34, z: 25 },
                    ],
                },
            ],
        }),
    });

    function currentMapId() {
        if (typeof getCurrentMapId === 'function') {
            return getCurrentMapId() || 'battlefield';
        }
        return 'battlefield';
    }

    function profileFor(mapId) {
        return MAP_PROFILES[mapId] || MAP_PROFILES.battlefield;
    }

    function laneForSlot(slot, mapId) {
        const profile = profileFor(mapId || currentMapId());
        const safeSlot = Math.max(0, Number(slot) || 0);
        return safeSlot % profile.lanes.length;
    }

    function routeFor(team, slot, mapId) {
        const resolvedMap = mapId || currentMapId();
        const laneIndex = laneForSlot(slot, resolvedMap);
        const lane = profileFor(resolvedMap).lanes[laneIndex];
        const points = lane.points.map(point => ({ ...point }));
        if (team === 'red') points.reverse();
        return {
            mapId: resolvedMap,
            laneIndex,
            role: lane.role,
            points,
        };
    }

    function weaponFor(options = {}) {
        const mode = options.mode || 'team';
        const slot = Math.max(0, Number(options.slot) || 0);
        if (mode === 'survival') return slot % 4 === 3 ? 'odin' : 'rifle';
        const mapId = options.mapId || currentMapId();
        const lane = profileFor(mapId).lanes[laneForSlot(slot, mapId)];
        return lane.weapon;
    }

    function routeWaypoint(route, index) {
        if (!route?.points?.length) return null;
        const wrapped = ((index % route.points.length) + route.points.length)
            % route.points.length;
        return route.points[wrapped] || null;
    }

    window.AI_TACTICS = Object.freeze({
        profiles: MAP_PROFILES,
        currentMapId,
        profileFor,
        laneForSlot,
        routeFor,
        weaponFor,
        routeWaypoint,
    });
})();
