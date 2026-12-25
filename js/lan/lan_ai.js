// ===== js/lan/lan_ai.js – 房主客户端运行的局域网团队 AI =====

const LAN_AI_CFG = Object.freeze({
    aimTurnSpeed: 3.5,
    pitchSpeed: 6,
    aimErrorMax: 0.045,
    fireAngle: 0.11,
    reactionMin: 140,
    reactionMax: 280,
    moveInterval: 1400,
    jumpCooldown: 3500,
    stanceInterval: 3000,
    stateIntervalMs: 33,
    visionIntervalMs: 120,
    perceptionIntervalMs: 90,
    sightRange: 150,
    fovHalfAngle: 1.05,
    nearSenseRange: 2.8,
    memoryMs: 30000,
    footstepHearingRange: 12,
    gunshotHearingRange: 45,
    pathRefreshMs: 700,
    stuckWindowMs: 850,
});

const LAN_AI_WEAPON_POOL = ['rifle', 'rifle', 'sniper', 'shotgun', 'odin'];

const LAN_AI = {
    enabled: true,
    units: new Map(),
    lastStateSentAt: 0,
    lastVisionSentAt: 0,
    roundKey: '',
    rescueAssignments: new Map(),
    rescueAssignmentsAt: 0,
};
window.LAN_AI = LAN_AI;

const _lanAIRay = new THREE.Raycaster();
const _lanAIEye = new THREE.Vector3();
const _lanAITargetEye = new THREE.Vector3();
const _lanAIDir = new THREE.Vector3();
const _lanAIEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _lanAIEnd = new THREE.Vector3();
const _lanAIRandDir = new THREE.Vector3();
const _lanAIAxis = new THREE.Vector3();
const _lanAIUp = new THREE.Vector3(0, 1, 0);
const _lanAIQ1 = new THREE.Quaternion();
const _lanAIQ2 = new THREE.Quaternion();

function _lanAIIsAuthority() {
    return !!(LAN.active
        && (LAN.mode === 'team' || LAN.mode === 'survival' || LAN.mode === 'ffa' || LAN.mode === 'mutation')
        && LAN.room
        && LANNET.connected
        && (LAN.room.ownerId === LAN.selfId
            || (LAN.mode === 'mutation'
                && (LAN.phase === 'mutation_prep' || LAN.phase === 'mutation_duel')
                && LAN.mutationDriverForAI.length > 0)));
}

function _lanAICanDrive(aiId) {
    if (!_lanAIIsAuthority()) return false;
    if (LAN.mode !== 'mutation') return true;
    if (LAN.phase === 'mutation_hub') return LAN.room?.ownerId === LAN.selfId;
    return (LAN.phase === 'mutation_prep' || LAN.phase === 'mutation_duel')
        && LAN.mutationDriverForAI.includes(aiId);
}

function _lanAIState(id) {
    return LAN.playerStates.get(id) || null;
}

function _lanAICombatantsFor(unit) {
    if (LAN.mode === 'survival') return [];
    const mutation = LAN.mode === 'mutation';
    const freeForAll = LAN.mode === 'ffa' || mutation;
    if (mutation) {
        const unitState = LAN.playerStates.get(unit.id);
        if (LAN.phase !== 'mutation_duel'
            || !LAN.mutationSelf?.pairingId
            || unitState?.pairingId !== LAN.mutationSelf.pairingId) {
            return [];
        }
    }
    const result = [];
    const selfObserver = typeof window.LAN_OBSERVER_isActive === 'function'
        && window.LAN_OBSERVER_isActive();
    if (!selfObserver
        && (LAN.mode !== 'ffa' || p1.invulnUntil <= performance.now())
        && (freeForAll || p1.team !== unit.team)
        && p1.deadUntil !== Infinity
        && !p1.downed
        && p1.hp > 0) {
        result.push({
            id: LAN.selfId,
            player: p1,
            state: {
                x: p1.pos.x, y: p1.pos.y, z: p1.pos.z,
                height: p1.height,
                alive: true,
                connected: true,
                hp: p1.hp,
                armor: p1.armor,
                shotAgeMs: Math.max(0, performance.now() - (p1.lastShotTime || 0)),
            },
        });
    }
    for (const [id, player] of LAN.models) {
        if (id === unit.id) continue;
        const state = LAN.playerStates.get(id);
        if (!state
            || state.observer
            || (!freeForAll && state.team === unit.team)
            || (LAN.mode === 'ffa' && (Number(state.invulnRemain) || 0) > 0)
            || (mutation && state.pairingId !== LAN.mutationSelf?.pairingId)
            || !state.alive
            || state.downed
            || state.connected === false
            || !player.baseVisible) {
            continue;
        }
        result.push({ id, player, state });
    }
    return result;
}

function _lanAINormalizeAngle(angle) {
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
}

function _lanAIPerceptionCandidate(unit, candidate, now) {
    const player = unit.player;
    const target = candidate.player;
    const dx = target.pos.x - player.pos.x;
    const dz = target.pos.z - player.pos.z;
    const horizontal = Math.hypot(dx, dz);
    if (horizontal > LAN_AI_CFG.sightRange) return { visible: false, heard: false, distance: horizontal };

    let visible = horizontal <= LAN_AI_CFG.nearSenseRange;
    if (!visible && horizontal > 0.001) {
        const toYaw = Math.atan2(-dx, -dz);
        const fovDiff = Math.abs(_lanAINormalizeAngle(toYaw - player.yaw));
        visible = fovDiff <= LAN_AI_CFG.fovHalfAngle;
    }
    if (visible) {
        visible = _lanAICanSee(unit, {
            player: target,
        }, now);
    }

    const memory = unit.memory.get(candidate.id);
    const lastRaw = memory?.lastRawPos;
    const moved = lastRaw
        ? Math.hypot(target.pos.x - lastRaw.x, target.pos.z - lastRaw.z)
        : 0;
    const shotHeard = Number(candidate.state?.shotAgeMs) <= 220
        && horizontal <= LAN_AI_CFG.gunshotHearingRange;
    const stepHeard = moved > 0.035
        && horizontal <= LAN_AI_CFG.footstepHearingRange;
    return {
        visible,
        heard: shotHeard || stepHeard,
        heardBy: shotHeard ? 'shot' : (stepHeard ? 'step' : ''),
        distance: horizontal,
    };
}

function _lanAIUpdatePerception(unit, candidates, now) {
    if (now - (unit.lastPerceptionAt || 0) < LAN_AI_CFG.perceptionIntervalMs) {
        return unit.perception || [];
    }
    unit.lastPerceptionAt = now;
    const contacts = [];
    const seenIds = new Set();

    for (const candidate of candidates) {
        const observed = _lanAIPerceptionCandidate(unit, candidate, now);
        let memory = unit.memory.get(candidate.id);
        if (!memory) {
            memory = {
                id: candidate.id,
                lastSeenAt: 0,
                lastHeardAt: 0,
                lastKnownPos: null,
                lastRawPos: null,
                visible: false,
            };
            unit.memory.set(candidate.id, memory);
        }

        const rawPos = candidate.player?.pos;
        if (observed.visible && rawPos) {
            memory.lastSeenAt = now;
            memory.lastKnownPos = { x: rawPos.x, y: rawPos.y, z: rawPos.z };
            for (const ally of LAN_AI.units.values()) {
                if (ally === unit || ally.team !== unit.team) continue;
                if (Math.hypot(
                    ally.player.pos.x - unit.player.pos.x,
                    ally.player.pos.z - unit.player.pos.z
                ) > 28) {
                    continue;
                }
                let shared = ally.memory.get(candidate.id);
                if (!shared) {
                    shared = {
                        id: candidate.id,
                        lastSeenAt: 0,
                        lastHeardAt: 0,
                        lastKnownPos: null,
                        lastRawPos: null,
                        visible: false,
                    };
                    ally.memory.set(candidate.id, shared);
                }
                if (shared.lastSeenAt < now - 350) {
                    shared.lastHeardAt = now;
                    shared.lastKnownPos = {
                        x: rawPos.x + (Math.random() - 0.5) * 0.8,
                        y: rawPos.y,
                        z: rawPos.z + (Math.random() - 0.5) * 0.8,
                    };
                }
            }
        } else if (observed.heard && rawPos) {
            const errorRadius = observed.heardBy === 'shot'
                ? Math.min(5.5, observed.distance * 0.08)
                : 1.2;
            const angle = Math.random() * Math.PI * 2;
            memory.lastHeardAt = now;
            memory.lastKnownPos = {
                x: rawPos.x + Math.cos(angle) * errorRadius,
                y: rawPos.y,
                z: rawPos.z + Math.sin(angle) * errorRadius,
            };
        }
        if (rawPos) memory.lastRawPos = { x: rawPos.x, y: rawPos.y, z: rawPos.z };
        memory.visible = observed.visible;

        const lastContactAt = Math.max(memory.lastSeenAt, memory.lastHeardAt);
        if (lastContactAt <= 0 || now - lastContactAt > LAN_AI_CFG.memoryMs) {
            if (!observed.visible) {
                unit.memory.delete(candidate.id);
                continue;
            }
        }
        if (!observed.visible && !memory.lastKnownPos) continue;

        seenIds.add(candidate.id);
        contacts.push({
            id: candidate.id,
            player: candidate.player,
            state: candidate.state,
            visible: observed.visible,
            distance: observed.distance,
            lastKnownPos: memory.lastKnownPos
                ? { ...memory.lastKnownPos }
                : null,
            lastContactAt,
        });
    }

    for (const id of Array.from(unit.memory.keys())) {
        if (!seenIds.has(id)) {
            const memory = unit.memory.get(id);
            if (!memory || now - Math.max(memory.lastSeenAt, memory.lastHeardAt) > LAN_AI_CFG.memoryMs) {
                unit.memory.delete(id);
            }
        }
    }
    unit.perception = contacts;
    return contacts;
}

function _lanAISelectTarget(unit, now) {
    if (LAN.mode === 'survival') {
        const zombies = typeof getAllZombies === 'function' ? getAllZombies().slice() : [];
        if (typeof PlayerZombie !== 'undefined'
            && PlayerZombie.active
            && !PlayerZombie.active.dead) {
            zombies.push(PlayerZombie.active);
        }
        let bestZombie = null;
        let bestDistance = Infinity;
        for (const zombie of zombies) {
            if (!zombie?.alive) continue;
            const dx = zombie.pos.x - unit.player.pos.x;
            const dz = zombie.pos.z - unit.player.pos.z;
            const distance = dx * dx + dz * dz;
            if (distance < bestDistance) {
                bestDistance = distance;
                bestZombie = zombie;
            }
        }
        if (!bestZombie) {
            unit.targetId = null;
            unit.target = null;
            return null;
        }
        unit.targetId = bestZombie.netId || bestZombie;
        unit.target = {
            id: unit.targetId,
            zombie: bestZombie,
            player: bestZombie,
            state: { alive: true, connected: true },
            visible: true,
            distance: Math.sqrt(bestDistance),
            lastKnownPos: {
                x: bestZombie.pos.x,
                y: bestZombie.pos.y,
                z: bestZombie.pos.z,
            },
            lastContactAt: now,
        };
        return unit.target;
    }

    const candidates = _lanAICombatantsFor(unit);
    if (candidates.length === 0) {
        unit.memory.clear();
        unit.perception = [];
        unit.targetId = null;
        unit.target = null;
        return null;
    }
    const contacts = _lanAIUpdatePerception(unit, candidates, now);
    let best = null;
    let bestScore = -Infinity;
    for (const contact of contacts) {
        const age = Math.max(0, now - contact.lastContactAt);
        let score = contact.visible
            ? 1000 - contact.distance * 2
            : 250 - age * 0.035 - contact.distance * 0.6;
        if (contact.id === unit.targetId) score += 65;
        if (contact.visible && contact.state?.hp > 0) {
            score += Math.max(0, 80 - contact.state.hp) * 0.4;
        }
        if (score > bestScore) {
            bestScore = score;
            best = contact;
        }
    }
    unit.target = best;
    unit.targetId = best?.id || null;
    return best;
}

function _lanAIIsCombatActive() {
    if (LAN.mode === 'survival') {
        return typeof window.LAN_SURVIVAL_STATE !== 'undefined'
            && window.LAN_SURVIVAL_STATE.active
            && window.LAN_SURVIVAL_STATE.phase === 'wave';
    }
    return LAN.phase === 'round'
        || LAN.phase === 'ffa'
        || LAN.phase === 'mutation_duel';
}

function _lanAISmokeBlocksSight(eye, targetEye, now) {
    if (typeof activeSmokes === 'undefined' || !Array.isArray(activeSmokes)
        || typeof SMOKE === 'undefined') {
        return false;
    }
    const eyeX = eye.x;
    const eyeY = eye.y;
    const eyeZ = eye.z;
    const dirX = targetEye.x - eyeX;
    const dirY = targetEye.y - eyeY;
    const dirZ = targetEye.z - eyeZ;

    for (const smoke of activeSmokes) {
        if (!smoke?.pos) continue;
        let scale = 1;
        let centerY = smoke.pos.y + SMOKE.centerHeight;
        if (smoke.state === 'expanding') {
            const progress = Math.max(0, Math.min(
                1,
                (now - (Number(smoke.expandStart) || 0)) / Math.max(1, SMOKE.growMs)
            ));
            if (progress <= 0) continue;
            const eased = 1 - Math.pow(1 - progress, 3);
            scale = 0.04 + eased * 0.96;
            const startY = smoke.pos.y + SMOKE.radius * 0.3;
            const endY = smoke.pos.y + SMOKE.centerHeight;
            centerY = startY + (endY - startY) * eased;
        } else if (smoke.state === 'active') {
            if (Number(smoke.doneAt) > 0 && now >= smoke.doneAt) continue;
            scale = 1 + Math.sin(now * 0.0013) * 0.018;
            centerY += Math.sin(now * 0.0009) * 0.18;
        } else {
            continue;
        }

        const radiusXZ = Math.max(0.01, SMOKE.radius * scale);
        const radiusY = Math.max(0.01, SMOKE.verticalRadius * scale);
        const ox = (eyeX - smoke.pos.x) / radiusXZ;
        const oy = (eyeY - centerY) / radiusY;
        const oz = (eyeZ - smoke.pos.z) / radiusXZ;
        if (ox * ox + oy * oy + oz * oz <= 1) return true;

        const dx = dirX / radiusXZ;
        const dy = dirY / radiusY;
        const dz = dirZ / radiusXZ;
        const a = dx * dx + dy * dy + dz * dz;
        if (a <= 0.000001) continue;
        const b = 2 * (ox * dx + oy * dy + oz * dz);
        const c = ox * ox + oy * oy + oz * oz - 1;
        const discriminant = b * b - 4 * a * c;
        if (discriminant < 0) continue;
        const root = Math.sqrt(discriminant);
        const near = (-b - root) / (2 * a);
        const far = (-b + root) / (2 * a);
        if ((near >= 0 && near <= 1) || (far >= 0 && far <= 1)) return true;
    }
    return false;
}

function _lanAICanSee(unit, target, now) {
    if (!target) return false;

    _lanAIEye.set(
        unit.player.pos.x,
        unit.player.pos.y + unit.player.eyeH,
        unit.player.pos.z
    );
    _lanAITargetEye.set(
        target.player.pos.x,
        target.player.pos.y + target.player.eyeH * 0.88,
        target.player.pos.z
    );
    _lanAIDir.copy(_lanAITargetEye).sub(_lanAIEye);
    const distance = _lanAIDir.length();
    if (distance < 0.5) {
        unit.lastVisibilityResult = true;
        return true;
    }
    if (_lanAISmokeBlocksSight(_lanAIEye, _lanAITargetEye, now)) {
        unit.lastVisibilityResult = false;
        return false;
    }
    _lanAIDir.normalize();
    _lanAIRay.set(_lanAIEye, _lanAIDir);
    _lanAIRay.near = 0;
    _lanAIRay.far = distance;
    const hits = _lanAIRay.intersectObjects(getShotTargets(), false);
    const visible = !(hits.length > 0 && hits[0].distance < distance - 0.3);
    unit.lastVisibilityResult = visible;
    return visible;
}

function _lanAISetWeapon(unit, key, now) {
    const weapon = WEAPONS[key] ? key : 'rifle';
    const config = WEAPONS[weapon];
    const player = unit.player;
    if (player.reloadEnd > now
        && LAN.mode === 'survival'
        && typeof window.LANNET?.send === 'function') {
        window.LANNET.send({
            type: 'survivalReloadCancel',
            attackerId: unit.id,
        });
    }
    _lanInstallSimpleWeapon(player, weapon);
    player.weaponKey = weapon;
    player.primaryWeaponKey = weapon;
    player.weapon = config;
    player.isMelee = false;
    player.isSmoke = false;
    player.isFlash = false;
    player.isMedkit = false;
    player.ammo = config.mag;
    player.reserve = LAN.mode === 'survival'
        ? Infinity
        : config.startReserve;
    player.reloadEnd = 0;
    player.nextShot = now;
    player.boltEnd = 0;
    player.aiming = false;
    player.aimStage = 0;
    player.equipEnd = 0;
    unit.weaponKey = weapon;
}

function _lanAIResetUnit(unit, state, now) {
    const directSpawnMode = LAN.mode === 'ffa' || LAN.mode === 'mutation';
    const spawn = directSpawnMode
        && Number.isFinite(Number(state.spawnX))
        && Number.isFinite(Number(state.spawnZ))
        ? {
            x: Number(state.spawnX),
            y: Number(state.spawnY) || 0,
            z: Number(state.spawnZ),
            yaw: Number(state.spawnYaw) || 0,
        }
        : (typeof _lanGetSpawn === 'function'
            ? { ..._lanGetSpawn(unit.team, state.spawnSlot || 0), y: null }
            : { x: 0, y: null, z: 0, yaw: 0 });
    const spawnY = directSpawnMode && spawn.y !== null && LAN.mapId !== 'desert'
        ? spawn.y
        : terrainGroundAt(spawn.x, spawn.z);
    unit.player.pos.set(spawn.x, spawnY, spawn.z);
    unit.player.prevY = unit.player.pos.y;
    unit.player.yaw = spawn.yaw;
    unit.player.pitch = 0;
    unit.player.vy = 0;
    unit.player.onGround = true;
    unit.player.height = HEIGHT_STAND;
    unit.player.eyeH = EYE_STAND;
    unit.player.deadUntil = 0;
    unit.player.baseVisible = true;
    unit.player.hp = state.hp || 100;
    _lanAISetWeapon(
        unit,
        LAN_AI_WEAPON_POOL[Math.floor(Math.random() * LAN_AI_WEAPON_POOL.length)],
        now
    );

    unit.round = LAN.round;
    unit.spawn = { x: spawn.x, y: spawnY, z: spawn.z, yaw: spawn.yaw };
    unit.targetId = null;
    unit.target = null;
    unit.memory = new Map();
    unit.perception = [];
    unit.lastPerceptionAt = 0;
    unit.lastVisibleTargetId = null;
    unit.reactionDeadline = 0;
    unit.burstRemaining = 0;
    unit.burstPauseUntil = 0;
    unit.nextStrafeAt = now + 500;
    unit.strafeDir = Math.random() < 0.5 ? -1 : 1;
    unit.prepGoal = null;
    unit.nextPrepGoalAt = 0;
    unit.navGoal = null;
    unit.navPath = [];
    unit.navPathIndex = 0;
    unit.nextPathRefreshAt = 0;
    unit.lastStuckPos = { x: unit.player.pos.x, z: unit.player.pos.z };
    unit.lastStuckAt = now;
    unit.forceStrafeUntil = 0;
    unit.forceStrafeDir = 1;
    unit.escapeGoal = null;
    unit.escapeUntil = 0;
    unit.nextEscapeAttemptAt = 0;
    unit.coverGoal = null;
    unit.coverUntil = 0;
    unit.nextLowHpCoverAt = 0;
    unit.brainState = 'patrol';
    unit.rescueTargetId = null;
    unit.rescueCommitted = false;
    unit.rescueNextStartAt = 0;
    unit.rescueTarget = null;
    unit.nextMoveChange = now + 500;
    unit.nextJumpAt = now + 3000;
    unit.nextJitterAt = now;
    unit.nextShotReady = now;
    unit.lastSeenAt = 0;
    unit.aimJitterYaw = 0;
    unit.aimJitterPitch = 0;
    unit.stance = 'stand';
    unit.stanceUntil = now + 1500;
}

function _lanAIEnsureUnit(state, now) {
    const player = LAN.models.get(state.id);
    if (!player) return null;
    let unit = LAN_AI.units.get(state.id);
    if (!unit || unit.player !== player) {
        unit = {
            id: state.id,
            player,
            team: state.team,
            round: -1,
            targetId: null,
            target: null,
        };
        LAN_AI.units.set(state.id, unit);
        player._lanAI = true;
    }
    unit.team = state.team;
    if (unit.round !== LAN.round) {
        _lanAIResetUnit(unit, state, now);
    }
    return unit;
}

function _lanAIReload(unit, now) {
    const player = unit.player;
    const weapon = player.weapon;
    if (!weapon || player.reloadEnd > 0
        || player.ammo >= weapon.mag
        || player.reserve <= 0) {
        return;
    }
    player.reloadEnd = now + weapon.reloadMs;
    if (LAN.mode === 'survival' && typeof window.LANNET?.send === 'function') {
        window.LANNET.send({
            type: 'survivalReloadStart',
            weapon: weapon.key,
            attackerId: unit.id,
        });
    }
}

function _lanAICompleteReload(unit, now) {
    const player = unit.player;
    const weapon = player.weapon;
    if (!weapon || player.reloadEnd <= 0 || now < player.reloadEnd) return;
    const amount = Math.min(weapon.mag - player.ammo, player.reserve);
    player.ammo += amount;
    player.reserve -= amount;
    player.reloadEnd = 0;
    if (LAN.mode === 'survival' && typeof window.LANNET?.send === 'function') {
        window.LANNET.send({
            type: 'survivalReloadComplete',
            weapon: weapon.key,
            attackerId: unit.id,
        });
    }
}

function _lanAIPlayerById(id) {
    if (id === LAN.selfId) return typeof p1 !== 'undefined' ? p1 : null;
    return LAN.models.get(id) || null;
}

function _lanAIRescuePathDistance(unit, target) {
    if (!unit || !target) return Infinity;
    const path = window.LAN_AI_NAV?.findPath?.(
        { x: unit.player.pos.x, z: unit.player.pos.z },
        { x: target.pos.x, z: target.pos.z }
    );
    if (Array.isArray(path) && path.length > 0) {
        let total = 0;
        let previous = { x: unit.player.pos.x, z: unit.player.pos.z };
        for (const point of path) {
            total += Math.hypot(point.x - previous.x, point.z - previous.z);
            previous = point;
        }
        return total + Math.hypot(target.pos.x - previous.x, target.pos.z - previous.z);
    }
    return Math.hypot(target.pos.x - unit.player.pos.x, target.pos.z - unit.player.pos.z);
}

function _lanAIRefreshRescueAssignments(now) {
    const assignments = LAN_AI.rescueAssignments;
    if (LAN.mode !== 'survival'
        || window.LAN_SURVIVAL_STATE?.phase !== 'prep') {
        assignments.clear();
        return;
    }

    const humanActiveTargets = new Set();
    const activeRescue = window.LAN_SURVIVAL_STATE?.activeRescue;
    if (activeRescue && activeRescue.rescuerId === LAN.selfId) {
        humanActiveTargets.add(activeRescue.targetId);
    }
    for (const rescue of window.LAN_SURVIVAL_STATE?.remoteRescues?.values?.() || []) {
        if (!LAN.playerStates.get(rescue.rescuerId)?.isAI) {
            humanActiveTargets.add(rescue.targetId);
        }
    }
    const liveTargets = new Set();
    for (const [id, state] of LAN.playerStates) {
        if (state?.downed && state.connected !== false) liveTargets.add(id);
    }

    const usedTargets = new Set();
    const usedUnits = new Set();
    for (const [unitId, targetId] of Array.from(assignments.entries())) {
        const unit = LAN_AI.units.get(unitId);
        const unitState = LAN.playerStates.get(unitId);
        if (!unit || !unitState?.alive || unitState.downed
            || !liveTargets.has(targetId)
            || humanActiveTargets.has(targetId)
            || usedTargets.has(targetId)) {
            assignments.delete(unitId);
            continue;
        }
        usedTargets.add(targetId);
        usedUnits.add(unitId);
    }

    const pairs = [];
    for (const [unitId, unit] of LAN_AI.units) {
        const unitState = LAN.playerStates.get(unitId);
        if (!unit || !unitState?.alive || unitState.downed || usedUnits.has(unitId)) continue;
        for (const targetId of liveTargets) {
            if (targetId === unitId || usedTargets.has(targetId)
                || humanActiveTargets.has(targetId)) continue;
            const target = _lanAIPlayerById(targetId);
            if (!target) continue;
            pairs.push({
                unitId,
                targetId,
                distance: _lanAIRescuePathDistance(unit, target),
            });
        }
    }
    pairs.sort((a, b) => a.distance - b.distance);
    for (const pair of pairs) {
        if (usedUnits.has(pair.unitId) || usedTargets.has(pair.targetId)) continue;
        assignments.set(pair.unitId, pair.targetId);
        usedUnits.add(pair.unitId);
        usedTargets.add(pair.targetId);
    }
}

function _lanAIRescueTargetForUnit(unit) {
    const targetId = LAN_AI.rescueAssignments.get(unit.id);
    if (!targetId) return null;
    const state = LAN.playerStates.get(targetId);
    const player = _lanAIPlayerById(targetId);
    if (!state?.downed || state.connected === false || !player) {
        LAN_AI.rescueAssignments.delete(unit.id);
        return null;
    }
    return { id: targetId, state, player };
}

function _lanAIActiveRescue(unit) {
    if (!unit) return null;
    const remote = window.LAN_SURVIVAL_STATE?.remoteRescues?.get?.(unit.id);
    if (remote) return remote;
    const local = window.LAN_SURVIVAL_STATE?.activeRescue;
    return local?.rescuerId === unit.id ? local : null;
}

function _lanAICancelRescue(unit, notifyServer = true) {
    if (!unit) return;
    const hadRescue = !!unit.rescueCommitted;
    if (hadRescue && notifyServer
        && LAN.mode === 'survival'
        && window.LANNET?.connected
        && typeof window.LANNET?.send === 'function') {
        window.LANNET.send({
            type: 'survivalRescueCancel',
            rescuerId: unit.id,
        });
    }
    unit.rescueCommitted = false;
    unit.rescueTargetId = null;
    unit.rescueTarget = null;
    unit.rescueNextStartAt = 0;
    LAN_AI.rescueAssignments.delete(unit.id);
}

function _lanAIStartRescue(unit, target, now) {
    unit.rescueCommitted = true;
    unit.rescueTargetId = target.id;
    unit.rescueTarget = target;
    unit.rescueNextStartAt = now + 1200;
    window.LANNET?.send?.({
        type: 'survivalRescueStart',
        targetId: target.id,
        rescuerId: unit.id,
    });
}

function _lanAIFire(unit, now) {
    const player = unit.player;
    const target = unit.target;
    const weapon = player.weapon;
    if (!target || !weapon || !_lanAIIsCombatActive()) return;
    if (now < player.nextShot || player.reloadEnd > now) return;

    if (player.ammo <= 0) {
        player.nextShot = now + 250;
        _lanAIReload(unit, now);
        return;
    }

    player.ammo--;
    const interval = typeof _computeFireInterval === 'function'
        ? _computeFireInterval(player, weapon, now)
        : weapon.fireMs;
    player.nextShot = now + interval;
    player.lastShotTime = now;

    const sound = weapon.key === 'sniper' ? 'sniper'
        : weapon.key === 'shotgun' ? 'shotgun'
        : weapon.key === 'odin' ? 'odin' : 'rifle';
    if (typeof emitWorldSound === 'function') {
        emitWorldSound(sound, player.pos.x, player.pos.y + player.eyeH, player.pos.z, false);
    }

    _lanAIEye.set(player.pos.x, player.pos.y + player.eyeH, player.pos.z);
    _lanAIEuler.set(player.pitch, player.yaw, 0, 'YXZ');
    _lanAIDir.set(0, 0, -1).applyEuler(_lanAIEuler);
    const pellets = Math.max(1, weapon.pellets || 1);
    const spread = typeof _getEffectiveWeaponSpread === 'function'
        ? _getEffectiveWeaponSpread(player)
        : (weapon.spread || 0);
    const hitRange = typeof _weaponHitRange === 'function'
        ? _weaponHitRange(weapon)
        : (weapon.key === 'sniper' ? 300 : 150);
    const survivalShotId = LAN.mode === 'survival'
        && typeof window.LAN_SURVIVAL_sendShot === 'function'
        ? window.LAN_SURVIVAL_sendShot(weapon.key, 'light', unit.id)
        : null;
    const targets = prepareShotTargets();
    const meshToPlayer = new Map();
    const meshToZombie = new Map();
    const enemies = _lanAICombatantsFor(unit);
    for (const enemy of enemies) {
        for (const mesh of getPlayerHitMeshes(enemy.player)) {
            if (!mesh) continue;
            mesh.userData.lanPlayerRef = enemy.player;
            targets.push(mesh);
            meshToPlayer.set(mesh, enemy);
        }
    }
    if (LAN.mode === 'survival') {
        const zombies = typeof getAllZombies === 'function' ? getAllZombies().slice() : [];
        if (typeof PlayerZombie !== 'undefined'
            && PlayerZombie.active
            && !PlayerZombie.active.dead) {
            zombies.push(PlayerZombie.active);
        }
        for (const zombie of zombies) {
            if (!zombie?.alive) continue;
            for (const mesh of zombie.hitMeshes || []) {
                if (!mesh) continue;
                mesh.userData.lanZombieRef = zombie;
                targets.push(mesh);
                meshToZombie.set(mesh, zombie);
            }
        }
    }

    const hitsToSend = [];
    const impactsToSend = [];
    const pierced = new Set();
    let firstEnd = null;

    for (let pellet = 0; pellet < pellets; pellet++) {
        _lanAIRandDir.copy(_lanAIDir);
        if (spread > 0) {
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(1 - Math.random() * (1 - Math.cos(spread)));
            _lanAIAxis.crossVectors(_lanAIDir, _lanAIUp).normalize();
            if (_lanAIAxis.length() < 0.01) _lanAIAxis.set(1, 0, 0);
            _lanAIQ1.setFromAxisAngle(_lanAIAxis, phi);
            _lanAIQ2.setFromAxisAngle(_lanAIDir, theta);
            _lanAIRandDir.applyQuaternion(_lanAIQ1).applyQuaternion(_lanAIQ2);
        }
        _lanAIRay.set(_lanAIEye, _lanAIRandDir);
        _lanAIRay.near = 0;
        _lanAIRay.far = hitRange;
        const intersections = _lanAIRay.intersectObjects(targets, false);
        _lanAIEnd.copy(_lanAIEye).addScaledVector(_lanAIRandDir, hitRange);
        let pierceLeft = weapon.pierce || 0;
        const hitZombies = new Set();

        for (const hit of intersections) {
            _lanAIEnd.copy(hit.point);
            const enemy = meshToPlayer.get(hit.object) || hit.object.userData.lanPlayerRef;
            if (enemy) {
                if (!enemy.state.alive
                    || enemy.state.connected === false
                    || pierced.has(enemy.id)) {
                    continue;
                }
                pierced.add(enemy.id);
                const part = hit.object.userData.part || 'body';
                hitsToSend.push({
                    targetId: enemy.id,
                    part,
                    distance: Number(hit.distance.toFixed(2)),
                });
                if (typeof spawnSparks === 'function') spawnSparks(hit.point, 0xff5040);
                if (pierceLeft > 0) {
                    pierceLeft--;
                    continue;
                }
                break;
            }

            const zombie = meshToZombie.get(hit.object) || hit.object.userData.lanZombieRef;
            if (zombie?.alive) {
                if (hitZombies.has(zombie)) continue;
                hitZombies.add(zombie);
                const rawPart = hit.object.userData.part || '';
                const part = rawPart.includes('head') ? 'head'
                    : rawPart.includes('leg') ? 'leg' : 'body';
                if (typeof window.LAN_SURVIVAL_handleZombieHit === 'function') {
                    window.LAN_SURVIVAL_handleZombieHit(
                        zombie, 0, part, hit.point, unit.id,
                        survivalShotId, weapon.key, hit.distance
                    );
                }
                if (typeof spawnSparks === 'function') {
                    spawnSparks(hit.point, part === 'head' ? 0xffd24a : 0xff5040);
                }
                if (pierceLeft > 0) {
                    pierceLeft--;
                    continue;
                }
                break;
            }

            if (hit.object.userData.barrelRef) {
                if (typeof spawnSparks === 'function') spawnSparks(hit.point, 0xff5040);
                break;
            }
            if (typeof spawnSparks === 'function') spawnSparks(hit.point, 0xffd28a);
            if (typeof spawnBulletHole === 'function'
                && typeof getHitWorldNormal === 'function') {
                const normal = getHitWorldNormal(hit);
                spawnBulletHole(hit.point, normal);
                impactsToSend.push({
                    x: hit.point.x,
                    y: hit.point.y,
                    z: hit.point.z,
                    nx: normal.x,
                    ny: normal.y,
                    nz: normal.z,
                });
            }
            break;
        }

        if (pellet === 0) {
            firstEnd = _lanAIEnd.clone();
            if (typeof spawnTracer === 'function') {
                spawnTracer(_lanAIEye.clone(), firstEnd);
            }
        }
    }

    LANNET.send({
        type: 'lanAIShot',
        attackerId: unit.id,
        weapon: weapon.key,
        hits: hitsToSend.slice(0, 16),
        impacts: impactsToSend.slice(0, 24),
        visual: firstEnd ? {
            sx: _lanAIEye.x, sy: _lanAIEye.y, sz: _lanAIEye.z,
            ex: firstEnd.x, ey: firstEnd.y, ez: firstEnd.z,
        } : null,
    });
}

function _lanAIApplyPhysics(unit, dt) {
    const player = unit.player;
    player.prevY = player.pos.y;
    player.vy -= GRAV * dt;
    player.pos.y += player.vy * dt;
    player._vyBeforeLand = player.vy;
    if (typeof collideWorld === 'function') collideWorld(player);
    const ground = terrainGroundAt(player.pos.x, player.pos.z);
    if (player.pos.y < ground) {
        player.pos.y = ground;
        player.vy = 0;
        player.onGround = true;
    }

    for (const other of LAN_AI.units.values()) {
        if (other === unit || other.team !== unit.team) continue;
        const ox = player.pos.x - other.player.pos.x;
        const oz = player.pos.z - other.player.pos.z;
        const d2 = ox * ox + oz * oz;
        if (d2 > 1e-6 && d2 < 0.64) {
            const d = Math.sqrt(d2);
            const push = (0.8 - d) * 0.5;
            const nextX = player.pos.x + ox / d * push;
            const nextZ = player.pos.z + oz / d * push;
            const nav = window.LAN_AI_NAV;
            if (!nav?.isWalkable || nav.isWalkable(
                nextX,
                nextZ,
                nav.clearance || 0.52,
                player.pos.y
            )) {
                player.pos.x = nextX;
                player.pos.z = nextZ;
            }
        }
    }
}

function _lanAISyncVisual(unit) {
    const player = unit.player;
    if (typeof window.LAN_SHARINGAN_isRemoteFrozen === 'function'
        && window.LAN_SHARINGAN_isRemoteFrozen(unit.id)) {
        return;
    }
    player.mesh.position.copy(player.pos);
    player.mesh.rotation.y = player.yaw;
    player.mesh.scale.y = player.height / HEIGHT_STAND;
    player._netTargetPos.copy(player.pos);
    player._netTargetYaw = player.yaw;
    player._netTargetPitch = player.pitch;
    player._netTargetHeight = player.height;
}

function _lanAISetGoal(unit, goal, now, force = false) {
    if (!goal) return;
    const changed = !unit.navGoal
        || Math.hypot(unit.navGoal.x - goal.x, unit.navGoal.z - goal.z) > 1.1;
    if (!force && now < unit.nextPathRefreshAt) return;
    if (!force && !changed) return;
    unit.navGoal = { x: goal.x, y: goal.y, z: goal.z };
    unit.nextPathRefreshAt = now + LAN_AI_CFG.pathRefreshMs;
    unit.navPath = window.LAN_AI_NAV?.findPath(unit.player.pos, goal) || [];
    unit.navPathIndex = 0;
}

function _lanAIFindEscapeGoal(unit, dirX, dirZ, now) {
    const player = unit.player;
    const nav = window.LAN_AI_NAV;
    let dx = Number(dirX) || 0;
    let dz = Number(dirZ) || 0;
    let length = Math.hypot(dx, dz);
    if (length < 0.01) {
        dx = -Math.sin(player.yaw);
        dz = -Math.cos(player.yaw);
        length = 1;
    }
    dx /= length;
    dz /= length;
    const pref = unit.forceStrafeDir >= 0 ? 1 : -1;
    const sideX = -dz * pref;
    const sideZ = dx * pref;
    const backX = -dx;
    const backZ = -dz;
    const diagonalLength = Math.hypot(backX + sideX * 0.7, backZ + sideZ * 0.7) || 1;
    const directions = [
        [sideX, sideZ],
        [-sideX, -sideZ],
        [backX, backZ],
        [(backX + sideX * 0.7) / diagonalLength, (backZ + sideZ * 0.7) / diagonalLength],
        [(backX - sideX * 0.7) / diagonalLength, (backZ - sideZ * 0.7) / diagonalLength],
    ];
    if (!nav?.isWalkable) {
        const distance = 1.1;
        return {
            x: player.pos.x + backX * distance,
            y: player.pos.y,
            z: player.pos.z + backZ * distance,
            until: now + 900,
        };
    }
    const clearance = nav.clearance || 0.52;
    for (const distance of [1.35, 0.9, 0.55]) {
        for (const [ux, uz] of directions) {
            const midX = player.pos.x + ux * distance * 0.55;
            const midZ = player.pos.z + uz * distance * 0.55;
            const endX = player.pos.x + ux * distance;
            const endZ = player.pos.z + uz * distance;
            if (!nav.isWalkable(midX, midZ, 0.44, player.pos.y)
                || !nav.isWalkable(endX, endZ, clearance, player.pos.y)) {
                continue;
            }
            return {
                x: endX,
                y: player.pos.y,
                z: endZ,
                until: now + 900,
            };
        }
    }
    return null;
}

function _lanAIBeginEscape(unit, dirX, dirZ, now) {
    unit.forceStrafeDir *= -1;
    const escape = _lanAIFindEscapeGoal(unit, dirX, dirZ, now);
    unit.escapeGoal = escape;
    unit.escapeUntil = escape ? escape.until : 0;
    unit.navPath = [];
    unit.navPathIndex = 0;
    unit.nextPathRefreshAt = 0;
    return !!escape;
}

function _lanAIMoveTowardGoal(unit, goal, dt, speed, now, faceMovement = false) {
    if (!goal) return { moved: false, dirX: 0, dirZ: 0 };
    let waypoint = null;
    const escaping = unit.escapeGoal && now < unit.escapeUntil;
    if (escaping) {
        waypoint = unit.escapeGoal;
        if (Math.hypot(
            waypoint.x - unit.player.pos.x,
            waypoint.z - unit.player.pos.z
        ) < 0.2) {
            unit.escapeGoal = null;
            unit.escapeUntil = 0;
            unit.nextPathRefreshAt = 0;
            return { moved: false, dirX: 0, dirZ: 0 };
        }
    } else {
        if (unit.escapeGoal) {
            unit.escapeGoal = null;
            unit.escapeUntil = 0;
            unit.navPath = [];
            unit.navPathIndex = 0;
            unit.nextPathRefreshAt = 0;
        }
        _lanAISetGoal(unit, goal, now);
        while (unit.navPathIndex < unit.navPath.length) {
            const node = unit.navPath[unit.navPathIndex];
            if (Math.hypot(
                node.x - unit.player.pos.x,
                node.z - unit.player.pos.z
            ) > 0.24) break;
            unit.navPathIndex++;
        }
        waypoint = unit.navPath[unit.navPathIndex] || null;
        if (!waypoint && !window.LAN_AI_NAV) waypoint = goal;
        if (!waypoint) {
            if (now >= (unit.nextEscapeAttemptAt || 0)) {
                unit.nextEscapeAttemptAt = now + 500;
                const goalDx = goal.x - unit.player.pos.x;
                const goalDz = goal.z - unit.player.pos.z;
                _lanAIBeginEscape(unit, goalDx, goalDz, now);
            }
            return { moved: false, dirX: 0, dirZ: 0 };
        }
    }
    let dx = waypoint.x - unit.player.pos.x;
    let dz = waypoint.z - unit.player.pos.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.05) return { moved: false, dirX: 0, dirZ: 0 };
    dx /= length;
    dz /= length;

    const maxStep = speed * dt;
    unit.player.pos.x += dx * maxStep;
    unit.player.pos.z += dz * maxStep;
    if (faceMovement) {
        const moveYaw = Math.atan2(-dx, -dz);
        const diff = _lanAINormalizeAngle(moveYaw - unit.player.yaw);
        const maxTurn = LAN_AI_CFG.aimTurnSpeed * dt;
        unit.player.yaw += Math.max(-maxTurn, Math.min(maxTurn, diff));
    }

    if (now - unit.lastStuckAt >= LAN_AI_CFG.stuckWindowMs) {
        const moved = Math.hypot(
            unit.player.pos.x - unit.lastStuckPos.x,
            unit.player.pos.z - unit.lastStuckPos.z
        );
        if (moved < 0.18) {
            _lanAIBeginEscape(unit, dx, dz, now);
        }
        unit.lastStuckPos = { x: unit.player.pos.x, z: unit.player.pos.z };
        unit.lastStuckAt = now;
    }
    return { moved: true, dirX: dx, dirZ: dz };
}

function _lanAIPrepTick(unit, dt, now) {
    const player = unit.player;
    if (player.weapon && player.ammo < player.weapon.mag * 0.5) {
        _lanAIReload(unit, now);
    }
    player.aiming = false;
    player.aimStage = 0;
    unit.targetId = null;
    unit.target = null;
    unit.memory.clear();
    unit.perception.length = 0;
    unit.brainState = 'prep-patrol';

    if (now - LAN_AI.rescueAssignmentsAt >= 250) {
        LAN_AI.rescueAssignmentsAt = now;
        _lanAIRefreshRescueAssignments(now);
    }
    const rescueTarget = _lanAIRescueTargetForUnit(unit);
    if (rescueTarget) {
        unit.brainState = 'prep-rescue';
        const dx = rescueTarget.player.pos.x - player.pos.x;
        const dz = rescueTarget.player.pos.z - player.pos.z;
        const distance = Math.hypot(dx, dz);
        const verticalDistance = Math.abs(rescueTarget.player.pos.y - player.pos.y);
        const rescueReach = 1.9;

        if (distance > rescueReach) {
            if (unit.rescueCommitted) _lanAICancelRescue(unit);
            const speed = SPEED * (player.weapon?.speedMul || 1) * 1.05;
            _lanAIMoveTowardGoal(unit, rescueTarget.player.pos, dt, speed, now, true);
            const standK = Math.min(1, dt * 10);
            player.height += (HEIGHT_STAND - player.height) * standK;
            player.eyeH += (stanceEye(HEIGHT_STAND) - player.eyeH) * standK;
            player.pitch += (0 - player.pitch) * Math.min(1, dt * 5);
            _lanAIApplyPhysics(unit, dt);
            _lanAISyncVisual(unit);
            return;
        }

        unit.navGoal = null;
        unit.navPath = [];
        unit.navPathIndex = 0;
        unit.nextPathRefreshAt = 0;

        const wantYaw = distance > 0.05 ? Math.atan2(-dx, -dz) : player.yaw;
        const yawDiff = _lanAINormalizeAngle(wantYaw - player.yaw);
        const maxTurn = LAN_AI_CFG.aimTurnSpeed * dt;
        player.yaw += Math.max(-maxTurn, Math.min(maxTurn, yawDiff));
        player.pitch += (0.16 - player.pitch) * Math.min(1, dt * 6);
        const crouchK = Math.min(1, dt * 10);
        player.height += (HEIGHT_CROUCH - player.height) * crouchK;
        player.eyeH += (stanceEye(HEIGHT_CROUCH) - player.eyeH) * crouchK;
        player.aiming = false;
        player.aimStage = 0;

        const activeRescue = _lanAIActiveRescue(unit);
        if (!activeRescue
            && verticalDistance <= 1.2
            && now >= (unit.rescueNextStartAt || 0)) {
            _lanAIStartRescue(unit, rescueTarget, now);
        } else if (activeRescue) {
            unit.rescueCommitted = true;
            unit.rescueTargetId = rescueTarget.id;
            unit.rescueTarget = rescueTarget;
        }
        _lanAIApplyPhysics(unit, dt);
        _lanAISyncVisual(unit);
        return;
    }

    if (unit.rescueCommitted) _lanAICancelRescue(unit);

    if (!unit.prepGoal || now >= unit.nextPrepGoalAt
        || Math.hypot(player.pos.x - unit.prepGoal.x, player.pos.z - unit.prepGoal.z) < 0.8) {
        const center = unit.spawn || player.pos;
        unit.prepGoal = window.LAN_AI_NAV?.randomPointNear(
            center.x,
            center.z,
            9,
            2.5,
            player.pos.y
        )
            || { x: center.x, y: player.pos.y, z: center.z };
        unit.nextPrepGoalAt = now + 2200 + Math.random() * 2200;
    }

    let speed = SPEED * (player.weapon?.speedMul || 1);
    const move = _lanAIMoveTowardGoal(unit, unit.prepGoal, dt, speed, now, true);
    if (!move.moved) {
        player.yaw += Math.sin(now * 0.0013 + unit.player.pos.x) * dt * 0.35;
    }
    const standK = Math.min(1, dt * 8);
    player.height += (HEIGHT_STAND - player.height) * standK;
    player.eyeH += (stanceEye(HEIGHT_STAND) - player.eyeH) * standK;
    player.pitch += (0 - player.pitch) * Math.min(1, dt * 4);
    _lanAIApplyPhysics(unit, dt);
    _lanAISyncVisual(unit);
}

function _lanAIPatrolGoal(unit, now) {
    if (unit.patrolGoal && now < unit.nextPatrolGoalAt
        && Math.hypot(unit.player.pos.x - unit.patrolGoal.x, unit.player.pos.z - unit.patrolGoal.z) > 1.4) {
        return unit.patrolGoal;
    }
    const spawns = window.currentMapSpawns || {};
    const enemySpawn = LAN.mode === 'mutation'
        ? null
        : (unit.team === 'blue' ? spawns.p2 : spawns.p1);
    unit.patrolGoal = window.LAN_AI_NAV?.randomMapPoint?.(
        unit.player.pos.x,
        unit.player.pos.z,
        {
            minDistance: LAN.mode === 'survival' ? 7 : 14,
            towardX: enemySpawn?.x,
            towardZ: enemySpawn?.z,
            fromY: unit.player.pos.y,
        }
    ) || window.LAN_AI_NAV?.randomPointNear(
        unit.player.pos.x,
        unit.player.pos.z,
        18,
        7,
        unit.player.pos.y
    ) || null;
    unit.nextPatrolGoalAt = now + 5600 + Math.random() * 3400;
    return unit.patrolGoal;
}

function _lanAIUpdateUnit(unit, state, now, dt) {
    const player = unit.player;
    if (state.downed && state.connected !== false) {
        _lanAICancelRescue(unit);
        player.downed = true;
        player.deadUntil = Infinity;
        player.baseVisible = true;
        player.mesh.visible = true;
        player.mesh.rotation.x = -Math.PI / 2;
        player.mesh.rotation.z = 0.08;
        player.mesh.position.y = player.pos.y + 0.24;
        if (player.gunHolder) player.gunHolder.visible = false;
        unit.targetId = null;
        unit.target = null;
        return;
    }
    if (!state.alive || state.connected === false) {
        _lanAICancelRescue(unit);
        player.downed = false;
        player.deadUntil = Infinity;
        player.baseVisible = false;
        player.mesh.visible = false;
        return;
    }

    player.downed = false;
    player.deadUntil = 0;
    player.baseVisible = true;
    player.mesh.visible = true;
    player.hp = state.hp;
    player.armor = state.armor;
    _lanAICompleteReload(unit, now);

    if (!_lanAIIsCombatActive()) {
        _lanAIPrepTick(unit, dt, now);
        return;
    }
    if (unit.rescueCommitted) _lanAICancelRescue(unit);

    const target = _lanAISelectTarget(unit, now);
    if (!target) {
        unit.brainState = 'patrol';
        unit.coverGoal = null;
        unit.lastVisibleTargetId = null;
        unit.reactionDeadline = 0;
        unit.burstRemaining = 0;
        player.aiming = false;
        if (player.weapon && player.ammo < player.weapon.mag * 0.5) {
            _lanAIReload(unit, now);
        }
        const goal = _lanAIPatrolGoal(unit, now);
        const speed = SPEED * (player.weapon?.speedMul || 1)
            * (LAN.mode === 'team' ? 1.12 : 1);
        _lanAIMoveTowardGoal(unit, goal, dt, speed, now, true);
        player.pitch += (0 - player.pitch) * Math.min(1, dt * 4);
        player.height += (HEIGHT_STAND - player.height) * Math.min(1, dt * 8);
        player.eyeH += (stanceEye(HEIGHT_STAND) - player.eyeH) * Math.min(1, dt * 8);
        _lanAIApplyPhysics(unit, dt);
        _lanAISyncVisual(unit);
        return;
    }

    const aimPos = target.visible ? target.player.pos : target.lastKnownPos;
    if (!aimPos) {
        unit.target = null;
        unit.targetId = null;
        _lanAISyncVisual(unit);
        return;
    }
    const eyeY = player.pos.y + player.eyeH;
    const targetEyeY = target.visible
        ? target.player.pos.y + target.player.eyeH * 0.9
        : aimPos.y + 1.35;
    const dx = aimPos.x - player.pos.x;
    const dz = aimPos.z - player.pos.z;
    const dy = targetEyeY - eyeY;
    const distH = Math.hypot(dx, dz);
    const dist3D = Math.hypot(dx, dy, dz);
    const wantYaw = Math.atan2(-dx, -dz);
    const wantPitch = Math.atan2(dy, Math.max(distH, 0.001));
    let yawDiff = wantYaw - player.yaw;
    yawDiff = _lanAINormalizeAngle(yawDiff);
    const maxYawStep = LAN_AI_CFG.aimTurnSpeed * dt;
    player.yaw += Math.max(-maxYawStep, Math.min(maxYawStep, yawDiff));
    player.pitch += (wantPitch - player.pitch) * Math.min(1, dt * LAN_AI_CFG.pitchSpeed);

    if (now >= unit.nextJitterAt) {
        unit.nextJitterAt = now + 250 + Math.random() * 500;
        unit.aimJitterYaw = (Math.random() - 0.5) * LAN_AI_CFG.aimErrorMax;
        unit.aimJitterPitch = (Math.random() - 0.5) * LAN_AI_CFG.aimErrorMax * 0.6;
    }

    const preferred = player.weapon?.key === 'sniper' ? 22
        : player.weapon?.key === 'shotgun' ? 4
        : player.weapon?.key === 'odin' ? 12 : 10;
    const wantsReloadCover = player.reloadEnd > now;
    const wantsLowHpCover = player.hp <= 28 && now >= unit.nextLowHpCoverAt;
    if ((wantsReloadCover || wantsLowHpCover) && !unit.coverGoal) {
        unit.coverGoal = window.LAN_AI_NAV?.findCover(player.pos, aimPos, 10) || null;
        unit.coverUntil = now + (wantsLowHpCover ? 1800 : 2200);
        if (wantsLowHpCover) unit.nextLowHpCoverAt = now + 5200;
    }
    if (unit.coverGoal && now >= unit.coverUntil && player.reloadEnd <= now) {
        unit.coverGoal = null;
    }

    let goal = null;
    let crouch = false;
    if (unit.coverGoal) {
        unit.brainState = 'take-cover';
        goal = unit.coverGoal;
        crouch = true;
    } else if (target.visible) {
        unit.brainState = 'engage';
        if (now >= unit.nextStrafeAt) {
            unit.strafeDir *= -1;
            unit.nextStrafeAt = now + 420 + Math.random() * 520;
        }
        const nx = distH > 0.001 ? dx / distH : 0;
        const nz = distH > 0.001 ? dz / distH : 0;
        const tx = -nz * unit.strafeDir;
        const tz = nx * unit.strafeDir;
        const keepDistance = Math.max(2.4, Math.min(24, preferred - 4.5));
        goal = {
            x: target.player.pos.x - nx * keepDistance + tx * 1.8,
            y: target.player.pos.y,
            z: target.player.pos.z - nz * keepDistance + tz * 1.8,
        };
        if (!window.LAN_AI_NAV?.isWalkable(
            goal.x,
            goal.z,
            window.LAN_AI_NAV.clearance || 0.52,
            goal.y
        )) {
            goal = window.LAN_AI_NAV?.randomPointNear(
                player.pos.x,
                player.pos.z,
                5,
                2,
                player.pos.y
            ) || null;
        }
    } else if (target.lastKnownPos) {
        unit.brainState = 'investigate';
        goal = target.lastKnownPos;
    } else {
        unit.brainState = 'patrol';
        goal = _lanAIPatrolGoal(unit, now);
    }

    const aggression = LAN.mode === 'team' ? 1.12 : 1;
    let speed = SPEED * (player.weapon?.speedMul || 1) * aggression;
    if (crouch) speed = SPEED_CROUCH * (player.weapon?.speedMul || 1);
    if (goal) _lanAIMoveTowardGoal(unit, goal, dt, speed, now, false);

    const targetHeight = crouch ? HEIGHT_CROUCH : HEIGHT_STAND;
    const heightK = Math.min(1, dt * 12);
    player.height += (targetHeight - player.height) * heightK;
    player.eyeH += (stanceEye(targetHeight) - player.eyeH) * heightK;
    player.aiming = target.visible
        && player.weapon?.scope
        && dist3D > 12;
    player.aimStage = player.aiming && player.weapon?.key === 'sniper'
        ? Math.min(2, player.aimStage + dt * 3)
        : 0;

    player.prevY = player.pos.y;
    _lanAIApplyPhysics(unit, dt);

    const pitchDiff = Math.abs(_lanAINormalizeAngle(wantPitch - player.pitch));
    const aimed = Math.abs(yawDiff) + Math.abs(unit.aimJitterYaw) < LAN_AI_CFG.fireAngle
        && pitchDiff + Math.abs(unit.aimJitterPitch) < LAN_AI_CFG.fireAngle * 1.4;
    if (target.visible) {
        if (unit.lastVisibleTargetId !== target.id) {
            unit.lastVisibleTargetId = target.id;
            unit.reactionDeadline = now
                + LAN_AI_CFG.reactionMin
                + Math.random() * (LAN_AI_CFG.reactionMax - LAN_AI_CFG.reactionMin)
                + Math.min(60, dist3D * 1.2);
            unit.burstRemaining = 0;
            unit.burstPauseUntil = 0;
        }
        if (aimed && now >= unit.reactionDeadline) {
            const burst = player.weapon?.key === 'sniper' ? { shots: 1, pause: 420 }
                : player.weapon?.key === 'shotgun' ? { shots: 2, pause: 320 }
                : player.weapon?.key === 'odin' ? { shots: 8, pause: 230 }
                : { shots: 4, pause: 170 };
            if (unit.burstRemaining <= 0 && now >= unit.burstPauseUntil) {
                unit.burstRemaining = burst.shots;
            }
            if (unit.burstRemaining > 0 && now >= unit.burstPauseUntil) {
                const savedYaw = player.yaw;
                const savedPitch = player.pitch;
                player.yaw += unit.aimJitterYaw;
                player.pitch += unit.aimJitterPitch;
                const ammoBefore = player.ammo;
                _lanAIFire(unit, now);
                player.yaw = savedYaw;
                player.pitch = savedPitch;
                if (player.ammo < ammoBefore) {
                    unit.burstRemaining--;
                    if (unit.burstRemaining <= 0) {
                        unit.burstPauseUntil = now + burst.pause;
                    }
                }
            }
        }
    } else {
        unit.lastVisibleTargetId = null;
        unit.reactionDeadline = 0;
        unit.burstRemaining = 0;
    }

    if (player.ammo <= 0 && player.reloadEnd <= 0) {
        _lanAIReload(unit, now);
    }

    _lanAISyncVisual(unit);
}

function _lanAISendStates(now, force = false) {
    if (!force && now - LAN_AI.lastStateSentAt < LAN_AI_CFG.stateIntervalMs) return;
    LAN_AI.lastStateSentAt = now;
    const states = [];
    for (const unit of LAN_AI.units.values()) {
        const player = unit.player;
        const state = _lanAIState(unit.id);
        if (!state?.alive) continue;
        states.push({
            id: unit.id,
            x: player.pos.x,
            y: player.pos.y,
            z: player.pos.z,
            yaw: player.yaw,
            pitch: player.pitch,
            height: player.height,
            weapon: player.weaponKey,
            aiming: !!player.aiming,
            aimStage: Math.max(0, Math.min(2, Number(player.aimStage) || 0)),
            ammo: Math.max(0, Number(player.ammo) || 0),
            reserve: Math.max(0, Number(player.reserve) || 0),
            medkits: Math.max(0, Number(player.medkits) || 0),
            smokeCharges: Math.max(0, Number(player.smokeCharges) || 0),
            flashCharges: Math.max(0, Number(player.flashCharges) || 0),
            crouching: player.height < HEIGHT_STAND - 0.1,
            reloadRemain: Math.max(0, player.reloadEnd - now),
            rescuingTargetId: unit.rescueCommitted ? unit.rescueTargetId : null,
        });
    }
    if (states.length > 0) {
        LANNET.send({ type: 'lanAIStates', states });
    }
}

function _lanAISendVision(now, force = false) {
    if (!force && now - LAN_AI.lastVisionSentAt < LAN_AI_CFG.visionIntervalMs) return;
    LAN_AI.lastVisionSentAt = now;
    const observers = [];
    for (const unit of LAN_AI.units.values()) {
        const state = _lanAIState(unit.id);
        if (!state?.alive || state.connected === false) {
            observers.push({ id: unit.id, targets: [] });
            continue;
        }
        const targets = (unit.perception || [])
            .filter(contact => contact.visible && contact.id !== unit.id)
            .map(contact => contact.id)
            .slice(0, 10);
        observers.push({ id: unit.id, targets });
    }
    if (observers.length > 0) {
        LANNET.send({ type: 'aiVision', observers });
    }
}

function LAN_AI_tick(dt, now) {
    if (!LAN_AI.enabled || !_lanAIIsAuthority()) {
        LAN_AI.lastStateSentAt = 0;
        return;
    }

    const liveAIIds = new Set();
    for (const state of LAN.playerStates.values()) {
        if (!state.isAI || !_lanAICanDrive(state.id)) continue;
        const unit = _lanAIEnsureUnit(state, now);
        if (!unit) continue;
        liveAIIds.add(state.id);
        _lanAIUpdateUnit(unit, state, now, dt);
    }
    for (const id of Array.from(LAN_AI.units.keys())) {
        if (liveAIIds.has(id)) continue;
        LAN_AI.units.delete(id);
    }
    _lanAISendStates(now);
    if (LAN.mode !== 'mutation') _lanAISendVision(now);
}

function LAN_AI_reset() {
    LAN_AI.units.clear();
    LAN_AI.rescueAssignments.clear();
    LAN_AI.lastStateSentAt = 0;
    LAN_AI.lastVisionSentAt = 0;
    LAN_AI.roundKey = '';
    LAN_AI.rescueAssignmentsAt = 0;
}

window.LAN_AI_onFfaRespawn = function (playerId, spawn) {
    const unit = LAN_AI.units.get(playerId);
    if (!unit || !spawn || LAN.mode !== 'ffa') return;
    const y = LAN.mapId === 'desert'
        ? terrainGroundAt(spawn.x, spawn.z)
        : (Number(spawn.y) || 0);
    unit.player.pos.set(spawn.x, y, spawn.z);
    unit.player.prevY = y;
    unit.player.vy = 0;
    unit.player.onGround = true;
    unit.player.yaw = Number(spawn.yaw) || 0;
    unit.player.pitch = 0;
    unit.player.hp = HP_MAX;
    unit.player.armor = ARMOR_MAX;
    unit.player.deadUntil = 0;
    unit.player.baseVisible = true;
    const weaponKey = unit.weaponKey || unit.player.weaponKey || 'rifle';
    const weapon = window.getWeaponConfig?.(weaponKey);
    if (weapon) {
        unit.player.weapon = weapon;
        unit.player.weaponKey = weaponKey;
        unit.player.primaryWeaponKey = weaponKey;
        unit.player.ammo = weapon.mag;
        unit.player.reserve = Number.isFinite(Number(weapon.reserveMax))
            ? Number(weapon.reserveMax)
            : Number(weapon.startReserve) || 0;
        unit.player.weaponAmmo = unit.player.weaponAmmo || {};
        unit.player.weaponAmmo[weaponKey] = {
            ammo: unit.player.ammo,
            reserve: unit.player.reserve,
        };
    }
    unit.player.reloadEnd = 0;
    unit.player.boltEnd = 0;
    unit.player.equipEnd = 0;
    unit.player.aiming = false;
    unit.player.aimStage = 0;
    unit.spawn = { x: spawn.x, y, z: spawn.z, yaw: unit.player.yaw };
    unit.navGoal = null;
    unit.navPath = [];
    unit.navPathIndex = 0;
    unit.nextPathRefreshAt = 0;
    unit.prepGoal = null;
    unit.targetId = null;
    unit.target = null;
    unit.memory?.clear();
    unit.perception = [];
    unit.brainState = 'patrol';
};

window.LAN_AI_tick = LAN_AI_tick;
window.LAN_AI_reset = LAN_AI_reset;
